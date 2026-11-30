# India SDE2 job opening tracker

A read-only, official-source tracker for India full-time mid-level software,
backend, full-stack and platform engineering roles. Python 3.9+ and its standard
library are sufficient; no hosted service, API key, LLM, mail provider, or
dependency installation is required.

**This is an implementation, not an activated daily automation. No schedule,
email delivery, recipient, or hosting has been configured. All 44 companies are
checked on every run, but complete source support is not yet available for every
company. Incomplete/failed coverage is never reported as "no openings."**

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
python -m job_tracker run --workers 8 --timeout 10 --max-pages 8
```

Every run still dispatches all 44 companies, even when one portal fails.
Retries apply to transient HTTP/network failures, not access restrictions.

## Sources and coverage limits

`job_tracker\companies.py` is the complete 44-company registry, including every
company in the requested list. Source pages are only discovery seeds unless a
working official adapter is identified.

Live-read, employer-identified Greenhouse feeds are configured for **Stripe,
Airbnb, Databricks, MongoDB, Cloudflare, Rubrik, Razorpay, and Groww**. Freshworks'
official career page links to its **SmartRecruiters** board, whose listing and
detail APIs were read live. **Amazon's official search API** was read live;
`country=IND` is the verified India filter (the similarly named `country[]`
parameter does not filter correctly). These adapters check pagination/counts,
employer identity, metadata, and candidate application pages. Feed availability
does not mean every record supplies enough evidence to qualify.

The remaining portals use read-only official HTML/JSON-LD discovery, including
published ATS links. Lever, Ashby, and Workday readers are implemented and tested;
they are **not claimed as live-confirmed company coverage** unless a run actually
discovers and completes that board. Workday and SmartRecruiters enumerate all
listing pages and fetch details for potentially relevant software titles.
Generic HTML discovery follows a bounded set of career/detail links but
**always marks coverage incomplete**, because server HTML cannot prove that a
JavaScript portal's full inventory was retrieved.

Live validation encountered dynamic portals without machine-readable listings,
Postman's TLS failure, NVIDIA's changing Workday pagination total, and
cross-company/domain redirects for Confluent, Swiggy, and Zomato. These are
recorded as failed/incomplete, not supported empty sources. The latest actual
per-company result is in `.tracker\latest-coverage.json`; historic results remain
in SQLite. Additional verified official portal adapters are required before
claiming comprehensive coverage of all 44 companies.

Third-party aggregators are not used for job records. Public job content is data,
not agent instructions. HTTPS, company/ATS host restrictions, bounded requests,
pagination repetition checks, and explicit schema errors prevent silent
fallbacks to unsupported endpoints.

## Eligibility and verification

Only explicit India locations/country or India-specific remote eligibility are
admitted. "Remote" alone and an India mention in company-description text do not
establish a location. Preferred cities rank higher; other confirmed India
locations are permitted.

Titles/level metadata exclude internships, graduates, SDE1/entry-level,
senior/staff/principal/lead, architects, and management. SDE2/Software Engineer II
and equivalent explicit level evidence are accepted; unlevelled titles require
an explicit mid-level/intermediate statement, approximately 3-6 years, component
design/ownership and delivery/testing evidence. **Years alone never establish
equivalence.** Ambiguous levels and missing full-time evidence are excluded,
even if that reduces recall. Minimums above the mid-level range are excluded.

For an otherwise eligible candidate, a fresh official application page must
contain the exact role heading or matching JobPosting identity, the job ID,
and application/form evidence, without closure/deadline signals. A 200 response
or a redirect to a generic listing is insufficient. Application verification
errors make coverage incomplete. Unknown experience, posting/update date,
work arrangement, or description remain unavailable; discovery timestamps are
never substituted for posting dates.

## Persistence and digest

SQLite keeps company/job ID, canonical official URL and URL history, first
discovery, last check/verification, eligibility evidence/rejection, activity,
notification state, run history and per-company coverage. Company+job ID is the
primary identity; tracking parameters are removed while identity parameters
such as `gh_jid` are retained. Duplicate observations are merged, conflicting
identities fail explicitly, and accepted IDs never renotify after updates or
reopening. A genuinely new ID is new, including a reused canonical URL.

Only complete enumeration can mark absent historical jobs inactive.
Failed/incomplete sources preserve history. One OS file lock protects each
state directory against concurrent operations; SQLite transactions and FULL
synchronous writes protect durable state. Interrupted runs are recorded.

When there are newly eligible, live-verified and unnotified jobs, the tracker
creates a durable pending outbox digest. No jobs means no digest/no email.
Pending digests are rebuilt from current verified results on a subsequent run,
so stale or newly ineligible jobs are not silently retained. Pending and
definitely-rejected jobs may retry after revalidation; accepted or uncertain
deliveries remain reserved.

Generated, Git-ignored outputs:

* `.tracker\tracker.sqlite3`: durable jobs, coverage, runs and outbox.
* `.tracker\latest-coverage.json`: actual latest run/coverage/outbox summary.
* `.tracker\pending-digest.json`: durable digest metadata plus mail-tool arguments.
* `.tracker\pending-digest.html`: HTML preview, present only for a pending digest.

The subject is `New SDE2 Job Openings in India – [Date] – [Number of Jobs]`,
using the India calendar date. The HTML leads with totals, represented
companies, relevant roles and backend/full-stack highlights, then the required
Company / Job Title / Location / Experience / Posted Date / Job ID / Apply Link
table, work arrangements, concise technical descriptions and eligibility
evidence. All source text and link attributes are escaped. The first baseline
is labelled **newly discovered, not necessarily newly posted**.

## Mail handoff contract - not enabled

No code sends mail or imports a provider SDK. The configured Copilot mail
connector accepts the exported `mail_connector_arguments` object:
`subject`, `body` (HTML string), `contentType: "HTML"`, and, only when locally
configured, `to`. This matches its `CreateDraftMessage`/
`SendEmailWithAttachments` schemas. An export is a preview, **not a send request**.

After the user chooses a recipient, approves delivery and configures a trusted
mail connector, set `JOB_TRACKER_RECIPIENT` locally, outside source control.
An approved mail runner must follow this protocol:

1. Invoke `python -m job_tracker claim`. It requires a configured recipient,
   reruns all 44 companies, rebuilds the digest from fresh eligibility checks,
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
pending digest as sent. This implementation performed **no mail operations**.

## Remaining activation decisions

The requested future cadence is **09:00 Asia/Kolkata daily**. No OS task, cron
service, GitHub Actions workflow, cloud resource or native schedule was created.
The owning Project must obtain the hosting decision and provision an approved
native schedule afterward. A Project-local schedule needs the computer/app
running and access to the same persistent state directory. The currently
available cloud automation catalog lacks email capability, so cloud scheduling
alone cannot satisfy delivery.

Before activation: choose hosting and durable state location, finish/verify
blocked source adapters, choose recipient, connect/approve mail delivery, and
wire the claim/acceptance-reconciliation contract to that native schedule.