import json
import unittest
from unittest.mock import Mock, patch

from job_tracker.models import Company, Job
from job_tracker.phenom import REFNUM, ROOT, SEARCH, WIDGETS, verify
from job_tracker.sources import Http, SourceError, collect


EBAY = Company("eBay", SEARCH, "phenom", REFNUM)
DESCRIPTION = "Build backend software services and APIs. Required: 3 years software experience."


def row(identifier="R0073026", title="Software Engineer II", **changes):
    return {"jobId": identifier, "reqId": identifier,
            "jobSeqNo": REFNUM + identifier + "EXTERNALENUS", "title": title,
            "siteType": "external", "locale": "en_US", "jobVisibility": ["external"],
            "country": "India", "location": "Bengaluru, India", **changes}


def page(**payload):
    return '<script>phApp.ddo = ' + json.dumps({
        "siteConfig": {"data": {"refNum": REFNUM, "locale": "en_us", "siteVariant": "external",
                                "urlMap": {"job": "job/:jobId/:title"}}}, **payload}) + ";</script>"


def listing(rows, total=None, **changes):
    return {"refineSearch": {"status": 200, "hits": len(rows),
                            "totalHits": len(rows) if total is None else total,
                            "data": {"jobs": rows, "ui_selections": {"country": ["India"]}},
                            **changes}}


def detail(**changes):
    value = row(**{"refNum": REFNUM, "parentRefNum": REFNUM, "postingStatus": "OPEN",
                   "displayCareerSite": True, "externalApply": False, "description": DESCRIPTION,
                   "type": "Full time", "remote": "Hybrid",
                   "postedDate": "2026-11-17T00:00:00.000+0000", "jobUpdatedDate": None,
                   "applyUrl": "https://ebay.wd5.myworkdayjobs.com/apply/job/Bengaluru/Software_R0073026/apply",
                   **changes})
    structured = {"@type": "JobPosting", "title": value["title"],
                  "identifier": {"name": "eBay", "value": value["jobId"]}}
    return (page(jobDetail={"status": 200, "hits": 1, "data": {"job": value}})
            + '<link rel="canonical" href="' + ROOT + 'R0073026/Software-Engineer-II">'
            + '<script type="application/ld+json">' + json.dumps(structured) + "</script>"
            + "<h1>This job listing is no longer available, but we have many more.</h1>")


def client(responses):
    http = Mock(spec=Http)
    http.company = EBAY
    http.allowed.side_effect = Http(EBAY).allowed
    http.get.side_effect = lambda url: (url, page() if url == SEARCH else detail())
    http.json.side_effect = responses
    return http


def job():
    return Job("eBay", "R0073026", "Software Engineer II", ROOT + "R0073026",
               "India", "", source_kind="phenom")


