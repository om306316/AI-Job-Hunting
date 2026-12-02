"""Employer-linked Freshteam public widget feed with per-posting native page verification."""
import json
import re
from urllib.parse import quote, urlsplit

from .eligibility import OTHER_LEVEL, potential_role, without_preferred
from .models import Job, canonical, text
from .sources import Page, SourceError, admissible, expired, job_postings, still_open


MAX_RECORDS = 2000


def _host(company):
    parts = urlsplit(company.career_url)
    if not parts.hostname or not parts.hostname.endswith(".freshteam.com") or parts.hostname.count(".") != 2:
        raise SourceError("Unverified Freshteam tenant configuration")
    return parts.hostname


def _identity(company, identifier, url):
    parts = urlsplit(canonical(url))
    if (parts.hostname != _host(company) or not re.fullmatch(r"[A-Za-z0-9_-]{6,20}", identifier)
            or not re.fullmatch(r"/jobs/" + re.escape(identifier) + r"(?:/[^/]+)?", parts.path)):
        raise SourceError("Freshteam posting is not an exact tenant requisition")
    return canonical("https://{}/jobs/{}".format(parts.hostname, quote(identifier, safe="")) +
                     (parts.path[len("/jobs/" + identifier):]))


def inventory(company, http):
    host = _host(company)
    source = "https://{}/hire/widgets/jobs.json".format(host)
    data = http.json(source)
    rows, branches = data.get("jobs"), data.get("branches")
    if not isinstance(rows, list) or not isinstance(branches, list) or len(rows) > MAX_RECORDS:
        raise SourceError("Freshteam widget feed schema changed")
    places = {str(b["id"]): b for b in branches if isinstance(b, dict) and "id" in b}
    jobs, seen = [], set()
    http.partial_jobs, http.progress_source, http.seen_count = jobs, source, 0
    http.discovery_errors, http.application_cache = [], {}
    http.enumerated = len(rows)
    for row in rows:
        identifier = row.get("unique_id")
        if not isinstance(identifier, str) or identifier in seen:
            raise SourceError("Freshteam missing or repeated posting ID")
        seen.add(identifier)
        http.seen_count = len(seen)
        url = _identity(company, identifier, row["url"])
        branch = places.get(str(row.get("branch_id")))
        if branch is None:
            http.discovery_failure_kind = "source_metadata_unavailable"
            http.discovery_errors.append("Freshteam branch unavailable: " + url)
            continue
        job = Job(company.name, identifier, text(row["title"]), url, branch.get("location") or "",
                  text(row.get("description", "")), posted=row.get("created_at"),
                  country=branch.get("country_code"),
                  arrangement="Remote" if row.get("remote") is True else None,
                  source_kind="freshteam")
        if row.get("deleted") is not False or row.get("status") != 2:
            job.rejection = "Not an explicitly active public posting"
        elif row.get("closing_date") and expired(row["closing_date"]):
            job.rejection = "Application deadline passed"
        jobs.append(job)
        if not job.rejection and potential_role(job.title) and not OTHER_LEVEL.search(job.title):
            # Employment type is published only on the native posting page.
            http.application_cache[identifier] = page = http.get(url)
            _employment(job, page[1])
    return jobs, source


def _employment(job, raw):
    postings = [p for script in Page(raw).scripts for p in job_postings(script)]
    employment = postings[0].get("employmentType") if len(postings) == 1 else None
    if isinstance(employment, str) and employment:
        job.employment = employment.replace("_", " ").title()


def verify(job, http, cached_page=None):
    final, raw = cached_page or http.get(job.url)
    http.allowed(final)
    if _identity(http.company, job.job_id, final) != job.url or not still_open(raw):
        return False
    page = Page(raw)
    postings = [p for script in page.scripts for p in job_postings(script)]
    if len(postings) != 1 or text(postings[0].get("title", "")) != job.title:
        return False
    posting = postings[0]
    _employment(job, raw)
    if posting.get("validThrough") and expired(posting["validThrough"]):
        return False
    if not re.search(r"\bapply\b", text(raw), re.I):
        return False
    if not admissible(job):
        return False
    evidence = "Fresh exact Freshteam posting page: public job with matching ID and title"
    if evidence not in job.evidence:
        job.evidence.append(evidence)
    return True
