import json
import sqlite3
import tempfile
import unittest
from dataclasses import replace
from pathlib import Path
from unittest.mock import patch

from job_tracker.__main__ import connector_payload, export_pending, main
from job_tracker.companies import COMPANIES
from job_tracker.digest import render
from job_tracker.eligibility import evaluate
from job_tracker.models import Company, Coverage, Job, canonical
from job_tracker.sources import (
    Http, SourceError, amazon, collect, lever, smartrecruiters, structured_job, verify, workday,
)
from job_tracker.store import StateError, Store, run_lock


def job(**kwargs):
    defaults = dict(company="Example", job_id="123", title="Software Engineer II",
                    url="https://example.com/jobs/123", location="Bengaluru, India",
                    description="Full-time. 3-5 years of software development experience. "
                                "Design backend services and APIs. Write unit tests and deploy to production.",
                    employment="Full-time", verified=True)
    defaults.update(kwargs)
    return Job(**defaults)


def coverage(jobs, status="complete"):
    return Coverage("Example", status, "https://example.com/careers", len(jobs),
                    sum(j.verified and not j.rejection for j in jobs), [], jobs)


class EligibilityTests(unittest.TestCase):
    def test_explicit_level_and_other_india_location(self):
        self.assertTrue(evaluate(job(location="Lucknow, India")))
        self.assertTrue(evaluate(job(title="SDE2", location="India Remote")))

    def test_excluded_roles(self):
        for title in ("Senior Software Engineer II", "Software Engineer I", "SDE1",
                      "Graduate Software Engineer II", "Staff Backend Engineer", "Engineering Manager",
                      "Principal Software Engineer", "Software Engineer Intern", "Lead Software Engineer",
                      "Software Engineer II - Internships", "Software Engineer II - Graduates"):
            with self.subTest(title=title):
                self.assertFalse(evaluate(job(title=title)))

    def test_country_and_remote_not_inferred_from_description(self):
        self.assertFalse(evaluate(job(location="Remote", description="Full-time in India. 3 years experience")))
        self.assertFalse(evaluate(job(location="Bengaluru", country="US")))
        self.assertFalse(evaluate(job(location="Singapore")))
        self.assertFalse(evaluate(job(location="Hyderabad, Pakistan")))
        self.assertTrue(evaluate(job(location="Remote", country="IN")))

    def test_years_alone_and_unknown_level_are_insufficient(self):
        self.assertFalse(evaluate(job(title="Software Engineer")))
        self.assertFalse(evaluate(job(title="Software Engineer", description="Full-time. 3-6 years experience.")))
        mid = job(title="Backend Engineer", description="Full-time, mid-level role. "
                  "3 to 6 years of experience. Own backend services and APIs, unit tests and production.")
        self.assertTrue(evaluate(mid))
        self.assertIn("3 to 6 years of experience", mid.experience)

    def test_fulltime_and_application_unknown_are_excluded(self):
        self.assertFalse(evaluate(job(employment=None, description="3 years of experience")))
        self.assertFalse(evaluate(job(employment="Contract", description="Full-time. 3 years experience")))
        self.assertFalse(evaluate(job(verified=False)))
        self.assertFalse(evaluate(job(description="Full-time. 8 years of software experience")))
        self.assertFalse(evaluate(job(description="Full-time. 0-2 years of experience")))
        self.assertFalse(evaluate(job(employment=None, description=
                                     "Benefits are available for full-time employees. Design APIs.")))

    def test_unknowns_are_preserved(self):
        candidate = job(description="Full-time. Design APIs.", posted=None, updated=None, arrangement=None)
        self.assertTrue(evaluate(candidate))
        self.assertIsNone(candidate.experience)
        self.assertIsNone(candidate.posted)
        self.assertIsNone(candidate.arrangement)


class FakeHttp:
    def __init__(self, company, responses=None, page=None):
        self.company = company
        self.responses = responses or []
        self.page = page
        self.calls = []

    def allowed(self, url):
        Http(self.company).allowed(url)

    def json(self, url, payload=None):
        self.calls.append((url, payload))
        response = self.responses.pop(0)
        if isinstance(response, Exception):
            raise response
        return response

    def get(self, url, payload=None):
        self.calls.append((url, payload))
        if isinstance(self.page, Exception):
            raise self.page
        return url, self.page


