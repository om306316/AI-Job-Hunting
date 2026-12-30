import unittest
from unittest.mock import Mock

from job_tracker.models import Company
from job_tracker.sources import Http, SourceError, collect


WORKABLE = Company("Hugging Face", "https://huggingface.co/JOIN-US", "workable", "huggingface")
KEKA = Company("Nference", "https://nference.keka.com/careers", "keka",
               "ebcb8808-c268-4a6d-a493-192d50dde0b7")


def workable_row(code="AB123456", title="Software Engineer II", **changes):
    row = {
        "shortcode": code,
        "title": title,
        "url": "https://apply.workable.com/j/" + code,
        "application_url": "https://apply.workable.com/j/" + code + "/apply",
        "employment_type": "Full-time",
        "telecommuting": False,
        "country": "India",
        "city": "Bengaluru",
        "state": "Karnataka",
        "locations": [{"country": "India", "countryCode": "IN", "city": "Bengaluru",
                       "region": "Karnataka"}],
        "description": "Build software services. Required experience: 3-4 years.",
        "published_on": "2026-11-20",
        "created_at": "2026-11-20",
    }
    row.update(changes)
    return row


def workable_page(code="AB123456", title="Software Engineer II", company="Hugging Face"):
    posting = "https://apply.workable.com/{}/j/{}".format(WORKABLE.board, code)
    return ('<html><head><title>{} - {}</title><link rel="canonical" href="{}"></head>'
            '<body>Apply now</body></html>'.format(title, company, posting))


def keka_row(identifier=85970, title="Software Engineer II", **changes):
    row = {
        "id": identifier,
        "title": title,
        "description": "<p>Build backend services for customers.</p>",
        "jobLocations": [{"city": "Bengaluru", "state": "KA", "countryCode": "IN",
                          "countryName": "India"}],
        "jobType": 2,
        "experience": "3-4",
        "publishedOn": "2026-11-20T08:43:38.863Z",
    }
    row.update(changes)
    return row


def keka_detail(identifier=85970, title="Software Engineer II", apply=True):
    return "<h1>{}</h1><p>Job ID: {}</p>{}".format(
        title, identifier, "<button>Apply</button>" if apply else "<p>Closed</p>")


def fake_http(company, json_responses, pages):
    http = Mock(spec=Http)
    http.company = company
    http.allowed.side_effect = Http(company).allowed
    http.json.side_effect = json_responses
    http.get.side_effect = lambda url: pages[url] if url in pages else (
        _raise(SourceError("Unexpected URL: " + url)))
    return http


def _raise(error):
    raise error


class WorkableTests(unittest.TestCase):
    def test_account_identity_country_exclusions_and_exact_apply_page(self):
        code = "AB123456"
        posting = "https://apply.workable.com/huggingface/j/" + code
        apply = posting + "/apply"
        data = {"name": "Hugging Face", "jobs": [
            workable_row(code),
            workable_row("CD987654", "Data Engineer"),
            workable_row("EF246810", "Software Engineer II", country="France",
                         city="Paris", state="", locations=[{"country": "France",
                                                              "countryCode": "FR",
                                                              "city": "Paris"}]),
            workable_row("GH135790", "Senior Software Engineer"),
        ]}
        http = fake_http(WORKABLE, [data], {apply: (posting, workable_page(code))})
        result = collect(WORKABLE, http=http)
        self.assertEqual((result.status, result.seen, result.eligible), ("complete", 4, 1))
        self.assertEqual(result.jobs[-1].rejection, "Explicit senior title excluded")
        job = result.jobs[0]
        self.assertTrue(job.verified)
        self.assertEqual(job.url, apply)
        self.assertEqual(job.country, "IN")
        self.assertEqual(job.posted, "2026-11-20")

    def test_workable_rejects_mismatched_account_and_malformed_application_route(self):
        data = {"name": "Other", "jobs": [workable_row()]}
        result = collect(WORKABLE, http=fake_http(WORKABLE, [data], {}))
        self.assertEqual(result.status, "failed")
        self.assertIn("account identity mismatch", result.errors[0])

        data = {"name": "Hugging Face", "jobs": [
            workable_row(application_url="https://attacker.example/apply")]}
        result = collect(WORKABLE, http=fake_http(WORKABLE, [data], {}))
        self.assertEqual(result.status, "failed")
        self.assertIn("exact employer requisition", result.errors[0])

    def test_workable_page_title_and_canonical_must_match_source_identity(self):
        code = "AB123456"
        posting = "https://apply.workable.com/huggingface/j/" + code
        apply = posting + "/apply"
        result = collect(WORKABLE, http=fake_http(
            WORKABLE, [{"name": "Hugging Face", "jobs": [workable_row(code)]}],
            {apply: (posting, workable_page(code, "Different title"))}))
        self.assertEqual(result.eligible, 0)
        self.assertFalse(result.jobs[0].verified)


