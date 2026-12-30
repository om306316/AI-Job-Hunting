import json
import unittest
from unittest.mock import Mock

from job_tracker.companies import COMPANIES
from job_tracker.sources import Http, collect


HPE = next(company for company in COMPANIES if company.name == "HPE")
JOB_ID = "1211001"
JOB_TITLE = "Software Engineer II"
JOB_URL = "https://careers.hpe.com/us/en/job/" + JOB_ID
SEARCH_URL = "https://careers.hpe.com/us/en/search-results"
APP_URL = ("https://hpe.wd5.myworkdayjobs.com/Jobsathpe/job/"
           "Bengaluru-India/Software-Engineer-II_1211001/apply")
WORKDAY_URL = ("https://hpe.wd5.myworkdayjobs.com/wday/cxs/hpe/Jobsathpe/job/"
               "Bengaluru-India/Software-Engineer-II_1211001")


def ph_bootstrap(job=None):
    value = {"siteConfig": {"data": {
        "refNum": "HPE1US", "locale": "en_us", "siteVariant": "external",
        "urlMap": {"job": "job/:jobId/:title", "search-results": "search-results"},
    }}}
    if job is not None:
        value["jobDetail"] = {"status": 200, "hits": 1, "data": {"job": job}}
    return "<script>phApp.ddo = " + json.dumps(value) + ";</script>"


def row(**changes):
    value = {
        "jobId": JOB_ID, "reqId": JOB_ID, "jobSeqNo": "HPE1US" + JOB_ID + "EXTERNALENUS",
        "siteType": "external", "locale": "en_US", "country": "India",
        "title": JOB_TITLE, "location": "Bengaluru, India", "jobVisibility": ["external"],
        "description": "Required Qualifications: 3+ years of software engineering experience.",
        "type": "Full time", "remote": None, "refNum": "HPE1US", "parentRefNum": "HPE1US",
        "displayCareerSite": True, "externalApply": False, "postingStatus": "OPEN",
        "applyUrl": APP_URL, "postedDate": "2026-11-20T08:00:00Z",
        "jobUpdatedDate": None,
    }
    value.update(changes)
    return value


def listing(job_row):
    rows = job_row if isinstance(job_row, list) else [job_row]
    return {"refineSearch": {
        "status": 200, "hits": len(rows), "totalHits": len(rows),
        "data": {"jobs": rows, "ui_selections": {"country": ["India"]}},
    }}


def fake_http(job_row=None, application=None):
    job_row = job_row or row()
    detail_row = job_row[0] if isinstance(job_row, list) else job_row
    application = application or {
        "jobPostingInfo": {
            "jobReqId": JOB_ID, "title": JOB_TITLE, "canApply": True, "posted": True,
            "country": {"descriptor": "India"}, "timeType": "Full Time",
            "jobDescription": "<p>Required Qualifications: 3+ years of experience.</p>",
        }
    }
    detail = ('<link rel="canonical" href="{}" />'.format(
        "https://careers.hpe.com/us/en/job/{}/Software-Engineer-II".format(JOB_ID))
        + ph_bootstrap(detail_row))
    http = Mock(spec=Http)
    http.company = HPE
    http.allowed.side_effect = Http(HPE).allowed
    http.get.side_effect = lambda url: {
        HPE.career_url: (HPE.career_url, ph_bootstrap()),
        SEARCH_URL: (SEARCH_URL, ph_bootstrap()),
        JOB_URL: (JOB_URL, detail),
    }[url]
    http.json.side_effect = lambda url, payload=None: (
        listing(job_row) if url == "https://careers.hpe.com/widgets" else application)
    return http


class PhenomTenantTests(unittest.TestCase):
    def test_exact_india_posting_and_live_workday_acceptance_are_required(self):
        result = collect(HPE, http=fake_http())
        self.assertEqual((result.status, result.seen, result.eligible), ("complete", 1, 1))
        job = result.jobs[0]
        self.assertTrue(job.verified)
        self.assertEqual(job.url, "https://careers.hpe.com/us/en/job/1211001/Software-Engineer-II")
        self.assertEqual(job.verification_url, WORKDAY_URL)
        self.assertEqual(job.minimum_experience, 3)

    def test_workday_requisition_must_be_public_and_accept_applications(self):
        for application in (
                {"jobPostingInfo": {"jobReqId": JOB_ID, "title": JOB_TITLE,
                                    "canApply": False, "posted": True}},
                {"jobPostingInfo": {"jobReqId": "OTHER", "title": JOB_TITLE,
                                    "canApply": True, "posted": True}},
                {"jobPostingInfo": {"jobReqId": JOB_ID, "title": JOB_TITLE,
                                    "canApply": True, "posted": False}}):
            with self.subTest(application=application):
                result = collect(HPE, http=fake_http(application=application))
                self.assertEqual(result.status, "incomplete")
                self.assertEqual(result.eligible, 0)
                self.assertFalse(result.jobs[0].verified)

    def test_off_tenant_workday_application_link_fails_closed(self):
        result = collect(HPE, http=fake_http(row(
            applyUrl=APP_URL.replace("hpe.wd5.myworkdayjobs.com",
                                     "attacker.example"))))
        self.assertEqual(result.status, "incomplete")
        self.assertEqual(result.eligible, 0)
        self.assertFalse(result.jobs[0].verified)

    def test_global_feed_is_filtered_by_each_record_country(self):
        result = collect(HPE, http=fake_http(row(
            country="Mexico", location="Mexico City, Mexico")))
        self.assertEqual(result.status, "complete")
        self.assertEqual(result.seen, 0)
        self.assertEqual(result.eligible, 0)

    def test_student_site_type_is_excluded_without_blocking_coverage(self):
        result = collect(HPE, http=fake_http(row(
            siteType="student", jobSeqNo="HPE1US" + JOB_ID + "ENUS")))
        self.assertEqual(result.status, "complete")
        self.assertEqual(result.seen, 1)
        self.assertEqual(result.eligible, 0)

    def test_data_engineer_title_is_not_admitted(self):
        result = collect(HPE, http=fake_http(row(title="Data Engineer")))
        self.assertEqual(result.status, "complete")
        self.assertEqual(result.eligible, 0)
        self.assertEqual(result.jobs, [])

    def test_exact_duplicate_feed_rows_are_deduplicated(self):
        result = collect(HPE, http=fake_http([row(), row()]))
        self.assertEqual(result.status, "complete")
        self.assertEqual(result.seen, 1)
        self.assertEqual(result.eligible, 1)

    def test_conflicting_duplicate_feed_rows_are_excluded(self):
        result = collect(HPE, http=fake_http([
            row(), row(location="Hyderabad, Telangana, India")]))
        self.assertEqual(result.status, "incomplete")
        self.assertEqual(result.eligible, 0)
        self.assertTrue(any("conflicting records" in error for error in result.errors))

    def test_malformed_record_marks_inventory_incomplete(self):
        result = collect(HPE, http=fake_http(row(title=None)))
        self.assertEqual(result.status, "incomplete")
        self.assertEqual(result.eligible, 0)
        self.assertTrue(result.errors)

    def test_configured_tenant_must_match_verified_employer(self):
        bad = type(HPE)(HPE.name, HPE.career_url, "phenom", "OTHER",
                        trusted_hosts=HPE.trusted_hosts)
        result = collect(bad, http=fake_http())
        self.assertEqual(result.status, "failed")
        self.assertEqual(result.jobs, [])


if __name__ == "__main__":
    unittest.main()
