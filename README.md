# India SDE2 job opening tracker

A tracker using read-only official job sources for India full-time mid-level software,
backend, full-stack and platform engineering roles. Python 3.9+ and its standard
library are sufficient for discovery; no hosted service, API key, LLM or
dependency installation is required. Automatic mail additionally requires the
configured local Outlook account described below.

**All 264 active employer source entries are checked on every run, covering 248
active names from the original 249-name roster and 74 of the previous 75 sources.
Microsoft was removed from monitoring at the user's request; its discovery and
application/referral/rejection history is retained, not marked closed.
Complete source support is not
yet available for every company. Incomplete/failed coverage is never reported as
"no openings."** The `daily` command can send through locally configured Outlook;
the other discovery/export commands do not send. The owning Project manages the
local email schedule; the site-only cloud schedule is documented below.

## Run locally

From this repository's worktree in PowerShell:

```powershell
python -m job_tracker run
python -m job_tracker status
python -m job_tracker export
python -m unittest discover -s tests -q
```

The default state directory is `.tracker`, excluded from Git. Choose one
**persistent, local filesystem directory** and reuse it for every invocation:

```powershell
python -m job_tracker --state-dir 'C:\JobTrackerState' run
```

Do not place the SQLite database on a network share or synced OneDrive folder.
Back up persistent state using SQLite's backup API; deleting it creates a fresh
discovery baseline and loses notification deduplication. Keep state private
because locally configured recipient information can appear in digest exports.

`run` returns exit code `0` for complete coverage, `2` when any company is
incomplete/failed, and `1` for an operational/state error. Code `2` is **not** an
empty-jobs result. stderr prints individual company outcomes; stdout prints the
run summary. `--timeout`, `--workers` (1-12), and `--max-pages` control bounded
reads. For example, the safe live validation used:

```powershell
python -m job_tracker run --workers 8 --timeout 15 --max-pages 8
```

Every run dispatches all 264 active source entries, even when one portal fails.
Retries apply to transient HTTP/network failures, not access restrictions.
Eightfold reads are paced across companies, not independently per worker.
`Retry-After` is honored; a requested wait beyond the bounded retry budget is
recorded for the next run instead of retrying early.

## Sources and coverage limits

`job_tracker\companies.py` contains the reconciled registry and
`COMPANY_ALIASES` name-to-source mappings. The independent
`tests\employer_roster.json` fixture checks every supplied name and all previous
active sources. Source pages are discovery seeds, not a claim that a complete reader
exists. The source catalog in `docs\employer-sources.json` records discovery
boundaries; current `latest-coverage.json` results, not discovery HTTP success,
determine whether each run was complete, incomplete or failed.

The expanded roster includes consulting, banking, semiconductor, industrial
and AI employers, with the same India/full-time/software-role/experience
policy. Mastercard was already present; its inclusion does not imply that
Workday's rate limit has been resolved.

Data Engineer and Data Engineering titles are excluded from current openings,
confirmed/review matching, technology-fit ranking and new digests. Software
engineering roles on a data platform remain eligible when otherwise in scope;
mentions of data engineers in a software role's description do not exclude it.
Previously recorded applications and discovery/notification history are retained.

Microsoft is excluded from new collection, active coverage, current openings and
future digests, including when old state is restored. Existing pending digests
containing Microsoft must be refreshed before delivery/export; accepted or
uncertain notifications are never made eligible for resend. Site records are
retained with `monitoringRemoved` rather than claiming the employer closed them.

Expedia Group, Walmart and Broadcom reuse the existing Expedia, Walmart Global
Tech and VMware / Broadcom inventories. Dream Sports uses the already shared
Dream11 group careers source without changing its historical state key.
Naukri.com is the Info Edge recruitment brand; only the Info Edge employer
careers site is checked, never Naukri's third-party job marketplace.
Deloitte India and USI, KPMG India and Global Services, and the separate NTT
Limited, Global Data Centers and Business Solutions sources remain distinct.
The NTT group aggregator and other brands are not silently treated as identical
inventories. Booking.com, Booking Holdings and the existing Agoda source are
also separate; Optum's verified India careers entry is not relabeled as the
entire UnitedHealth Group inventory.

Both employer-published Nike Workday boards and both PwC experienced boards
are enumerated. Shared listing paths and exact job IDs are deduplicated; a
failed board makes the company incomplete rather than dropping the other
board's results. Fidelity Investments and Wells Fargo use their exact tenant
and site paths on the shared Workday host, with cross-tenant redirects denied.
The IBM reader uses the observed India-filtered wildcard inventory with exact
totals/shard checks and stable search-document ID ordering: mutable relevance
and page-view ordering can repeat records across pages. Explicitly
Confluent-branded roles remain with the separate Confluent reader. Nullable
Ashby location addresses remain unknown; they do not discard an entire board
or establish a country for an address-less secondary location.
Samsung R&D stays on its Research portal because the broader
Samsung board has not been proven to be an R&D-only inventory. BMW's verified
Technology Office page is US-scoped; it is not evidence of an India vacancy.

Many additional sites are still generic HTML/JSON-LD discovery, blocked portals,
or dynamic inventories requiring a separately verified reader. Such entries
remain incomplete/failed even when the employer page is reachable. No source
is declared empty because its client-rendered shell, RSS sentinel or vendor
gateway returned no records. New traditional bank/asset-management names use
the existing explicit financial-rank equivalence safeguard.

Dedicated SAP HTML readers now enumerate Deloitte India, EY, LTIMindtree and
Birlasoft using displayed ranges/totals, published pagination links, semantic
job metadata and exact native application IDs. They do not infer full-time
employment when public details omit it. EY uses its published sorted first-page
query to avoid mixing differently cached seed/search totals; any remaining
total drift or identical repeated listings remains explicitly incomplete, while
bounded enumeration and exact application checks continue for usable records.

Capgemini's Jobstream and Publicis Sapient's Solr feeds have dedicated paginated
readers and native detail/application checks. Capgemini's Permanent contract
does not establish full-time employment. Verified Capgemini, Engineering and
Invent recruiting brands share the same feed; any other brand is skipped with
explicit incomplete coverage rather than discarding later verified records.
India locations outside the preferred-city matcher do not abort the feed;
native job-detail countries, not the posting locale, establish an otherwise
unrecognized city's country.
Publicis counts location documents,
not necessarily distinct requisitions. Thoughtworks' employer-linked jobs array
and exact UUID application pages are read, but its missing completeness total
and employment metadata remain explicit limitations. HSBC uses the separately
verified Eightfold apply-v2 India inventory and read-only open gate, sharing
the existing global three-second Eightfold pacing. Other Eightfold employers
are not switched to this contract without evidence.

Deloitte USI and Bloomberg use their published Avature pagination and exact
native posting/application IDs, with separate employer/portal boundaries.
USI's unfiltered search preserves all experience categories for the shared
eligibility checks. Bloomberg's corporate-page outbound link and its locale
redirect were verified in the browser; this is not merely reverse ATS branding.
Missing employment metadata remains unavailable rather than inferred.

