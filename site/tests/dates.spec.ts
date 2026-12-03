import { test, expect } from "@playwright/test";
import { newestFirst, officialDate, openingDate } from "../src/dates";
import { currentOpening, currentOpeningTitle, emptyFilters, indiaDay, jobLocations, matchesJobFilters, matchesJobSearch } from "../src/filters";
import { DAILY_QUOTES, ORIGINAL_LINES, SAYINGS, dailyQuote, type DailyQuote } from "../src/quotes";

test("search matches job IDs and displayed titles partially, case-insensitively and after trimming", () => {
  const job = { jobId: "J0326-2054", title: "Software  Engineer II – Backend Platform", company: "Example", location: "Hyderabad, India", skills: ["C#"] };
  for (const query of ["J0326-2054", "j0326-2054", "  0326-20  ", "#J0326-2054", "# j0326", "J0326 2054", "j03262054",
    "software engineer ii", "  ENGINEER ii - BACKEND ", "Software Engineer II – Backend Platform ↗", "c#", "example hyderabad"]) {
    expect(matchesJobSearch(job, query), query).toBe(true);
  }
  for (const query of ["J0326-2055", "SDE II", "frontend", "staff engineer"]) expect(matchesJobSearch(job, query), query).toBe(false);
  for (const query of ["", "   ", "\t\n"]) expect(matchesJobSearch(job, query)).toBe(true);
  expect(matchesJobSearch({ jobId: "200694895-1052", title: "Engineer" }, "1052")).toBe(true);
  expect(matchesJobSearch({ jobId: "R-77.1/AB", title: "Engineer" }, "r-77.1/ab")).toBe(true);
  expect(matchesJobSearch({ jobId: "REC-100", title: "Software Engineer", skills: [] }, "C#")).toBe(false);
});

test("removed companies stay out of current openings even before backend flags arrive", () => {
  const job = { title: "Software Engineer II", company: "Microsoft" };
  expect(currentOpening(job)).toBe(false);
  expect(currentOpening({ ...job, company: "Apple" })).toBe(true);
  expect(currentOpening({ ...job, company: "Apple", monitoringRemoved: true })).toBe(false);
});

test("current openings exclude data-engineering titles but not software data-platform roles", () => {
  for (const title of ["Data Engineer", "Senior Data Engineer", "Data-Engineer II", "Software Engineer, Data Engineering"]) {
    expect(currentOpeningTitle(title)).toBe(false);
  }
  expect(currentOpeningTitle("Software Engineer II, Data Platform")).toBe(true);
});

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

test("posted presets use inclusive India calendar days and never substitute discovery dates", () => {
  const job = { company: "Example", location: "India", foundOn: "2026-12-01", firstDiscovered: "2026-12-01T01:30:00Z" };
  const filters = { ...emptyFilters(), postedDays: 1 };
  const matches = (posted: string, days = 1) => matchesJobFilters(
    { ...job, posted }, { ...filters, postedDays: days }, "2026-12-01");
  expect(matches("2026-11-30T18:29:59.999Z")).toBe(false);
  expect(matches("2026-11-30T18:30:00Z")).toBe(true);
  expect(matches("2026-12-01T18:29:59.999Z")).toBe(true);
  expect(matches("2026-12-01T18:30:00Z")).toBe(false);
  expect(matches("2026-11-24T18:30:00Z", 7)).toBe(true);
  expect(matches("2026-11-24T18:29:59.999Z", 7)).toBe(false);
  expect(matches("2026-11-02", 30)).toBe(true);
  expect(matches("2026-11-01", 30)).toBe(false);
  expect(matchesJobFilters(job, filters, "2026-12-01")).toBe(false);
  expect(matches("Unavailable")).toBe(false);
  expect(matches("3 days ago")).toBe(false);
  expect(matchesJobFilters(job, emptyFilters(), "2026-12-01")).toBe(true);
});