class SourceTests(unittest.TestCase):
    def setUp(self):
        self.company = Company("Example", "https://example.com/careers", "greenhouse", "example")

    def test_failures_are_not_empty_success(self):
        result = collect(self.company, http=FakeHttp(self.company, [SourceError("HTTP 403")]))
        self.assertEqual(result.status, "failed")
        self.assertIn("HTTP 403", result.errors[0])

    def test_greenhouse_count_mismatch(self):
        result = collect(self.company, http=FakeHttp(self.company, [{"jobs": [], "meta": {"total": 3}}]))
        self.assertEqual(result.status, "failed")

    def test_greenhouse_empty_complete_and_unknown_metadata(self):
        result = collect(self.company, http=FakeHttp(self.company, [{"jobs": [], "meta": {"total": 0}}]))
        self.assertEqual(result.status, "complete")
        row = {"id": 123, "company_name": "Example", "title": "Software Engineer II",
               "absolute_url": "https://example.com/jobs/123", "location": {"name": "India"},
               "content": "Design APIs", "metadata": []}
        result = collect(self.company, http=FakeHttp(self.company, [{"jobs": [row]}]))
        self.assertEqual(result.eligible, 0)
        self.assertIsNone(result.jobs[0].posted)
        self.assertEqual(result.jobs[0].rejection, "Full-time employment unavailable")

    def test_amazon_nulls_country_filter_and_pagination(self):
        company = Company("Amazon", "https://www.amazon.jobs/", "amazon")
        row = {"id_icims": "123", "title": "Software Development Engineer II",
               "job_path": "/en/jobs/123", "location": "IN, KA, Bengaluru", "country_code": "IND",
               "description": None, "basic_qualifications": "3+ years of non-internship professional "
               "software development experience", "preferred_qualifications": None,
               "job_schedule_type": "Full-Time"}
        http = FakeHttp(company, [{"hits": 2, "jobs": [row]},
                                 {"hits": 2, "jobs": [dict(row, id_icims="124", job_path="/en/jobs/124")]}])
        jobs, _ = amazon(company, http)
        self.assertEqual(len(jobs), 2)
        self.assertIn("country=IND", http.calls[0][0])
        self.assertIn("offset=1", http.calls[1][0])
        self.assertIn("3+ years", jobs[0].description)

    def test_dedup_same_id_and_canonical_url(self):
        row = {"id": 123, "company_name": "Example", "title": "Software Engineer II",
               "absolute_url": "https://example.com/jobs/123", "location": {"name": "India"},
               "content": "Design APIs", "metadata": []}
        result = collect(self.company, http=FakeHttp(self.company, [{"jobs": [
            row, dict(row, absolute_url="https://example.com/jobs/123?utm_source=duplicate")]}]))
        self.assertEqual(result.seen, 1)

    def test_application_requires_job_identity_title_and_apply(self):
        http = FakeHttp(self.company, page="<h1>Software Engineer II</h1><form>Apply now 123</form>")
        self.assertTrue(verify(job(), http))
        for page in ("<h1>All careers</h1>Software Engineer II 123 Apply now",
                     "<h1>Software Engineer II</h1>123",
                     "<h1>Software Engineer II</h1><form>123 Position is closed</form>",
                     "<h1>Software Engineer II</h1><form>124 Apply now</form>",
                     "<h1>Software Engineer II</h1><form>1234 Apply now</form>"):
            with self.subTest(page=page):
                self.assertFalse(verify(job(), FakeHttp(self.company, page=page)))

    def test_failed_application_marks_coverage_incomplete(self):
        row = {"id": 123, "company_name": "Example", "title": "Software Engineer II",
               "absolute_url": "https://example.com/jobs/123", "location": {"name": "India"},
               "content": "Full-time. 3 years of experience.", "metadata": []}
        result = collect(self.company, http=FakeHttp(
            self.company, [{"jobs": [row]}], SourceError("HTTP 503")))
        self.assertEqual(result.status, "incomplete")
        self.assertFalse(result.jobs[0].verified)
        self.assertFalse(any("Live official application page verified" == s for s in result.jobs[0].evidence))

    def test_employer_identity_and_off_domain_rejected(self):
        result = collect(self.company, http=FakeHttp(self.company, [{"jobs": [
            {"company_name": "Other Employer"}]}]))
        self.assertEqual(result.status, "failed")
        for url in ("http://example.com/jobs/123", "https://evil.example.net/jobs/123",
                    "https://127.0.0.1/jobs", "https://example.com:8000/jobs"):
            with self.subTest(url=url):
                with self.assertRaises((SourceError, ValueError)):
                    Http(self.company).allowed(url)

    def test_lever_pagination_and_repetition(self):
        def row(i):
            return {"id": str(i), "text": "Software Engineer II",
                    "hostedUrl": "https://jobs.lever.co/example/" + str(i), "categories": {}}
        http = FakeHttp(self.company, [[row(i) for i in range(100)], [row(100)]])
        jobs, _ = lever(self.company, http, "example")
        self.assertEqual(len(jobs), 101)
        self.assertIn("skip=100", http.calls[1][0])
        http = FakeHttp(self.company, [[row(i) for i in range(100)], [row(1)]])
        with self.assertRaisesRegex(SourceError, "repeated"):
            lever(self.company, http, "example")

    def test_workday_complete_pagination_and_early_end(self):
        company = Company("Example", "https://example.wd5.myworkdayjobs.com/External")
        rows = [{"externalPath": "/job/123", "title": "Software Engineer II"}]
        detail = {"jobPostingInfo": {"jobReqId": "123", "title": "Software Engineer II",
                  "location": "India", "timeType": "Full time", "jobDescription": "3 years experience",
                  "externalUrl": "https://example.wd5.myworkdayjobs.com/External/job/123"}}
        http = FakeHttp(company, [{"total": 1, "jobPostings": rows}, detail])
        jobs, _ = workday(company, http, company.career_url)
        self.assertEqual(len(jobs), 1)
        self.assertEqual(http.calls[0][1]["offset"], 0)
        with self.assertRaisesRegex(SourceError, "ended early"):
            workday(company, FakeHttp(company, [{"total": 2, "jobPostings": []}]), company.career_url)

    def test_dynamic_portal_never_claims_complete(self):
        company = replace(self.company, kind="portal")
        result = collect(company, http=FakeHttp(company, page="<h1>Careers</h1>"))
        self.assertEqual(result.status, "incomplete")
        self.assertIn("cannot prove", result.errors[0])

    def test_smartrecruiters_paginates_and_checks_totals(self):
        def row(identifier):
            return {"id": identifier, "name": "Accountant", "company": {"identifier": "Example"}}
        http = FakeHttp(self.company, [{"totalFound": 2, "content": [row("1")]},
                                       {"totalFound": 2, "content": [row("2")]}])
        jobs, _ = smartrecruiters(self.company, http, "Example")
        self.assertEqual(jobs, [])
        self.assertIn("offset=1", http.calls[1][0])
        http = FakeHttp(self.company, [{"totalFound": 2, "content": [row("1")]},
                                       {"totalFound": 3, "content": [row("2")]}])
        with self.assertRaisesRegex(SourceError, "changed during pagination"):
            smartrecruiters(self.company, http, "Example")

    def test_expired_structured_deadline_is_not_accepting(self):
        value = {"@type": "JobPosting", "title": "Software Engineer II",
                 "identifier": {"value": "123"}, "validThrough": "2000-01-01T00:00:00Z"}
        page = '<h1>Software Engineer II</h1><form>123 Apply now</form>' + \
               '<script type="application/ld+json">' + json.dumps(value) + '</script>'
        self.assertFalse(verify(job(), FakeHttp(self.company, page=page)))

    def test_structured_metadata_has_no_synthetic_id_or_date(self):
        value = {"title": "Software Engineer II", "identifier": {"value": "A123"},
                 "description": "Full-time", "jobLocation": {"address": {
                     "addressCountry": "IN", "addressLocality": "Pune"}}}
        result = structured_job(self.company, value, "https://example.com/job/123")
        self.assertIsNone(result.posted)
        self.assertEqual(result.job_id, "A123")
        del value["identifier"]
        with self.assertRaisesRegex(SourceError, "no explicit ID"):
            structured_job(self.company, value, "https://example.com/job/123")


class StoreTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.store = Store(self.temp.name)

    def tearDown(self):
        self.store.close()
        self.temp.cleanup()

    def save(self, jobs, status="complete"):
        for item in jobs:
            evaluate(item)
        return self.store.save_run(self.store.start_run(), [coverage(jobs, status)])

    def test_persistence_updates_dedup_and_new_id_reopen(self):
        first = self.save([job()])
        row = self.store.db.execute("SELECT first_discovered FROM jobs").fetchone()[0]
        self.store.claim(first)
        self.store.resolve(first, "accepted", "provider-message-id")
        self.assertIsNone(self.save([job(updated="2026-11-30", url="https://example.com/new/123")]))
        self.assertEqual(self.store.db.execute("SELECT first_discovered FROM jobs").fetchone()[0], row)
        self.assertEqual(self.store.db.execute("SELECT COUNT(*) FROM urls").fetchone()[0], 2)
        self.save([])
        self.assertIsNone(self.save([job()]))  # Same ID reopened never renotifies.
        self.assertIsNotNone(self.save([job(job_id="124", url="https://example.com/jobs/124")]))
        self.assertIsNotNone(self.save([job(job_id="125")]))  # New ID even with reused URL.

    def test_unknown_failures_do_not_mark_inactive_or_digest_stale(self):
        self.save([job()])
        self.save([], "failed")
        self.assertEqual(self.store.db.execute("SELECT active FROM jobs").fetchone()[0], 1)
        self.assertIsNone(self.store.pending())
        self.save([])
        self.assertEqual(self.store.db.execute("SELECT active FROM jobs").fetchone()[0], 0)

    def test_pending_refresh_loses_eligibility_and_no_empty_email(self):
        self.save([job()])
        export_pending(self.store)
        self.save([job(title="Senior Software Engineer")])
        self.assertIsNone(export_pending(self.store))
        self.assertFalse((Path(self.temp.name) / "pending-digest.html").exists())
        self.assertIsNone(render([]))

    def test_uncertain_sends_not_retried_and_not_marked_sent(self):
        identifier = self.save([job()])
        self.store.claim(identifier)
        self.store.recover()
        self.assertIsNone(self.save([job()]))
        self.assertEqual(self.store.db.execute("SELECT notification_status FROM jobs").fetchone()[0], "uncertain")
        with self.assertRaises(StateError):
            self.store.claim(identifier)
        self.store.resolve(identifier, "accepted", "confirmed-provider-id")
        self.assertIsNone(self.save([job()]))

    def test_definite_rejection_retries_after_new_verified_run(self):
        identifier = self.save([job()])
        self.store.claim(identifier)
        self.store.resolve(identifier, "not-accepted")
        self.assertIsNone(self.store.pending())
        self.assertIsNotNone(self.save([job()]))
        self.assertEqual(self.store.db.execute("SELECT notification_status FROM jobs").fetchone()[0], "pending")

    def test_accepted_requires_receipt(self):
        identifier = self.save([job()])
        self.store.claim(identifier)
        with self.assertRaises(StateError):
            self.store.resolve(identifier, "accepted")
        self.assertEqual(self.store.db.execute("SELECT notification_status FROM jobs").fetchone()[0], "sending")

    def test_atomic_run_rollback(self):
        identifier = self.store.start_run()
        with self.assertRaises(sqlite3.IntegrityError):
            self.store.save_run(identifier, [coverage([job()]), coverage([job(job_id="456")])])
        self.assertEqual(self.store.db.execute("SELECT COUNT(*) FROM jobs").fetchone()[0], 0)
        self.store.recover()
        self.assertEqual(self.store.db.execute("SELECT status FROM runs").fetchone()[0], "interrupted")

    def test_lock_excludes_concurrent_operation(self):
        with run_lock(self.temp.name):
            with self.assertRaises(StateError):
                with run_lock(self.temp.name):
                    pass

    def test_state_survives_reopen(self):
        identifier = self.save([job()])
        self.store.close()
        self.store = Store(self.temp.name)
        self.assertEqual(self.store.pending()["id"], identifier)