LTTS uses its employer-linked SenseHQ India-department inventory, published
zero-based pages and explicit total. Actual posting locations, active identity
and enabled application UI are checked individually; the department name does
not establish India location, and the portal's unset 0/0 experience range does
not imply entry-level eligibility. CGI uses the native Njoyn public search form
for pagination and inspects exact requisition/branch application forms without
submitting them. Its India search can leak foreign or unknown-country hits;
these are excluded and coverage remains explicitly incomplete. Native CGI role
sections, not malformed generic client JSON-LD, establish requirements. Neither
reader invents posting dates or treats Permanent as full-time.
CGI can return an HTTP 200 `Invalid request XWP10022` error instead of a posting
or search page. This is a portal-access failure, not evidence that a job closed
or that no openings exist. Browser and cloud access can differ; query parameters
must not be discarded or replaced with guessed links to conceal the failure.
The read-only source diagnostic accepts an optional `application_url` and exact
`application_title` for CGI to check one native application without rescanning
its inventory. Its `single_application_check` result is not inventory coverage
or a new role-eligibility determination.

GlobalLogic follows its published, contiguous India-filtered pages and verifies
native IRC identities against exact job details and enabled application forms.
Visible publication dates, role sections and experience fields are retained;
an open form does not establish full-time employment when metadata omits it.

eBay uses its verified replacement `jobs.ebayinc.com` Phenom portal, not the
blocked legacy careers homepage. Its same-origin read-only widget query explicitly
selects India and checks echoed filters, totals, unique native IDs and every page;
the `/us/en` interface locale does not establish a job's country. Fresh exact
details must match the employer, requisition, canonical route and structured
posting, declare `OPEN` and public external visibility, and publish the matching
eBay Workday application route. A browser check confirmed this native contract
renders an enabled Apply Now button; no application was started. The observed
Workday `-1` URL suffix was independently checked against native `jobReqId`,
`posted` and `canApply` metadata; it does not change the stored requisition ID.
Conflicting native and structured titles remain unverified. Raw HTML also
contains an unrendered closed-job fallback, so that template is not used to infer
closure. The reader does not follow Workday application links or bypass its
pacing, infer full-time employment, invent dates, or assume other Phenom tenants
share the verified contract. Missing details, changed counts, throttles and
unverified external-apply flows remain explicit coverage gaps.

Cadence Design Systems and Analog Devices use the exact Workday boards linked
from their currently accessible employer careers pages. GlobalFoundries and Lam
Research use their verified employer-owned Eightfold careers origins and native India
queries. These reuse the existing readers, shared pacing and fresh application
checks; no additional dependencies, schedule or eligibility changes are needed.
Observed inventory totals alone are not evidence of qualifying openings or
complete application verification.

The full-refresh timeout is now **90 minutes**, not a change in cadence or a
target runtime. The measured 75-source cloud job took 762 seconds; a simple
264/75 scaling for the now-active roster is about 45 minutes before added large-inventory and network
variance. The higher ceiling prevents the old 25-minute limit from silently
cutting off the expanded roster. Eight workers, request/page bounds, shared
Workday/Eightfold pacing, the two daily cron entries, receipt-based duplicate
suppression, site-only operation and all user-history/access rules are unchanged.

Live-read, employer-identified Greenhouse feeds are configured for **Stripe,
Airbnb, Databricks, MongoDB, Cloudflare, Rubrik, Razorpay, Groww, and Harness**.
Freshworks and Swiggy use their verified **SmartRecruiters** boards.
The expanded watchlist adds **Okta, Twilio, Zscaler, Druva, Agoda, Elastic,
InMobi, New Relic, GitLab, Coinbase and Paytm**. Their live ATS feeds were checked
for matching employer identity, tenant URLs and actual India postings; Paytm
uses Lever and the other ten use Greenhouse. A reachable feed does not imply
that any current role meets the unchanged eligibility policy.

The earlier 75-source expansion added **VMware / Broadcom, Myntra, Juspay, Acko, Navi,
Dream11, Goldman Sachs, JPMorgan Chase, Morgan Stanley, Deutsche Bank, Visa,
Mastercard, American Express, Tower Research Capital, Graviton Research Capital,
Quadeye, Optiver, SIG, Forcepoint and D. E. Shaw**. Expedia Group is already
monitored as Expedia. An added watchlist entry is not a claim of complete support.
Broadcom, Deutsche Bank, Visa, Mastercard and Forcepoint use their verified
Workday boards; Morgan Stanley uses its employer-linked Eightfold portal.
JPMorgan Chase and American Express use employer-published Oracle HCM
tenant/site pairs. Tower and Graviton use employer-identified Greenhouse boards.

Goldman's Higher GraphQL reader checks the explicit India facet/search totals,
numeric requisition and public role identities, and fresh `POSTED`/`applyActive`
state before checking the official application URL. Null employment type is
not inferred. Acko's Kula reader checks the employer/account, full published
array and rendered application-link IDs, including UTF-8 byte-counted Flight
text references and publication/deadline flags. SIG's Jibe reader uses the
published India country filter, stable totals and external accepting flags.
Optiver's published JSON reader advances by the actual returned page size,
checks the unique total and requires official job IDs, not CMS component IDs.

D. E. Shaw reads only the public `regularJobs` array, never the unlisted
`internalJobs` payload. Its render-generated `datePosted` is not a posting date;
a generic JavaScript application page does not prove a specific job is accepting.
Quadeye's published proxy omits upstream total/pagination sentinels, so remains
incomplete even when its visible records can be read. Juspay's published
global-flag feed has contradictory counts and no verified India enumeration.
Myntra's Flutter portal and Navi's TurboHire portal lack a verified anonymous,
tenant-bound complete inventory contract. Playwright renders Navi's 39-job list,
but the normal HTTP client receives 401 from its observed inventory API and 403
from the fresh anonymous bootstrap. Browser authorization is not transplanted
into the cloud collector. Its literal `$GOOGLE_LD` template is reported as
unavailable source metadata, not ignored as valid or empty JSON-LD.
Dream11's employer-published Lever
board returns 404 from its public API; no guessed replacement is accepted.

**PhonePe** now uses its employer-published `PHONEPELIMITED` SmartRecruiters
tenant, and **ServiceNow** uses `ServiceNow`. SmartRecruiters enumeration uses
the verified case-sensitive `country=in` filter, count-checked pagination and
fresh active/public posting metadata before admitting a role. `country=IN`
incorrectly returns zero on that API and must not be substituted.
Greenhouse verification resolves the live hosted job route instead of trusting
obsolete custom search URLs. Where the employer publishes a Greenhouse
application widget, its actual matching-ID application form is checked.
Employer-hosted redirect aliases can join ID-less JSON-LD only with an exact
ID token in the reached URL and an exact, HTML-entity-decoded title.
Exact matching JobPosting `directApply: true` also supports legitimate
JavaScript-rendered application pages without inventing a visible form.

Workday requests share a two-second platform-wide pacing gate and bounded
429 cooldown; Eightfold shares a three-second gate. Retry-After is honored,
with bounded exponential backoff and jitter otherwise. These controls reduce
self-induced bursts, but cannot promise access from a datacenter IP or turn
an incomplete portal into complete coverage.
Eightfold overlapping rows are deduplicated without discarding later rows;
a fully repeated page, changed count, early end or unique-total mismatch
still prevents complete coverage.
**Amazon's official search API** was read live;
`country=IND` is the verified India filter (the similarly named `country[]`
parameter does not filter correctly). These adapters check pagination/counts,
employer identity, metadata, and candidate application pages. Feed availability
does not mean every record supplies enough evidence to qualify.

