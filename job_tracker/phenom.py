"""Verified eBay Phenom India inventory and native public OPEN posting contract."""
import json
import re
from datetime import datetime
from urllib.parse import urlsplit

from .eligibility import OTHER_LEVEL, potential_role, without_preferred
from .models import Job, canonical, text
from .sources import Page, SourceError, admissible, expired


SEARCH = "https://jobs.ebayinc.com/us/en/search-results"
ROOT = "https://jobs.ebayinc.com/us/en/job/"
WIDGETS = "https://jobs.ebayinc.com/widgets"
REFNUM = "EBAEBAUS"
PAGE_SIZE = 100
MAX_RECORDS = 5000


class _Page(Page):
    def __init__(self, raw):
        self.canonicals = []
        super().__init__(raw)

    def handle_starttag(self, tag, attrs):
        values = dict(attrs)
        if tag == "link" and values.get("rel") == "canonical":
            self.canonicals.append(values.get("href"))
        super().handle_starttag(tag, attrs)


def _scope(company):
    if (company.name != "eBay" or company.kind != "phenom" or company.board != REFNUM
            or company.career_url != SEARCH):
        raise SourceError("Unverified Phenom employer/portal configuration")


def _bootstrap(raw):
    match = re.search(r"\bphApp\.ddo\s*=\s*", raw)
    if not match:
        raise SourceError("Phenom native page payload unavailable")
    try:
        data, _ = json.JSONDecoder().raw_decode(raw[match.end():].lstrip())
    except json.JSONDecodeError as exc:
        raise SourceError("Invalid Phenom native page payload") from exc
    config = data.get("siteConfig") if isinstance(data, dict) else None
    settings = config.get("data") if isinstance(config, dict) else None
    routes = settings.get("urlMap") if isinstance(settings, dict) else None
    if (not isinstance(settings, dict) or not isinstance(routes, dict)
            or settings.get("refNum") != REFNUM or settings.get("locale") != "en_us"
            or settings.get("siteVariant") != "external"
            or routes.get("job") != "job/:jobId/:title"):
        raise SourceError("Phenom employer/external portal identity changed")
    return data


def _record(row):
    if not isinstance(row, dict):
        raise SourceError("Phenom native job record unavailable")
    identifier = row.get("jobId")
    visibility = row.get("jobVisibility")
    if (not isinstance(identifier, str) or not re.fullmatch(r"R\d{7}", identifier)
            or row.get("reqId") != identifier
            or row.get("jobSeqNo") != REFNUM + identifier + "EXTERNALENUS"
            or row.get("siteType") != "external" or row.get("locale") != "en_US"
            or not isinstance(visibility, list) or not all(isinstance(v, str) for v in visibility)
            or "external" not in visibility or row.get("country") != "India"):
        raise SourceError("Phenom native employer/India/external identity mismatch")
    for key in ("title", "location"):
        if not isinstance(row.get(key), str) or not text(row[key]):
            raise SourceError("Phenom required field unavailable: " + key)
    return identifier, text(row["title"])


def _job_url(url, identifier):
    if not isinstance(url, str):
        raise SourceError("Phenom canonical posting URL unavailable")
    try:
        verified = canonical(url)
    except ValueError as exc:
        raise SourceError("Phenom canonical posting URL malformed") from exc
    parts = urlsplit(verified)
    prefix = urlsplit(ROOT + identifier)
    suffix = parts.path[len(prefix.path):]
    if (parts.netloc != prefix.netloc or parts.query
            or not parts.path.startswith(prefix.path)
            or suffix and (not suffix.startswith("/") or not suffix[1:] or "/" in suffix[1:])):
        raise SourceError("Phenom URL is not the exact native requisition")
    return verified


def _date(value):
    if value is None or value == "":
        return None
    if not isinstance(value, str):
        raise SourceError("Phenom timestamp metadata malformed", "source_metadata_unavailable")
    normalized = re.sub(r"([+-]\d{2})(\d{2})$", r"\1:\2", value.replace("Z", "+00:00"))
    try:
        datetime.fromisoformat(normalized)
    except ValueError as exc:
        raise SourceError("Phenom timestamp metadata malformed", "source_metadata_unavailable") from exc
    return normalized