class KekaTests(unittest.TestCase):
    def setUp(self):
        self.page_url = KEKA.career_url
        self.info_url = "https://nference.keka.com/careers/api/organization/default/careerportalinfo"
        self.feed_url = ("https://nference.keka.com/careers/api/embedjobs/default/active/"
                         + KEKA.board)
        self.detail_url = "https://nference.keka.com/careers/jobdetails/85970"
        self.portal_page = ("<script>fetch('/ats/documents/{}/careerportal/abc.html')</script>"
                            .format(KEKA.board))
        self.info = {"name": "Nference", "careersPortalDomain": "nference.keka.com"}

    def test_active_full_time_india_job_and_data_engineer_exclusion(self):
        http = fake_http(KEKA, [self.info, [keka_row(), keka_row(
            85971, "Data Engineer")]], {
                self.page_url: (self.page_url, self.portal_page),
                self.detail_url: (self.detail_url, keka_detail()),
            })
        result = collect(KEKA, http=http)
        self.assertEqual((result.status, result.seen, result.eligible), ("complete", 2, 1))
        job = result.jobs[0]
        self.assertTrue(job.verified)
        self.assertEqual(job.employment, "Full Time")
        self.assertEqual(job.country, "IN")
        self.assertEqual(job.minimum_experience, 3)

    def test_keka_part_time_and_closed_or_mismatched_detail_are_not_eligible(self):
        http = fake_http(KEKA, [self.info, [keka_row(jobType=1)]], {
            self.page_url: (self.page_url, self.portal_page),
            self.detail_url: (self.detail_url, keka_detail()),
        })
        result = collect(KEKA, http=http)
        self.assertEqual(result.eligible, 0)
        self.assertFalse(result.jobs[0].verified)

        for raw in (keka_detail(apply=False), keka_detail(title="Different title")):
            with self.subTest(raw=raw):
                result = collect(KEKA, http=fake_http(KEKA, [self.info, [keka_row()]], {
                    self.page_url: (self.page_url, self.portal_page),
                    self.detail_url: (self.detail_url, raw),
                }))
                self.assertEqual(result.eligible, 0)

    def test_senior_software_engineer_is_not_admitted_from_keka(self):
        http = fake_http(KEKA, [self.info, [keka_row(title="Senior Software Engineer")]], {
            self.page_url: (self.page_url, self.portal_page),
            self.detail_url: (self.detail_url, keka_detail(title="Senior Software Engineer")),
        })
        result = collect(KEKA, http=http)
        self.assertEqual(result.eligible, 0)
        self.assertEqual(result.jobs[0].rejection, "Explicit senior title excluded")

    def test_keka_requires_page_guid_and_employer_metadata(self):
        http = fake_http(KEKA, [], {self.page_url: (self.page_url, "<html>no portal id</html>")})
        result = collect(KEKA, http=http)
        self.assertEqual(result.status, "failed")
        self.assertIn("configured portal identifier", result.errors[0])

        http = fake_http(KEKA, [{"name": "Other", "careersPortalDomain": "nference.keka.com"}], {
            self.page_url: (self.page_url, self.portal_page),
        })
        result = collect(KEKA, http=http)
        self.assertEqual(result.status, "failed")
        self.assertIn("employer identity", result.errors[0])


if __name__ == "__main__":
    unittest.main()
