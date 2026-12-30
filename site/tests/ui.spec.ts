import { test, expect, type Page, type Route } from "@playwright/test";
import { readFileSync, mkdirSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { currentOpening, indiaDay } from "../src/filters";
import { DAILY_QUOTES, dailyQuote, type DailyQuote } from "../src/quotes";
const project = "demo-opening-room";
const base = `http://127.0.0.1:8080/v1/projects/${project}/databases/(default)/documents`;
const hideKey = (company: string) => createHash("sha256").update(company,"utf8").digest("hex");
const encode = (v: any): any => v === null ? {nullValue:null} : v instanceof Date ? {timestampValue:v.toISOString()} : typeof v === "boolean" ? {booleanValue:v} :
  typeof v === "number" ? {integerValue:String(v)} : Array.isArray(v) ? {arrayValue:{values:v.map(encode)}} : {stringValue:String(v)};
async function put(collection: string, id: string, data: Record<string,unknown>) {
  const r = await fetch(`${base}/${collection}/${id}`, {method:"PATCH", headers:{"Content-Type":"application/json",Authorization:"Bearer owner"},
    body:JSON.stringify({fields:Object.fromEntries(Object.entries(data).map(([k,v])=>[k,encode(v)]))})});
  if (!r.ok) throw new Error(await r.text());
}
async function application(id: string) {
  const response = await fetch(`${base}/applications/${id}`,{headers:{Authorization:"Bearer owner"}});
  if (!response.ok) throw new Error(await response.text());
  return (await response.json()).fields;
}
async function stored(collection: string, id: string) {
  const response = await fetch(`${base}/${collection}/${encodeURIComponent(id)}`,{headers:{Authorization:"Bearer owner"}});
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(await response.text());
  return (await response.json()).fields;
}
async function storedIds(collection: string) {
  const response = await fetch(`${base}/${collection}?pageSize=300`,{headers:{Authorization:"Bearer owner"}});
  if (!response.ok) throw new Error(await response.text());
  return ((await response.json()).documents || []).map((d: {name: string}) => d.name.split("/").pop()).sort();
}
function statusButton(page: Page, id: string, method: string) {
  const labels: Record<string,string> = {"not-applied":"Not applied",applied:"Applied",referral:"Referral applied",both:"Both"};
  if (!labels[method]) throw new Error("Unknown synthetic application method: " + method);
  return page.getByRole("group",{name:`Application status for ${id}`,exact:true})
    .getByRole("button",{name:labels[method],exact:true});
}
const picker = (page: Page, field: string) => page.getByRole("combobox",{name:field,exact:true});
async function pick(page: Page, field: string, option: string) {
  await picker(page,field).click();
  await page.getByRole("listbox").getByRole("option",{name:option,exact:true}).click();
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await expect(picker(page,field)).toHaveText(option);
}
async function expectOptions(page: Page, field: string, labels: string[]) {
  await picker(page,field).click();
  await expect(page.getByRole("listbox").locator(".picker-option-label")).toHaveText(labels);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await expect(picker(page,field)).toBeFocused();
}
test("Microsoft removal hides current jobs while preserving applied and referral history", async ({page}) => {
  await fetch(`http://127.0.0.1:8080/emulator/v1/projects/${project}/databases/(default)/documents`, {method:"DELETE"});
  await put("privateConfig","owner",{email:"owner@example.com"});
  const fixture = {
    company:"Microsoft",title:"Software Engineer II",location:"India",
    applyUrl:"https://example.com/fixture",experience:"3 years",arrangement:"Unavailable",
    posted:"Unavailable",foundOn:"2026-12-01",baseline:true,fit:"aligned",fitReasons:[],fitScore:40,
    skills:[],closed:false,description:"Synthetic removal fixture, not a real opening.",
  };
  await put("trackerJobs","retired-open",{...fixture,jobId:"retired-open"});
  await put("trackerJobs","retired-history",{...fixture,jobId:"retired-history",monitoringRemoved:true});
  await put("trackerJobs","active",{...fixture,jobId:"active",company:"Synthetic active company"});
  await put("applications","retired-history",{
    applied:true,method:"both",appliedAt:new Date("2025-01-01T00:00:00Z"),
    rejectionReceived:true,rejectedAt:new Date("2025-01-02T00:00:00Z"),
  });
  const original = await application("retired-history");
  await put("trackerMeta","status",{syncSchema:1,lastRefreshed:"2026-12-01T02:00:00Z",complete:1,companies:1});
  await page.route("**/config.json", route=>route.fulfill({json:{apiKey:"demo-key",authDomain:`${project}.firebaseapp.com`,projectId:project,emulator:true}}));
  await page.emulateMedia({reducedMotion:"reduce"});
  await page.goto("/");
  await page.getByRole("button",{name:/Continue with Google/}).click();
  await expect(page.locator('[data-job-id="active"]')).toBeVisible();
  await expect(page.locator(".job-row")).toHaveCount(1);
  await expectOptions(page,"Company",["All companies","Synthetic active company"]);
  for (const name of [/^Applied 1/,/^Referral applied 1/]) {
    await page.getByRole("button",{name}).click();
    await expect(page.locator('[data-job-id="retired-history"]')).toBeVisible();
    await expect(page.locator('[data-job-id="retired-history"] .closed')).toHaveCount(0);
  }
  await page.reload();
  await expect(page.locator('[data-job-id="active"]')).toBeVisible();
  await expect(page.locator('[data-job-id="retired-open"]')).toHaveCount(0);
  expect(await application("retired-history")).toEqual(original);
});
test("open-only loading preserves closed direct/referral history and same-ID reopening", async ({page}) => {
  await fetch(`http://127.0.0.1:8080/emulator/v1/projects/${project}/databases/(default)/documents`, {method:"DELETE"});
  await put("privateConfig","owner",{email:"owner@example.com"});
  const fixture = {
    company:"Synthetic fixture",title:"Synthetic software engineer",location:"India",
    applyUrl:"https://example.com/fixture",experience:"3 years",arrangement:"Unavailable",
    posted:"Unavailable",foundOn:"2026-12-01",baseline:true,fit:"aligned",fitReasons:[],fitScore:40,
    skills:[],description:"Synthetic query fixture, not a real opening.",
  };
  for (const [id,closed] of [["open",false],["closed-applied",true],["closed-unused",true]] as const) {
    await put("trackerJobs",id,{...fixture,jobId:id,closed});
  }
  await put("applications","closed-applied",{
    applied:true,method:"both",appliedAt:new Date("2025-01-01T00:00:00Z"),
    rejectionReceived:true,rejectedAt:new Date("2025-01-02T00:00:00Z"),
  });
  const original = await application("closed-applied");
  await put("trackerMeta","status",{syncSchema:1,lastRefreshed:"2026-12-01T02:00:00Z",complete:1,companies:1});
  await page.route("**/config.json", route=>route.fulfill({json:{apiKey:"demo-key",authDomain:`${project}.firebaseapp.com`,projectId:project,emulator:true}}));
  await page.emulateMedia({reducedMotion:"reduce"});
  await page.goto("/");
  await page.getByRole("button",{name:/Continue with Google/}).click();
  await expect(page.locator('[data-job-id="open"]')).toBeVisible();
  await expect(page.locator(".job-row")).toHaveCount(1);
  for (const name of [/^Applied 1/,/^Referral applied 1/]) {
    await page.getByRole("button",{name}).click();
    await expect(page.locator(".job-row")).toHaveCount(1);
    await expect(page.locator('[data-job-id="closed-applied"] .closed')).toHaveText("Closed");
  }
  await put("trackerJobs","closed-applied",{...fixture,jobId:"closed-applied",closed:false});
  await expect(page.locator('[data-job-id="closed-applied"] .closed')).toHaveCount(0);
  await expect(page.locator(".job-row")).toHaveCount(1);
  expect(await application("closed-applied")).toEqual(original);
  await page.reload();
  await page.getByRole("button",{name:/^Applied 1/}).click();
  await expect(page.locator('[data-job-id="closed-applied"]')).toBeVisible();
  await put("trackerJobs","closed-applied",{...fixture,jobId:"closed-applied",closed:true});
  await expect(page.locator('[data-job-id="closed-applied"] .closed')).toHaveText("Closed");
  expect(await application("closed-applied")).toEqual(original);
});
test("Remove listing is visible on desktop and mobile and persists without deleting history", async ({page}) => {
  await fetch(`http://127.0.0.1:8080/emulator/v1/projects/${project}/databases/(default)/documents`, {method:"DELETE"});
  await put("privateConfig","owner",{email:"owner@example.com"});
  const fixture = {
    company:"Synthetic dismissal fixture",title:"Software Engineer",location:"India",
    applyUrl:"https://example.com/fixture",experience:"3 years",arrangement:"Unavailable",
    posted:"Unavailable",foundOn:"2026-12-01",baseline:true,fit:"strong",fitReasons:[],fitScore:50,
    skills:[],closed:false,description:"Synthetic dismissal fixture, not a real opening.",
  };
  for (const id of ["old-id","new-id","direct","referral","both"]) {
    await put("trackerJobs",id,{...fixture,jobId:id});
  }
  const history: Record<string,unknown> = {};
  for (const method of ["direct","referral","both"]) {
    await put("applications",method,{
      applied:true,method,appliedAt:new Date("2025-01-01T00:00:00Z"),
      rejectionReceived:true,rejectedAt:new Date("2025-01-02T00:00:00Z"),
    });

    await put("openingDismissals",method,{dismissedAt:new Date("2025-01-03T00:00:00Z")});
    history[method] = await application(method);
  }
  const metadata = {syncSchema:1,lastRefreshed:"2026-12-01T02:00:00Z",complete:1,companies:1};
  await put("trackerMeta","status",metadata);
  await page.route("**/config.json", route=>route.fulfill({json:{apiKey:"demo-key",authDomain:`${project}.firebaseapp.com`,projectId:project,emulator:true}}));
  await page.emulateMedia({reducedMotion:"reduce"});
  await page.goto("/");
  await page.getByRole("button",{name:/Continue with Google/}).click();
  await expect(page.locator(".job-row")).toHaveCount(2);
  const old = page.locator('[data-job-id="old-id"]');
  const remove = old.getByRole("button",{name:"Remove listing",exact:true});
  const apply = old.getByRole("link",{name:"Apply on official site ↗",exact:true});
  const screenshots = path.resolve("..",".tracker","screenshots");
  mkdirSync(screenshots,{recursive:true});
  for (const [label,width,height] of [["tablet",820,900],["narrow",320,700],["laptop",1024,768],["desktop",1440,1100],["mobile",390,844]] as const) {
    await page.setViewportSize({width,height});
    await remove.scrollIntoViewIfNeeded();
    await expect(remove).toBeVisible();
    await expect(remove).toBeEnabled();
    const bounds = await remove.boundingBox();
    if (!bounds) throw new Error("Remove listing button has no layout bounds");
    expect(bounds.height).toBeGreaterThanOrEqual(44);
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
    await expect(apply).toBeVisible();
    await expect(apply).toHaveAttribute("href",fixture.applyUrl);
    await expect(apply).toHaveAttribute("target","_blank");
    const applyBounds = await apply.boundingBox();
    if (!applyBounds) throw new Error("Official apply control has no layout bounds");
    expect(applyBounds.height).toBeGreaterThanOrEqual(48);
    expect(Math.abs(applyBounds.height - bounds.height)).toBeLessThan(1);
    expect(Math.abs(applyBounds.width - bounds.width)).toBeLessThan(1);
    expect(Math.abs(applyBounds.y - bounds.y)).toBeLessThan(1);
    expect(applyBounds.x + applyBounds.width).toBeLessThan(bounds.x);
    expect(applyBounds.x).toBeGreaterThanOrEqual(0);
    expect(applyBounds.x + applyBounds.width).toBeLessThanOrEqual(width);
    const controls = old.getByRole("group",{name:"Application status for old-id",exact:true});
    await expect(controls.getByRole("button")).toHaveCount(4);
    await expect(controls.getByRole("combobox")).toHaveCount(0);
    await expect(statusButton(page,"old-id","not-applied")).toHaveAttribute("aria-pressed","true");
    const statusRows = new Set<number>();
    for (const button of await controls.getByRole("button").all()) {
      const box = await button.boundingBox();
      if (!box) throw new Error("Tracking button has no layout bounds");
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      statusRows.add(Math.round(box.y));
    }
    expect(statusRows.size).toBe(label === "narrow" ? 2 : 1);
    if (width >= 1024) {
      const [row,dates,actions,heading] = await Promise.all([
        old.boundingBox(),old.locator(".date-cell").boundingBox(),old.locator(".status-cell").boundingBox(),
        page.getByRole("table",{name:"Strong fits"}).getByRole("columnheader",{name:"APPLY / TRACK"}).boundingBox(),
      ]);
      if (!row || !dates || !actions || !heading) throw new Error("Missing desktop row or header geometry");
      expect(actions.width).toBeGreaterThan(2 * dates.width);
      expect(Math.abs(actions.x - heading.x)).toBeLessThan(1);
      expect(row.height).toBeLessThan(200);
    }
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    if (label !== "desktop" && label !== "mobile") continue;
    await old.screenshot({path:path.join(screenshots,`remove-listing-${label}.png`),animations:"disabled"});
    for (const theme of ["dark","light"]) {
      if (await page.locator("html").getAttribute("data-theme") !== theme) {
        await page.getByRole("button",{name:"Toggle color theme"}).click();
      }
      await expect(page.locator("html")).toHaveAttribute("data-theme",theme);
      const actionColors = await old.locator(".official-apply, .dismiss-opening, .status-buttons button")
        .evaluateAll(buttons => buttons.map(button => getComputedStyle(button).borderColor));
      expect(actionColors).toHaveLength(6);
      expect(new Set(actionColors).size).toBe(6);
      await old.screenshot({path:path.join(screenshots,`status-buttons-${theme}-${label}.png`),animations:"disabled"});
    }
  }
  await remove.click();
  await expect(old).toHaveCount(0);
  await expect(page.locator('[data-job-id="new-id"]')).toBeVisible();
  await page.getByRole("button",{name:"Undo",exact:true}).click();
  await expect(old).toBeVisible();
  await expect(page.getByText("Opening restored to your list.")).toBeVisible();
  await remove.click();
  await expect(old).toHaveCount(0);
  await expect(page.getByText("Removed from your openings, not from tracker history.")).toBeVisible();
  const dismissed = await (await fetch(`${base}/openingDismissals/old-id`,{headers:{Authorization:"Bearer owner"}})).json();
  expect(dismissed.fields.dismissedAt.timestampValue).toBeTruthy();
  const retained = await (await fetch(`${base}/trackerJobs/old-id`,{headers:{Authorization:"Bearer owner"}})).json();
  expect(retained.fields.closed.booleanValue).toBe(false);
  expect((await fetch(`${base}/applications/old-id`,{headers:{Authorization:"Bearer owner"}})).status).toBe(404);
  await page.reload();
  await expect(page.locator(".job-row")).toHaveCount(1);
  await expect(old).toHaveCount(0);
  await put("trackerJobs","old-id",{...fixture,jobId:"old-id",title:"Refreshed Software Engineer"});
  await put("trackerMeta","status",{...metadata,lastRefreshed:"2026-12-01T04:00:00Z"});
  await page.reload();
  await expect(page.locator(".job-row")).toHaveCount(1);
  await expect(page.locator('[data-job-id="new-id"]')).toBeVisible();
  await expect(old).toHaveCount(0);
  for (const name of [/^Applied 2/,/^Referral applied 2/]) {
    await page.getByRole("button",{name}).click();
    await expect(page.locator(".job-row")).toHaveCount(2);
    await expect(page.locator('[data-job-id="both"]')).toBeVisible();
    await expect(page.getByRole("button",{name:"Remove listing",exact:true})).toHaveCount(0);
  }
  for (const method of ["direct","referral","both"]) expect(await application(method)).toEqual(history[method]);
});
test("Data Engineer titles disappear from openings while prior application history remains", async ({page}) => {
  await fetch(`http://127.0.0.1:8080/emulator/v1/projects/${project}/databases/(default)/documents`, {method:"DELETE"});
  await put("privateConfig","owner",{email:"owner@example.com"});
  const fixture = {
    company:"Synthetic title-scope fixture",location:"India",applyUrl:"https://example.com/fixture",
    experience:"3 years",arrangement:"Unavailable",posted:"Unavailable",foundOn:"2026-12-01",
    baseline:true,fit:"aligned",fitReasons:[],fitScore:40,skills:[],closed:false,
    description:"Synthetic title-scope fixture, not a real opening.",
  };
  for (const [id,title] of [
    ["data","Data Engineer II"],["data-history","Senior Data Engineer"],
    ["software","Software Engineer II, Data Platform"],
  ]) await put("trackerJobs",id,{...fixture,jobId:id,title});
  await put("applications","data-history",{
    applied:true,method:"both",appliedAt:new Date("2025-01-01T00:00:00Z"),
    rejectionReceived:false,rejectedAt:null,
  });
  const original = await application("data-history");
  await put("trackerMeta","status",{syncSchema:1,lastRefreshed:"2026-12-01T02:00:00Z",complete:1,companies:1});
  await page.route("**/config.json", route=>route.fulfill({json:{apiKey:"demo-key",authDomain:`${project}.firebaseapp.com`,projectId:project,emulator:true}}));
  await page.goto("/");
  await page.getByRole("button",{name:/Continue with Google/}).click();
  await expect(page.locator(".job-row")).toHaveCount(1);
  await expect(page.locator('[data-job-id="software"]')).toBeVisible();
  await page.reload();
  await expect(page.locator('[data-job-id="data"]')).toHaveCount(0);
  for (const name of [/^Applied 1/,/^Referral applied 1/]) {
    await page.getByRole("button",{name}).click();
    await expect(page.locator('[data-job-id="data-history"]')).toBeVisible();
  }
  expect(await application("data-history")).toEqual(original);
});
test("Job Radar shares its visible mark with the browser favicon in both themes", async ({page}) => {
  await page.route("**/config.json", route=>route.fulfill({json:{apiKey:"demo-key",authDomain:`${project}.firebaseapp.com`,projectId:project,emulator:true}}));
  await page.emulateMedia({reducedMotion:"reduce"});
  await page.goto("/");
  await expect(page).toHaveTitle("Job Radar · Your next move");
  await expect(page.getByRole("link",{name:/Job Radar/})).toBeVisible();
  await expect(page.getByText("Job Radar brings it all into focus.")).toBeVisible();
  const icon = page.locator('link[rel="icon"]');
  await expect(icon).toHaveAttribute("type","image/svg+xml");
  await expect(icon).toHaveAttribute("href","/job-radar.svg");
  const mark = page.locator(".brand-mark");
  await expect(mark).toHaveAttribute("src",await icon.getAttribute("href") as string);
  expect(await mark.evaluate(image => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  const asset = await page.request.get("/job-radar.svg");
  expect(asset.ok()).toBe(true);
  expect(asset.headers()["content-type"]).toContain("image/svg+xml");
  expect(await asset.text()).toContain("<title>Job Radar</title>");
  await page.getByRole("button",{name:"Toggle color theme"}).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme","light");
  await expect(mark).toBeVisible();
  await page.setViewportSize({width:390,height:844});
  await expect(page.getByRole("link",{name:/Job Radar/})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);
});
const emulatorConfig = (page: Page) => page.route("**/config.json", route=>route.fulfill({json:{apiKey:"demo-key",authDomain:`${project}.firebaseapp.com`,projectId:project,emulator:true}}));
const quoteRegion = (page: Page) => page.getByRole("complementary",{name:"Daily encouragement"});
const quoteText = (page: Page) => quoteRegion(page).locator("blockquote p");
const attribution = (q: DailyQuote) => `— ${q.author}, ${q.work}${q.locator ? `, ${q.locator}` : ""}${q.translator ? ` · tr. ${q.translator}` : ""}`;
const istNoon = (day: string) => new Date(`${day}T06:30:00.000Z`);
const istDaysFrom = (day: string, count: number) => Array.from({length:count},(_,i)=>indiaDay(Date.parse(`${day}T06:30:00.000Z`) + i * 86_400_000));
test("decorative background stays behind content, never intercepts clicks, overflows or animates under reduced motion", async ({page}) => {
  await emulatorConfig(page);
  await page.goto("/");
  await expect(page.getByRole("button",{name:/Continue with Google/})).toBeEnabled();
  for (const theme of ["dark","light"]) {
    if (await page.locator("html").getAttribute("data-theme") !== theme) await page.getByRole("button",{name:"Toggle color theme"}).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme",theme);
    for (const width of [1440,390]) {
      await page.setViewportSize({width,height:width > 400 ? 1100 : 844});
      const layers = await page.evaluate(()=>["::before","::after"].map(part=>{
        const s = getComputedStyle(document.body,part);
        return {content:s.content,position:s.position,zIndex:s.zIndex,pointerEvents:s.pointerEvents,image:s.backgroundImage};
      }));
      for (const layer of layers) {
        expect(layer).toMatchObject({content:'""',position:"absolute",zIndex:"-1",pointerEvents:"none"});
        expect(layer.image).toContain("radial-gradient");
      }
      expect(await page.evaluate(()=>document.documentElement.scrollWidth),`${theme} ${width}`).toBe(width);
      for (const name of ["Toggle color theme","Continue with Google"]) {
        const button = page.getByRole("button",{name:new RegExp(name)});
        const box = (await button.boundingBox())!;
        expect(await page.evaluate(([x,y])=>document.elementFromPoint(x,y)?.closest("button")?.textContent || document.elementFromPoint(x,y)?.closest("button")?.getAttribute("aria-label"),
          [box.x + box.width / 2, box.y + box.height / 2])).toMatch(new RegExp(name));
      }
    }
  }
  const animation = () => page.evaluate(()=>getComputedStyle(document.body,"::before").animationName);
  expect(await animation()).toBe("page-bg-in");
  await page.emulateMedia({reducedMotion:"reduce"});
  expect(await animation()).toBe("none");
});
test("daily encouragement stays under the sign-in header, credits its source and stays the same within an IST day", async ({page}) => {
  await emulatorConfig(page);
  await page.emulateMedia({reducedMotion:"reduce"});
  await page.clock.setFixedTime(new Date("2026-12-02T18:30:00.000Z"));
  await page.goto("/");
  const region = quoteRegion(page);
  await expect(region).toBeVisible();
  await expect(quoteText(page)).toHaveText(dailyQuote("2026-12-03").text);
  const layout = await region.evaluate(aside => {
    const header = document.querySelector(".topbar")!, main = document.querySelector("main")!;
    return { insideMain: !!aside.closest("main"), insideFooter: !!aside.closest("footer"),
      followsHeader: !!(header.compareDocumentPosition(aside) & Node.DOCUMENT_POSITION_FOLLOWING),
      precedesMain: !!(aside.compareDocumentPosition(main) & Node.DOCUMENT_POSITION_FOLLOWING),
      top: aside.getBoundingClientRect().top, bottom: aside.getBoundingClientRect().bottom,
      headerBottom: header.getBoundingClientRect().bottom, mainTop: main.getBoundingClientRect().top };
  });
  expect(layout).toMatchObject({insideMain:false, insideFooter:false, followsHeader:true, precedesMain:true});
  expect(layout.top).toBeGreaterThanOrEqual(layout.headerBottom - 1);
  expect(layout.bottom).toBeLessThanOrEqual(layout.mainTop + 1);
  await expect(quoteRegion(page)).toHaveCount(1);
  const footer = page.getByRole("contentinfo");
  await expect(footer).not.toContainText("Daily encouragement");
  await expect(footer).not.toContainText(dailyQuote("2026-12-03").text);
  await expect(footer).not.toContainText("portals complete");
  await page.clock.setFixedTime(new Date("2026-12-03T18:29:59.999Z"));
  await page.reload();
  await expect(quoteText(page)).toHaveText(dailyQuote("2026-12-03").text);
  await page.clock.setFixedTime(new Date("2026-12-03T18:30:00.000Z"));
  await page.reload();
  await expect(quoteText(page)).toHaveText(dailyQuote("2026-12-04").text);
  // Only public-domain sayings link out; original lines credit the site.
  const days = istDaysFrom("2026-12-03", DAILY_QUOTES.length);
  const sayingDay = days.find(day => dailyQuote(day).author)!, originalDay = days.find(day => !dailyQuote(day).author)!;
  for (const day of [sayingDay, originalDay]) {
    await page.clock.setFixedTime(istNoon(day));
    await page.reload();
    const quote = dailyQuote(day);
    await expect(region).toHaveAttribute("data-day",day);
    await expect(quoteText(page)).toHaveText(quote.text);
    if (quote.author) {
      await expect(region.locator("figcaption")).toHaveText(attribution(quote));
      const link = region.getByRole("link",{name:quote.work});
      await expect(link).toHaveAttribute("href",quote.source!);
      await expect(link).toHaveAttribute("target","_blank");
      await expect(link).toHaveAttribute("rel","noopener noreferrer");
      await expect(region.locator("blockquote")).toHaveAttribute("cite",quote.source!);
    } else {
      await expect(region.locator("figcaption")).toHaveText("— Job Radar original");
      await expect(region.getByRole("link")).toHaveCount(0);
    }
  }
  // The longest saying wraps on a phone without overflow and stays above the fold.
  const longestDay = days.reduce((a,b)=>{ const size = (d: string) => dailyQuote(d).text.length + (dailyQuote(d).author ? attribution(dailyQuote(d)).length : 0); return size(b) > size(a) ? b : a; });
  await page.setViewportSize({width:390,height:844});
  await page.clock.setFixedTime(istNoon(longestDay));
  await page.reload();
  await expect(quoteText(page)).toHaveText(dailyQuote(longestDay).text);
  await expect(region.locator("figcaption")).toHaveText(attribution(dailyQuote(longestDay)));
  const box = (await region.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  expect(box.y + box.height).toBeLessThan(844 / 2);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);
});
test("daily encouragement sits beside the job views or below their instructions on a phone", async ({page}, testInfo) => {
  await put("privateConfig","owner",{email:"owner@example.com"});
  await put("trackerMeta","status",{syncSchema:1,lastRefreshed:"2026-12-03T02:00:00Z"});
  const day = istDaysFrom("2026-12-03", DAILY_QUOTES.length)
    .filter(day => dailyQuote(day).author)
    .sort((a,b) => dailyQuote(b).text.length - dailyQuote(a).text.length)[0];
  const quote = dailyQuote(day);
  await page.clock.setFixedTime(istNoon(day));
  await page.emulateMedia({reducedMotion:"reduce"});
  await emulatorConfig(page);
  await page.goto("/");
  await page.getByRole("button",{name:/Continue with Google/}).click();
  const nav = page.getByRole("navigation",{name:"Job views"});
  const region = quoteRegion(page);
  for (const name of [/^Jobs /, /^Applied /, /^Referral applied /]) {
    await nav.getByRole("button",{name}).click();
    await expect(region).toHaveCount(1);
    await expect(page.getByRole("main").getByRole("complementary",{name:"Daily encouragement"})).toBeVisible();
    await expect(quoteText(page)).toHaveText(quote.text);
    await expect(region.locator("figcaption")).toHaveText(attribution(quote));
    await expect(region.getByRole("link",{name:quote.work})).toHaveAttribute("href",quote.source!);
  }
  await nav.getByRole("button",{name:/^Jobs /}).click();
  for (const width of [1440,320]) {
    await page.setViewportSize({width,height:900});
    const tabs = (await nav.boundingBox())!, note = (await page.locator(".tracking-note").boundingBox())!;
    const box = (await region.boundingBox())!, filters = (await page.getByRole("group",{name:"Search and filter jobs"}).boundingBox())!;
    if (width === 1440) {
      expect(box.x).toBeGreaterThanOrEqual(Math.max(tabs.x + tabs.width, note.x + note.width));
      expect(box.y).toBeLessThan(note.y + note.height);
    } else {
      expect(box.y).toBeGreaterThanOrEqual(note.y + note.height);
      expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    }
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(box.y + box.height).toBeLessThanOrEqual(filters.y);
    await expect(quoteText(page)).toHaveCSS("font-weight","600");
    await expect(region.locator("figcaption")).toHaveCSS("font-weight","600");
    await page.locator(".workspace-bar").screenshot({path:testInfo.outputPath(`quote-${width}.png`)});
    await page.getByRole("button",{name:"Toggle color theme"}).click();
  }
});
test("daily encouragement changes at IST midnight while open and catches up when a suspended tab resumes", async ({page}) => {
  await emulatorConfig(page);
  await page.emulateMedia({reducedMotion:"reduce"});
  await page.clock.install({time:new Date("2026-12-31T18:28:30.000Z")});
  await page.goto("/");
  const region = quoteRegion(page);
  await expect(quoteText(page)).toHaveText(dailyQuote("2026-12-31").text);
  await page.clock.runFor(120_000);
  await expect(region).toHaveAttribute("data-day","2027-01-01");
  await expect(quoteText(page)).toHaveText(dailyQuote("2027-01-01").text);
  await page.clock.pauseAt(new Date("2026-12-31T18:45:00.000Z"));
  await page.clock.setSystemTime(new Date("2027-01-02T03:30:00.000Z"));
  await page.waitForTimeout(250);
  await expect(quoteText(page)).toHaveText(dailyQuote("2027-01-01").text);
  await page.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));
  await expect(region).toHaveAttribute("data-day","2027-01-02");
  await expect(quoteText(page)).toHaveText(dailyQuote("2027-01-02").text);
  await page.clock.setSystemTime(new Date("2027-01-02T18:30:05.000Z"));
  await page.evaluate(()=>dispatchEvent(new PageTransitionEvent("pageshow",{persisted:true})));
  await expect(quoteText(page)).toHaveText(dailyQuote("2027-01-03").text);
  expect(indiaDay(Date.parse("2027-01-02T18:30:05.000Z"))).toBe("2027-01-03");
});
test("legacy direct, referral and Both share one record and preserve history through method changes", async ({page}) => {
  await fetch(`http://127.0.0.1:8080/emulator/v1/projects/${project}/databases/(default)/documents`, {method:"DELETE"});
  await put("privateConfig","owner",{email:"owner@example.com"});
  for (const id of ["legacy","direct","referral","both"]) await put("trackerJobs",id,{
    jobId:id,company:"Synthetic fixture",title:`Synthetic ${id} engineer`,location:"India",
    applyUrl:"https://example.com/fixture",experience:"3 years",arrangement:"Unavailable",
    posted:"Unavailable",foundOn:"2026-12-01",baseline:true,fit:"strong",fitReasons:[],fitScore:50,
    skills:["C#"],closed:false,description:"Synthetic method fixture, not a real opening.",
  });
  await put("applications","legacy",{
    applied:true,appliedAt:new Date("2025-01-01T00:00:00Z"),
    rejectionReceived:true,rejectedAt:new Date("2025-01-02T00:00:00Z"),
  });
  const original = await application("legacy");
  await put("trackerMeta","status",{lastRefreshed:"2026-12-01T02:00:00Z",complete:1,companies:1});
  await page.route("**/config.json", route=>route.fulfill({json:{apiKey:"demo-key",authDomain:`${project}.firebaseapp.com`,projectId:project,emulator:true}}));
  await page.emulateMedia({reducedMotion:"reduce"});
  await page.goto("/");
  await page.getByRole("button",{name:/Continue with Google/}).click();
  await expect(page.locator(".job-row")).toHaveCount(3);
  for (const [id,method] of [["direct","applied"],["referral","referral"],["both","both"]]) {
    const row = page.locator(`[data-job-id="${id}"]`);
    await expect(row.getByRole("link",{name:"Apply on official site ↗"})).toHaveAttribute("href","https://example.com/fixture");
    await expect(row.getByRole("link",{name:"Apply on official site ↗"})).toHaveAttribute("target","_blank");
    await statusButton(page,id,method).click();
    await expect(row).toHaveCount(0);
    const saved = await application(id);
    expect(saved.method.stringValue).toBe(method === "applied" ? "direct" : method);
    expect(saved.appliedAt.timestampValue).toBeTruthy();
  }
  await expect(page.locator(".stats strong").last()).toHaveText(/^4/);
  const directTab = page.getByRole("button",{name:/^Applied \d/});
  const referralTab = page.getByRole("button",{name:/^Referral applied \d/});
  await directTab.click();
  await expect(page.locator(".job-row")).toHaveCount(3);
  await expect(page.locator('[data-job-id="both"]')).toHaveCount(1);
  await expect(page.locator('[data-job-id="legacy"]')).toHaveClass(/rejected/);
  await expect(statusButton(page,"legacy","applied")).toHaveAttribute("aria-pressed","true");
  await statusButton(page,"legacy","applied").focus();
  await expect(statusButton(page,"legacy","applied")).toBeFocused();
  await statusButton(page,"legacy","both").press("Enter");
  await expect(referralTab).toHaveText("Referral applied 3");
  expect(await application("legacy")).toEqual({...original,method:{stringValue:"both"}});
  await page.getByRole("button",{name:"Undo",exact:true}).click();
  await expect(statusButton(page,"legacy","applied")).toHaveAttribute("aria-pressed","true");
  expect(await application("legacy")).toEqual({...original,method:{stringValue:"direct"}});
  await statusButton(page,"legacy","both").click();
  await referralTab.click();
  await expect(page.locator(".job-row")).toHaveCount(3);
  await expect(page.locator('[data-job-id="both"]')).toHaveCount(1);
  await expect(page.locator('[data-job-id="direct"]')).toHaveCount(0);
  await expect(page.locator('[data-job-id="legacy"]')).toHaveClass(/rejected/);
  await statusButton(page,"legacy","referral").click();
  await expect(directTab).toHaveText("Applied 2");
  expect(await application("legacy")).toEqual({...original,method:{stringValue:"referral"}});
  await page.reload();
  await referralTab.click();
  await expect(statusButton(page,"legacy","referral")).toHaveAttribute("aria-pressed","true");
  await statusButton(page,"legacy","both").click();
  const legacy = page.locator('[data-job-id="legacy"]');
  await legacy.getByRole("button",{name:/Rejection received/}).click();
  await expect(legacy).not.toHaveClass(/rejected/);
  // Method undo must not restore an outcome changed independently afterward.
  await page.getByRole("button",{name:"Undo",exact:true}).click();
  await expect(statusButton(page,"legacy","referral")).toHaveAttribute("aria-pressed","true");
  expect((await application("legacy")).rejectionReceived.booleanValue).toBe(false);
  expect((await application("legacy")).appliedAt).toEqual(original.appliedAt);
  await statusButton(page,"legacy","both").click();
  await expect(statusButton(page,"legacy","both")).toBeEnabled();
  await expect.poll(async () => (await application("legacy")).method).toEqual({stringValue:"both"});
  const saved = await application("legacy");
  await statusButton(page,"legacy","both").click();
  expect(await application("legacy")).toEqual(saved);
  await page.setViewportSize({width:390,height:844});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);
  await expect(referralTab).toBeVisible();
  const toastBounds = await page.locator(".toast").boundingBox();
  expect(toastBounds!.x).toBeGreaterThanOrEqual(16);
  expect(toastBounds!.x + toastBounds!.width).toBeLessThanOrEqual(374);
  await page.getByRole("button",{name:"Dismiss notification"}).click();
  const screenshots = path.resolve("..",".tracker","screenshots");
  mkdirSync(screenshots,{recursive:true});
  await page.screenshot({path:path.join(screenshots,"referral-methods-mobile.png"),animations:"disabled",fullPage:true});
  await page.setViewportSize({width:1440,height:1100});
  await page.screenshot({path:path.join(screenshots,"referral-methods-desktop.png"),animations:"disabled",fullPage:true});
  await statusButton(page,"legacy","not-applied").click();
  await expect(legacy).toHaveCount(0);
  expect(await application("legacy")).toEqual({
    applied:{booleanValue:false},appliedAt:{nullValue:null},rejectionReceived:{booleanValue:false},rejectedAt:{nullValue:null},
  });
  await page.getByRole("button",{name:"Undo",exact:true}).click();
  await expect(statusButton(page,"legacy","both")).toHaveAttribute("aria-pressed","true");
  expect((await application("legacy")).method).toEqual(saved.method);
  const all = await (await fetch(`${base}/applications`,{headers:{Authorization:"Bearer owner"}})).json();
  expect(all.documents).toHaveLength(4);
});
test("owner flows, live sections, persistence, mobile and reduced motion", async ({page}) => {
  page.on("pageerror", error => console.error("Browser error:", error.message));
  page.on("console", message => { if (message.type() === "error") console.error(message.text()); });
  const seedPath = path.resolve("..",".tracker","site-seed.json");
  const day = new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
  const fixture = (baseline: boolean, fit: string, jobId: string) => ({
    baseline, fit, jobId, foundOn:day, company:"Example test fixture", title:"Software Engineer",
    applyUrl:"https://example.com/test-fixture", location:"India", experience:"3 years",
    posted:"Unavailable", arrangement:"Unavailable", description:"Synthetic UI-test fixture, not a real opening.",
    fitReasons:["Test fixture"], fitScore:50,skills:["C#"],closed:false,
  });

  const seed = existsSync(seedPath) ? JSON.parse(readFileSync(seedPath,"utf8")) : {
    today:day, jobs:{new:fixture(false,"strong","new"),old:fixture(true,"strong","old"),aligned:fixture(true,"aligned","aligned")},
    meta:{lastRefreshed:new Date().toISOString(),complete:22,companies:44,limitations:["Test fixture"]},
  };
  // The new-today scenario must not expire with a previously exported test fixture.
  for (const job of Object.values(seed.jobs) as {foundOn:string}[]) {
    if (job.foundOn === seed.today) job.foundOn = day;
  }
  seed.today = day;
  await fetch(`http://127.0.0.1:8080/emulator/v1/projects/${project}/databases/(default)/documents`, {method:"DELETE"});
  await put("privateConfig","owner",{email:"owner@example.com"});
  for (const [id, job] of Object.entries(seed.jobs)) await put("trackerJobs",id,job as Record<string,unknown>);
  await put("trackerMeta","status",seed.meta);
  const entries = (Object.entries(seed.jobs) as [string, any][])
    .filter(([,job]) => currentOpening(job));
  const newJobs = entries.filter(([,j]) => !j.baseline && j.foundOn === seed.today);
  expect(newJobs.length).toBeGreaterThan(0);
  const [id, job] = newJobs[0];
  await page.route("**/config.json", route=>route.fulfill({json:{apiKey:"demo-key",authDomain:`${project}.firebaseapp.com`,projectId:project,emulator:true}}));
  await page.emulateMedia({ colorScheme:"light" });
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-theme","dark");
  await page.getByRole("button",{name:/Continue with Google/}).click();
  await expect(page.getByRole("heading",{name:"New openings for today"})).toBeVisible();
  await expect(quoteText(page)).toHaveText(dailyQuote(day).text);
  const section = page.locator(".new-section");
  await expect(section.locator(".job-row")).toHaveCount(newJobs.length);
  await expect(page.locator(".job-row")).toHaveCount(entries.length);
  expect(await page.locator("h2").allTextContents()).toEqual(expect.arrayContaining([
    expect.stringContaining("New openings for today"),expect.stringContaining("Strong fits"),expect.stringContaining("Other openings aligning")]));
  await statusButton(page,job.jobId,"applied").click();
  await expect(page.locator(`[data-job-id="${job.jobId}"]`)).toHaveCount(0);
  await page.getByRole("button",{name:"Undo",exact:true}).click();
  await expect(page.locator(`[data-job-id="${job.jobId}"]`)).toHaveCount(1);
  await statusButton(page,job.jobId,"applied").click();
  await page.getByRole("button",{name:/^Applied \d/}).click();
  await expect(page.locator(".job-row")).toHaveCount(1);
  await expect(page.locator(".date-cell")).toContainText("IST");
  await page.getByRole("button",{name:"Mark rejection received"}).click();
  await expect(page.locator(".job-row")).toHaveClass(/rejected/);
  await page.reload();
  await page.getByRole("button",{name:/^Applied \d/}).click();
  await expect(page.locator(".job-row")).toHaveClass(/rejected/);
  const screenshots = path.resolve("..",".tracker","screenshots");
  mkdirSync(screenshots,{recursive:true});
  await expect(page.locator(".stats strong").first()).toHaveText(new RegExp(`^${entries.length-1}`));
  await page.screenshot({path:path.join(screenshots,"applied-desktop.png"), animations:"disabled"});
  await page.getByRole("button",{name:/Rejection received/}).click();
  await expect(page.locator(".job-row")).not.toHaveClass(/rejected/);
  await statusButton(page,job.jobId,"not-applied").click();
  await page.getByRole("button",{name:/^Jobs \d/}).click();
  await page.locator(".toast").getByRole("button",{name:"Dismiss notification"}).click();
  await expect(section.locator(".job-row")).toHaveCount(newJobs.length);
  await expect(page.locator(".stats strong").first()).toHaveText(new RegExp(`^${entries.length}`));
  await page.screenshot({path:path.join(screenshots,"jobs-desktop.png"), animations:"disabled"});
  await page.setViewportSize({width:390,height:844});
  await expect(page.getByRole("heading",{name:"New openings for today"})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);
  await page.screenshot({path:path.join(screenshots,"jobs-mobile.png"), animations:"disabled"});
  await page.emulateMedia({reducedMotion:"reduce"});
  await expect(page.locator(".new-indicator")).toHaveCSS("animation-name","none");
  for (const [key, record] of newJobs) await put("trackerJobs",key,{...record,baseline:true});
  await expect(section).toContainText("You're all caught up.");
  await expect(section).toContainText("Last checked:");
  for (const [key, record] of newJobs) await put("trackerJobs",key,record);
  await page.getByRole("button",{name:/Refresh openings/}).click();
  await expect(page.getByText("Waiting for the tracker on your PC")).toBeVisible();
  const request = await (await fetch(`${base}/refreshRequests/current`, {headers:{Authorization:"Bearer owner"}})).json();
  await put("trackerMeta","status",{...seed.meta,refreshState:"failed",lastRequest:request.fields.requestedAt.timestampValue});
  await expect(page.getByText("Refresh failed. Restart the tracker on your PC and try again.")).toBeVisible();
  await expect(page.getByRole("button",{name:/Refresh openings/})).toBeEnabled();
  await put("trackerMeta","status",{...seed.meta,refreshMode:"cloud"});
  await expect(page.getByRole("link",{name:/Run refresh on GitHub/})).toHaveAttribute("href","https://github.com/om306316/AI-Job-Hunting/actions/workflows/refresh.yml");
  await expect(page.getByText("Waiting for the tracker on your PC")).toHaveCount(0);
  await page.getByRole("button",{name:"Sign out"}).click();
  await expect(page.getByRole("button",{name:/Continue with Google/})).toBeVisible();
  await page.screenshot({path:path.join(screenshots,"sign-in-mobile.png"), animations:"disabled"});
});