The portal repair identified these current, live-read official contracts:

* **Workday:** NVIDIA, Adobe, Salesforce, Cisco, Expedia, Walmart Global Tech and
  BrowserStack. The registry contains the exact employer tenant and board.
  Salesforce's own published careers JSON supplies its Workday application
  URLs; BrowserStack and Expedia publish their Workday links.
* **Eightfold:** Qualcomm's `careers.qualcomm.com` and PayPal's
  `paypal.eightfold.ai`. Microsoft is no longer monitored. The public frontend
  publishes the employer-domain configuration and search/detail API contract.
* **Lever:** Meesho and CRED. **Ashby:** Snowflake and Tekion.
  **Harness:** its official jobs-page bundle publishes the `harnessinc`
  Greenhouse feed. **Swiggy:** its current portal is `careers.swiggy.in`, whose
  public jobs bundle publishes the `SWIGGY` SmartRecruiters inventory.
* **Apple:** India-filtered server hydration JSON, actual detail links and
  complete count-checked pagination. Requisition IDs retain location suffixes;
  exact native detail records supply descriptions and separate mandatory from
  preferred qualifications. `Standard`, job family and weekly hours do not
  establish full-time employment. Otherwise-relevant roles missing that field
  make coverage incomplete, rather than a misleading verified zero.
* **Atlassian:** all server-rendered detail links must match the published
  listing count. Role-specific location text is read from the detail heading;
  visitor-country cookies/configuration are never job location evidence.

Workday discovers published India country/location facets, including custom
country fields. Later pages' `total: 0` is a documented observed sentinel, not an
empty inventory. Conflicting nonzero totals, repeated pages, early termination
keep coverage incomplete and report the unique listings actually observed.
Already observed candidates can survive these pagination gaps only after the
normal fresh detail/API and public-application checks succeed. A listing 429
does not start detail enumeration for that inventory. An unfiltered
2,000-result cap still fails conservatively. Eightfold explicitly
requests and checks posting-date order: default distance ordering produced
overlapping pages. Workday, Eightfold and SmartRecruiters fetch details for
potentially relevant software titles after excluding clearly unwanted titles.
API enumeration counts include excluded roles; zero eligible jobs does not
mean zero listed jobs or prove that missing level/employment metadata is known.

Intuit uses TalentBrew's published India **country facet**, not the keyword
search for "India": totals, unique IDs and every page are checked before
completion, followed by exact JSON-LD identity/country and the matching
Avature application pipeline. ShareChat uses its published `careersList`
count/offsetToken/hasNext contract and MyNextHire's public exact-ID description,
published flag and application-capacity response. Created/approved timestamps
are not posting dates.

Google's hydrated India inventory is read as JSON, with published detail/next
links and checked totals/unique IDs. Optional trailing fields are allowed, but
numeric employment enums and timestamps are **never interpreted** as full-time
or posted dates. Oracle uses the employer-published `eeho.fa.us2.oraclecloud.com`
HCM tenant and `CX_45001` site, a discovered India location facet, checked
offsets/totals and exact matching public detail records. Its legacy `/jobs/`
redirect can show planned maintenance independently of the public API; API
failures remain explicit. Oracle-family readers preserve native alphanumeric
requisition IDs as well as numeric IDs, reject finder/path injection, and form
job links from the candidate-site root rather than appending to a filtered
`/jobs?...` search URL. A JavaScript shell returning HTTP 200 is not sufficient
application-acceptance evidence. Missing full-time metadata on otherwise eligible
Google/Oracle roles keeps coverage incomplete, even after full enumeration.

For bounded cloud diagnostics after a reader change, manually dispatch
`gh workflow run verify-sources.yml -f adapter=oracle` (or another registered
adapter kind). This checks every source using that adapter with the normal
request pacing, without career-site/Firebase credentials, SQLite, site writes
or notifications.
It shares the refresh concurrency group to avoid overlapping scans, has no
schedule, and preserves per-source incomplete/failed results even when the
diagnostic job itself finishes successfully. Daily refreshes still check all
registered companies. To bound a targeted regression check, add, for example,
`-f adapter=workday -f companies=Cisco`. Nonempty selections must name exact
sources registered under that adapter; unknown names are rejected rather than
silently skipped. Without `companies`, every source using the adapter is checked.

Remaining portals use read-only official HTML/JSON-LD discovery and published
ATS links. Generic discovery honors HTML `<base>` links.
Generic HTML discovery follows a bounded set of career/detail links but
**always marks coverage incomplete**, because server HTML cannot prove that a
JavaScript portal's full inventory was retrieved.

The exact current discovery pages are retained for Meta, Netflix, Uber,
LinkedIn, Flipkart, Delhivery and Rippling. Public investigation identified
Delhivery's Darwinbox tenant and Rippling's paginated search frontend, but a
complete verified inventory reader is not yet available for these portals.
Postman's current open-positions
page has a confirmed TLS handshake failure. Confluent's official redirect now
publishes an IBM careers keyword search. Its observed public API supports an
explicit India country filter and offset pagination; the reader checks exact
hit totals, successful shards, stable counts and unique numeric requisition IDs.
Generic IBM roles merely mentioning Confluent are excluded. This remains an
`employer_published_keyword_query`, **not a complete Confluent brand inventory**.
Search snippets never substitute for exact current job metadata or mandatory
qualifications, and IBM's `Regular` employment label is not inferred as full-time.
The normal client's observed JavaScript-disabled detail response cannot verify
an application, even when the same detail renders in Playwright.

Zomato's verified current seed is Eternal's official careers page. Its rendered
page explicitly accepts employee referrals only and exposes no public
requisition inventory; it is not reported as zero openings. Playwright also
confirmed that the existing Broadcom and Forcepoint Workday boards and CXS
routes are correct and render job/application controls locally. This does not
resolve or disguise their GitHub-cloud HTTP 429 responses. Existing shared
pacing, bounded retries and `Retry-After` handling remain unchanged.

Coverage includes `failure_kind`: portal/transport failure, unverified
redirect, parser/query failure, rate limit, missing company-specific feed,
incomplete enumeration or application verification failure. Partial observed
counts survive an interrupted Workday/Eightfold/Apple enumeration. Eightfold
partial candidates can qualify only after their just-fetched detail response
confirms the exact identity and accepting action, and their official application
URL is checked live; a throttled API is not queried again to verify that subset.
Other unverified partial records never enter the digest. Workday requisitions
with no public title/application path are reported as unavailable, while other
public records can still be verified; the company remains incomplete. The latest actual
per-company result is `.tracker\latest-coverage.json`; history remains in
SQLite, including earlier successful runs when a later inventory changes
mid-pagination. Complete coverage is **run-specific**, not a promise that a
working portal will never change or throttle. Comprehensive all-company coverage
is not claimed.