class DigestTests(unittest.TestCase):
    def test_html_escaping_unknowns_subject_and_connector_contract(self):
        candidate = job(title='Software Engineer II <script>alert("x")</script>',
                        description="Backend services <img src=x>", url="https://example.com/jobs/123?a=1&b=2")
        payload = render([candidate], "2026-11-30")
        self.assertEqual(payload["subject"], "New SDE2 Job Openings in India \u2013 2026-11-30 \u2013 1")
        self.assertIn("&lt;script&gt;", payload["body"]["content"])
        self.assertNotIn("<script>", payload["body"]["content"])
        self.assertIn("a=1&amp;b=2", payload["body"]["content"])
        self.assertIn("Posted Date", payload["body"]["content"])
        self.assertIn("Unavailable", payload["body"]["content"])
        connector = connector_payload(payload)
        self.assertNotIn("to", connector)
        self.assertEqual(connector["contentType"], "HTML")

    def test_canonical_preserves_identity_and_removes_tracking(self):
        self.assertEqual(canonical("https://example.com/job?gh_jid=123&utm_source=x#apply"),
                         "https://example.com/job?gh_jid=123")
        with self.assertRaises(ValueError):
            render([job(url="javascript:alert(1)")])

    def test_every_run_dispatches_all_44(self):
        self.assertEqual(len(COMPANIES), 44)
        with tempfile.TemporaryDirectory() as directory:
            with patch("job_tracker.__main__.collect", side_effect=lambda c, *args: Coverage(
                    c.name, "complete", c.career_url)) as collector, patch("sys.stderr"), patch("sys.stdout"):
                self.assertEqual(main(["--state-dir", directory, "run"]), 0)
                self.assertEqual({call.args[0].name for call in collector.call_args_list},
                                 {c.name for c in COMPANIES})


if __name__ == "__main__":
    unittest.main()
