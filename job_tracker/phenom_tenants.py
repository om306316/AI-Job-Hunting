"""Verified employer-specific Phenom tenants with Workday application checks."""
import json
import re
from datetime import datetime
from urllib.parse import parse_qsl, quote, urlsplit

from .eligibility import OTHER_LEVEL, SENIOR, potential_role, without_preferred
from .models import Job, canonical, text
from .sources import Page, SourceError, admissible, expired


TENANTS = {
    "HPE": ("HPE1US", "https://careers.hpe.com/us/en",
            ("hpe.wd5.myworkdayjobs.com",)),
    "Procter & Gamble": ("PGBPGNGLOBAL", "https://www.pgcareers.com/in/en",
                         ("pg.wd5.myworkdayjobs.com",)),
    "ABB": ("ABB1GLOBAL", "https://careers.abb/global/en",
            ("abb.wd3.myworkdayjobs.com",)),
    "Philips": ("PHILUS", "https://www.careers.philips.com/in/en",
                ("philips.wd3.myworkdayjobs.com",)),
    "Thermo Fisher Scientific": ("TFSCGLOBAL", "https://jobs.thermofisher.com/global/en",
                                ("thermofisher.wd5.myworkdayjobs.com",)),
    "Cencora": ("CHKCENUS", "https://careers.cencora.com/us/en",
                ("myhrabc.wd5.myworkdayjobs.com",)),
}
PAGE_SIZE = 100
MAX_RECORDS = 5000


class _Page(Page):
    def __init__(self, raw):
        self.canonicals = []
        super().__init__(raw)

    def handle_starttag(self, tag, attrs):
        values = dict(attrs)
        if tag == "link" and "canonical" in (values.get("rel") or "").lower().split():
            if values.get("href"):
                self.canonicals.append(values["href"])
        super().handle_starttag(tag, attrs)


def _config(company):
    configured = TENANTS.get(company.name)
    if (company.kind != "phenom" or not configured or company.board != configured[0]
            or company.career_url != configured[1]
            or not set(configured[2]).issubset(company.trusted_hosts)):
        raise SourceError("Unverified Phenom/Workday employer configuration")
    return configured


def _bootstrap(raw, refnum):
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
    locale = settings.get("locale") if isinstance(settings, dict) else None
    if (not isinstance(settings, dict) or not isinstance(routes, dict)
            or settings.get("refNum") != refnum or settings.get("siteVariant") != "external"
            or not isinstance(locale, str) or not re.fullmatch(r"en_[a-z]{2,6}", locale, re.I)
            or routes.get("job") != "job/:jobId/:title"
            or routes.get("search-results") != "search-results"):
        raise SourceError("Phenom employer/external portal identity changed")
    return data, settings


def _context(company, http):
    cached = getattr(http, "phenom_tenant_context", None)
    if cached and cached.get("company") == company.name:
        return cached
    refnum, _, _ = _config(company)
    final, raw = http.get(company.career_url)
    page_url = canonical(final)
    if urlsplit(page_url).hostname != urlsplit(company.career_url).hostname:
        raise SourceError("Phenom employer portal redirected off its configured host")
    _, settings = _bootstrap(raw, refnum)
    parts = urlsplit(page_url)
    if parts.path.rstrip("/").endswith("/search-results"):
        base_path = parts.path.rstrip("/")[:-len("/search-results")]
    else:
        base_path = parts.path.rstrip("/")
    if not base_path:
        raise SourceError("Phenom locale path unavailable")
    origin = "{}://{}".format(parts.scheme, parts.netloc)
    search = origin + base_path + "/search-results"
    search_final, search_raw = http.get(search)
    if canonical(search_final) != canonical(search):
        raise SourceError("Phenom search redirected away from its verified route")
    _, search_settings = _bootstrap(search_raw, refnum)
    if search_settings.get("locale") != settings.get("locale"):
        raise SourceError("Phenom locale changed between portal and search page")
    context = {
        "company": company.name,
        "refnum": refnum,
        "locale": settings["locale"],
        "country": settings["locale"].split("_", 1)[1].lower(),
        "search": search,
        "root": origin + base_path + "/job/",
        "widgets": origin + "/widgets",
        "host": parts.hostname,
    }
    http.phenom_tenant_context = context
    http.phenom_workday_cache = {}
    return context