test("loading, denied access and unseeded setup never look like an empty successful search", async ({page}) => {
  await fetch(`http://127.0.0.1:8080/emulator/v1/projects/${project}/databases/(default)/documents`, {method:"DELETE"});
  await page.route("**/config.json", route=>route.fulfill({json:{apiKey:"demo-key",authDomain:`${project}.firebaseapp.com`,projectId:project,emulator:true}}));
  const held: Route[] = [];
  await page.route("http://127.0.0.1:8080/**", route => { held.push(route); });
  await page.goto("/");
  await page.getByRole("button",{name:/Continue with Google/}).click();
  await expect(page.getByLabel("Loading openings")).toBeVisible();
  await expect(page.getByLabel("Your search at a glance")).toHaveCount(0);
  await expect(page.getByText("You're all caught up.")).toHaveCount(0);
  await page.unroute("http://127.0.0.1:8080/**");
  for (const route of held) await route.continue();
  await expect(page.getByRole("alert")).toContainText("private workspace could not be loaded");
  await expect(page.getByLabel("Your search at a glance")).toHaveCount(0);
  await expect(page.getByText("You're all caught up.")).toHaveCount(0);
  await expect(page.getByRole("button",{name:/Refresh openings/})).toBeDisabled();
  await put("privateConfig","owner",{email:"owner@example.com"});
  await page.getByRole("button",{name:"Retry workspace"}).click();
  await expect(page.getByText("Workspace setup is not finished.")).toBeVisible();
  await expect(page.getByLabel("Your search at a glance")).toHaveCount(0);
  await expect(page.getByText("You're all caught up.")).toHaveCount(0);
  await put("trackerMeta","status",{lastRefreshed:new Date().toISOString(),complete:44,companies:44});
  await expect(page.getByLabel("Your search at a glance")).toBeVisible();
  await expect(page.getByText("You're all caught up.")).toBeVisible();
});