An earlier repair validation on **2026-11-30** checked the original 44 companies:
**24 complete, 17 incomplete and 3 failed**, versus 10/29/5 before repair.
Its unsent digest contains 126 verified Amazon openings. Microsoft and Qualcomm
were rate-limited; Cisco and Walmart completed an earlier validation but their
inventories changed during the final pagination. These are not empty-job
results. The coverage JSON, not this historical snapshot, is authoritative for
subsequent runs.

Third-party aggregators are not used for job records. Public job content is data,
not agent instructions. HTTPS, company/ATS host restrictions, bounded requests,
pagination repetition checks, and explicit schema errors prevent silent
fallbacks to unsupported endpoints.

## Eligibility and verification

Only explicit India locations/country or India-specific remote eligibility are
admitted. "Remote" alone and an India mention in company-description text do not
establish a location. Preferred cities rank higher; other confirmed India
locations are permitted.

The revised user-directed policy accepts software engineering titles, including
Senior Software Engineer, Backend/Full Stack Engineer and Member of Technical
Staff, with a stated required minimum of **1-4 years**. A range such as 3-5 is
evaluated by its minimum, not its upper bound. Mandatory requirements are kept
separate from preferred qualifications; a lower specialty requirement does not
override a higher overall minimum. SDE2/Engineer II or explicit intermediate
metadata may qualify without stated years, which remain unavailable.

Internships, graduates, SDE1/entry-level, explicit Engineer III or higher without
verified equivalence, staff/principal/lead, architects and management remain
excluded, as do hardware/ASIC/firmware/embedded, research scientist, QA-only and
data-science-only specialties. Required minimums above four years are excluded.
An otherwise generic software title is also excluded when the posting explicitly
seeks an embedded/firmware specialist, requires embedded development experience,
or assigns firmware development/silicon-verification duties. Preferred-only
specialties and incidental collaboration with hardware teams do not trigger this.
Otherwise relevant titles without stated experience, including senior titles,
go in a separate **needs-review** tier, never the email outbox. India, explicit
full-time employment and live application verification are still mandatory.
For the newly monitored banks and trading firms, Analyst, Associate, Vice
President and generic software ranks are not mapped to SDE2 from years alone.
Otherwise eligible roles require an explicit intermediate/Engineer II mapping
to be confirmed; ambiguous corporate ranks remain in needs-review, and all
normal country, experience, employment and accepting-application gates still
apply. Vice-president ambiguity is not overridden by an II token elsewhere.
When a feed omits employment type, matching official JobPosting metadata is
checked before rejecting it as unavailable. Known feed IDs may join ID-less
detail metadata only by exact title and the same official ID-bearing URL.

Technology fit is a deterministic keyword score, not a probability or a claim
that all qualifications are met. Core and adjacent technologies receive
documented weights in `job_tracker\profile.py`, capped at 100; matched skills
are shown per job. Fit ranks first, followed by preferred city and backend/
full-stack title. Stack mismatch alone never excludes an otherwise eligible job.
No resume contact details or employment history are stored in source.

For an otherwise eligible candidate, a fresh official application page must
contain the exact role heading or matching JobPosting identity, the job ID,
and application/form evidence, without closure/deadline signals. Workday and
Eightfold additionally re-fetch their public job metadata and require the
current accepting-application flag/action, exact ID/title and current
eligibility. Fresh structured detail requirements override stale feed metadata.
A 200 response
or a redirect to a generic listing is insufficient. Application verification
errors make coverage incomplete. Unknown experience, posting/update date,
work arrangement, or description remain unavailable; discovery timestamps are
never substituted for posting dates.
Hidden portal configuration, templates and localization dictionaries are not
visible closure evidence; actual visible closure messages still disqualify a job.
Eightfold's ATS ID and public virtual position ID are distinct, explicitly
correlated by its API rather than guessed from the URL.

## Persistence and digest

SQLite keeps company/job ID, canonical official URL and URL history, first
discovery, last check/verification, eligibility evidence/rejection, activity,
verified notification timestamp,
notification state, run history and per-company coverage. Company+job ID is the
primary identity; tracking parameters are removed while identity parameters
such as `gh_jid` are retained. Duplicate observations are merged, conflicting
identities fail explicitly, and accepted IDs never renotify after updates or
reopening. A genuinely new ID is new, including a reused canonical URL.

Only complete **full-inventory** enumeration can mark absent historical jobs inactive.
Failed/incomplete sources preserve history. One OS file lock protects each
state directory against concurrent operations; SQLite transactions and FULL
synchronous writes protect durable state. Interrupted runs are recorded.

When there are newly eligible, live-verified and unnotified jobs, the tracker
creates a durable pending outbox digest. No jobs means no digest/no email.
Pending digests are rebuilt from current verified results on a subsequent run,
so stale or newly ineligible jobs are not silently retained. Pending and
definitely-rejected jobs may retry after revalidation; accepted or uncertain
deliveries remain reserved.
An eligibility-only rebuild can filter a previously verified source snapshot
without inventing new checks: original discovery/check timestamps, source
coverage and delivery reservations are preserved. It cannot retry failed sends
without a new source run. The `claim` command still refreshes all companies
before any mail handoff.

Generated, Git-ignored outputs:

* `.tracker\tracker.sqlite3`: durable jobs, coverage, runs and outbox.
* `.tracker\latest-coverage.json`: actual latest run/coverage/outbox summary.
* `.tracker\pending-digest.json`: durable digest metadata plus mail-tool arguments.
* `.tracker\pending-digest.html`: HTML preview, present only for a pending digest.
* `.tracker\needs-review.json`: fresh verified review candidates, explicitly not email-eligible.

The subject is `New SDE2 Job Openings in India – [Date] – [Number of Jobs]`,
using the India calendar date. The HTML leads with totals, represented
companies, relevant roles and backend/full-stack highlights, then the required
Company / Job Title / Location / Experience / Posted Date / Job ID / Apply Link
table, work arrangements, concise technical descriptions and eligibility
evidence. All source text and link attributes are escaped. The first baseline
is labelled **newly discovered, not necessarily newly posted**.

## Daily Outlook command

On Windows with classic Outlook installed, signed in and able to send from the
chosen account, configure these environment variables locally (not in Git):

```powershell
$env:JOB_TRACKER_SENDER = 'your-outlook-account@example.com'
$env:JOB_TRACKER_RECIPIENT = 'your-recipient@example.com'
python -m job_tracker daily
```

Alternatively put `{"sender":"...","recipient":"..."}` in
`.tracker\delivery-config.json` (Git-ignored). Environment variables take
precedence. Reuse the same state directory every day. For a full fresh discovery
with **no send**:

```powershell
python -m job_tracker daily --dry-run --workers 8 --timeout 15 --max-pages 8
```

`daily` refreshes all monitored companies and selects only confirmed, verified,
never-notified IDs. A role reopened under a different ID is new; previously
accepted IDs never repeat, and review roles never enter the message. An empty
selection sends nothing. The subject uses the India date:
`New SDE2 Job Openings in India – [DD Mon YYYY] – [N] Jobs`.
HTML uses only "New openings for today", "Strong fits" and "Other openings
aligning", with ranked rows, metadata/technical descriptions and a
list of incomplete/failed portals. A UTF-8 CSV contains the same jobs. CSV
formula prefixes are escaped. No mail MCP attachment encoding is used.