class PhenomTests(unittest.TestCase):
    def test_exact_india_pagination_fresh_application_cache_and_data_engineer_exclusion(self):
        http = client([listing([row()], total=2),
                       listing([row("R0073027", "Data Engineer")], total=2)])
        with patch("job_tracker.phenom.PAGE_SIZE", 1):
            result = collect(EBAY, http=http)
        self.assertEqual((result.status, result.seen, result.eligible), ("complete", 2, 1))
        self.assertEqual(result.scope, "india_country_filter")
        self.assertEqual(http.get.call_count, 2)
        requests = [call.args for call in http.json.call_args_list]
        self.assertTrue(all(url == WIDGETS and payload["selected_fields"] == {"country": ["India"]}
                            and payload["jobs"] is True for url, payload in requests))
        self.assertEqual([payload["from"] for _, payload in requests], [0, 1])
        value = result.jobs[0]
        self.assertTrue(value.verified)
        self.assertEqual(value.minimum_experience, 3)
        self.assertEqual(value.url, ROOT + "R0073026/Software-Engineer-II")
        self.assertEqual(value.posted, "2026-11-17T00:00:00.000+00:00")
        self.assertIsNone(value.updated)
        self.assertEqual(value.arrangement, "Hybrid")

    def test_open_identity_and_application_binding_are_required_not_http_200(self):
        for changes in ({"postingStatus": "CLOSED"}, {"displayCareerSite": False},
                        {"externalApply": True}, {"refNum": "OTHER"}, {"parentRefNum": "OTHER"},
                        {"jobId": "R0073027"}, {"reqId": "R0073027"},
                        {"title": "Different title"}, {"country": "United States"},
                        {"jobVisibility": ["internal"]}, {"description": None},
                        {"applyUrl": "https://other.wd5.myworkdayjobs.com/apply/job/A/B_R0073026/apply"},
                        {"applyUrl": "https://ebay.wd5.myworkdayjobs.com/apply/job/A/B_R0073027/apply"}):
            with self.subTest(changes=changes), self.assertRaises((SourceError, ValueError)):
                verify(job(), client([]), (job().url, detail(**changes)))
        for raw in (page(), detail().replace('"name": "eBay"', '"name": "Other"'),
                    detail().replace('href="' + ROOT, 'href="https://unrelated.example/job/'),
                    detail().replace('"refNum": "EBAEBAUS"', '"refNum": "OTHER"', 1)):
            with self.subTest(raw=raw), self.assertRaises(SourceError):
                verify(job(), client([]), (job().url, raw))

    def test_unknown_employment_dates_and_country_are_not_invented(self):
        value = job()
        self.assertTrue(verify(value, client([]), (value.url, detail(
            postedDate=None, jobUpdatedDate=None, remote=None))))
        self.assertIsNone(value.posted)
        self.assertIsNone(value.updated)
        self.assertIsNone(value.arrangement)
        for employment in (None, "Permanent"):
            with self.subTest(employment=employment):
                value = job()
                self.assertFalse(verify(value, client([]), (value.url, detail(type=employment))))
        with self.assertRaises(SourceError):
            verify(job(), client([]), (job().url, detail(country=None)))

    def test_observed_workday_route_suffix_does_not_change_native_job_identity(self):
        value = job()
        raw = detail().replace("_R0073026/apply", "_R0073026-1/apply")
        self.assertTrue(verify(value, client([]), (value.url, raw)))
        self.assertEqual(value.job_id, "R0073026")
        for raw in (detail().replace("_R0073026/apply", "_R0073026-2/apply"),
                    detail().replace('"@type": "JobPosting"',
                                     '"@type": "JobPosting", "validThrough": "2000-01-01"'),
                    detail().replace('"@type": "JobPosting", "title": "Software Engineer II"',
                                     '"@type": "JobPosting", "title": "Technical Lead"')):
            with self.subTest(raw=raw), self.assertRaises(SourceError):
                verify(job(), client([]), (job().url, raw))

    def test_zero_is_complete_only_with_explicit_native_jobs_and_country_echo(self):
        self.assertEqual(collect(EBAY, http=client([listing([])])).status, "complete")
        invalid = [listing([], total=88), listing([], data={}),
                   listing([], data={"jobs": [], "ui_selections": {"country": ["United States"]}}),
                   listing([], total=True)]
        for result in invalid:
            with self.subTest(result=result):
                coverage = collect(EBAY, http=client([result]))
                self.assertNotEqual(coverage.status, "complete")
                self.assertEqual(coverage.eligible, 0)
                self.assertTrue(coverage.errors)

    def test_pagination_gaps_keep_verified_observations_but_never_complete_coverage(self):
        for last in (listing([row()], total=2), listing([], total=2),
                     listing([row("R0073027", "Data Engineer")], total=3)):
            http = client([listing([row()], total=2), last])
            with self.subTest(last=last), patch("job_tracker.phenom.PAGE_SIZE", 1):
                result = collect(EBAY, http=http)
                self.assertEqual((result.status, result.eligible), ("incomplete", 1))
                self.assertTrue(result.errors)

    def test_rate_limited_listing_or_detail_stops_further_hydration(self):
        http = client([listing([row()], total=2), SourceError("429", "source_rate_limited")])
        with patch("job_tracker.phenom.PAGE_SIZE", 1):
            result = collect(EBAY, http=http)
        self.assertEqual((result.status, result.seen, result.eligible), ("incomplete", 1, 0))
        self.assertEqual(http.get.call_count, 1)
        http = client([listing([row(), row("R0073027")])])
        http.get.side_effect = [(SEARCH, page()), SourceError("429", "source_rate_limited")]
        result = collect(EBAY, http=http)
        self.assertEqual((result.status, result.seen, result.eligible), ("incomplete", 2, 0))
        self.assertEqual(http.get.call_count, 2)

    def test_unknown_tenant_and_unsafe_identity_fail_before_any_request(self):
        other = Company("Other", SEARCH, "phenom", REFNUM)
        http = client([])
        self.assertEqual(collect(other, http=http).status, "failed")
        http.get.assert_not_called()
        value = job()
        value.job_id, value.url = "../search-results", ROOT + "../search-results"
        with self.assertRaises(SourceError):
            verify(value, http)
        http.get.assert_not_called()


if __name__ == "__main__":
    unittest.main()
