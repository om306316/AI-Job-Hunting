import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { GoogleAuthProvider, onAuthStateChanged, signInWithCredential, signInWithPopup, signOut, type User } from "firebase/auth";
import { collection, deleteDoc, doc, onSnapshot, query, runTransaction, serverTimestamp, setDoc, where, type Timestamp } from "firebase/firestore";
import { connect, type Connection } from "./firebase";
import { newestFirst, openingDate } from "./dates";
import { companyHideKey, currentOpening, emptyFilters, indiaDay, jobLocations, matchesJobFilters, matchesJobSearch } from "./filters";
import { dailyQuote } from "./quotes";
import { StatsDisplay } from "./components/StatsDisplay";
import { ChoiceSelect, OptionPicker } from "./components/OptionPicker";
import { ChevronIcon, HideIcon, SearchIcon, SparkIcon, ThemeIcon } from "./components/icons";
import "./style.css";

type Job = {
  id: string; company: string; jobId: string; title: string; applyUrl: string;
  location: string; experience: string; posted: string; arrangement: string;
  description: string; fit: "strong" | "aligned"; fitReasons: string[];
  fitScore: number; skills: string[]; foundOn: string; firstDiscovered?: string; baseline: boolean; closed: boolean; monitoringRemoved?: boolean;
};
type Method = "direct" | "referral" | "both";
type Application = { applied: boolean; appliedAt: Timestamp | null; rejectionReceived: boolean; rejectedAt: Timestamp | null; method?: Method };
const methodOf = (application?: Application): Method => application?.method || "direct";
const methodLabel = (method: Method) => method === "both" ? "Both" : method === "referral" ? "Referral applied" : "Applied";
type CompanyHide = { key: string; company: string };
type Meta = { lastRefreshed?: string; complete?: number; companies?: number; limitations?: string[]; refreshState?: string; lastRequest?: string; refreshMode?: string; manualRefreshUrl?: string };
const emptyApplication = (): Application => ({ applied: false, appliedAt: null, rejectionReceived: false, rejectedAt: null });
const today = () => indiaDay();
function formatTime(value?: string | Timestamp | null) {
  if (!value) return "Unavailable";
  const date = typeof value === "string" ? new Date(value) : value.toDate();
  return new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }).format(date) + " IST";
}
const openingsLabel = (count: number) => `${count} ${count === 1 ? "opening" : "openings"}`;
const postedChoices = [
  { value: "0", label: "Any time" }, { value: "1", label: "Today (IST)" },
  { value: "7", label: "Last 7 days" }, { value: "30", label: "Last 30 days" },
];
function App() {
  const [connection, setConnection] = useState<Connection>();
  const [user, setUser] = useState<User | null>(null);
  const [canEdit, setCanEdit] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [applications, setApplications] = useState<Record<string, Application>>({});
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const [companyHides, setCompanyHides] = useState<CompanyHide[]>([]);
  const [companyBusy, setCompanyBusy] = useState(false);
  const [meta, setMeta] = useState<Meta>({});
  const [requested, setRequested] = useState<Timestamp | null>(null);
  const [tab, setTab] = useState<"jobs" | "applied" | "referral">("jobs");
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState(emptyFilters);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [workspaceError, setWorkspaceError] = useState("");
  const [workspaceAttempt, setWorkspaceAttempt] = useState(0);
  const [pending, setPending] = useState<Set<string>>(new Set());
  const [leaving, setLeaving] = useState<Set<string>>(new Set());
  const [toast, setToast] = useState<{ text: string; undo?: () => Promise<void> }>();
  const [day, setDay] = useState(today);
  const searchInput = useRef<HTMLInputElement>(null);
  const companySelect = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (filters.company && companyHides.some(hide => hide.company === filters.company)) setFilters(f => ({ ...f, company: "" }));
  }, [filters.company, companyHides]);
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (event.key === "/" && !(event.target instanceof HTMLInputElement)
          && !(event.target instanceof HTMLTextAreaElement) && !(event.target instanceof HTMLSelectElement)
          && !(event.target instanceof Element && event.target.closest('[role="combobox"], [role="listbox"]'))) {
        event.preventDefault(); searchInput.current?.focus();
      }
    };
    addEventListener("keydown", shortcut);
    return () => removeEventListener("keydown", shortcut);
  }, []);
  useEffect(() => {
    // Intervals pause or throttle in background/suspended tabs, so re-read the IST day on resume too.
    const sync = () => setDay(today());
    const resume = () => { if (document.visibilityState === "visible") sync(); };
    const timer = setInterval(sync, 60_000);
    document.addEventListener("visibilitychange", resume);
    addEventListener("pageshow", sync);
    addEventListener("focus", sync);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", resume);
      removeEventListener("pageshow", sync);
      removeEventListener("focus", sync);
    };
  }, []);
  useEffect(() => {
    let stop: (() => void) | undefined, disposed = false;
    connect().then(c => {
      if (disposed) return;
      setConnection(c);
      stop = onAuthStateChanged(c.auth, value => { setUser(value); setAuthReady(true); });
    }).catch(e => { setError(String(e.message)); setAuthReady(true); });
    return () => { disposed = true; stop?.(); };
  }, []);
  useEffect(() => {
    setJobs([]); setApplications({}); setDismissed(new Set()); setCompanyHides([]); setMeta({}); setRequested(null); setCanEdit(false); setError(""); setToast(undefined); setLoading(true); setWorkspaceError("");
    if (!user || !connection) return;
    const confirmed = new Set<string>();
    let readFailed = false, disposed = false;
    const ready = (name: string, fromCache: boolean) => {
      if (!fromCache) confirmed.add(name);
      if (!disposed && !readFailed && confirmed.size === 7) setLoading(false);
    };
    const failed = (e: Error) => {
      if (disposed) return;
      readFailed = true;
      setWorkspaceError("Signed in, but the private workspace could not be loaded. The tracker administrator may need to finish owner access and the first sync. " + e.message);
      setLoading(false);
    };
    let stopJobs: (() => void) | undefined, openOnly: boolean | undefined;
    let rows: Job[] = [], appRows: Record<string, Application> = {};
    let haveJobs = false, haveApplications = false, jobsFromServer = false;
    const closedRows = new Map<string, Job>(), closedStops = new Map<string, () => void>();
    const closedFromServer = new Set<string>();
    const reconcileJobs = () => {
      if (disposed || !haveJobs || !haveApplications) return;
      const visible = new Set(rows.map(row => row.id));
      const wanted = new Set(openOnly ? Object.keys(appRows).filter(id => appRows[id].applied && !visible.has(id)) : []);
      for (const [id, stop] of closedStops) {
        if (!wanted.has(id)) {
          stop(); closedStops.delete(id); closedRows.delete(id); closedFromServer.delete(id);
        }
      }
      for (const id of wanted) {
        if (!closedStops.has(id)) {
          closedStops.set(id, onSnapshot(doc(connection.db, "trackerJobs", id), { includeMetadataChanges: true }, snapshot => {
            if (disposed) return;
            if (snapshot.exists()) closedRows.set(id, { ...snapshot.data(), id } as Job);
            else closedRows.delete(id);
            if (!snapshot.metadata.fromCache) closedFromServer.add(id);
            reconcileJobs();
          }, failed));
        }
      }
      setJobs([...rows, ...Array.from(closedRows.values()).filter(row => !visible.has(row.id))]);
      if (jobsFromServer && Array.from(wanted).every(id => closedFromServer.has(id))) ready("jobs", false);
      else confirmed.delete("jobs");
    };
    const stops = [
      onSnapshot(doc(connection.db, "privateConfig", "owner"), { includeMetadataChanges: true }, snapshot => {
        setCanEdit(snapshot.data()?.email === user.email); ready("access", snapshot.metadata.fromCache);
      }, failed),
      onSnapshot(collection(connection.db, "applications"), { includeMetadataChanges: true }, snapshot => {
        appRows = Object.fromEntries(snapshot.docs.map(d => [d.id, d.data() as Application]));
        haveApplications = true; setApplications(appRows); reconcileJobs();
        ready("applications", snapshot.metadata.fromCache);
      }, failed),
      onSnapshot(collection(connection.db, "openingDismissals"), { includeMetadataChanges: true }, snapshot => {
        setDismissed(new Set(snapshot.docs.map(d => d.id)));
        ready("dismissals", snapshot.metadata.fromCache);
      }, failed),
      onSnapshot(collection(connection.db, "companyHides"), { includeMetadataChanges: true }, snapshot => {
        setCompanyHides(snapshot.docs.map(d => ({ key: d.id, company: d.data().company }))
          .filter((hide): hide is CompanyHide => typeof hide.company === "string" && !!hide.company));
        ready("companyHides", snapshot.metadata.fromCache);
      }, failed),
      onSnapshot(doc(connection.db, "trackerMeta", "status"), { includeMetadataChanges: true }, snapshot => {
        const data = snapshot.data() || {};
        setMeta(data); ready("meta", snapshot.metadata.fromCache);
        const nextOpenOnly = data.syncSchema === 1;
        if (nextOpenOnly !== openOnly) {
          stopJobs?.(); openOnly = nextOpenOnly; haveJobs = false; jobsFromServer = false;
          const jobs = collection(connection.db, "trackerJobs");
          stopJobs = onSnapshot(openOnly ? query(jobs, where("closed", "==", false)) : jobs,
            { includeMetadataChanges: true }, snapshot => {
              rows = snapshot.docs.map(d => ({ ...d.data(), id: d.id }) as Job);
              haveJobs = true; jobsFromServer = !snapshot.metadata.fromCache; reconcileJobs();
            }, failed);
        }
      }, failed),
      onSnapshot(doc(connection.db, "refreshRequests", "current"), { includeMetadataChanges: true }, snapshot => {
        setRequested(snapshot.data()?.requestedAt || null); ready("request", snapshot.metadata.fromCache);
      }, failed),
    ];
    return () => {
      disposed = true; stops.forEach(stop => stop()); stopJobs?.();
      closedStops.forEach(stop => stop());
    };
  }, [connection, user, workspaceAttempt]);
  async function login() {
    if (!connection) return;
    setError("");
    try {
      if (connection.emulator) {
        const credential = GoogleAuthProvider.credential(JSON.stringify({ sub: "local-owner", email: "owner@example.com", email_verified: true }));
        await signInWithCredential(connection.auth, credential);
      } else await signInWithPopup(connection.auth, new GoogleAuthProvider());
    } catch (e) { setError((e as Error).message); }
  }
  async function update(job: Job, method: Method | null) {
    if (!canEdit) { setError("Only the workspace owner can edit application status."); return; }
    if (!connection || pending.has(job.id)) return;
    const ref = doc(connection.db, "applications", job.id);
    let previous = emptyApplication();
    setPending(s => new Set(s).add(job.id));
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) setLeaving(s => new Set(s).add(job.id));
    try {
      await new Promise(resolve => setTimeout(resolve, matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 160));
      await runTransaction(connection.db, async transaction => {
        previous = (await transaction.get(ref)).data() as Application || emptyApplication();
        transaction.set(ref, method === null ? emptyApplication() : previous.applied
          ? { ...previous, method }
          : { applied: true, method, appliedAt: serverTimestamp(), rejectionReceived: false, rejectedAt: null });
      });
      setToast({ text: method ? `Marked ${methodLabel(method)} in this tracker only.` : "Moved back to your openings. Application status and rejection cleared.", undo: async () => {
        await runTransaction(connection.db, async transaction => {
          const current = (await transaction.get(ref)).data() as Application | undefined;
          if (!current || current.applied !== (method !== null) || (method && methodOf(current) !== method)
              || (method && !previous.applied && current.rejectionReceived)) {
            throw new Error("This application has changed. Choose its method again instead.");
          }
          if (method && previous.applied) {
            // Undo only the method, not any outcome recorded since that change.
            transaction.set(ref, { ...current, method: methodOf(previous) });
          } else {
            // Reapplying after a reset requires new server timestamps.
            transaction.set(ref, previous.applied
              ? { ...previous, appliedAt: serverTimestamp(), rejectedAt: previous.rejectionReceived ? serverTimestamp() : null }
              : emptyApplication());
          }
        });
        setToast({ text: "Change undone." });
      } });
    } catch (e) { setError("Could not save application status: " + (e as Error).message); }
    finally {
      setPending(s => { const next = new Set(s); next.delete(job.id); return next; });
      setLeaving(s => { const next = new Set(s); next.delete(job.id); return next; });
    }
  }
  async function rejection(job: Job) {
    if (!canEdit) { setError("Only the workspace owner can edit application status."); return; }
    if (!connection || pending.has(job.id)) return;
    setPending(s => new Set(s).add(job.id));
    try {
      const ref = doc(connection.db, "applications", job.id);
      await runTransaction(connection.db, async transaction => {
        const previous = (await transaction.get(ref)).data() as Application | undefined;
        if (!previous?.applied) throw new Error("Mark this application before recording an outcome.");
        transaction.set(ref, {
          ...previous, rejectionReceived: !previous.rejectionReceived,
          rejectedAt: previous.rejectionReceived ? null : serverTimestamp(),
        });
      });
    } catch (e) { setError("Could not save rejection status: " + (e as Error).message); }
    finally { setPending(s => { const next = new Set(s); next.delete(job.id); return next; }); }
  }
  async function dismissOpening(job: Job) {
    if (!canEdit) { setError("Only the workspace owner can remove an opening."); return; }
    if (!connection || pending.has(job.id)) return;
    const ref = doc(connection.db, "openingDismissals", job.id);
    setPending(s => new Set(s).add(job.id));
    try {
      await setDoc(ref, { dismissedAt: serverTimestamp() });
      setToast({ text: "Removed from your openings, not from tracker history.", undo: async () => {
        await deleteDoc(ref);
        setToast({ text: "Opening restored to your list." });
      } });
    } catch (e) { setError("Could not remove opening: " + (e as Error).message); }
    finally { setPending(s => { const next = new Set(s); next.delete(job.id); return next; }); }
  }
  // A workspace preference applied at render time: job, application and dismissal records are never touched.
  async function hideCompany(company: string) {
    if (!canEdit) { setError("Only the workspace owner can hide a company."); return; }
    if (!connection || !company || companyBusy) return;
    setCompanyBusy(true);
    try {
      const ref = doc(connection.db, "companyHides", await companyHideKey(company));
      await setDoc(ref, { company, hiddenAt: serverTimestamp() });
      setFilters(f => f.company === company ? { ...f, company: "" } : f);
      companySelect.current?.focus();
      setToast({ text: `${company} hidden from Jobs. Applications and removed listings are unchanged.`, undo: async () => {
        await deleteDoc(ref);
        setToast({ text: `${company} is back in Jobs.` });
      } });
    } catch (e) { setError("Could not hide company: " + (e as Error).message); }
    finally { setCompanyBusy(false); }
  }
  async function showCompany(hide: CompanyHide) {
    if (!canEdit) { setError("Only the workspace owner can show a hidden company."); return; }
    if (!connection || companyBusy) return;
    const ref = doc(connection.db, "companyHides", hide.key);
    setCompanyBusy(true);
    try {
      await deleteDoc(ref);
      companySelect.current?.focus();
      setToast({ text: `${hide.company} is back in Jobs. Individually removed listings stay removed.`, undo: async () => {
        await setDoc(ref, { company: hide.company, hiddenAt: serverTimestamp() });
        setToast({ text: `${hide.company} hidden from Jobs again.` });
      } });
    } catch (e) { setError("Could not show company: " + (e as Error).message); }
    finally { setCompanyBusy(false); }
  }
  async function refresh() {
    if (!canEdit) { setError("Only the workspace owner can request a refresh."); return; }
    if (!connection) return;
    try { await setDoc(doc(connection.db, "refreshRequests", "current"), { requestedAt: serverTimestamp() }); }
    catch (e) { setError("Could not request refresh: " + (e as Error).message); }
  }
  function theme() {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next; localStorage.setItem("opening-theme", next);
  }
  const hiddenCompanies = new Set(companyHides.map(hide => hide.company));
  const listed = jobs.filter(j => currentOpening(j) && !j.closed && !applications[j.id]?.applied && !dismissed.has(j.id));
  const open = listed.filter(j => !hiddenCompanies.has(j.company));
  const hiddenOpenings = listed.length - open.length;
  const hiddenList = [...companyHides].sort((a, b) => a.company.localeCompare(b.company));
  const applied = jobs.filter(j => applications[j.id]?.applied);
  const directApplied = applied.filter(j => methodOf(applications[j.id]) !== "referral");
  const referralApplied = applied.filter(j => methodOf(applications[j.id]) !== "direct");
  const isNew = (j: Job) => j.foundOn === day && !j.baseline;
  const searching = !!search.trim();
  const matches = (j: Job) => matchesJobSearch(j, search);
  const filteredOpen = open.filter(j => matches(j) && matchesJobFilters(j, filters, day));
  const tabApplications = tab === "applied" ? directApplied : referralApplied;
  const companies = [...new Set([...open.map(j => j.company), filters.company].filter(company => company && !hiddenCompanies.has(company)))].sort((a,b) => a.localeCompare(b));
  const locations = [...new Set([...open.flatMap(j => jobLocations(j.location)), filters.location].filter(Boolean))].sort((a,b) => a.localeCompare(b));
  const hasFilters = !!(filters.company || filters.location || filters.postedDays);
  const filtered = searching || (tab === "jobs" && hasFilters);
  const sort = newestFirst;
  const sections: [string, Job[], string][] = tab !== "jobs"
    ? [[tab === "applied" ? "Applied" : "Referral applied", tabApplications.filter(matches).sort((a,b) => (applications[b.id]?.appliedAt?.toMillis() || 0) - (applications[a.id]?.appliedAt?.toMillis() || 0)), "Both appears in each tab, with one shared application record."]]
    : [
      ["New openings for today", filteredOpen.filter(isNew).sort(sort), "Freshly discovered, never repeated below."],
      ["Strong fits", filteredOpen.filter(j => !isNew(j) && j.fit === "strong").sort(sort), "A small shortlist. Strong overlap with your core stack."],
      ["Other openings aligning", filteredOpen.filter(j => !isNew(j) && j.fit !== "strong").sort(sort), "Worth exploring. Your next move might surprise you."],
    ];
  const waiting = requested && (!meta.lastRequest || requested.toMillis() > new Date(meta.lastRequest).getTime());
  const workspaceReady = !loading && !workspaceError && !!meta.lastRefreshed;
  const quote = dailyQuote(day);
  const encouragement = (
    <aside className="daily-quote" aria-labelledby="daily-quote-label" data-day={day}>
      <span id="daily-quote-label" className="daily-quote-label"><span className="dot"/>Daily encouragement</span>
      <figure>
        <blockquote cite={quote.source}><p>{quote.text}</p></blockquote>
        <figcaption>— {quote.author ? <>{quote.author}, <cite>{quote.source
          ? <a href={quote.source} target="_blank" rel="noopener noreferrer" title="Read the public-domain source">{quote.work}</a> : quote.work}</cite>
          {quote.locator && `, ${quote.locator}`}{quote.translator && ` · tr. ${quote.translator}`}</> : "Job Radar original"}</figcaption>
      </figure>
    </aside>
  );
  return <div className="shell">
    <header className="topbar"><a className="brand" href="/"><img className="brand-mark" src="/job-radar.svg" alt="" width="36" height="36"/>Job Radar<span className="brand-note">A LITTLE CLOSER.</span></a>
      <div className="top-actions"><button className="icon-button" onClick={theme} aria-label="Toggle color theme"><ThemeIcon width={18} height={18}/></button>{user && <button className="quiet" onClick={() => signOut(connection!.auth)}>Sign out</button>}</div>
    </header>
    {(!user || !workspaceReady) && encouragement}
    {!user ? <main className="sign-in">
      <span className="eyebrow"><span className="dot"/> YOUR NEXT CHAPTER</span>
      <h1>Good work deserves<br/><span>a great next move.</span></h1>
      <p>Your openings. Your shortlist. Your progress.<br/>Job Radar brings it all into focus.</p>
      <button className="primary" disabled={!connection || !authReady} onClick={login}><span>G</span> Continue with Google <span>↗</span></button>
      <small>Private by design. Only approved Google accounts get in.</small>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="sign-in-decoration"><span>01 / DISCOVER</span><span>02 / APPLY</span><span>03 / YOUR NEXT MOVE</span></div>
    </main> : <main>
      <section className="hero"><div><span className="eyebrow"><span className="dot"/> THE SEARCH, A LITTLE MORE INTENTIONAL</span>
        <h1>Your next move<br/><span>starts here.</span></h1><p>Less searching. More possibilities that feel like you.</p></div>
        <div className="hero-aside"><span className="today-label">{new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "long", timeZone: "Asia/Kolkata" }).format(new Date())}</span>
          {workspaceReady && !canEdit ? <span className="viewer-note">Read-only workspace access</span> : workspaceReady && meta.refreshMode === "cloud"
            ? <a className="primary" href="https://github.com/om306316/AI-Job-Hunting/actions/workflows/refresh.yml" target="_blank" rel="noopener noreferrer">Run refresh on GitHub ↗</a>
            : <button className="primary" onClick={refresh} disabled={!workspaceReady || !canEdit || !!waiting || meta.refreshState === "running"}><span className={meta.refreshState === "running" ? "spin" : ""}>↻</span> Refresh openings</button>}
          <span className="sync-state" role="status">{workspaceError ? "Workspace access unavailable" : loading ? "Connecting to your private workspace…" : !workspaceReady ? "Workspace setup needs the first tracker sync" : meta.refreshMode === "cloud" ? "Daily around 9:00 AM IST · manual runs need GitHub sign-in" : meta.refreshState === "running" ? "Tracker is searching official portals…" : waiting ? "Waiting for the tracker on your PC" : meta.refreshState === "failed" ? "Refresh failed. Restart the tracker on your PC and try again." : "Last refreshed " + formatTime(meta.lastRefreshed)}</span></div>
      </section>
      {workspaceError ? <section className="error" role="alert">{workspaceError}<button className="quiet" onClick={() => setWorkspaceAttempt(n => n + 1)}>Retry workspace</button></section>
        : loading ? <div className="skeletons" aria-label="Loading openings" aria-busy="true">{[1,2,3].map(n => <div key={n} className="skeleton-row"><span className="sk-logo"/><span className="sk-lines"><span/><span/><span/></span><span className="sk-block"/><span className="sk-block"/></div>)}</div>
        : !workspaceReady ? <section className="empty" role="status"><div><strong>Workspace setup is not finished.</strong><p>The first tracker sync has not completed. No job counts are available yet.</p><button className="quiet" onClick={() => setWorkspaceAttempt(n => n + 1)}>Retry workspace</button></div></section> : null}
      {error && <div className="error" role="alert">{error}<button className="quiet" onClick={() => setError("")}>Dismiss</button></div>}
      {workspaceReady && <>
      <StatsDisplay label="Your search at a glance" stats={[
        { label: "OPEN POSSIBILITIES", value: open.length, note: "Verified. In India. Ready for you." },
        { label: "NEW TODAY", value: open.filter(isNew).length, note: "A fresh start for your shortlist.", accent: true },
        { label: "APPLICATIONS SENT", value: applied.length, note: "Every application is a step forward.", bumpKey: applied.length },
      ]}/>
      <div className="workspace-bar"><nav className="tabs" aria-label="Job views">
        <button aria-pressed={tab === "jobs"} className={tab === "jobs" ? "active" : ""} onClick={() => setTab("jobs")}>Jobs <span>{open.length}</span></button>
        <button aria-pressed={tab === "applied"} className={tab === "applied" ? "active" : ""} onClick={() => setTab("applied")}>Applied <span>{directApplied.length}</span></button>
        <button aria-pressed={tab === "referral"} className={tab === "referral" ? "active" : ""} onClick={() => setTab("referral")}>Referral applied <span>{referralApplied.length}</span></button>
      </nav>
      <p className="tracking-note">Mark Applied (direct), Referral applied, or Both to update this tracker only. Use Apply on official site to apply externally; no applications or referral messages are sent here. Remove listing hides a row from this workspace's Jobs view without marking the employer's opening closed or deleting your history. Undo is available after removal. Hide next to Company keeps that company out of Jobs until you show it again from Hidden companies.</p>
      {encouragement}</div>
      <div className={"job-filters" + (tab === "jobs" ? "" : " search-only")} role="group" aria-label={tab === "jobs" ? "Search and filter jobs" : "Search applications"}>
        <div className="search-field" role="search"><label htmlFor="job-search">Search job ID or title</label>
          <div className="search"><SearchIcon className="search-icon"/><input id="job-search" ref={searchInput} type="search" autoComplete="off" spellCheck={false}
            placeholder="e.g. J0326-2054 or Backend Engineer" title="Partial, case-insensitive match on job ID or title. Company, location and skills also match."
            value={search} onChange={e => setSearch(e.target.value)} onKeyDown={e => { if (e.key === "Escape" && search) { e.preventDefault(); setSearch(""); } }}/>
            {search ? <button type="button" className="search-clear" aria-label="Clear search" onClick={() => { setSearch(""); searchInput.current?.focus(); }}>×</button> : <kbd aria-hidden="true">/</kbd>}</div></div>
        {tab === "jobs" && <>
          <div className="filter-field company-filter"><span className="filter-label" id="company-label">Company</span><div className="company-control">
            <OptionPicker labelId="company-label" name="Company" triggerRef={companySelect} value={filters.company} onChange={company => setFilters(f => ({ ...f, company }))}
              allLabel="All companies" allMeta={openingsLabel(open.length)} searchLabel="Search companies" placeholder="Search companies…" emptyText="No companies match"
              options={companies.map(company => ({ value: company, label: company, meta: openingsLabel(open.filter(j => j.company === company).length) }))}/>
            {canEdit && <button type="button" className="hide-company" disabled={!filters.company || companyBusy} onClick={() => hideCompany(filters.company)}
              aria-label={filters.company ? `Hide ${filters.company} from Jobs` : "Hide company (choose a company first)"}
              title={filters.company ? `Hide ${filters.company} from Jobs until you show it again. Applications and removed listings stay unchanged.` : "Choose a company to hide it from Jobs"}><HideIcon/>Hide</button>}
          </div></div>
          <div className="filter-field location-filter"><span className="filter-label" id="location-label">Location</span>
            <OptionPicker labelId="location-label" name="Location" value={filters.location} onChange={location => setFilters(f => ({ ...f, location }))}
              allLabel="All locations" allMeta={openingsLabel(open.length)} searchLabel="Search locations" placeholder="Search locations…" emptyText="No locations match"
              options={locations.map(location => ({ value: location, label: location, meta: openingsLabel(open.filter(j => jobLocations(j.location).includes(location)).length) }))}/></div>
          <div className="filter-field posted-filter"><span className="filter-label" id="posted-label">Posted</span>
            <ChoiceSelect labelId="posted-label" options={postedChoices} value={String(filters.postedDays)} onChange={value => setFilters(f => ({ ...f, postedDays: Number(value) }))}/></div>
          <button className="quiet reset-filters" disabled={!hasFilters && !search} onClick={() => { setFilters(emptyFilters()); setSearch(""); }}>Reset filters</button>
          {hiddenList.length > 0 && <details className="hidden-companies">
            <summary><HideIcon/>Hidden companies <span className="count">{hiddenList.length}</span><ChevronIcon className="summary-chevron"/></summary>
            <ul aria-label="Hidden companies">{hiddenList.map(hide => {
              const count = listed.filter(j => j.company === hide.company).length;
              return <li key={hide.key}><span className="company-logo" aria-hidden="true">{hide.company.slice(0, 1)}</span><span className="hidden-text"><span className="hidden-name">{hide.company}</span><small>{openingsLabel(count)} hidden</small></span>
                {canEdit && <button type="button" className="show-company" disabled={companyBusy} aria-label={`Show ${hide.company} in Jobs`} onClick={() => showCompany(hide)}>Show</button>}</li>;
            })}</ul>
          </details>}
        </>}
      </div>
      {tab === "jobs" && <div className="filter-summary"><span role="status">Showing {filteredOpen.length} of {open.length} openings{hiddenOpenings ? ` · ${hiddenOpenings} from hidden companies not shown` : ""}</span><span>Posted dates use India Standard Time. Unknown dates are excluded only when a time filter is selected.</span></div>}
      {tab !== "jobs" && searching && <div className="filter-summary"><span role="status">Showing {sections[0][1].length} of {tabApplications.length} applications</span></div>}
      <div key={tab} className="sections">{sections.map(([title, rows, subtitle], section) => <section key={title} className={"job-section " + (section === 0 && tab === "jobs" ? "new-section" : "")}>
          <div className="section-title"><div><h2>{title}{title === "New openings for today" && <span className="new-indicator"/>}<span className="count">{rows.length}</span></h2><p>{subtitle}</p></div><span className="section-index">0{section + 1}</span></div>
          {!rows.length ? <div className="empty"><span className="empty-icon">{filtered ? <SearchIcon/> : <SparkIcon/>}</span><div><strong>{filtered ? "No matches in this section." : tab !== "jobs" ? "Your first next step belongs here." : title === "New openings for today" ? "You're all caught up." : "Nothing in this shortlist just yet."}</strong><p>{filtered ? "Try another filter or search, or reset filters to see all openings." : title === "New openings for today" ? "Newly discovered roles will land here. Last checked: " + formatTime(meta.lastRefreshed) : "Your existing openings are always here when you're ready."}</p></div></div> :
          <div className="job-table" role="table" aria-label={title}><div className={"table-head " + (tab !== "jobs" ? "applied-grid" : "")} role="row"><span role="columnheader">OPPORTUNITY</span><span role="columnheader">LOCATION & EXPERIENCE</span><span role="columnheader">{tab !== "jobs" ? "APPLICATION" : "POSTED / DISCOVERED"}</span><span role="columnheader">APPLY / TRACK</span></div>
            {rows.map((job, index) => {
              const application = applications[job.id];
              const date = openingDate(job);
              return <article role="row" data-job-id={job.jobId} key={job.id} className={`job-row ${tab !== "jobs" ? "applied-grid" : ""} ${application?.rejectionReceived ? "rejected" : ""} ${leaving.has(job.id) ? "leaving" : ""}`} style={{ "--row-delay": `${index * 28}ms`, animation: index < 8 ? undefined : "none" } as React.CSSProperties}>
                <div className="opportunity" role="cell"><div className="company-line"><span className="company-logo">{job.company.slice(0,1)}</span><span>{job.company}</span><span tabIndex={0} className={"fit " + job.fit} aria-label={job.fit + ": " + job.fitReasons.join("; ")} title={job.fitReasons.join("\n")}>{job.fit === "strong" ? "✦ Strong fit" : "Aligned"}</span>{job.closed && <span className="closed">Closed</span>}</div>
                  <a className="job-title" href={/^https:\/\//.test(job.applyUrl) ? job.applyUrl : undefined} target="_blank" rel="noopener noreferrer">{job.title}<span>↗</span></a>
                  <p className="job-description">{job.description}</p><div className="chips">{job.skills.slice(0,3).map(skill => <span key={skill}>{skill}</span>)}<span className="job-id">#{job.jobId}</span></div></div>
                <div className="location" role="cell"><strong>{job.location}</strong><span>{job.arrangement}</span><p title={job.experience}>{job.experience}</p></div>
                <div className="date-cell" role="cell">{tab !== "jobs" ? <><span className="mini-label">APPLIED</span><strong>{formatTime(application?.appliedAt)}</strong>{canEdit ? <button className={"rejection-button " + (application?.rejectionReceived ? "is-rejected" : "")} disabled={pending.has(job.id)} onClick={() => rejection(job)}>{application?.rejectionReceived ? "Rejection received · Undo" : "Mark rejection received"}</button> : application?.rejectionReceived && <span>Rejection received</span>}{application?.rejectionReceived && <small>{formatTime(application.rejectedAt)}</small>}</> : <><span className="mini-label">{date.label.toUpperCase()}</span><strong>{date.timestamp === undefined ? "Unavailable" : new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium" }).format(date.timestamp)}</strong><span>{date.label === "Discovered" ? "Official posting date unavailable" : job.baseline ? "Your existing list" : "Discovered " + job.foundOn}</span></>}</div>
                <div className="status-cell" role="cell">
                  <div className="opening-actions">
                    {/^https:\/\//.test(job.applyUrl) && <a className="official-apply" href={job.applyUrl} target="_blank" rel="noopener noreferrer">Apply on official site&nbsp;↗</a>}
                    {canEdit && tab === "jobs" && <button className="dismiss-opening" disabled={pending.has(job.id)} title="Hide this listing from Jobs. Undo is available; application and discovery history stay unchanged." onClick={() => dismissOpening(job)}>Remove listing</button>}
                  </div>
                  {canEdit ? <div className="tracking-controls"><span className="tracking-label">Mark in tracker</span><div className="status-buttons" role="group" aria-label={`Application status for ${job.jobId}`}>
                    {([null, "direct", "referral", "both"] as const).map(method => {
                      const selected = method === null ? !application?.applied : !!application?.applied && methodOf(application) === method;
                      return <button key={method || "not-applied"} type="button" data-status={method || "not-applied"} aria-pressed={selected} disabled={pending.has(job.id)}
                        title={method === null && application?.applied ? "Move back to Jobs and clear the tracked application and rejection status" : undefined}
                        onClick={() => { if (!selected) update(job, method); }}>{method === null ? "Not applied" : methodLabel(method)}</button>;
                    })}
                  </div></div> : <span className="viewer-status">{application?.applied ? methodLabel(methodOf(application)) : "Not applied"}</span>}
                </div>
              </article>;
            })}
          </div>}
        </section>)}</div>
      </>}
    </main>}
    <footer>
      <span className="footer-tagline"><span className="dot"/> Official sources. Thoughtful matches.</span>
      {user && workspaceReady && <details><summary>{meta.complete ?? 0} of {meta.companies ?? 44} portals complete</summary><p>{meta.limitations?.join(" · ") || "Coverage details will appear after sync."}</p><p>Incomplete coverage never means no openings. Last refreshed times use India Standard Time.</p></details>}
    </footer>
    {toast && <div className="toast" role="status"><span>✓</span>{toast.text}{toast.undo && <button onClick={() => toast.undo!().catch(e => setError("Could not undo: " + e.message))}>Undo</button>}<button aria-label="Dismiss notification" onClick={() => setToast(undefined)}>×</button></div>}
  </div>;
}
createRoot(document.getElementById("root")!).render(<App/>);