The transport invokes **Windows PowerShell (`powershell.exe`) and Outlook COM**,
using the exact configured sender. The PowerShell source is ASCII, so Windows
PowerShell 5.1 does not require a BOM to parse non-ASCII literals; actual
subject/body values are read as UTF-8 data. Outlook account/security prompts must
be handled by the user; nothing suppresses approvals. Keep the computer, app,
Outlook profile and persistent state available to the daily session.

Before calling Send, the digest membership is durably reserved. Only a matching
Sent Items subject, recipient, per-digest marker and byte-identical CSV attachment
SHA-256 allow `accepted` plus `notified_at` to be recorded. An exception, timeout
or absent Sent Items copy is **unverified**, not a definite failure: the jobs
stay reserved and unnotified, and the next non-dry run checks Sent Items without
sending again. If still unverifiable, delivery stops with an explicit error
instead of blindly duplicating a potentially accepted email. Resolve only after
checking the mailbox/Outbox: definite rejection may use the manual
`not-accepted` outcome below. Source failures are still recorded for the next run.

Delivery request/HTML/CSV files remain under `.tracker\deliveries\<digest-id>`.
Keep these with the database for interrupted-send reconciliation. All local
configuration, receipts and delivery state are private, Git-ignored data.
`--dry-run` performs discovery and export only; it never invokes Outlook, claims
a digest or marks jobs notified. A definite pre-submission failure (for example
an unavailable configured account) is recorded as rejected and can retry after
the next full source refresh; anything after the Send call starts is ambiguous
until verified. Like `run`, `daily` returns `2` for partial
coverage even if its mail outcome succeeded; inspect the stdout `delivery`
field before treating exit code `2` as a send failure.

The test baseline emailed on **2026-11-30** has been reconciled against Sent
Items and the byte-identical 322-row attachment: those IDs are accepted and will
not repeat. The 24 review roles were not marked emailed. This is a local state
fact, not a fresh database default; back up the state before moving the worktree.

## Optional manual mail handoff

The exported `mail_connector_arguments` object contains:
`subject`, `body` (HTML string), `contentType: "HTML"`, and, only when locally
configured, `to`. This matches its `CreateDraftMessage`/
`SendEmailWithAttachments` schemas. An export is a preview, **not a send request**.

After the user chooses a recipient, approves delivery and configures a trusted
mail connector, set `JOB_TRACKER_RECIPIENT` locally, outside source control.
An approved mail runner must follow this protocol:

1. Invoke `python -m job_tracker claim`. It requires a configured recipient,
   reruns all monitored companies, rebuilds the digest from fresh eligibility checks,
   and atomically reserves it as `sending` before returning the payload. `null`
   means nothing to send. Do not send an old `export` or `run` payload.
2. Submit the returned `mail_connector_arguments` exactly once through the
   approved connector. Retain `digest_id` and `idempotency_key`; use provider
   idempotency only if that provider actually supports it.
3. Record a confirmed connector acceptance with its actual receipt/reference:

   ```powershell
   python -m job_tracker resolve DIGEST_ID --outcome accepted --receipt PROVIDER_REFERENCE
   ```

4. For a definitely rejected request, record `--outcome not-accepted`. The next
   verified run can rebuild a retry. For timeout/connection loss/ambiguous
   acceptance, record `--outcome uncertain`; **do not retry blindly**. Reconcile
   with the connector/mailbox, then resolve with the actual outcome. If the
   process ends without recording acceptance, the next operation conservatively
   changes `sending` to `uncertain`. Uncertain jobs are not marked sent or
   automatically resent.

Delivery state is separate from discovery; the tracker never treats an unsent
pending digest as sent. Prefer `daily` for the configured Outlook workflow;
manual handoff is an alternative, not a second sender to run in parallel.

### Fit labels shared by email and website

`strong` is a deliberately narrow technology-overlap tier: a verified confirmed
role with a stated minimum of 1-3 years, score at least 55, an API/distributed
systems signal, and either both C# and .NET or all of TypeScript, React and Node.js
in the posting. All other eligible roles are `aligned`, not excluded. Reasons
quote detected technology signals and stated experience only; these labels are
not probabilities or a claim that every requirement is met.

## Local email scheduling and remaining coverage

The requested future cadence is **09:00 Asia/Kolkata daily**. No OS task, cron
service, GitHub Actions workflow or cloud resource is created by this command.
The owning Project manages the approved native schedule. A Project-local schedule needs the computer/app
running and access to the same persistent state directory. The currently
available cloud automation catalog lacks email capability, so cloud scheduling
alone cannot satisfy delivery.

The scheduled session should invoke `python -m job_tracker daily` from this
worktree with the same local configuration and state, not send a separate email
itself. Blocked/incomplete portals still need adapter improvements; their
coverage note must not be interpreted as no jobs.

## Job Radar website (Firebase Spark)

The public name is **Job Radar**, with an original radar sweep/return mark in
the header and the actual `/job-radar.svg` browser favicon. The existing Hosting
URL, Firebase project identifiers, private membership and stored data are
unchanged by the rebrand.

Within each of the three existing Jobs sections, rows are **newest posted first**.
Only explicit valid ISO dates/timestamps or named-month official dates are used.
Missing, relative, ambiguous or invalid posting dates fall back to the original
first-discovered timestamp and are visibly labelled **Discovered**, with
"Official posting date unavailable"; they are never presented as newly posted.
The section order and membership are unchanged, and Applied remains sorted by
application time, newest first. Fit badges remain visible but no longer override
chronological order within a section.

### Private cloud refresh (no PC or AI credits)

`.github/workflows/refresh.yml` runs plain Python on GitHub-hosted Linux daily
around **09:00 Asia/Kolkata** (`30 3 * * *` UTC), with manual `workflow_dispatch`.
An off-peak **09:47 Asia/Kolkata** backup (`17 4 * * *` UTC) retries a missed or
failed morning refresh. GitHub schedules are best-effort and can be delayed or
dropped; redundant cron entries improve resilience but are not an exact-time
SLA or an independent scheduler. Only default `main` runs them. The owner has
approved public visibility for this repository and its `tracker-state` branch,
including historical tracker/notification state, but not personal contact or
resume information. This does not make the Firebase workspace or application records public.
Never commit credentials, private configuration or application/referral records.

Before installing dependencies or authenticating to Google, scheduled runs read
`refresh-success.json` from the durable state branch. A successful site
refresh completed today at or after 09:00 IST makes the backup skip collection,
authentication and writes. A pre-09:00 refresh does not suppress the morning
refresh; manual dispatch always forces a refresh. The receipt is written only
after a successful site refresh and zero-write resync, then committed atomically
with its SQLite history. A failed refresh retains the previous receipt so the
backup can retry. Invalid/future receipts fail visibly, never silently skip.
The initial receipt is seeded only from a separately verified successful run,
not the time of setup. GitHub's existing single-run concurrency covers the
receipt check as well, so queued triggers see the previous run's committed state.

The workflow uses keyless Google Workload Identity Federation, restricted to
this repository's numeric ID, owner ID, `main` ref and exact refresh workflow.
Its dedicated service account has only Cloud Datastore User. There is no JSON
key, paid Firebase service or LLM at runtime. The masked repository secret
`JOB_TRACKER_OWNER_EMAIL` supplies the intended owner without committing local
delivery configuration.