def _record(row, context):
    if not isinstance(row, dict):
        raise SourceError("Phenom native job record unavailable")
    identifier = row.get("jobId")
    site_type = row.get("siteType")
    locale = row.get("locale")
    visibility = row.get("jobVisibility")
    if (not isinstance(identifier, str) or not re.fullmatch(r"[A-Za-z0-9-]{4,32}", identifier)
            or row.get("reqId") != identifier
            or site_type not in ("external", "professional", "student")
            or not isinstance(locale, str)
            or locale.upper() not in (context["locale"].upper(), "EN_GLOBAL")
            or row.get("jobSeqNo") != (context["refnum"] + identifier.replace("-", "")
                                      + ("EXTERNAL" if site_type == "external" else "")
                                      + locale.upper().replace("_", ""))
            or not isinstance(visibility, list) or "external" not in visibility
            or not isinstance(row.get("country"), str) or not text(row["country"])):
        raise SourceError("Phenom native employer/India/external identity mismatch")
    title = row.get("title")
    if row["country"].casefold() == "india":
        for key in ("title", "location"):
            if not isinstance(row.get(key), str) or not text(row[key]):
                raise SourceError("Phenom required field unavailable: " + key)
    return identifier, text(title) if isinstance(title, str) else None


def _application_api(company, job, url, context):
    trusted = set(_config(company)[2])
    try:
        canonical_url = canonical(url)
    except (TypeError, ValueError) as exc:
        raise SourceError("Phenom published Workday application URL malformed",
                          "application_verification_error") from exc
    parts = urlsplit(canonical_url)
    segments = parts.path.strip("/").split("/")
    if (parts.hostname not in trusted or len(segments) < 5
            or not re.fullmatch(r"[A-Za-z0-9_-]+", segments[0])
            or segments[1] != "job" or segments[-1] != "apply"
            or not re.search(r"(?:^|[_-])" + re.escape(job.job_id)
                             + r"(?:-\d+)?$", segments[-2])
            or any(key != "source" for key, _ in parse_qsl(parts.query))):
        raise SourceError("Phenom application URL is not the exact trusted Workday requisition",
                          "application_verification_error")
    tenant = parts.hostname.split(".", 1)[0]
    api_path = "/wday/cxs/{}/{}/{}".format(
        quote(tenant, safe="-"), quote(segments[0], safe="-"),
        "/".join(quote(segment, safe="-_.()") for segment in segments[1:-1]))
    return canonical(parts.scheme + "://" + parts.netloc + api_path)


