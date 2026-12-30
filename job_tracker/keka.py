"""Keka's employer-hosted public active-job feed."""
import re
from urllib.parse import quote, urlsplit

from .eligibility import SENIOR, without_preferred
from .models import Job, canonical, text
from .sources import Page, SourceError, admissible, still_open


MAX_RECORDS = 5000


def _tenant(company):
    parts = urlsplit(company.career_url)
    if (parts.scheme != "https" or not parts.hostname or not parts.hostname.endswith(".keka.com")
            or parts.hostname.count(".") != 2 or not company.board
            or not re.fullmatch(r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}",
                                company.board, re.I)):
        raise SourceError("Unverified Keka tenant or public portal identifier")
    return parts.hostname, parts.hostname + "/careers"


def _experience(value):
    if not isinstance(value, str) or not text(value):
        return None
    result = text(value)
    if re.fullmatch(r"\d+(?:\s*[-–]\s*\d+)?\+?", result):
        result += " years"
    return result


def inventory(company, http):
    host, _ = _tenant(company)
    final, raw = http.get(company.career_url)
    if urlsplit(canonical(final)).hostname != host:
        raise SourceError("Keka careers page redirected away from its configured tenant")
    identifiers = re.findall(r"/ats/documents/([0-9a-f-]{36})/careerportal/", raw, re.I)
    if len(set(identifiers)) != 1 or identifiers[0].lower() != company.board.lower():
        raise SourceError("Keka page does not publish the configured portal identifier")

    info_url = "https://{}/careers/api/organization/default/careerportalinfo".format(host)
    info = http.json(info_url)
    expected_names = {name.casefold() for name in (company.name,) + company.employer_names}
    if (not isinstance(info, dict) or str(info.get("name", "")).casefold() not in expected_names
            or info.get("careersPortalDomain", "").lower() != host):
        raise SourceError("Keka career portal employer identity mismatch")

    source = "https://{}/careers/api/embedjobs/default/active/{}".format(
        host, quote(company.board, safe="-"))
    rows = http.json(source)
    if not isinstance(rows, list) or len(rows) > MAX_RECORDS:
        raise SourceError("Keka active jobs response schema changed")
    jobs, seen = [], set()
    http.partial_jobs, http.progress_source, http.seen_count = jobs, source, 0
    http.enumerated = len(rows)
    for row in rows:
        if not isinstance(row, dict) or type(row.get("id")) not in (int, str):
            raise SourceError("Keka job record identity unavailable")
        identifier = str(row["id"])
        if not identifier.isdigit() or identifier in seen:
            raise SourceError("Keka missing or repeated job ID")
        seen.add(identifier)
        http.seen_count = len(seen)
        title = text(row.get("title", ""))
        if not title or not isinstance(row.get("description"), str):
            raise SourceError("Keka job title or description unavailable")
        locations = row.get("jobLocations")
        if not isinstance(locations, list):
            raise SourceError("Keka job location schema changed")
        rendered, countries = [], set()
        for location in locations:
            if not isinstance(location, dict):
                raise SourceError("Keka job location record malformed")
            country = location.get("countryCode") or location.get("countryName")
            if country:
                countries.add(str(country))
            label = ", ".join(str(location[key]) for key in ("city", "state", "countryName")
                              if location.get(key))
            if label:
                rendered.append(label)
        experience = _experience(row.get("experience"))
        job_type = row.get("jobType")
        if type(job_type) is not int:
            raise SourceError("Keka job type unavailable")
        job = Job(company.name, identifier, title,
                  "https://{}/careers/jobdetails/{}".format(host, identifier),
                  "; ".join(dict.fromkeys(rendered)), text(row["description"]),
                  employment="Full Time" if job_type == 2 else "Part Time",
                  posted=row.get("publishedOn"),
                  country=next(iter(countries)) if len(countries) == 1 else None,
                  source_kind="keka")
        if experience:
            job.experience = experience
            job.required_qualifications = without_preferred(
                "Required experience: {}. {}".format(experience, job.description))
        if SENIOR.search(job.title):
            job.rejection = "Explicit senior title excluded"
        jobs.append(job)
    return jobs, source


def verify(job, http, cached_page=None):
    host, _ = _tenant(http.company)
    expected = "https://{}/careers/jobdetails/{}".format(host, quote(job.job_id, safe=""))
    if job.company != http.company.name or job.source_kind != "keka" or canonical(job.url) != expected:
        raise SourceError("Keka off-employer job detail")
    final, raw = cached_page or http.get(expected)
    http.allowed(final)
    page = Page(raw)
    rendered = text(raw)
    if (canonical(final) != expected or job.title not in page.headings
            or not re.search(r"\b" + re.escape(job.job_id) + r"\b", raw)
            or not re.search(r"\bapply\b", rendered, re.I) or not still_open(raw)):
        return False
    if not admissible(job):
        return False
    evidence = "Fresh Keka active-job feed and exact public detail page with Apply action"
    if evidence not in job.evidence:
        job.evidence.append(evidence)
    return True