test("each section is newest first, discovery fallback is labelled, Applied uses application time", async ({page}) => {
  await fetch(`http://127.0.0.1:8080/emulator/v1/projects/${project}/databases/(default)/documents`, {method:"DELETE"});
  await put("privateConfig","owner",{email:"owner@example.com"});
  const day = new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
  const rows = [
    {jobId:"new-old",fit:"strong",baseline:false,posted:"2000-01-01"},
    {jobId:"new-recent",fit:"aligned",baseline:false,posted:"2001-01-01"},
    {jobId:"strong-old",fit:"strong",baseline:true,posted:"2000-01-01"},
    {jobId:"strong-fallback",fit:"strong",baseline:true,posted:"Unavailable"},
    {jobId:"aligned-old",fit:"aligned",baseline:true,posted:"2000-01-01"},
    {jobId:"aligned-recent",fit:"aligned",baseline:true,posted:"2001-01-01"},
  ];
  for (const row of rows) await put("trackerJobs",row.jobId,{
    ...row,foundOn:day,firstDiscovered:new Date().toISOString(),company:"Synthetic fixture",title:"Software Engineer",
    applyUrl:"https://example.com/fixture",location:"India",experience:"3 years",arrangement:"Unavailable",
    description:"Synthetic sorting fixture, not a real opening.",fitReasons:[],fitScore:row.fit==="strong"?100:1,skills:[],closed:false,
  });

  await put("trackerMeta","status",{lastRefreshed:new Date().toISOString(),complete:1,companies:1});
  await page.route("**/config.json", route=>route.fulfill({json:{apiKey:"demo-key",authDomain:`${project}.firebaseapp.com`,projectId:project,emulator:true}}));
  await page.goto("/");
  await page.getByRole("button",{name:/Continue with Google/}).click();
  for (const [section, ids] of [
    ["New openings for today",["new-recent","new-old"]],
    ["Strong fits",["strong-fallback","strong-old"]],
    ["Other openings aligning",["aligned-recent","aligned-old"]],
  ] as const) {
    const table = page.getByRole("table",{name:section});
    await expect(table.locator(".job-row")).toHaveCount(2);
    expect(await table.locator(".job-row").evaluateAll(nodes=>nodes.map(n=>n.getAttribute("data-job-id")))).toEqual(ids);
  }
  await expect(page.locator('[data-job-id="strong-fallback"] .date-cell')).toContainText("DISCOVERED");
  await expect(page.locator('[data-job-id="strong-fallback"] .date-cell')).toContainText("Official posting date unavailable");
  await statusButton(page,"new-recent","applied").click();
  await statusButton(page,"new-old","applied").click();
  await page.getByRole("button",{name:/^Applied \d/}).click();
  await expect(page.locator(".job-row")).toHaveCount(2);
  expect(await page.locator(".job-row").evaluateAll(nodes=>nodes.map(n=>n.getAttribute("data-job-id")))).toEqual(["new-old","new-recent"]);
});