def _detail(company, job, http, context, cached_page=None):
    if (job.company != company.name or job.source_kind != "phenom"
            or not isinstance(job.job_id, str)):
        raise SourceError("Phenom off-employer job")
    requested = canonical(job.url)
    parts = urlsplit(requested)
    root = context["root"] + quote(job.job_id, safe="")
    if (parts.hostname != context["host"] or parts.query
            or parts.path != urlsplit(root).path
            and not parts.path.startswith(urlsplit(root).path + "/")):
        raise SourceError("Phenom URL is not the exact native requisition")
    final, raw = cached_page if cached_page is not None else http.get(requested)
    final_url = canonical(final)
    final_parts = urlsplit(final_url)
    if (final_parts.hostname != context["host"] or final_parts.query
            or final_parts.path != urlsplit(root).path
            and not final_parts.path.startswith(urlsplit(root).path + "/")):
        raise SourceError("Phenom job redirected away from its exact requisition")
    payload = _bootstrap(raw, context["refnum"])[0].get("jobDetail", {})
    if (not isinstance(payload, dict) or payload.get("status") != 200
            or payload.get("hits") != 1 or not isinstance(payload.get("data"), dict)):
        raise SourceError("Phenom current job detail unavailable",
                          "application_verification_error")
    row = payload["data"].get("job")
    identifier, title = _record(row, context)
    if (identifier != job.job_id or title != job.title
            or row.get("refNum") not in (None, context["refnum"])
            or row.get("parentRefNum") not in (None, context["refnum"])
            or row.get("displayCareerSite") is not True
            or row.get("externalApply") not in (True, False)
            or row.get("postingStatus") not in (None, "OPEN")):
        raise SourceError("Phenom exact public OPEN application state unavailable",
                          "application_verification_error")
    apply_url = row.get("applyUrl")
    api_url = _application_api(company, job, apply_url, context)
    cache = getattr(http, "phenom_workday_cache", {})
    application = cache.get(job.job_id)
    if application is None:
        application = http.json(api_url).get("jobPostingInfo")
        cache[job.job_id] = application
        http.phenom_workday_cache = cache
    if (not isinstance(application, dict)
            or str(application.get("jobReqId")) != job.job_id
            or application.get("title") != job.title
            or application.get("canApply") is not True
            or application.get("posted") is not True):
        raise SourceError("Workday exact requisition is not currently accepting applications",
                          "application_verification_error")
    country = application.get("country")
    country = country.get("descriptor") if isinstance(country, dict) else country
    if country and str(country).casefold() not in ("india", "in"):
        raise SourceError("Workday application country conflicts with Phenom India posting",
                          "application_verification_error")
    canonical_links = _Page(raw).canonicals
    if len(canonical_links) != 1:
        raise SourceError("Phenom exact canonical posting URL unavailable",
                          "application_verification_error")
    canonical_job = canonical(canonical_links[0])
    canonical_parts = urlsplit(canonical_job)
    if (canonical_parts.hostname != context["host"] or canonical_parts.query
            or not canonical_parts.path.startswith(urlsplit(root).path + "/")):
        raise SourceError("Phenom canonical link is not the exact requisition",
                          "application_verification_error")
    if row.get("validThrough") and expired(row["validThrough"]):
        raise SourceError("Phenom application deadline passed", "application_verification_error")
    description = row.get("description")
    if not isinstance(description, str) or not text(description):
        raise SourceError("Phenom primary role description unavailable",
                          "source_metadata_unavailable")
    for key in ("type", "remote"):
        if row.get(key) is not None and not isinstance(row[key], str):
            raise SourceError("Phenom role metadata malformed: " + key,
                              "source_metadata_unavailable")
    job.location, job.country = row["location"], row["country"]
    job.description = text(description)
    job.required_qualifications = without_preferred(job.description)
    job.employment = application.get("timeType") or row.get("type")
    job.arrangement = row.get("remote") or None
    job.posted = _date(row.get("postedDate"))
    job.updated = _date(row.get("jobUpdatedDate"))
    job.url = canonical_job
    job.verification_url = api_url
    return canonical_job, raw


def _date(value):
    if value is None or value == "":
        return None
    if not isinstance(value, str):
        raise SourceError("Phenom timestamp metadata malformed", "source_metadata_unavailable")
    normalized = re.sub(r"([+-]\d{2})(\d{2})$", r"\1:\2", value.replace("Z", "+00:00"))
    try:
        datetime.fromisoformat(normalized)
    except ValueError as exc:
        raise SourceError("Phenom timestamp metadata malformed",
                          "source_metadata_unavailable") from exc
    return normalized


