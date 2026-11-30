"""Public official adapters; unknown/dynamic portals remain explicitly incomplete."""
import json
import re
import threading
import time
from datetime import datetime, timezone
from html import unescape
from html.parser import HTMLParser
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urljoin, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

from .eligibility import EXCLUDED, SOFTWARE, evaluate
from .models import Company, Coverage, Job, canonical, text


class SourceError(RuntimeError):
    pass


ATS_HOSTS = {
    "boards.greenhouse.io", "job-boards.greenhouse.io", "job-boards.eu.greenhouse.io",
    "boards-api.greenhouse.io", "jobs.lever.co", "api.lever.co",
    "jobs.ashbyhq.com", "api.ashbyhq.com", "jobs.smartrecruiters.com",
    "careers.smartrecruiters.com", "api.smartrecruiters.com",
}


def employer_host(host, seed):
    host, seed = host.lower(), seed.lower()
    # Keep tenant scope on shared Workday domains.
    if seed.endswith(".myworkdayjobs.com"):
        return host == seed
    # The built-in registry uses known company-owned two-label domains.
    seed = ".".join(seed.split(".")[-2:])
    return host == seed or host.endswith("." + seed)


class RestrictedRedirect(HTTPRedirectHandler):
    def __init__(self, allowed):
        self.allowed = allowed

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        self.allowed(newurl)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


class Http:
    def __init__(self, company: Company, timeout=20, retries=2):
        self.company = company
        self.timeout = timeout
        self.retries = retries
        self.last_request = 0.0
        self.lock = threading.Lock()
        self.opener = build_opener(RestrictedRedirect(self.allowed))

    def allowed(self, url):
        parts = urlsplit(canonical(url))
        seed = urlsplit(self.company.career_url).hostname
        if parts.port not in (None, 443):
            raise SourceError("Unexpected URL port")
        if not employer_host(parts.hostname, seed) and parts.hostname not in ATS_HOSTS:
            raise SourceError("Off-domain official-source redirect/link: " + parts.hostname)

    def get(self, url, payload=None):
        self.allowed(url)
        body = json.dumps(payload).encode() if payload is not None else None
        for attempt in range(self.retries + 1):
            with self.lock:
                time.sleep(max(0, .15 - (time.monotonic() - self.last_request)))
                self.last_request = time.monotonic()
            req = Request(url, data=body, headers={
                "User-Agent": "IndiaJobTracker/1.0 (public careers read-only)",
                "Accept": "application/json,text/html",
                "Content-Type": "application/json",
            })
            try:
                with self.opener.open(req, timeout=self.timeout) as response:
                    raw = response.read(16_000_001)
                    if len(raw) > 16_000_000:
                        raise SourceError("Response exceeds safety limit; coverage incomplete")
                    return response.url, raw.decode("utf-8", "replace")
            except HTTPError as exc:
                if exc.code not in (429, 500, 502, 503, 504) or attempt == self.retries:
                    raise SourceError("HTTP {}: {}".format(exc.code, url)) from exc
                delay = exc.headers.get("Retry-After", "")
                time.sleep(min(30, int(delay)) if delay.isdigit() else 2 ** attempt)
            except (URLError, TimeoutError, OSError) as exc:
                if attempt == self.retries:
                    raise SourceError("{}: {}".format(url, exc)) from exc
                time.sleep(2 ** attempt)
        raise SourceError("Request attempts exhausted")

    def json(self, url, payload=None):
        _, raw = self.get(url, payload)
        try:
            return json.loads(raw)
        except json.JSONDecodeError as exc:
            raise SourceError("Expected JSON: " + url) from exc


class Page(HTMLParser):
    def __init__(self, raw):
        super().__init__()
        self.links = []
        self.scripts = []
        self.script_type = None
        self.script = []
        self.has_form = False
        self.headings = []
        self.heading = None
        self.heading_parts = []
        self.feed(raw)

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag in ("a", "iframe") and (attrs.get("href") or attrs.get("src")):
            self.links.append(attrs.get("href") or attrs["src"])
        if tag == "form":
            self.has_form = True
        if tag in ("h1", "h2"):
            self.heading = tag
            self.heading_parts = []
        if tag == "script":
            self.script_type = attrs.get("type", "")
            self.script = []

    def handle_data(self, data):
        if self.script_type is not None:
            self.script.append(data)
        if self.heading:
            self.heading_parts.append(data)

    def handle_endtag(self, tag):
        if tag == self.heading:
            self.headings.append(" ".join(" ".join(self.heading_parts).split()))
            self.heading = None
        if tag == "script" and self.script_type is not None:
            if self.script_type == "application/ld+json":
                try:
                    self.scripts.append(json.loads("".join(self.script)))
                except json.JSONDecodeError as exc:
                    raise SourceError("Malformed JobPosting JSON-LD") from exc
            self.script_type = None


