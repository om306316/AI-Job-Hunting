import { officialDate } from "./dates";

export type JobFilters = { company: string; location: string; postedDays: number };
type FilterableJob = { company: string; location: string; posted?: string };
type SearchableJob = { jobId?: string; title?: string; company?: string; location?: string; skills?: string[] };
export const emptyFilters = (): JobFilters => ({ company: "", location: "", postedDays: 0 });
export const currentOpeningTitle = (title: string): boolean => !/\bdata[\s-]*engineer(?:s|ing)?\b/i.test(title);
export const currentOpening = (job: { title: string; company: string; monitoringRemoved?: boolean }): boolean =>
  job.company !== "Microsoft" && !job.monitoringRemoved && currentOpeningTitle(job.title);

// Firestore rules require companyHides document IDs to equal this lowercase hex SHA-256 of the name.
export async function companyHideKey(company: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(company));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

export function indiaDay(timestamp: number = Date.now()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(timestamp);
}

export function jobLocations(value: string): string[] {
  return [...new Set(value.split(/[;\n]+/).map(location => location.trim()).filter(Boolean))];
}

const searchText = (value: string): string => value.normalize("NFKC")
  .replace(/[\u2010-\u2015\u2212]/g, "-").replace(/\u2197/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
const idKey = (value: string): string => searchText(value).replace(/[^\p{L}\p{N}]+/gu, "");

// IDs match literally (a displayed "#" prefix is optional); digit-bearing queries also match IDs
// regardless of separators, e.g. "J0326 2054" finds "J0326-2054" without making "C#" match every ID containing "c".
export function matchesJobSearch(job: SearchableJob, query: string): boolean {
  const needle = searchText(query);
  if (!needle) return true;
  const jobId = job.jobId || "";
  const id = needle.replace(/^#\s*/, "");
  const key = idKey(id);
  if (id && searchText(jobId).includes(id)) return true;
  if (key.length >= 3 && /\p{N}/u.test(key) && idKey(jobId).includes(key)) return true;
  return searchText([job.title, job.company, job.location, ...(job.skills || [])].filter(Boolean).join(" ")).includes(needle);
}

export function matchesJobFilters(job: FilterableJob, filters: JobFilters, day: string): boolean {
  if (filters.company && job.company !== filters.company) return false;
  if (filters.location && !jobLocations(job.location).includes(filters.location)) return false;
  if (!filters.postedDays) return true;
  const timestamp = officialDate(job.posted);
  const posted = timestamp === undefined ? undefined : officialDate(indiaDay(timestamp));
  const end = officialDate(day);
  return posted !== undefined && end !== undefined
    && posted >= end - (filters.postedDays - 1) * 86_400_000 && posted <= end;
}
