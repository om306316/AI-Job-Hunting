import json
import unittest
from unittest.mock import Mock

from job_tracker.models import Company
from job_tracker.sources import Http, SourceError, collect


HAPTIK = Company("Haptik", "https://haptik.freshteam.com/jobs", "freshteam")
BASE = "https://haptik.freshteam.com/jobs/"


def row(identifier="8RrzHwmKvc5h", title="Software Engineer - Backend", **changes):
    value = {"unique_id": identifier, "title": title, "url": BASE + identifier + "/slug",
             "description": "<p>Build backend services. 3+ years of experience.</p>", "status": 2,
             "deleted": False, "closing_date": None, "remote": False, "branch_id": 1,
             "created_at": "2026-02-11T11:14:10.000Z"}
    value.update(changes)
    return value


def feed(*rows, branch=None):
    return {"jobs": list(rows), "branches": [branch or {
        "id": 1, "location": "Mumbai, India", "country_code": "IN"}]}


def posting(identifier="8RrzHwmKvc5h", title="Software Engineer - Backend", employment="FULL_TIME"):
    data = {"@type": "JobPosting", "title": title, "employmentType": employment}
    return ('<h1>{}</h1><a>Apply now</a><script type="application/ld+json">{}</script>'
            .format(title, json.dumps(data)))


def client(data, pages=None):
    http = Mock(spec=Http)
    http.company = HAPTIK
    http.allowed.side_effect = Http(HAPTIK).allowed
    http.json.return_value = data
    pages = pages or {}
    http.get.side_effect = lambda url: (url, pages[url]) if url in pages else (_ for _ in ()).throw(
        SourceError("HTTP 404: " + url, "portal_unavailable"))
    return http


class FreshteamTests(unittest.TestCase):
    def test_verified_full_time_posting_and_non_engineering_exclusion(self):
        url = BASE + "8RrzHwmKvc5h/slug"
        http = client(feed(row(), row("PWlZliKjctwj", "Sales Manager")), {url: posting()})
        result = collect(HAPTIK, http=http)
        self.assertEqual((result.status, result.seen, result.eligible), ("complete", 2, 1))
        job = result.jobs[0]
        self.assertTrue(job.verified)
        self.assertEqual((job.employment, job.country, job.location), ("Full Time", "IN", "Mumbai, India"))
        self.assertEqual(job.posted, "2026-02-11T11:14:10.000Z")

    def test_closed_posting_page_or_title_mismatch_is_not_verified(self):
        url = BASE + "8RrzHwmKvc5h/slug"
        for raw in (posting(title="Different Role"), posting() + "<p>This job is no longer available</p>"):
            with self.subTest(raw=raw):
                result = collect(HAPTIK, http=client(feed(row()), {url: raw}))
                self.assertEqual(result.eligible, 0)
                self.assertFalse(result.jobs[0].verified)

    def test_missing_page_is_an_incomplete_source_error_not_no_jobs(self):
        result = collect(HAPTIK, http=client(feed(row())))
        self.assertNotEqual(result.status, "complete")
        self.assertEqual(result.eligible, 0)

    def test_off_tenant_url_and_schema_change_fail_closed(self):
        for data in (feed(row(url="https://other.freshteam.com/jobs/8RrzHwmKvc5h/slug")),
                     {"jobs": "oops", "branches": []}):
            with self.subTest(data=data):
                result = collect(HAPTIK, http=client(data))
                self.assertNotEqual(result.status, "complete")
                self.assertEqual((result.eligible, result.errors != []), (0, True))

    def test_unknown_branch_is_incomplete_and_never_silently_dropped(self):
        result = collect(HAPTIK, http=client(feed(row(branch_id=99))))
        self.assertEqual(result.status, "incomplete")
        self.assertEqual(result.failure_kind, "source_metadata_unavailable")


if __name__ == "__main__":
    unittest.main()