test("company and exact individual locations combine without splitting city-country commas", () => {
  const job = { company: "Example", location: "Bengaluru, India; Hyderabad, India; Bengaluru, India", posted: "2026-12-01" };
  expect(jobLocations(job.location)).toEqual(["Bengaluru, India", "Hyderabad, India"]);
  const filters = { company: "Example", location: "Hyderabad, India", postedDays: 7 };
  expect(matchesJobFilters(job, filters, "2026-12-01")).toBe(true);
  expect(matchesJobFilters(job, { ...filters, company: "Other" }, "2026-12-01")).toBe(false);
  expect(matchesJobFilters(job, { ...filters, location: "India" }, "2026-12-01")).toBe(false);
  expect(matchesJobFilters(job, { ...filters, location: "Chennai, India" }, "2026-12-01")).toBe(false);
});

test("famous sayings keep their verified author, work, locator and public-domain source", () => {
  // [distinctive words, author, work, locator, translator, Project Gutenberg ebook or Wikisource page]
  const expected: [string, string, string, string | undefined, string | undefined, string][] = [
    ["journey of a thousand li", "Lao-tzu", "Tao Teh King", "ch. 64", "James Legge", "gutenberg.org/ebooks/216"],
    ["he who overcomes himself is mighty", "Lao-tzu", "Tao Teh King", "ch. 33", "James Legge", "gutenberg.org/ebooks/216"],
    ["position that one has reached in life", "Booker T. Washington", "Up from Slavery", "ch. II", undefined, "gutenberg.org/ebooks/2376"],
    ["Our doubts are traitors", "William Shakespeare", "Measure for Measure", "I.4 (Lucio)", undefined, "gutenberg.org/ebooks/1530"],
    ["learn with a constant perseverance", "Confucius", "Analects", "I.1", "James Legge", "gutenberg.org/ebooks/3330"],
    ["this is knowledge", "Confucius", "Analects", "II.17", "James Legge", "gutenberg.org/ebooks/3330"],
    ["serve me as my teachers", "Confucius", "Analects", "VII.21", "James Legge", "gutenberg.org/ebooks/3330"],
    ["direction of his dreams", "Henry David Thoreau", "Walden", "Conclusion", undefined, "gutenberg.org/ebooks/205"],
    ["Simplify, simplify", "Henry David Thoreau", "Walden", "Where I Lived, and What I Lived For", undefined, "gutenberg.org/ebooks/205"],
    ["life speeds by", "Seneca", "Moral Letters to Lucilius", "Letter 1", "Richard M. Gummere", "wikisource.org/wiki/Moral_letters_to_Lucilius/Letter_1"],
    ["views which they take of things", "Epictetus", "Enchiridion", "V", "Thomas Wentworth Higginson", "gutenberg.org/ebooks/45109"],
    ["Trust thyself", "Ralph Waldo Emerson", "Self-Reliance", undefined, undefined, "gutenberg.org/ebooks/2944"],
    ["achieved without enthusiasm", "Ralph Waldo Emerson", "Circles", undefined, undefined, "gutenberg.org/ebooks/2944"],
    ["mother of good luck", "Benjamin Franklin", "The Way to Wealth", undefined, undefined, "wikisource.org/wiki/Way_to_wealth"],
    ["Let right deeds be", "Bhagavad Gita", "The Song Celestial", "ch. II (Krishna)", "Sir Edwin Arnold", "gutenberg.org/ebooks/2388"],
    ["not by strength, but perseverance", "Samuel Johnson", "Rasselas", "ch. XIII (Imlac)", undefined, "gutenberg.org/ebooks/652"],
    ["you also miss the stars", "Rabindranath Tagore", "Stray Birds", "6", undefined, "gutenberg.org/ebooks/6524"],
    ["if our minds be so", "William Shakespeare", "Henry V", "IV.3 (King Henry)", undefined, "gutenberg.org/ebooks/100"],
    ["faith that leads to achievement", "Helen Keller", "Optimism", "Part II", undefined, "wikisource.org/wiki/Optimism_(Keller)"],
    ["stop not till the goal is reached", "Swami Vivekananda", "Letter to J. J. Goodwin", "8 August 1896", undefined, "wikisource.org/wiki/The_Complete_Works_of_Swami_Vivekananda/Volume_8/"],
    ["tide in the affairs of men", "William Shakespeare", "Julius Caesar", "IV.3 (Brutus)", undefined, "gutenberg.org/ebooks/1522"],
    ["Our remedies oft in ourselves", "William Shakespeare", "All's Well That Ends Well", "I.1 (Helena)", undefined, "gutenberg.org/ebooks/100"],
  ];
  expect(SAYINGS).toHaveLength(expected.length);
  for (const [words, author, work, locator, translator, source] of expected) {
    const matches = SAYINGS.filter(saying => saying.text.includes(words));
    expect(matches, words).toHaveLength(1);
    expect({ author: matches[0].author, work: matches[0].work, locator: matches[0].locator, translator: matches[0].translator }, words).toEqual({ author, work, locator, translator });
    expect(matches[0].source, words).toMatch(/^https:\/\/(www\.gutenberg\.org\/ebooks\/\d+|en\.wikisource\.org\/wiki\/.+)$/);
    expect(matches[0].source, words).toContain(source);
  }
  // Originals stay unattributed; the rotation holds every saying and original exactly once, never two sayings back to back.
  expect(DAILY_QUOTES).toHaveLength(SAYINGS.length + ORIGINAL_LINES.length);
  expect(DAILY_QUOTES.filter(quote => quote.author)).toEqual([...SAYINGS]);
  expect(DAILY_QUOTES.filter(quote => !quote.author)).toEqual(ORIGINAL_LINES.map(text => ({ text })));
  for (const quote of DAILY_QUOTES.filter(quote => !quote.author)) expect(Object.keys(quote)).toEqual(["text"]);
  DAILY_QUOTES.forEach((quote, i) => {
    const next = DAILY_QUOTES[(i + 1) % DAILY_QUOTES.length];
    expect(!!quote.author && !!next.author, `${i}`).toBe(false);
  });
});

