"""Workable's public employer job-board widget."""
import json
import re
from html.parser import HTMLParser
from urllib.parse import quote, urlsplit

from .eligibility import SENIOR, without_preferred
from .models import Job, canonical, text
from .sources import SourceError, admissible, still_open


MAX_RECORDS = 5000


class _Metadata(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.title, self.canonical = [], []
        self.in_title = False

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "title":
            self.in_title = True
        if tag == "link" and "canonical" in (attrs.get("rel") or "").lower().split():
            if attrs.get("href"):
                self.canonical.append(attrs["href"])

    def handle_endtag(self, tag):
        if tag == "title":
            self.in_title = False

    def handle_data(self, data):
        if self.in_title:
            self.title.append(data)


def _account(company, value):
    expected = {name.casefold() for name in (company.name,) + company.employer_names}
    if not isinstance(value, str) or value.casefold() not in expected:
        raise SourceError("Workable account identity mismatch")


def _urls(company, row):
    code = row.get("shortcode")
    if not isinstance(code, str) or not re.fullmatch(r"[A-Za-z0-9]{6,20}", code):
        raise SourceError("Workable requisition shortcode unavailable")
    parts = urlsplit(canonical(row.get("url", "")))
    apply = urlsplit(canonical(row.get("application_url", "")))
    slug = quote(company.board, safe="-")
    source_path = "/j/" + code
    expected_path = "/" + slug + source_path
    if (parts.hostname != "apply.workable.com" or parts.path not in (source_path, expected_path)
            or parts.query or apply.hostname != parts.hostname
            or apply.path not in (source_path + "/apply", expected_path + "/apply") or apply.query):
        raise SourceError("Workable posting/application route is not the exact employer requisition")
    return ("https://apply.workable.com" + expected_path,
            "https://apply.workable.com" + expected_path + "/apply")


def inventory(company, http):
    if not company.board or not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", company.board):
        raise SourceError("Unverified Workable account slug")
    source = "https://apply.workable.com/api/v1/widget/accounts/{}?details=true".format(
        quote(company.board, safe="-"))
    data = http.json(source)
    _account(company, data.get("name"))
    rows = data.get("jobs")
    if not isinstance(rows, list) or len(rows) > MAX_RECORDS:
        raise SourceError("Workable published job array unavailable or exceeds safety limit")
    jobs, seen = [], set()
    http.partial_jobs, http.progress_source, http.seen_count = jobs, source, 0
    http.enumerated = len(rows)
    for row in rows:
        if not isinstance(row, dict):
            raise SourceError("Workable job record schema changed")
        posting_url, application_url = _urls(company, row)
        identifier = row["shortcode"]
        if identifier in seen:
            raise SourceError("Workable repeated requisition shortcode")
        seen.add(identifier)
        http.seen_count = len(seen)
        locations = row.get("locations") or []
        if not isinstance(locations, list):
            raise SourceError("Workable location schema changed")
        country_values = {str(item.get("countryCode") or item.get("country"))
                          for item in locations if isinstance(item, dict)
                          and (item.get("countryCode") or item.get("country"))}
        country = next(iter(country_values)) if len(country_values) == 1 else (
            row.get("country") if not country_values else None)
        rendered = []
        for item in locations:
            if not isinstance(item, dict):
                raise SourceError("Workable location record schema changed")
            value = ", ".join(str(item[key]) for key in ("city", "region", "country")
                              if item.get(key))
            if value:
                rendered.append(value)
        if not rendered:
            rendered = [str(row.get(key)) for key in ("city", "state", "country") if row.get(key)]
        if row.get("telecommuting") is True:
            rendered.append("Remote")
        description = row.get("description")
        if not isinstance(description, str):
            raise SourceError("Workable job description metadata unavailable")
        job = Job(company.name, identifier, text(row.get("title", "")), application_url,
                  "; ".join(dict.fromkeys(rendered)), text(description),
                  employment=row.get("employment_type"), posted=row.get("published_on"),
                  updated=row.get("created_at"),
                  arrangement="Remote" if row.get("telecommuting") is True else None,
                  country=country, source_kind="workable", verification_url=posting_url)
        if row.get("experience"):
            job.required_qualifications = without_preferred(
                "Required experience: {}".format(row["experience"]))
        if SENIOR.search(job.title):
            job.rejection = "Explicit senior title excluded"
        jobs.append(job)
    return jobs, source


def verify(job, http, cached_page=None):
    expected_posting, expected_apply = _urls(
        http.company, {"shortcode": job.job_id, "url": job.verification_url, "application_url": job.url})
    final, raw = cached_page or http.get(expected_apply)
    http.allowed(final)
    if canonical(final) != expected_posting or not still_open(raw):
        return False
    page = _Metadata()
    page.feed(raw)
    title = text("".join(page.title))
    expected_names = (http.company.name,) + http.company.employer_names
    if (len(page.canonical) != 1 or canonical(page.canonical[0]) != expected_posting
            or not any(title == "{} - {}".format(job.title, name) for name in expected_names)
            or not re.search(r"\b" + re.escape(job.job_id) + r"\b", expected_posting)):
        return False
    if not admissible(job):
        return False
    evidence = "Fresh Workable public account feed and exact open requisition page"
    if evidence not in job.evidence:
        job.evidence.append(evidence)
    return True