def verify(company, job, http, cached_page=None):
    context = _context(company, http)
    _detail(company, job, http, context, cached_page)
    if not admissible(job):
        return False
    evidence = ("Fresh {} Phenom detail and Workday canApply/posted confirmation for the exact "
                "India requisition".format(company.name))
    if evidence not in job.evidence:
        job.evidence.append(evidence)
    return True


def inventory(company, http):
    refnum, _, _ = _config(company)
    context = _context(company, http)
    jobs, seen, conflicted, offset, total, india_count = [], {}, set(), 0, None, 0
    http.partial_jobs, http.discovery_errors, http.application_cache = jobs, [], {}
    http.phenom_tenant_context = context
    http.phenom_workday_cache = {}
    http.coverage_scope = "global_inventory_filtered_by_country_field"
    http.progress_source, http.seen_count = context["search"], 0
    while total is None or offset < total:
        payload = {"ddoKey": "refineSearch", "country": context["country"],
                   "lang": context["locale"], "deviceType": "desktop",
                   "from": offset, "size": PAGE_SIZE,
                   "selected_fields": {"country": ["India"]},
                   "refNum": refnum, "jobs": True}
        result = http.json(context["widgets"], payload).get("refineSearch", {})
        data, count = result.get("data", {}), result.get("totalHits")
        rows = data.get("jobs")
        if (result.get("status") != 200 or type(count) is not int
                or not 0 <= count <= MAX_RECORDS or not isinstance(rows, list)
                or type(result.get("hits")) is not int or result["hits"] != len(rows)
                or len(rows) > PAGE_SIZE
                or data.get("ui_selections") != {"country": ["India"]}):
            raise SourceError("Phenom India query/jobs/total contract unavailable")
        if total is not None and count != total:
            raise SourceError("Phenom India inventory total changed during pagination")
        total = count
        if len(rows) != min(PAGE_SIZE, max(0, total - offset)):
            raise SourceError("Phenom India inventory page was truncated")
        for row in rows:
            try:
                identifier, title = _record(row, context)
            except SourceError as exc:
                http.discovery_errors.append(str(exc))
                http.discovery_failure_kind = "source_record_unavailable"
                continue
            signature = (title, row["country"], row["jobSeqNo"], row["location"])
            if identifier in seen:
                if seen[identifier] != signature:
                    conflicted.add(identifier)
                    http.discovery_errors.append(
                        "Phenom conflicting records for requisition {}".format(identifier))
                    http.discovery_failure_kind = "source_record_unavailable"
                continue
            seen[identifier] = signature
            if row["country"].casefold() != "india":
                continue
            india_count += 1
            http.seen_count = india_count
            if row["siteType"] == "student":
                continue
            job = Job(company.name, identifier, title, context["root"] + quote(identifier, safe=""),
                      text(row["location"]), "", country="India", source_kind="phenom",
                      rejection="Official Phenom detail/application verification unavailable")
            if SENIOR.search(title):
                job.rejection = "Explicit senior title excluded"
            elif potential_role(title) and not OTHER_LEVEL.search(title):
                jobs.append(job)
        offset += len(rows)
    if conflicted:
        jobs[:] = [job for job in jobs if job.job_id not in conflicted]
    http.enumerated = india_count
    for job in jobs:
        if job.rejection == "Explicit senior title excluded":
            continue
        try:
            http.application_cache[job.job_id] = http.get(job.url)
            _detail(company, job, http, context, http.application_cache[job.job_id])
            if admissible(job):
                job.rejection = None
            elif job.rejection == "Full-time employment unavailable":
                http.discovery_errors.append(job.rejection + ": " + job.url)
                http.discovery_failure_kind = "source_metadata_unavailable"
        except SourceError as exc:
            job.rejection = "Official Phenom detail/application verification unavailable"
            http.discovery_errors.append(str(exc) + ": " + job.url)
            http.discovery_failure_kind = getattr(exc, "kind", "application_verification_error")
            if exc.kind in ("source_rate_limited", "portal_unavailable"):
                break
    return jobs, context["search"]