Each run restores the checksummed `snapshot` directory from the durable
`tracker-state` branch (legacy branches without that directory restore
`tracker.sqlite3.gz`),
runs `python -m job_tracker refresh-sync --workers 8 --timeout 15 --max-pages 8`,
then commits the updated state back without force-pushing. State is not an
evictable Actions cache or expiring artifact. Discovery timestamps, baseline
membership and notified IDs survive; email payloads, receipts and errors are
removed from the cloud copy, and local credential/config files are never copied.
The original PC database is not sanitized or replaced. The snapshot splits the
same sanitized SQLite bytes into fixed 8 MiB parts so Git can delta-compress
changes instead of storing a nearly new gzip stream each run. Its manifest
checks every part and the complete database before atomic restoration. A corrupt
snapshot fails visibly rather than falling back to an older gzip. The first
migration adds one baseline; all previous commits and the old gzip are retained,
not pruned. Working checkout disk use increases to the uncompressed database
size, while future Git growth is substantially smaller. Git history still grows
and should be monitored; nothing deletes discovery or notification history.
On two real same-day snapshots, a local Git thin-pack benchmark measured
298,979 bytes for the chunked update versus 11,306,522 bytes for gzip (97.4%
less), after a 10,558,471-byte initial chunk baseline. This is measured delta
pack size, not a guarantee of GitHub's eventual repository-size accounting.

`refresh-sync` never loads a mail transport. Partial/failed coverage is reported
as a workflow warning, not a claim of complete coverage; previous verified jobs
are retained under the existing complete-enumeration closure rules. An actual
sync/state failure fails the workflow. State is persisted after a sync failure
when restoration succeeded; a hard runner timeout retains the previous state.
The job has single-run concurrency and a 25-minute timeout. A second identical
sync in every run must produce zero writes. Job check timestamps stay in SQLite;
the site uses run metadata so unchanged job documents are not rewritten daily.
Identity-token GET requests have two bounded retries for transient server errors;
permission denials are not retried. Exhausted authentication failures remain
visible failures, with collected history still persisted for the next run.
Structured results include per-company elapsed seconds, HTTP attempts and
explicit throttle/retry wait seconds (`latest-profile.json` locally). These do
not include connection/response time in the wait counter. Eightfold inventories
use their verified employer bootstrap configuration; every inventory page and
required job/application verification remains fresh.
Workers, page limits, pacing and eligibility are unchanged.

The site's cloud Refresh control opens the GitHub Actions page.
Sign in to GitHub and choose **Run workflow**; the site cannot anonymously
dispatch Actions or wake a PC. No GitHub token is embedded in the site.
The old PC email automation is deliberately left unchanged until explicitly
disabled by its owner. Running both collectors can duplicate work and make the
PC's history diverge from the cloud history. Both can also update the site from
different snapshots, including first-discovery dates; choose one authoritative
refresh schedule rather than leaving both enabled indefinitely.

Standard GitHub-hosted runner usage is free for this public repository; this is
not unlimited runtime, concurrency or storage. The existing 25-minute timeout
still applies. Normally one full run and one short skip are expected: at the
measured 15-minute refresh, a one-minute backup skip projects 496 minutes for
31 days, before manual runs, rounding/cleanup and other workflows. Two full
25-minute attempts daily would total 1,550 minutes. Public schedules are disabled
after 60 days without repository activity; successful daily `tracker-state`
commits provide activity, but a long outage can still require manual re-enabling.
Keep paid Actions usage disabled and never attach a payment method for this
tracker. Spark's Firestore quotas also apply. Cloud datacenter portal coverage
may differ from the PC and is recorded per company in each Actions summary.