def _detail(job, http, cached_page=None):
    _scope(http.company)
    if (job.company != http.company.name or job.source_kind != "phenom"
            or not isinstance(job.job_id, str) or not re.fullmatch(r"R\d{7}", job.job_id)):
        raise SourceError("Phenom off-employer job")
    requested = _job_url(job.url, job.job_id)
    final, raw = cached_page if cached_page is not None else http.get(requested)
    if _job_url(final, job.job_id) != requested:
        raise SourceError("Phenom job redirected away from its exact requested route")
    payload = _bootstrap(raw).get("jobDetail", {})
    if not isinstance(payload, dict) or payload.get("status") != 200 or payload.get("hits") != 1:
        raise SourceError("Phenom current job detail unavailable")
    data = payload.get("data")
    if not isinstance(data, dict):
        raise SourceError("Phenom current job data unavailable")
    row = data.get("job")
    identifier, title = _record(row)
    if (identifier != job.job_id or title != job.title or row.get("refNum") != REFNUM
            or row.get("parentRefNum") != REFNUM or row.get("postingStatus") != "OPEN"
            or row.get("displayCareerSite") is not True or row.get("externalApply") is not False):
        raise SourceError("Phenom exact public OPEN application state unavailable",
                          "application_verification_error")
    application_url = row.get("applyUrl")
    if not isinstance(application_url, str):
        raise SourceError("Phenom published application URL unavailable", "application_verification_error")
    try:
        application = urlsplit(canonical(application_url))
    except ValueError as exc:
        raise SourceError("Phenom published application URL malformed",
                          "application_verification_error") from exc
    if (application.netloc != "ebay.wd5.myworkdayjobs.com" or application.query
            or not re.fullmatch(r"/apply/job/[^/]+/[^/]+_" + re.escape(identifier) + r"(?:-1)?/apply",
                                application.path)):
        raise SourceError("Phenom published application route is not the exact employer/requisition",
                          "application_verification_error")
    page = _Page(raw)
    structured = [item for item in page.scripts
                  if isinstance(item, dict) and item.get("@type") == "JobPosting"]
    identity = structured[0].get("identifier") if len(structured) == 1 else None
    if (len(page.canonicals) != 1 or len(structured) != 1 or not isinstance(identity, dict)
            or not isinstance(structured[0].get("title"), str)
            or identity.get("value") != identifier or identity.get("name") != "eBay"):
        raise SourceError("Phenom canonical/structured posting identity unavailable")
    if text(structured[0]["title"]) != title:
        raise SourceError("Phenom native/structured title conflict", "application_verification_error")
    canonical_url = _job_url(page.canonicals[0], identifier)
    if structured[0].get("validThrough") and expired(structured[0]["validThrough"]):
        raise SourceError("Phenom application deadline passed", "application_verification_error")
    description = row.get("description")
    if not isinstance(description, str) or not text(description):
        raise SourceError("Phenom primary role description unavailable", "source_metadata_unavailable")
    for key in ("type", "remote"):
        if row.get(key) is not None and not isinstance(row[key], str):
            raise SourceError("Phenom role metadata malformed: " + key, "source_metadata_unavailable")
    job.location, job.country = row["location"], row["country"]
    job.description = text(description)
    job.required_qualifications = without_preferred(job.description)
    job.employment, job.arrangement = row.get("type") or None, row.get("remote") or None
    job.posted, job.updated = _date(row.get("postedDate")), _date(row.get("jobUpdatedDate"))
    job.url = canonical_url
    return canonical_url, raw


def verify(job, http, cached_page=None):
    if job.company != "eBay":
        from .phenom_tenants import verify as verify_tenant
        return verify_tenant(http.company, job, http, cached_page)
    _detail(job, http, cached_page)
    if not admissible(job):
        return False
    evidence = "Fresh exact eBay Phenom detail: OPEN, public external posting and requisition-bound application route"
    if evidence not in job.evidence:
        job.evidence.append(evidence)
    return True


def _notice(http, message, kind="incomplete_enumeration"):
    http.discovery_failure_kind = kind
    if message not in http.discovery_errors:
        http.discovery_errors.append(message)


def inventory(company, http):
    if company.name != "eBay":
        from .phenom_tenants import inventory as inventory_tenant
        return inventory_tenant(company, http)
    _scope(company)
    final, raw = http.get(SEARCH)
    if canonical(final) != SEARCH:
        raise SourceError("Phenom search redirected away from the verified portal")
    _bootstrap(raw)
    jobs, seen, offset, total = [], {}, 0, None
    http.partial_jobs, http.discovery_errors, http.application_cache = jobs, [], {}
    http.progress_source, http.seen_count = SEARCH, 0
    while total is None or offset < total:
        payload = {"ddoKey": "refineSearch", "country": "us", "lang": "en_us",
                   "deviceType": "desktop", "from": offset, "size": PAGE_SIZE,
                   "selected_fields": {"country": ["India"]}, "refNum": REFNUM, "jobs": True}
        result = http.json(WIDGETS, payload).get("refineSearch", {})
        data, count = result.get("data", {}), result.get("totalHits")
        rows = data.get("jobs")
        if (result.get("status") != 200 or type(count) is not int or not 0 <= count <= MAX_RECORDS
                or not isinstance(rows, list) or type(result.get("hits")) is not int
                or result["hits"] != len(rows) or len(rows) > PAGE_SIZE
                or data.get("ui_selections") != {"country": ["India"]}):
            raise SourceError("Phenom India query/jobs/total contract unavailable")
        changed = total is not None and count != total
        if changed:
            _notice(http, "Phenom live India inventory total changed during pagination")
        total, repeated = count, False
        for row in rows:
            identifier, title = _record(row)
            if identifier in seen:
                if seen[identifier] != title:
                    raise SourceError("Conflicting Phenom native posting identity")
                repeated = True
                continue
            seen[identifier] = title
            http.seen_count = len(seen)
            if potential_role(title) and not OTHER_LEVEL.search(title):
                jobs.append(Job(company.name, identifier, title, ROOT + identifier, row["location"], "",
                                source_kind="phenom",
                                rejection="Official Phenom detail/application verification unavailable"))
        if changed:
            break
        if len(rows) != min(PAGE_SIZE, max(0, total - offset)) or repeated:
            _notice(http, "Phenom repeated or truncated India inventory page")
            break
        offset += len(rows)
    http.enumerated = len(seen)
    if len(seen) != total:
        _notice(http, "Phenom unique India count does not equal the last reported total")
    for job in jobs:
        try:
            http.application_cache[job.job_id] = _detail(job, http)
            if admissible(job):
                job.rejection = None
            elif job.rejection == "Full-time employment unavailable":
                _notice(http, job.rejection + ": " + job.url, "source_metadata_unavailable")
        except SourceError as exc:
            job.rejection = "Official Phenom detail/application verification unavailable"
            _notice(http, str(exc) + ": " + job.url, exc.kind)
            if exc.kind in ("source_rate_limited", "portal_unavailable"):
                break
    return jobs, SEARCH
