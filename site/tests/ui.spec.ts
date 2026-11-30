import { test, expect, type Route } from "@playwright/test";
import { readFileSync, mkdirSync, existsSync } from "node:fs";
import path from "node:path";
const project = "demo-opening-room";
const base = `http://127.0.0.1:8080/v1/projects/${project}/databases/(default)/documents`;
const encode = (v: any): any => v === null ? {nullValue:null} : typeof v === "boolean" ? {booleanValue:v} :
  typeof v === "number" ? {integerValue:String(v)} : Array.isArray(v) ? {arrayValue:{values:v.map(encode)}} : {stringValue:String(v)};
async function put(collection: string, id: string, data: Record<string,unknown>) {
  const r = await fetch(`${base}/${collection}/${id}`, {method:"PATCH", headers:{"Content-Type":"application/json",Authorization:"Bearer owner"},
    body:JSON.stringify({fields:Object.fromEntries(Object.entries(data).map(([k,v])=>[k,encode(v)]))})});
  if (!r.ok) throw new Error(await r.text());
}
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
  const entries = Object.entries(seed.jobs) as [string, any][];
  const newJobs = entries.filter(([,j]) => !j.baseline && j.foundOn === seed.today);
  expect(newJobs.length).toBeGreaterThan(0);
  const [id, job] = newJobs[0];
  await page.route("**/config.json", route=>route.fulfill({json:{apiKey:"demo-key",authDomain:`${project}.firebaseapp.com`,projectId:project,emulator:true}}));
  await page.emulateMedia({ colorScheme:"light" });
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-theme","dark");
  await page.getByRole("button",{name:/Continue with Google/}).click();
  await expect(page.getByRole("heading",{name:"New openings for today"})).toBeVisible();
  const section = page.locator(".new-section");
  await expect(section.locator(".job-row")).toHaveCount(newJobs.length);
  await expect(page.locator(".job-row")).toHaveCount(entries.length);
  expect(await page.locator("h2").allTextContents()).toEqual(expect.arrayContaining([
    expect.stringContaining("New openings for today"),expect.stringContaining("Strong fits"),expect.stringContaining("Other openings aligning")]));
  await page.getByLabel(`Application status for ${job.jobId}`).selectOption("applied");
  await expect(page.locator(`[data-job-id="${job.jobId}"]`)).toHaveCount(0);
  await page.getByRole("button",{name:"Undo",exact:true}).click();
  await expect(page.locator(`[data-job-id="${job.jobId}"]`)).toHaveCount(1);
  await page.getByLabel(`Application status for ${job.jobId}`).selectOption("applied");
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
  await page.getByLabel(`Application status for ${job.jobId}`).selectOption("not-applied");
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
  await page.getByLabel("Application status for new-recent").selectOption("applied");
  await page.getByLabel("Application status for new-old").selectOption("applied");
  await page.getByRole("button",{name:/^Applied \d/}).click();
  await expect(page.locator(".job-row")).toHaveCount(2);
  expect(await page.locator(".job-row").evaluateAll(nodes=>nodes.map(n=>n.getAttribute("data-job-id")))).toEqual(["new-old","new-recent"]);
});