Latest verified cloud run:
[five-source Playwright follow-up](https://github.com/om306316/AI-Job-Hunting/actions/runs/46573726447)
completed successfully in **14m28s**, with **42 complete / 23 incomplete / 10 failed**.
Confluent now enumerates 11 India keyword hits, honestly incomplete with zero
confirmed matches; Broadcom reached 40 listings before 429 and remains incomplete.
Forcepoint still receives 429, Navi has the documented dynamic-template/client
authorization boundary, and Eternal publishes no public Zomato inventory.
Seven other Workday sources returned 429 before progress in this run; MongoDB
recovered to complete. No repeated run was launched to hide that variability.
The sync made one metadata write and zero job writes; identical cloud resync and
an independent production read-only comparison both proposed zero unchanged
writes. All 9,804 prior discovery timestamps, 322 accepted/baseline IDs and 68
previously open jobs on currently limited sources were preserved. Private
membership and application documents were unchanged. The run rounds to 15
Actions minutes, projected **465 minutes for 31 daily runs**, before manual runs,
retries and other account workflows; the 25-minute timeout is unchanged.

75-company expansion baseline:
[75-company expansion](https://github.com/om306316/AI-Job-Hunting/actions/runs/46567465523)
completed successfully in **14m28s**, with **42 complete / 28 incomplete / 5 failed**.
The 20 new watchlist entries had **6 complete / 11 incomplete / 3 failed**;
none produced a confirmed eligible opening in this run. Complete additions were
Acko, Morgan Stanley, Tower Research Capital, Graviton Research Capital,
Optiver and SIG. The other entries retain exact source/metadata/application
blockers rather than being presented as empty or fully supported inventories.
The original 55 companies improved from 34 / 13 / 8 to **36 / 17 / 2**.

The measured duration rounds to 15 Actions minutes, projected **465 minutes
for 31 daily runs**, before manual runs, retries and other account workflows.
The shared 2,000-minute allowance and 25-minute timeout are unchanged.
Production metadata confirms all 75 companies; the sync changed one metadata
document and zero job documents. Its identical cloud resync and an independent
read-only production comparison both proposed **zero unchanged writes**.
All **9,316** prior discovery timestamps, **322** accepted/baseline IDs and
**70** previously open jobs on currently limited sources survived; the live
site still has **345 known-open jobs**. Private membership and application
documents were unchanged.

Atlassian completed **213** listings with zero confirmed matches. Its five
identifiable India software openings require minima of **5, 5, 8, 7 and 7 years**,
above the unchanged four-year ceiling. The audit fixed employment tokens being
mixed into locations and recognized "7+ years in software engineering";
three potential software listings still lack verified India locations, so
zero confirmed is not a claim that the employer has no suitable hiring.

Previous cloud verification on **2026-12-01 (IST)**:
[four-reader follow-up](https://github.com/om306316/AI-Job-Hunting/actions/runs/46520167671)
completed in **9m16s**, checking all **55 companies: 34 complete, 13 incomplete,
8 failed**. The original 44 changed from the
[migration baseline](https://github.com/om306316/AI-Job-Hunting/actions/runs/46501877295)
of **16 / 20 / 8** to **23 / 13 / 8**; all eleven additions completed in the
real cloud runner. That duration rounds to 10 Actions minutes, or
**310 minutes for 31 daily runs**, against the account's shared 2,000 included
minutes. This is a projection, not a reservation, remaining-quota statement
or latency guarantee. The 25-minute timeout is unchanged.

The new Intuit and ShareChat readers completed **26** and **8** listed jobs,
respectively, with **zero eligible openings** under the unchanged criteria.
Google's India inventory enumerated **237** jobs, but **16** otherwise-in-scope
roles lack explicit full-time evidence, so it remains incomplete. Oracle's
implemented HCM reader encountered **HTTP 502**, also observed locally while
the legacy homepage showed planned maintenance; it is not claimed as working
end-to-end in that run.

The [previous release](https://github.com/om306316/AI-Job-Hunting/actions/runs/46513126825)
reached 37 / 16 / 2, but Adobe, BrowserStack, Expedia and Salesforce encountered
429s in this follow-up, and MongoDB had one 503 application check. Cisco,
Microsoft, NVIDIA and Qualcomm also remain rate-limited. Confluent and Zomato
lack verified company-specific inventories behind their brand redirects; other
unverified portals retain explicit errors. These limitations remain honest,
and comprehensive support is not claimed.
An [earlier repaired run](https://github.com/om306316/AI-Job-Hunting/actions/runs/46510356407)
also succeeded with 31 / 21 / 3, illustrating that coverage is run-specific.

That previous release had **345 known-open jobs**, including retained history, rather than
only the 263 confirmed matches observed in that source run. All 322
notified IDs/baseline memberships and all 9,066 previous-release discovery
timestamps survived. All 78 previously eligible jobs on currently limited sources remained
open. That refresh wrote only one run-metadata document and **zero job
documents**; its identical follow-up sync and an independent read-only production
comparison both found **zero unchanged writes**. No email was invoked.
An earlier identity-endpoint timeout failed visibly while still persisting
the database; bounded authentication retries remain tested.

Hosting: https://opening-room-om306316.web.app/ (dedicated project
`opening-room-om306316`, standard free-tier Firestore in `asia-south1`).
The deployed sign-in shell and approved-account rules are live. Google sign-in must
be enabled in that project's Authentication console and admin credentials must
be configured before the first production sync; an empty, unseeded database
does not grant access to anyone. Owner login and the production application
round-trip must be checked after setup, not inferred from emulator results.

The dark-first, responsive React site in `site` uses Firebase Google sign-in,
Firestore listeners and Firebase Hosting. Nothing runs in a paid cloud service.
The Google account configured in the admin-written `privateConfig/owner`
document and explicitly approved viewers may read jobs/history. Rules additionally
require verified email and the Google sign-in provider. Unlisted accounts and unauthenticated
visitors cannot read the data. The site and Hosting responses specify noindex.
Firebase web config is public project configuration, not an admin credential.

The Jobs tab has exactly three disjoint sections: **New openings for today**,
**Strong fits**, **Other openings aligning**. New means first discovered on the
current Asia/Kolkata calendar day, excluding the existing emailed baseline.
The baseline is the membership of the earliest accepted digest, not a stale CSV
and not every job seen on the first day. Current confirmed, active jobs seed the
site; missing roles on incomplete/failed sources are preserved. An absent role
is closed only by complete inventory enumeration; applied rows remain accessible
with their closed badge. Refresh is additive/idempotent and never deletes history.

The application-status buttons offer **Not applied**, **Applied** (direct),
**Referral applied**, and **Both**, separately from the official external Apply
link. The status colours are slate (Not applied), green (Applied), violet (Referral
applied), and teal (Both); Remove listing is amber and the external Apply action
stays blue. The selected status is filled; selecting it again makes no write.
Both shares one persistent record across the Applied and Referral applied tabs; legacy records
default to direct applications. Changing the method preserves application
timestamps and rejection outcomes. Resetting clears those fields, and Undo
recreates their server timestamps. Tracking never applies externally or contacts
referrers. The rejection toggle is reversible, with its own server timestamp and
distinct styling. All dates/times are displayed in Asia/Kolkata. A toast offers
Undo after application-status changes. Motion is limited to opacity/transforms,
initial row animation is capped, and reduced-motion preferences disable it.
Search, status buttons and tabs support the keyboard; `/` focuses search.
The light theme uses blue accents on cool slate surfaces; the dark theme is true
OLED black (#000000) with neutral grey borders and text, keeping the blue Apply
accent, including the browser icon and theme colour. Tracking buttons have at least 44px touch targets.
Additional read-only Google viewers can be explicitly listed by an administrator
in `privateConfig/viewers`, using an `emails` array of exact addresses. Both
owner and viewers must have verified Google identities. Viewers can read Jobs,
Applied and Referral applied, search and filter, but cannot change application/rejection status,
request refreshes, change membership, or gain Firebase/GitHub administration.
The client reads only the owner record to determine its editing role; membership
lists remain unreadable to clients. Rules enforce every write independently of
the UI. Normal tracker sync updates the separate owner record and never
overwrites viewer membership. Real addresses belong only in private server
configuration, not this repository or the web bundle.
The Jobs list has Company, Location and Posted filters above its columns.
Company/location choices come from actual openings; each location in a
multi-location job can match independently. Filters combine with search across
all three unchanged sections without changing newest-first ordering. Posted
uses only the official posting date: Today, Last 7 days and Last 30 days use
inclusive Asia/Kolkata calendar days and exclude future/unknown dates. Jobs with
unknown posting dates remain visible with no time filter; discovery dates are
never substituted by this filter. Reset filters
also clears search. The controls stack on mobile and support the keyboard;
Both application tabs retain search and newest-first application-time ordering.
The **Search job ID or title** field (shortcut `/`) matches partial job IDs and
displayed title headings case-insensitively after trimming and collapsing
whitespace. A displayed `#` prefix is optional, and queries containing digits
also match IDs regardless of separators (`J0326 2054` finds `J0326-2054`).
Company, location and skills still match. Clear search (×) or Escape restores
the tab while keeping Company, Location and Posted selections. Search only filters
the view and is available to read-only viewers.

On desktop, posted and discovered dates use a compact column so Apply / Track
has room for the actions. **Apply on official site** and the owner-only
**Remove listing** sit side by side above the tracking buttons. Statuses share
one row when space allows and wrap into two rows on narrow cards. Remove listing
immediately removes that exact opening from the workspace's Jobs list. The separate `openingDismissals` record
persists across reloads and normal tracker refreshes; a different job ID is not
hidden. The toast offers Undo. This is a workspace dismissal, not a claim that
the employer closed the role: no tracker/discovery/job records are deleted or
changed, and Applied/Referral/Both history stays available. Read-only viewers
see the same filtered openings but cannot dismiss or restore them. Dismissals
are user-owned and never written by tracker sync. Loading them adds one small
collection listener (minimum one read when empty), without extra refresh writes.

**Hide** sits immediately right of the Company filter (owner only; disabled
while All companies is selected). It keeps the selected company out of Jobs —
current and future listings, counts and the Company/Location choices — until
**Show** is pressed in the compact **Hidden companies** list, which also says how
many openings each hidden company currently has. Hiding resets Company to All
companies but keeps search, Location and Posted. The preference is one
`companyHides/{sha256(company name)}` record with the name and a server
timestamp; rules require that exact content key so names containing `/` work
and duplicates cannot exist. It is applied only when rendering Jobs: no job,
discovery, application or dismissal records change, Applied/Referral history
stays visible, and showing a company again does not restore individually
removed listings. Both actions offer Undo. Read-only viewers see the same
filtered Jobs and the hidden list but cannot hide or show companies. Tracker
sync never writes `companyHides`; monitoring and notifications are unaffected.

The search box and filters share one toolbar. Search comes first: on desktop it
sits immediately left of a compact Company selector, followed by Hide, Location,
Posted and Reset. On mobile they stack in that order. On Applied and Referral
applied, the toolbar shows search only. Company and Location open bounded,
viewport-aware popups with their own search box. They support ArrowUp/Down,
Enter, typeahead, Escape (returns to the selector) and Tab (moves on). Long
company names are truncated in the selector but shown in full in its tooltip and
list. Posted is a short fixed list. The pickers use `@radix-ui/react-popover`,
`@radix-ui/react-select` and `cmdk` (all MIT). The summary cards and option rows
are adapted from the archived MIT-licensed
[assistant-ui/tool-ui](https://github.com/assistant-ui/tool-ui); see
[`site/THIRD_PARTY_NOTICES.md`](site/THIRD_PARTY_NOTICES.md). Animations are
short and are disabled under `prefers-reduced-motion`.

A faint accent glow and dot grid sit behind the header only, in both themes.
They are CSS layers that ignore clicks and fade out before the listings, which
stay on solid surfaces.

The workspace shows **Daily encouragement** to the right of the job tabs and
tracking instructions, or below the instructions on narrow screens. Before the
workspace is ready (including on the sign-in page), the quote appears below the
header instead. The list in `site/src/quotes.ts` mixes lines credited as
“Job Radar original” with
public-domain sayings by Lao-tzu, Confucius, the Bhagavad Gita, Seneca,
Epictetus, Shakespeare, Franklin, Samuel Johnson, Emerson, Thoreau, Booker T.
Washington, Tagore, Vivekananda and Helen Keller. No two sayings fall on
consecutive days. Each saying shows its author, work, passage and translator,
and links to the public-domain text on Project Gutenberg or Wikisource. Every
saying was checked word for word against that text, allowing only for quote
marks, dashes, line breaks and trailing punctuation. Well-known quotes that the
sources do not support were left out, for example Gandhi's "Be the change" and
Aristotle's "We are what we repeatedly do".

The line is picked locally by the India Standard Time calendar day, so every
viewer sees the same one all day. It changes at IST midnight while the page is
open, and also when a sleeping or background tab is reopened. No quote service,
database write or schedule is involved.

### Configure and deploy a dedicated free project

Use a **new Firebase Spark project**, not an existing app's database/ruleset.
Do not enable billing. Create the default Firestore database, enable Google
sign-in in Authentication and register a Web app. Copy its public config to
`site\public\config.json` using `config.example.json` as the shape. Enable the
Hosting domain in Authentication's authorized domains. Keep admin credentials
outside the repository and refer to them through `GOOGLE_APPLICATION_CREDENTIALS`.
Grant the sync identity only the required Firestore data permissions; do not
give the browser admin credentials or expose them through `VITE_*` variables.

Put `{"project_id":"YOUR_PROJECT","owner_email":"YOUR_GOOGLE_EMAIL"}` in private
`.tracker\site-config.json`, or set `JOB_TRACKER_FIREBASE_PROJECT` and
`JOB_TRACKER_OWNER_EMAIL`. The first sync seeds the admin-written owner allowlist.
Google sign-in alone does not grant database access. If bootstrap has not run,
an authorized project administrator can create collection `privateConfig`,
document `owner`, with one field `email` (Firestore **string**) set to the
intended owner's exact Google email. This only repairs the allowlist; it does
not seed jobs or configure future PC sync credentials. Never open the rules or
allow browser self-enrollment to work around missing bootstrap. The UI offers
**Retry workspace** after an administrator fixes access and distinguishes
loading/access failures/unseeded setup from a successful empty search.

```powershell
python -m pip install -r requirements-site.txt
$env:GOOGLE_APPLICATION_CREDENTIALS = 'C:\Private\tracker-service-account.json'
python -m job_tracker sync --dry-run
python -m job_tracker sync
Set-Location site
npm ci
npm run build
npx firebase deploy --project YOUR_PROJECT --only firestore:rules,hosting
```

`sync` pushes the persisted snapshot; it does not fetch portals or send mail.
Deterministic SHA-256 company/ID document keys avoid duplicates. It compares
remote documents before writing, so syncing the same snapshot twice makes no
additional writes. Tracker-owned records are in `trackerJobs`/`trackerMeta`;
user-owned application records are separate in `applications`. Sync never writes
or deletes `applications`. Firestore rules deny browser writes to tracker data
and enforce an exact application-field shape, real job reference and server
timestamps. Keep using the same SQLite database to retain discovery/baseline dates.
The first optimized sync reconciles the whole jobs collection and advertises
`syncSchema: 1` only when all records have an explicit boolean `closed` field.
Later syncs and browser listeners query open jobs, avoiding accumulated closed
history reads. Closed records are never deleted; the browser separately listens
to applied job IDs missing from the open query, preserving closed Applied,
Referral applied and Both rows. Same-ID reopening remains supported. Legacy
metadata keeps full collection loading until migration is safe. Sync reports
logical document reads and proposed/actual writes; these counters are not a
Firebase billing export and exclude rule-dependent reads and reconnects.

`python -m job_tracker daily` now performs **one full source refresh**, then
independently attempts site sync and Outlook delivery. stdout reports `sinks.site`
and `sinks.email`; stderr names each failure. Exit `1` means at least one sink
or operation failed, `2` means sources are incomplete/failed but sinks did not
fail, and `0` means both sinks and source coverage completed. A site/auth failure
does not stop email; an email failure does not stop site sync. `--dry-run`
performs no site writes or sends. Until site config/admin credentials exist,
the site sink reports its setup error explicitly while email still runs.

### Optional PC refresh worker

```powershell
python -m job_tracker worker
python -m job_tracker worker --once
```

This is a foreground command, not an installed service or schedule. The site
Refresh button writes only a timestamp request, never a shell command. The worker
polls at most once per minute by default, refreshes all companies, then syncs
without sending email. It retains source coverage failures for subsequent runs.
Without a running worker, the site honestly shows "Waiting for the tracker on
your PC"; it cannot wake a sleeping/offline machine. The existing native morning
automation can continue calling `daily`. A local worker has no automatic startup.
Default polling reads two small documents per minute; migrated sync reads open
jobs and writes only changed records. Monitor Spark's free quotas.

### Local verification

Install Java 21+ locally for Firestore emulation; set `JAVA_HOME`/`PATH` for the
test process. No production project or real email is used by emulator tests.

```powershell
python -m unittest discover -s tests -q
Set-Location site
npm ci
npx playwright install chromium
npm run build
npm run test:emulators
```

The UI test uses the private `.tracker\site-seed.json` real-job snapshot exported
from SQLite for previews; it never imports that data into a production project.
It checks section membership, status/Undo, rejection persistence, mobile layout,
dark default under a light OS preference, reduced motion and waiting-for-PC
status. Rules tests deny unauthenticated/non-owner reads and tracker-field writes.
Screenshots are saved to `.tracker\screenshots`, outside Git. Tests require local
ports 5173/8080/9099 to be free and stop their helpers afterward.