test("daily encouragement is stable for a whole IST day and changes on every next IST day", () => {
  expect(new Set(DAILY_QUOTES.map(quote => quote.text)).size).toBe(DAILY_QUOTES.length);
  for (const { text, author } of DAILY_QUOTES) {
    expect(text.trim()).toBe(text);
    expect(text.length).toBeLessThanOrEqual(author ? 180 : 64);
    // Attribution lives in its own fields, never inside the quoted text.
    expect(text).not.toMatch(/[—–]\s*\p{Lu}|\bsaid\b/u);
  }
  const quoteAt = (iso: string) => dailyQuote(indiaDay(Date.parse(iso)));
  // Same IST day from 00:00 to 23:59:59.999 IST, regardless of the UTC date.
  for (const iso of ["2026-12-02T18:30:00.000Z", "2026-12-03T04:00:00.000Z", "2026-12-03T18:29:59.999Z"]) expect(quoteAt(iso)).toBe(dailyQuote("2026-12-03"));
  expect(quoteAt("2026-12-31T18:29:59.999Z")).toBe(dailyQuote("2026-12-31"));
  expect(quoteAt("2026-12-31T18:30:00.000Z")).toBe(dailyQuote("2027-01-01"));
  const boundaries = [["2026-01-31", "2026-02-01"], ["2026-02-28", "2026-03-01"], ["2028-02-28", "2028-02-29"], ["2028-02-29", "2028-03-01"],
    ["2026-04-30", "2026-05-01"], ["2026-12-31", "2027-01-01"], ["2027-12-31", "2028-01-01"]];
  for (const [day, next] of boundaries) expect(dailyQuote(next), `${day} -> ${next}`).not.toBe(dailyQuote(day));
  // Walk every IST day across four years, including leap day: consecutive days differ and the full set rotates.
  let previous: DailyQuote | undefined;
  const window: DailyQuote[] = [];
  for (let t = Date.parse("2025-01-01T06:30:00Z"); t < Date.parse("2029-01-01T06:30:00Z"); t += 86_400_000) {
    const quote = dailyQuote(indiaDay(t));
    expect(quote).not.toBe(previous);
    previous = quote;
    window.push(quote);
    if (window.length > DAILY_QUOTES.length) window.shift();
    if (window.length === DAILY_QUOTES.length) expect(new Set(window).size).toBe(DAILY_QUOTES.length);
  }
  expect(dailyQuote("not-a-day")).toBe(DAILY_QUOTES[0]);
});