test("company, individual location and posted filters combine with search and reset on mobile", async ({page}) => {
    await fetch(`http://127.0.0.1:8080/emulator/v1/projects/${project}/databases/(default)/documents`, {method:"DELETE"});
    await put("privateConfig","owner",{email:"owner@example.com"});
    await page.clock.setFixedTime(new Date("2026-12-01T02:00:00Z"));
    const rows = [
      {jobId:"new-old",baseline:false,fit:"strong"},
      {jobId:"new-recent",baseline:false,fit:"strong",posted:"2026-12-01T01:00:00Z",skills:["Go"]},
      {jobId:"strong",baseline:true,fit:"strong"},
      {jobId:"aligned",baseline:true,fit:"aligned"},
      {jobId:"before-midnight",baseline:true,fit:"strong",posted:"2026-11-30T18:29:59.999Z"},
      {jobId:"unknown-posted",baseline:true,fit:"strong",posted:"Unavailable"},
      {jobId:"other-company",baseline:true,fit:"strong",company:"Other fixture"},
      {jobId:"other-location",baseline:true,fit:"aligned",location:"Bengaluru, India"},
    ];
    for (const row of rows) await put("trackerJobs",row.jobId,{
      company:"Example fixture",location:"Bengaluru, India; Hyderabad, India",foundOn:"2026-12-01",
      firstDiscovered:"2026-12-01T01:30:00Z",posted:"2026-11-30T18:30:00Z",skills:["C#"],
      title:"Software Engineer",applyUrl:"https://example.com/fixture",experience:"3 years",
      arrangement:"Unavailable",description:"Synthetic filter fixture, not a real opening.",
      fitReasons:[],fitScore:50,closed:false,...row,
    });

    await put("trackerMeta","status",{lastRefreshed:"2026-12-01T02:00:00Z",complete:2,companies:2});
    await page.route("**/config.json", route=>route.fulfill({json:{apiKey:"demo-key",authDomain:`${project}.firebaseapp.com`,projectId:project,emulator:true}}));
    await page.goto("/");
    await page.getByRole("button",{name:/Continue with Google/}).click();
    await expect(page.locator(".job-row")).toHaveCount(8);
    const company = picker(page,"Company");
    const location = picker(page,"Location");
    const posted = picker(page,"Posted");
    await expectOptions(page,"Company",["All companies","Example fixture","Other fixture"]);
    await expectOptions(page,"Location",["All locations","Bengaluru, India","Hyderabad, India"]);
    await expectOptions(page,"Posted",["Any time","Today (IST)","Last 7 days","Last 30 days"]);
    expect(await page.locator(".new-section .job-row").evaluateAll(nodes=>nodes.map(n=>n.getAttribute("data-job-id")))).toEqual(["new-recent","new-old"]);
    await pick(page,"Company","Example fixture");
    await pick(page,"Location","Hyderabad, India");
    await pick(page,"Posted","Today (IST)");
    await page.getByRole("searchbox",{name:"Search job ID or title"}).fill("C#");
    await expect(page.locator(".job-row")).toHaveCount(3);
    for (const title of ["New openings for today","Strong fits","Other openings aligning"]) {
      await expect(page.getByRole("table",{name:title}).locator(".job-row")).toHaveCount(1);
    }
    await expect(page.getByText("Showing 3 of 8 openings")).toBeVisible();
    await expect(page.locator('[data-job-id="before-midnight"]')).toHaveCount(0);
    await expect(page.locator('[data-job-id="unknown-posted"]')).toHaveCount(0);
    await company.focus();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button",{name:"Hide Example fixture from Jobs",exact:true})).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(location).toBeFocused();
    await page.keyboard.press("/");
    await expect(location).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(posted).toBeFocused();
    await page.keyboard.press("Enter");
    const postedList = page.getByRole("listbox");
    await expect(postedList.getByRole("option",{name:"Today (IST)",exact:true})).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(postedList.getByRole("option",{name:"Last 7 days",exact:true})).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(postedList).toHaveCount(0);
    await expect(posted).toHaveText("Today (IST)");
    await expect(posted).toBeFocused();

    const companies = page.getByRole("listbox",{name:"Company options",exact:true});
    const companySearch = page.getByRole("combobox",{name:"Search companies",exact:true});
    await company.focus();
    await page.keyboard.press("ArrowDown");
    await expect(companySearch).toBeFocused();
    await expect(companies.getByRole("option",{name:"Example fixture",exact:true})).toHaveAttribute("aria-checked","true");
    await expect(companies.getByRole("option",{name:"Example fixture",exact:true})).toHaveAttribute("aria-selected","true");
    await expect(companies.getByRole("button")).toHaveCount(0);
    await page.keyboard.press("ArrowDown");
    await expect(companies.getByRole("option",{name:"Other fixture",exact:true})).toHaveAttribute("aria-selected","true");
    await page.keyboard.press("Enter");
    await expect(companies).toHaveCount(0);
    await expect(company).toHaveText("Other fixture");
    await expect(company).toBeFocused();
    await expect(page.locator(".job-row")).toHaveCount(1);
    await expect(page.getByRole("button",{name:"Hide Other fixture from Jobs",exact:true})).toBeEnabled();
    await page.keyboard.press("x");
    await expect(companySearch).toBeFocused();
    await expect(companySearch).toHaveValue("x");
    await page.keyboard.type("ample FIX");
    await expect(companies.locator(".picker-option-label")).toHaveText(["Example fixture"]);
    await page.keyboard.press("Enter");
    await expect(company).toHaveText("Example fixture");
    await expect(page.locator(".job-row")).toHaveCount(3);
    await page.keyboard.press("Enter");
    await expect(companySearch).toBeFocused();
    await page.keyboard.type("zz-no-company");
    await expect(companies.getByRole("option")).toHaveCount(0);
    await expect(page.getByText("No companies match “zz-no-company”.")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(companies).toHaveCount(0);
    await expect(company).toBeFocused();
    await expect(company).toHaveText("Example fixture");
    await page.keyboard.press("Enter");
    await expect(companySearch).toHaveValue("");
    await page.keyboard.press("Tab");
    await expect(companies).toHaveCount(0);
    await expect(page.getByRole("button",{name:"Hide Example fixture from Jobs",exact:true})).toBeFocused();
    await company.focus();
    await page.keyboard.press("ArrowDown");
    await expect(companySearch).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(companies).toHaveCount(0);
    await expect(company).toBeFocused();
    const screenshots = path.resolve("..",".tracker","screenshots");
    mkdirSync(screenshots,{recursive:true});
    await page.screenshot({path:path.join(screenshots,"filters-desktop.png"),animations:"disabled"});
    await page.setViewportSize({width:390,height:844});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);
    await expect(company).toBeVisible();
    await expect(location).toBeVisible();
    await expect(posted).toBeVisible();
    await company.click();
    const popup = await page.locator(".picker-content").boundingBox();
    if (!popup) throw new Error("Company picker popup has no layout bounds");
    expect(popup.x).toBeGreaterThanOrEqual(0);
    expect(popup.x + popup.width).toBeLessThanOrEqual(390);
    expect(popup.y + popup.height).toBeLessThanOrEqual(844);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);
    await page.keyboard.press("Escape");
    await page.screenshot({path:path.join(screenshots,"filters-mobile.png"),animations:"disabled"});
    await page.getByRole("button",{name:"Reset filters",exact:true}).click();
    await expect(company).toHaveText("All companies");
    await expect(location).toHaveText("All locations");
    await expect(posted).toHaveText("Any time");
    await expect(page.getByRole("searchbox",{name:"Search job ID or title"})).toHaveValue("");
    await expect(page.locator(".job-row")).toHaveCount(8);
    await expect(page.locator('[data-job-id="unknown-posted"]')).toHaveCount(1);
    await expect(page.getByRole("button",{name:"Reset filters",exact:true})).toBeDisabled();
});

