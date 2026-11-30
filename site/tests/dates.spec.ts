import { test, expect } from "@playwright/test";
import { newestFirst, officialDate, openingDate } from "../src/dates";

test("official dates normalize without accepting relative, ambiguous or invalid dates", () => {
  expect(officialDate("November  4, 2026")).toBe(Date.UTC(2026, 10, 4));
  expect(officialDate("Nov 4, 2026")).toBe(Date.UTC(2026, 10, 4));
  expect(officialDate("2026-11-04T10:30:00Z")).toBe(Date.UTC(2026, 10, 4, 10, 30));
  for (const value of ["Unavailable", "30+ days ago", "11/04/2026", "2026-02-30", "2026-13-01"]) expect(officialDate(value)).toBeUndefined();
});

test("posting date wins over discovery, and missing posting dates use an honestly labelled fallback", () => {
  const base = { company: "Example", jobId: "one", foundOn: "2026-11-30", firstDiscovered: "2026-11-30T12:00:00Z" };
  expect(openingDate({ ...base, posted: "2026-11-01" })).toEqual({ timestamp: Date.UTC(2026, 10, 1), label: "Posted" });
  expect(openingDate({ ...base, posted: "Unavailable" })).toEqual({ timestamp: Date.UTC(2026, 10, 30, 12), label: "Discovered" });
  const rows = [
    { ...base, jobId: "old", posted: "2026-11-01" },
    { ...base, jobId: "fallback", posted: "Unavailable" },
    { ...base, jobId: "recent", posted: "2026-11-29" },
  ];
  expect(rows.sort(newestFirst).map(j => j.jobId)).toEqual(["fallback", "recent", "old"]);
});