def job_postings(value):
    if isinstance(value, list):
        for child in value:
            yield from job_postings(child)
    elif isinstance(value, dict):
        kind = value.get("@type", [])
        if kind == "JobPosting" or (isinstance(kind, list) and "JobPosting" in kind):
            yield value
        else:
            for child in value.values():
                if isinstance(child, (dict, list)):
                    yield from job_postings(child)


def structured_job(company, value, page_url):
    identifier = value.get("identifier")
    if isinstance(identifier, dict):
        identifier = identifier.get("value")
    if not identifier:
        raise SourceError("JobPosting has no explicit ID: " + page_url)
    locations = value.get("jobLocation", [])
    if isinstance(locations, dict):
        locations = [locations]
    rendered, countries = [], []
    for location in locations:
        address = location.get("address", {})
        if isinstance(address, str):
            rendered.append(address)
            continue
        country = address.get("addressCountry")
        if isinstance(country, dict):
            country = country.get("name")
        countries.append(country)
        rendered.append(", ".join(str(address[k]) for k in
                                  ("addressLocality", "addressRegion", "addressCountry")
                                  if address.get(k) and isinstance(address[k], str)))
    for requirement in value.get("applicantLocationRequirements", []) if isinstance(
            value.get("applicantLocationRequirements"), list) else [
                value.get("applicantLocationRequirements", {})]:
        if isinstance(requirement, dict) and requirement.get("name"):
            rendered.append(requirement["name"])
    employment = value.get("employmentType")
    if isinstance(employment, list):
        employment = ", ".join(employment)
    return Job(company.name, str(identifier), value["title"],
               canonical(value.get("url") or page_url), "; ".join(rendered),
               text(value.get("description", "")), employment=employment,
               posted=value.get("datePosted"), updated=value.get("dateModified"),
               country=countries[0] if len(set(countries)) == 1 else None,
               arrangement="Remote" if value.get("jobLocationType") == "TELECOMMUTE" else None)


def still_open(raw):
    page_text = text(raw)
    return not re.search(
        r"(?:job|position|opening) (?:is |has been )?(?:no longer available|closed|filled)|"
        r"no longer accepting applications|job not found|position not found",
        page_text, re.I)


def verify(job, http):
    final, raw = http.get(job.url)
    http.allowed(final)
    if not still_open(raw):
        return False
    page = Page(raw)
    title_present = " ".join(job.title.lower().split()) in [
        heading.lower() for heading in page.headings]
    # A generic careers redirect is not an application page, even if HTTP 200.
    application = page.has_form or bool(re.search(
        r"\bapply (?:now|for this job|for this position)|submit application\b|"
        r'id=["\']application[_-]form', unescape(raw), re.I))
    id_present = bool(re.search(r"(?<![A-Za-z0-9])" + re.escape(job.job_id) +
                                r"(?![A-Za-z0-9])", unescape(raw)))
    for script in page.scripts:
        for posting in job_postings(script):
            detail = structured_job(http.company, posting, final)
            if detail.job_id == job.job_id:
                title_present = detail.title == job.title
                if detail.location:
                    candidate = Job(**job.data())
                    candidate.location, candidate.country = detail.location, detail.country
                    if not evaluate(candidate, require_verified=False):
                        return False
                    job.location, job.country = detail.location, detail.country
                deadline = posting.get("validThrough")
                if deadline and expired(deadline):
                    return False
                id_present = True
    return title_present and id_present and application


def expired(value):
    try:
        date = datetime.fromisoformat(value.replace("Z", "+00:00"))
        if date.tzinfo is None:
            date = date.replace(tzinfo=timezone.utc)
        return date < datetime.now(timezone.utc)
    except (ValueError, TypeError) as exc:
        raise SourceError("Invalid application deadline") from exc


def metadata(items, pattern):
    values = []
    for item in items:
        if re.search(pattern, item.get("name", ""), re.I) and item.get("value") is not None:
            value = item["value"]
            values.extend(value if isinstance(value, list) else [str(value)])
    return "; ".join(values) or None