test("Hide beside Company keeps a company out of Jobs until shown, without touching history or removals", async ({page}) => {
  await fetch(`http://127.0.0.1:8080/emulator/v1/projects/${project}/databases/(default)/documents`, {method:"DELETE"});
  await put("privateConfig","owner",{email:"owner@example.com"});
  const fixture = {
    company:"Synthetic keep co",title:"Backend Engineer",location:"Pune, India",applyUrl:"https://example.com/fixture",
    experience:"3 years",arrangement:"Unavailable",posted:"Unavailable",foundOn:"2026-12-01",baseline:true,fit:"aligned",
    fitReasons:[],fitScore:40,skills:[],closed:false,description:"Synthetic company-hide fixture, not a real opening.",
  };
  const hidden = {...fixture,company:"Synthetic hide co"};
  await put("trackerJobs","keep-1",{...fixture,jobId:"keep-1"});
  await put("trackerJobs","keep-2",{...fixture,jobId:"keep-2",title:"Platform Engineer",location:"Hyderabad, India"});
  await put("trackerJobs","hide-1",{...hidden,jobId:"hide-1"});
  await put("trackerJobs","hide-2",{...hidden,jobId:"hide-2",title:"Full Stack Engineer"});
  for (const id of ["hide-removed","hide-applied","hide-referral"]) await put("trackerJobs",id,{...hidden,jobId:id});
  await put("openingDismissals","hide-removed",{dismissedAt:new Date("2025-01-03T00:00:00Z")});
  await put("applications","hide-applied",{applied:true,method:"direct",appliedAt:new Date("2025-01-01T00:00:00Z"),rejectionReceived:false,rejectedAt:null});
  await put("applications","hide-referral",{applied:true,method:"referral",appliedAt:new Date("2025-01-01T00:00:00Z"),rejectionReceived:true,rejectedAt:new Date("2025-01-02T00:00:00Z")});
  const before = {
    applied: await application("hide-applied"), referral: await application("hide-referral"),
    removed: await stored("openingDismissals","hide-removed"), job: await stored("trackerJobs","hide-1"),
  };
  await put("trackerMeta","status",{syncSchema:1,lastRefreshed:"2026-12-01T02:00:00Z",complete:1,companies:1});
  await page.route("**/config.json", route=>route.fulfill({json:{apiKey:"demo-key",authDomain:`${project}.firebaseapp.com`,projectId:project,emulator:true}}));
  await page.emulateMedia({reducedMotion:"reduce"});
  await page.setViewportSize({width:1440,height:1000});
  await page.goto("/");
  await page.getByRole("button",{name:/Continue with Google/}).click();
  const ids = () => page.locator(".job-row").evaluateAll(nodes=>nodes.map(n=>n.getAttribute("data-job-id")).sort());
  const company = picker(page,"Company");
  const location = picker(page,"Location");
  const search = page.getByRole("searchbox",{name:"Search job ID or title"});
  const hideButton = page.locator(".hide-company");
  const toast = page.locator(".toast");
  const beside = async () => {
    const [select, button] = [await company.boundingBox(), await hideButton.boundingBox()];
    if (!select || !button) throw new Error("Company selector or Hide button has no layout bounds");
    expect(button.x).toBeGreaterThanOrEqual(select.x + select.width);
    expect(button.x - select.x - select.width).toBeLessThanOrEqual(12);
    expect(Math.abs(button.y + button.height / 2 - select.y - select.height / 2)).toBeLessThanOrEqual(2);
    expect(button.height).toBeGreaterThanOrEqual(44);
  };
  await expect.poll(ids).toEqual(["hide-1","hide-2","keep-1","keep-2"]);
  await expect(hideButton).toHaveText("Hide");
  await expect(page.getByRole("button",{name:"Hide company (choose a company first)",exact:true})).toBeDisabled();
  await expect(page.locator(".hidden-companies")).toHaveCount(0);
  await beside();
  await pick(page,"Location","Pune, India");
  await search.fill("engineer");
  await pick(page,"Company","Synthetic hide co");
  await expect.poll(ids).toEqual(["hide-1","hide-2"]);
  const hideCo = page.getByRole("button",{name:"Hide Synthetic hide co from Jobs",exact:true});
  await expect(hideCo).toBeEnabled();
  await hideCo.focus();
  await page.keyboard.press("Enter");
  await expect(toast).toContainText("Synthetic hide co hidden from Jobs. Applications and removed listings are unchanged.");
  await expect(company).toHaveText("All companies");
  await expect(company).toBeFocused();
  await expect(location).toHaveText("Pune, India");
  await expect(search).toHaveValue("engineer");
  await expect.poll(ids).toEqual(["keep-1"]);
  await expectOptions(page,"Company",["All companies","Synthetic keep co"]);
  await expect(page.getByText("Showing 1 of 2 openings · 2 from hidden companies not shown")).toBeVisible();
  await expect(page.getByRole("button",{name:/^Jobs 2/})).toBeVisible();
  const key = hideKey("Synthetic hide co");
  expect(await storedIds("companyHides")).toEqual([key]);
  expect((await stored("companyHides",key)).company).toEqual({stringValue:"Synthetic hide co"});
  expect((await stored("companyHides",key)).hiddenAt.timestampValue).toBeTruthy();
  await toast.getByRole("button",{name:"Undo",exact:true}).click();
  await expect(toast).toContainText("Synthetic hide co is back in Jobs.");
  await expect.poll(ids).toEqual(["hide-1","hide-2","keep-1"]);
  expect(await storedIds("companyHides")).toEqual([]);
  await pick(page,"Company","Synthetic hide co");
  await hideCo.click();
  await expect.poll(ids).toEqual(["keep-1"]);
  await page.getByRole("button",{name:"Reset filters",exact:true}).click();
  await expect.poll(ids).toEqual(["keep-1","keep-2"]);
  await page.reload();
  await expect(page.getByRole("button",{name:/^Jobs 2/})).toBeVisible();
  await expect.poll(ids).toEqual(["keep-1","keep-2"]);
  await put("trackerJobs","hide-future",{...hidden,jobId:"hide-future",title:"Software Engineer II"});
  await put("trackerJobs","keep-future",{...fixture,jobId:"keep-future",title:"Software Engineer II"});
  await expect.poll(ids).toEqual(["keep-1","keep-2","keep-future"]);
  await search.fill("hide-future");
  await expect(page.locator(".job-row")).toHaveCount(0);
  await search.fill("");
  await page.getByRole("button",{name:/^Applied 1/}).click();
  await expect.poll(ids).toEqual(["hide-applied"]);
  await page.getByRole("button",{name:/^Referral applied 1/}).click();
  await expect.poll(ids).toEqual(["hide-referral"]);
  await expect(page.locator('[data-job-id="hide-referral"]')).toHaveClass(/rejected/);
  await page.getByRole("button",{name:/^Jobs 3/}).click();
  const panel = page.locator(".hidden-companies");
  await panel.locator("summary").click();
  await expect(panel.locator("summary")).toContainText("Hidden companies 1");
  await expect(panel.locator("li")).toHaveText([/Synthetic hide co\s*3 openings hidden\s*Show/]);
  await pick(page,"Company","Synthetic keep co");
  await beside();
  const screenshots = path.resolve("..",".tracker","screenshots");
  mkdirSync(screenshots,{recursive:true});
  await page.locator(".job-filters").evaluate(node=>{ node.scrollIntoView({block:"start"}); scrollBy(0,-24); });
  await page.screenshot({path:path.join(screenshots,"company-hide-desktop.png"),animations:"disabled"});
  await page.setViewportSize({width:390,height:844});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);
  await beside();
  await page.locator(".job-filters").evaluate(node=>{ node.scrollIntoView({block:"start"}); scrollBy(0,-16); });
  await page.screenshot({path:path.join(screenshots,"company-hide-mobile.png"),animations:"disabled"});
  await page.setViewportSize({width:1440,height:1000});
  await pick(page,"Company","All companies");
  await page.getByRole("button",{name:"Show Synthetic hide co in Jobs",exact:true}).click();
  await expect(toast).toContainText("Synthetic hide co is back in Jobs. Individually removed listings stay removed.");
  await expect.poll(ids).toEqual(["hide-1","hide-2","hide-future","keep-1","keep-2","keep-future"]);
  await expect(page.locator(".hidden-companies")).toHaveCount(0);
  expect(await storedIds("companyHides")).toEqual([]);
  await toast.getByRole("button",{name:"Undo",exact:true}).click();
  await expect(toast).toContainText("Synthetic hide co hidden from Jobs again.");
  await expect.poll(ids).toEqual(["keep-1","keep-2","keep-future"]);
  await page.locator(".hidden-companies summary").click();
  await page.getByRole("button",{name:"Show Synthetic hide co in Jobs",exact:true}).click();
  await expect.poll(ids).toEqual(["hide-1","hide-2","hide-future","keep-1","keep-2","keep-future"]);
  expect(await storedIds("companyHides")).toEqual([]);
  expect(await storedIds("openingDismissals")).toEqual(["hide-removed"]);
  expect(await storedIds("applications")).toEqual(["hide-applied","hide-referral"]);
  expect(await application("hide-applied")).toEqual(before.applied);
  expect(await application("hide-referral")).toEqual(before.referral);
  expect(await stored("openingDismissals","hide-removed")).toEqual(before.removed);
  expect(await stored("trackerJobs","hide-1")).toEqual(before.job);
});