def greenhouse(company, http, board):
    base = "https://boards-api.greenhouse.io/v1/boards/" + quote(board, safe="")
    data = http.json(base + "/jobs?content=true")
    rows = data.get("jobs")
    if not isinstance(rows, list) or data.get("meta", {}).get("total", len(rows)) != len(rows):
        raise SourceError("Greenhouse response incomplete or schema changed")
    jobs = []
    for row in rows:
        identity = re.sub(r"[^a-z0-9]", "", row.get("company_name", "").lower())
        expected = re.sub(r"[^a-z0-9]", "", company.name.lower())
        if expected not in identity:
            raise SourceError("Greenhouse employer identity mismatch")
        items = row.get("metadata") or []
        job = Job(company.name, str(row["id"]), row["title"], canonical(row["absolute_url"]),
                  metadata(items, r"posting location|job location") or row["location"]["name"],
                  text(row.get("content", "")),
                  employment=metadata(items, r"employment type|job type"),
                  posted=row.get("first_published"), updated=row.get("updated_at"),
                  level=metadata(items, r"job level"),
                  arrangement=metadata(items, r"working model|workplace|work arrangement"))
        if row.get("application_deadline") and expired(row["application_deadline"]):
            job.rejection = "Application deadline passed"
        jobs.append(job)
    return jobs, base + "/jobs?content=true"


def lever(company, http, board):
    base = "https://api.lever.co/v0/postings/" + quote(board, safe="")
    jobs, offset, ids = [], 0, set()
    while True:
        rows = http.json(base + "?mode=json&limit=100&skip=" + str(offset))
        if not isinstance(rows, list):
            raise SourceError("Lever response schema changed")
        for row in rows:
            if row["id"] in ids:
                raise SourceError("Lever repeated page")
            ids.add(row["id"])
            categories = row.get("categories", {})
            description = row.get("descriptionPlain", "") + " " + " ".join(
                text(item.get("content", "")) for item in row.get("lists", []))
            jobs.append(Job(company.name, row["id"], row["text"], canonical(row["hostedUrl"]),
                            categories.get("location", ""), text(description),
                            employment=categories.get("commitment"),
                            arrangement=row.get("workplaceType")))
        if len(rows) < 100:
            break
        offset += len(rows)
        if offset > 20000:
            raise SourceError("Lever pagination safety limit reached")
    return jobs, base


def ashby(company, http, board):
    url = "https://api.ashbyhq.com/posting-api/job-board/" + quote(board, safe="")
    data = http.json(url)
    if not isinstance(data.get("jobs"), list):
        raise SourceError("Ashby response schema changed")
    jobs = []
    for row in data["jobs"]:
        if row.get("isListed") is False:
            continue
        identifier = urlsplit(row["jobUrl"]).path.rstrip("/").rsplit("/", 1)[-1]
        locations = [row.get("location", "")]
        locations.extend(loc.get("location", "") for loc in row.get("secondaryLocations", []))
        jobs.append(Job(company.name, identifier, row["title"], canonical(row["jobUrl"]),
                        "; ".join(locations), text(row.get("descriptionHtml", "")),
                        employment=row.get("employmentType"), posted=row.get("publishedAt"),
                        arrangement=row.get("workplaceType")))
    return jobs, url


def workday(company, http, url):
    parts = urlsplit(url)
    tenant = parts.hostname.split(".")[0]
    board = parts.path.strip("/").split("/")[-1]
    base = "https://" + parts.hostname + "/wday/cxs/" + tenant + "/" + board
    offset, total, summaries, seen = 0, None, [], set()
    while total is None or offset < total:
        data = http.json(base + "/jobs", {"limit": 20, "offset": offset,
                                        "searchText": "", "appliedFacets": {}})
        rows = data.get("jobPostings")
        if not isinstance(rows, list) or not isinstance(data.get("total"), int):
            raise SourceError("Workday schema changed")
        if total is not None and data["total"] != total:
            raise SourceError("Workday total changed during pagination; retry next run")
        total = data["total"]
        if not rows and offset < total:
            raise SourceError("Workday pagination ended early")
        for row in rows:
            path = row["externalPath"]
            if path in seen:
                raise SourceError("Workday repeated page")
            seen.add(path)
            if SOFTWARE.search(row["title"]) and not EXCLUDED.search(row["title"]):
                summaries.append(path)
        offset += len(rows)
        if total > 20000:
            raise SourceError("Workday safety limit reached")
    jobs = []
    for path in summaries:
        detail = http.json(base + path).get("jobPostingInfo")
        if not isinstance(detail, dict):
            raise SourceError("Workday detail schema changed")
        locations = [detail.get("location", "")]
        locations.extend(detail.get("additionalLocations", []))
        jobs.append(Job(company.name, detail["jobReqId"], detail["title"],
                        canonical(detail.get("externalUrl") or url.rstrip("/") + path),
                        "; ".join(locations), text(detail.get("jobDescription", "")),
                        employment=detail.get("timeType"), posted=detail.get("startDate"),
                        country=(detail.get("country") or {}).get("descriptor")
                        if isinstance(detail.get("country"), dict) else detail.get("country")))
    return jobs, base


def amazon(company, http):
    base = "https://www.amazon.jobs/en/search.json"
    offset, total, jobs, seen = 0, None, [], set()
    while total is None or offset < total:
        url = base + "?country=IND&result_limit=100&offset=" + str(offset)
        data = http.json(url)
        rows = data.get("jobs")
        if data.get("error") or not isinstance(rows, list) or not isinstance(data.get("hits"), int):
            raise SourceError("Amazon search error/schema changed")
        if data["hits"] >= 10000:
            raise SourceError("Amazon search reports capped 10000 hits; complete enumeration unverified")
        if total is not None and total != data["hits"]:
            raise SourceError("Amazon search changed during pagination")
        total = data["hits"]
        if not rows and offset < total:
            raise SourceError("Amazon pagination ended early")
        for row in rows:
            identifier = str(row.get("id_icims") or row["id"])
            if identifier in seen:
                raise SourceError("Amazon repeated page")
            seen.add(identifier)
            path = row.get("job_path")
            if not path:
                raise SourceError("Amazon result missing official detail URL")
            jobs.append(Job(company.name, identifier, row["title"], canonical(urljoin(base, path)),
                            row.get("location") or "", text(" ".join(
                                row.get(field) or "" for field in
                                ("description", "basic_qualifications", "preferred_qualifications"))),
                            employment=row.get("job_schedule_type"), posted=row.get("posted_date"),
                            updated=row.get("updated_time"), country=row.get("country_code")))
        offset += len(rows)
    return jobs, base


def smartrecruiters(company, http, board):
    base = "https://api.smartrecruiters.com/v1/companies/" + quote(board, safe="") + "/postings"
    offset, total, jobs, ids = 0, None, [], set()
    while total is None or offset < total:
        data = http.json(base + "?limit=100&offset=" + str(offset))
        rows = data.get("content")
        if not isinstance(rows, list) or not isinstance(data.get("totalFound"), int):
            raise SourceError("SmartRecruiters schema changed")
        if total is not None and data["totalFound"] != total:
            raise SourceError("SmartRecruiters listing changed during pagination")
        total = data["totalFound"]
        if not rows and offset < total:
            raise SourceError("SmartRecruiters pagination ended early")
        for row in rows:
            if row["id"] in ids:
                raise SourceError("SmartRecruiters repeated page")
            ids.add(row["id"])
            if row.get("company", {}).get("identifier", "").lower() != board.lower():
                raise SourceError("SmartRecruiters employer identity mismatch")
            if not SOFTWARE.search(row["name"]) or EXCLUDED.search(row["name"]):
                continue
            detail = http.json(row["ref"])
            if detail.get("active") is not True or detail.get("visibility") != "PUBLIC":
                continue
            location = detail.get("location", {})
            sections = detail.get("jobAd", {}).get("sections", {})
            description = " ".join(text(section.get("text", "")) for section in sections.values())
            jobs.append(Job(
                company.name, str(detail["id"]), detail["name"], canonical(detail["postingUrl"]),
                location.get("fullLocation", location.get("city", "")), description,
                employment=detail.get("typeOfEmployment", {}).get("label"),
                posted=detail.get("releasedDate"), country=location.get("country"),
                level=detail.get("experienceLevel", {}).get("label"),
                arrangement="Hybrid" if location.get("hybrid") else
                "Remote" if location.get("remote") else None))
        offset += len(rows)
        if total > 20000:
            raise SourceError("SmartRecruiters pagination safety limit reached")
    return jobs, base