test("job ID and title search combines with filters, clears and stays read-only on desktop and mobile", async ({page}) => {
  await fetch(`http://127.0.0.1:8080/emulator/v1/projects/${project}/databases/(default)/documents`, {method:"DELETE"});
  await put("privateConfig","owner",{email:"owner@example.com"});
  const fixture = {
    company:"Synthetic search co",location:"Hyderabad, India",applyUrl:"https://example.com/fixture",experience:"3 years",
    arrangement:"Unavailable",posted:"Unavailable",foundOn:"2026-12-01",baseline:true,fit:"aligned",fitReasons:[],fitScore:40,
    skills:[],closed:false,description:"Synthetic search fixture, not a real opening.",
  };
  await put("trackerJobs","hyphen",{...fixture,jobId:"J0326-2054",title:"Software  Engineer II – Backend Platform"});
  await put("trackerJobs","numeric",{...fixture,jobId:"200694895-1052",title:"Full Stack Engineer",company:"Other search co",location:"Bengaluru, India"});
  await put("trackerJobs","punct",{...fixture,jobId:"R-77.1/AB",title:"Platform Engineer",location:"Pune, India"});
  await put("trackerJobs","applied-search",{...fixture,jobId:"APP-42",title:"Backend Developer"});
  await put("applications","applied-search",{applied:true,method:"direct",appliedAt:new Date("2025-01-01T00:00:00Z")});
  const original = await application("applied-search");
  await put("trackerMeta","status",{syncSchema:1,lastRefreshed:"2026-12-01T02:00:00Z",complete:1,companies:1});
  await page.route("**/config.json", route=>route.fulfill({json:{apiKey:"demo-key",authDomain:`${project}.firebaseapp.com`,projectId:project,emulator:true}}));
  await page.emulateMedia({reducedMotion:"reduce"});
  await page.setViewportSize({width:1440,height:1000});
  await page.goto("/");
  await page.getByRole("button",{name:/Continue with Google/}).click();
  await expect(page.locator(".job-row")).toHaveCount(3);
  const search = page.getByRole("searchbox",{name:"Search job ID or title"});
  const company = picker(page,"Company");
  const ids = () => page.locator(".job-row").evaluateAll(nodes=>nodes.map(n=>n.getAttribute("data-job-id")).sort());
  const box = async (locator: ReturnType<Page["locator"]>) => {
    const bounds = await locator.boundingBox();
    if (!bounds) throw new Error("Toolbar control has no layout bounds");
    return bounds;
  };
  const searchLeftOfCompany = async (maxCompanyWidth: number) => {
    const [field, companyBox, toolbar] = [await box(page.locator(".search")), await box(company), await box(page.locator(".job-filters"))];
    expect(field.x + field.width).toBeLessThanOrEqual(companyBox.x);
    expect(companyBox.x - field.x - field.width).toBeLessThanOrEqual(24);
    expect(Math.abs(field.y + field.height / 2 - companyBox.y - companyBox.height / 2)).toBeLessThanOrEqual(2);
    expect(companyBox.width).toBeLessThanOrEqual(maxCompanyWidth);
    expect(companyBox.width).toBeLessThan(field.width);
    expect(companyBox.width / toolbar.width).toBeLessThan(.25);
  };
  await searchLeftOfCompany(210);
  expect(await page.locator(".job-filters > *").evaluateAll(nodes=>nodes.map(n=>n.className))).toEqual(["search-field","filter-field company-filter","filter-field location-filter","filter-field posted-filter","quiet reset-filters"]);
  await expect(page.locator(".workspace-bar").getByRole("searchbox")).toHaveCount(0);
  await expect(page.getByRole("searchbox")).toHaveCount(1);
  await page.setViewportSize({width:1024,height:900});
  await searchLeftOfCompany(210);
  await page.setViewportSize({width:1440,height:1000});
  await expect(page.getByText("Search job ID or title",{exact:true})).toBeVisible();
  await page.evaluate(()=>(document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press("/");
  await expect(search).toBeFocused();
  for (const [query,expected] of [
    ["  j0326-2054  ",["J0326-2054"]], ["#200694895-1052",["200694895-1052"]], ["r-77.1/ab",["R-77.1/AB"]],
    ["R 77 1 AB",["R-77.1/AB"]], ["0326 2054",["J0326-2054"]], ["BACKEND platform",["J0326-2054"]],
    ["software engineer ii - backend",["J0326-2054"]], [" PLATFORM ",["J0326-2054","R-77.1/AB"]], ["   ",["200694895-1052","J0326-2054","R-77.1/AB"]],
  ] as const) {
    await search.fill(query);
    await expect.poll(ids, {message:query}).toEqual([...expected].sort());
  }
  await search.fill("platform");
  await expect(page.getByText("Showing 2 of 3 openings")).toBeVisible();
  await pick(page,"Company","Other search co");
  await expect(page.locator(".job-row")).toHaveCount(0);
  await expect(page.getByText("Showing 0 of 3 openings")).toBeVisible();
  await expect(page.getByText("No matches in this section.").first()).toBeVisible();
  await pick(page,"Company","Synthetic search co");
  await search.fill("no-such-job-id");
  await expect(page.locator(".job-row")).toHaveCount(0);
  await page.getByRole("button",{name:"Clear search",exact:true}).click();
  await expect(search).toHaveValue("");
  await expect(search).toBeFocused();
  await expect(company).toHaveText("Synthetic search co");
  await expect.poll(ids).toEqual(["J0326-2054","R-77.1/AB"]);
  await expect(page.getByText("Showing 2 of 3 openings")).toBeVisible();
  await search.fill("J0326");
  await search.press("Escape");
  await expect(search).toHaveValue("");
  await expect(page.locator(".job-row")).toHaveCount(2);
  await page.getByRole("button",{name:/^Applied 1/}).click();
  await expect(company).toHaveCount(0);
  await expect(page.getByRole("group",{name:"Search applications",exact:true}).getByRole("searchbox")).toBeVisible();
  await search.fill("app-42");
  await expect.poll(ids).toEqual(["APP-42"]);
  await expect(page.getByText("Showing 1 of 1 applications")).toBeVisible();
  await search.fill("backend platform");
  await expect(page.locator(".job-row")).toHaveCount(0);
  await expect(page.getByText("Showing 0 of 1 applications")).toBeVisible();
  await page.getByRole("button",{name:"Clear search",exact:true}).click();
  await expect(page.locator(".job-row")).toHaveCount(1);
  await page.getByRole("button",{name:/^Jobs 3/}).click();
  await expect(company).toHaveText("Synthetic search co");
  await expect(page.locator(".job-row")).toHaveCount(2);
  await search.fill("j0326-2054");
  await expect.poll(ids).toEqual(["J0326-2054"]);
  const screenshots = path.resolve("..",".tracker","screenshots");
  mkdirSync(screenshots,{recursive:true});
  await page.screenshot({path:path.join(screenshots,"search-desktop.png"),animations:"disabled",fullPage:true});
  await page.setViewportSize({width:390,height:844});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);
  await search.scrollIntoViewIfNeeded();
  await expect(search).toBeVisible();
  const clear = page.getByRole("button",{name:"Clear search",exact:true});
  const bounds = await clear.boundingBox();
  if (!bounds) throw new Error("Clear search button has no layout bounds");
  expect(bounds.width).toBeGreaterThanOrEqual(32);
  expect(bounds.height).toBeGreaterThanOrEqual(32);
  await search.fill(" FULL stack ");
  await expect(page.locator(".job-row")).toHaveCount(0);
  const [mobileSearch, mobileCompany] = [await box(page.locator(".search")), await box(company)];
  expect(mobileSearch.y + mobileSearch.height).toBeLessThanOrEqual(mobileCompany.y);
  expect(mobileCompany.height).toBeGreaterThanOrEqual(44);
  await pick(page,"Company","All companies");
  await expect.poll(ids).toEqual(["200694895-1052"]);
  await page.screenshot({path:path.join(screenshots,"search-mobile.png"),animations:"disabled"});
  await clear.click();
  await expect(page.locator(".job-row")).toHaveCount(3);
  expect(await application("applied-search")).toEqual(original);
});

test("approved viewer can search and filter but has no editing or refresh controls", async ({page}) => {
  await fetch(`http://127.0.0.1:8080/emulator/v1/projects/${project}/databases/(default)/documents`, {method:"DELETE"});
  await put("privateConfig","owner",{email:"owner@example.com"});
  await put("privateConfig","viewers",{emails:["viewer@example.com"]});
  await put("trackerJobs","viewer-fixture",{
    jobId:"viewer-fixture",company:"Synthetic fixture",title:"Software Engineer",location:"India",
    applyUrl:"https://example.com/fixture",experience:"3 years",arrangement:"Unavailable",
    posted:"Unavailable",foundOn:"2026-12-01",baseline:true,fit:"strong",fitReasons:[],fitScore:50,
    skills:["C#"],closed:false,description:"Synthetic viewer fixture, not a real opening.",
  });
  await put("trackerJobs","viewer-hidden",{
    jobId:"viewer-hidden",company:"Synthetic hidden viewer co",title:"Software Engineer",location:"India",
    applyUrl:"https://example.com/fixture",experience:"3 years",arrangement:"Unavailable",
    posted:"Unavailable",foundOn:"2026-12-01",baseline:true,fit:"strong",fitReasons:[],fitScore:50,
    skills:["C#"],closed:false,description:"Synthetic hidden-company viewer fixture, not a real opening.",
  });
  await put("companyHides",hideKey("Synthetic hidden viewer co"),{company:"Synthetic hidden viewer co",hiddenAt:new Date("2025-01-04T00:00:00Z")});
  await put("trackerMeta","status",{lastRefreshed:"2026-12-01T02:00:00Z",refreshMode:"cloud",complete:1,companies:1});
  await page.route("**/config.json", route=>route.fulfill({json:{apiKey:"demo-key",authDomain:`${project}.firebaseapp.com`,projectId:project,emulator:true}}));
  await page.route("http://127.0.0.1:9099/**/accounts:signInWithIdp*", async route => {
    const body = route.request().postDataJSON();
    const parameters = new URLSearchParams(body.postBody);
    parameters.set("id_token", JSON.stringify({sub:"synthetic-viewer",email:"viewer@example.com",email_verified:true}));
    await route.continue({postData:JSON.stringify({...body,postBody:parameters.toString()})});
  });
  await page.goto("/");
  await page.getByRole("button",{name:/Continue with Google/}).click();
  await expect(page.getByText("Read-only workspace access")).toBeVisible();
  await expect(page.locator(".job-row")).toHaveCount(1);
  await expect(page.getByLabel("Application status for viewer-fixture")).toHaveCount(0);
  await expect(page.getByRole("link",{name:/Run refresh on GitHub/})).toHaveCount(0);
  await expect(page.getByRole("button",{name:/Refresh openings/})).toHaveCount(0);
  await expect(page.getByRole("button",{name:"Remove listing",exact:true})).toHaveCount(0);
  await expect(page.getByRole("button",{name:/^Hide /})).toHaveCount(0);
  await expect(page.locator(".hide-company")).toHaveCount(0);
  await page.locator(".hidden-companies summary").click();
  await expect(page.locator(".hidden-companies li")).toHaveText([/Synthetic hidden viewer co\s*1 opening hidden/]);
  await expect(page.getByRole("button",{name:/^Show /})).toHaveCount(0);
  await expect(page.locator('[data-job-id="viewer-hidden"]')).toHaveCount(0);
  await expectOptions(page,"Company",["All companies","Synthetic fixture"]);
  await pick(page,"Company","Synthetic fixture");
  await page.getByRole("searchbox",{name:"Search job ID or title"}).fill("  VIEWER-fixture ");
  await expect(page.locator(".job-row")).toHaveCount(1);
  await page.getByRole("searchbox",{name:"Search job ID or title"}).fill("C#");
  await expect(page.locator(".job-row")).toHaveCount(1);
  await expect(page.locator(".viewer-status")).toHaveText("Not applied");
  await expect(page.getByRole("link",{name:"Apply on official site ↗"})).toBeVisible();
  await put("applications","viewer-fixture",{
    applied:true,method:"both",appliedAt:new Date("2025-01-01T00:00:00Z"),
    rejectionReceived:true,rejectedAt:new Date("2025-01-02T00:00:00Z"),
  });
  await page.getByRole("button",{name:/^Applied \d/}).click();
  await expect(page.locator(".job-row")).toHaveCount(1);
  await expect(page.locator(".viewer-status")).toHaveText("Both");
  await expect(page.getByLabel("Application status for viewer-fixture")).toHaveCount(0);
  await expect(page.getByRole("button",{name:/rejection received/})).toHaveCount(0);
  await page.getByRole("button",{name:/^Referral applied \d/}).click();
  await expect(page.locator(".job-row")).toHaveCount(1);
  await expect(page.locator(".viewer-status")).toHaveText("Both");
  await expect(page.getByText("Rejection received",{exact:true})).toBeVisible();
  await expect(page.getByRole("button",{name:/rejection received/})).toHaveCount(0);
  await expect(page.getByLabel("Application status for viewer-fixture")).toHaveCount(0);
});