def portal(company, http, max_pages):
    final, raw = http.get(company.career_url)
    initial = Page(raw)
    links = [urljoin(final, link) for link in initial.links]
    # Follow only tenant board links explicitly published by the employer.
    for link in sorted(set(links)):
        parts = urlsplit(link)
        if parts.hostname in ("boards.greenhouse.io", "job-boards.greenhouse.io",
                              "job-boards.eu.greenhouse.io") and parts.path.strip("/"):
            return (*greenhouse(company, http, parts.path.strip("/").split("/")[0]), True, [])
        if parts.hostname == "jobs.lever.co" and parts.path.strip("/"):
            return (*lever(company, http, parts.path.strip("/").split("/")[0]), True, [])
        if parts.hostname == "jobs.ashbyhq.com" and parts.path.strip("/"):
            return (*ashby(company, http, parts.path.strip("/").split("/")[0]), True, [])
        if parts.hostname in ("careers.smartrecruiters.com", "jobs.smartrecruiters.com") and parts.path.strip("/"):
            return (*smartrecruiters(company, http, parts.path.strip("/").split("/")[0]), True, [])
    if urlsplit(final).hostname.endswith(".myworkdayjobs.com"):
        return (*workday(company, http, final), True, [])
    jobs, visited, queue, errors = [], set(), [(final, raw)], []
    seed_host = urlsplit(final).hostname
    while queue and len(visited) < max_pages:
        url, content = queue.pop(0)
        if url in visited:
            continue
        visited.add(url)
        try:
            if content is None:
                _, content = http.get(url)
            page = Page(content)
            for script in page.scripts:
                for posting in job_postings(script):
                    job = structured_job(company, posting, url)
                    if posting.get("validThrough") and expired(posting["validThrough"]):
                        job.rejection = "Application deadline passed"
                    jobs.append(job)
            for link in page.links:
                target = urljoin(url, link)
                parts = urlsplit(target)
                if (parts.hostname == seed_host and parts.scheme == "https"
                        and re.search(r"/(?:jobs?|positions?|careers|details|job-detail)[/?-]", parts.path + "/")
                        and target not in visited and not any(target == item[0] for item in queue)):
                    queue.append((target, None))
        except (SourceError, KeyError, TypeError, ValueError) as exc:
            errors.append("{}: {}".format(url, exc))
    errors.append("Generic HTML/JSON-LD discovery cannot prove complete listing coverage"
                  + ("; page limit reached" if queue else ""))
    return jobs, final, False, errors


def collect(company: Company, timeout=20, max_pages=100, http=None) -> Coverage:
    http = http or Http(company, timeout)
    coverage = Coverage(company.name, "failed", company.career_url)
    try:
        if company.kind == "greenhouse":
            jobs, source = greenhouse(company, http, company.board)
            complete, errors = True, []
        elif company.kind == "amazon":
            jobs, source = amazon(company, http)
            complete, errors = True, []
        elif company.kind == "smartrecruiters":
            jobs, source = smartrecruiters(company, http, company.board)
            complete, errors = True, []
        else:
            jobs, source, complete, errors = portal(company, http, max_pages)
        coverage.source, coverage.errors = source, errors
        unique = {}
        urls = {}
        for job in jobs:
            http.allowed(job.url)
            if job.url in urls and urls[job.url] != job.job_id:
                raise SourceError("Conflicting IDs for the same canonical application URL")
            urls[job.url] = job.job_id
            if job.job_id in unique and unique[job.job_id].title != job.title:
                raise SourceError("Conflicting titles for the same official job ID")
            unique.setdefault(job.job_id, job)
        coverage.jobs = list(unique.values())
        coverage.seen = len(coverage.jobs)
        for job in coverage.jobs:
            if job.rejection:
                continue
            # Screen first, but never admit without a fresh live application check.
            candidate = evaluate(job, require_verified=False)
            if not candidate:
                continue
            try:
                job.verified = verify(job, http)
                if not job.verified:
                    coverage.errors.append("Application acceptance unverified: " + job.url)
                    complete = False
                if evaluate(job):
                    coverage.eligible += 1
            except (SourceError, KeyError, TypeError, ValueError) as exc:
                job.rejection = "Application verification failed"
                coverage.errors.append("{}: {}".format(job.url, exc))
                complete = False
        coverage.status = "complete" if complete else "incomplete"
    except (SourceError, KeyError, TypeError, ValueError) as exc:
        coverage.errors.append(str(exc))
    return coverage
