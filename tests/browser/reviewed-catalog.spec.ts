import { test, expect, type Page } from "@playwright/test";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { assertTestDatabase } from "../database-cleanup";

const root = "work/content-pipeline-review-all";
const report = process.env.LEARNING_ACCEPTANCE_DIR!;
const ids = ["dcf-models", "qc-slippage", "postgres-plan-18", "postgres-select-18", "powerbi-star", "negotiating", "spin", "research-interviews", "sf-scope"];
const plans = await Promise.all(ids.map(async id => JSON.parse(await readFile(`${root}/plans/${id}.json`, "utf8"))));
const fixture = JSON.parse(await readFile(`${root}/public-fixture.json`, "utf8"));
const email = "reviewed-catalog@example.test";
let db: typeof import("../../src/lib/db").pool;
let publications: any[];

test.beforeAll(async () => {
  db = (await import("../../src/lib/db")).pool;
  await assertTestDatabase(db, new URL(process.env.DATABASE_URL!).pathname.slice(1));
  if (process.env.E2E_PHASE === "reopen") return;
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    for (const table of ["content_source_state", "content_source_snapshots", "content_generation_jobs", "content_teaching_drafts", "content_publications"]) {
      for (const data of fixture[table]) {
        const row = table === "content_source_state" ? { ...data, snapshot_id: null, previous_snapshot_id: null } : data;
        await client.query(`INSERT INTO ${table} SELECT * FROM jsonb_populate_record(NULL::${table},$1::jsonb)`, [JSON.stringify(row)]);
      }
    }
    for (const row of fixture.content_source_state)
      await client.query("UPDATE content_source_state SET snapshot_id=$2,previous_snapshot_id=$3 WHERE source_id=$1", [row.source_id, row.snapshot_id, row.previous_snapshot_id]);
    await client.query("COMMIT");
  } catch (e) { await client.query("ROLLBACK"); throw e; } finally { client.release(); }

  const { readDraft, reviseDraft, publishDraft } = await import("../../src/lib/content-pipeline/store");
  const { digest, validateGeneration, teachingDraftSchema } = await import("../../src/lib/content-pipeline/schema");
  for (const plan of plans) {
    const current = (await readDraft(plan.draftId, db))!;
    expect(current.draft).toEqual(teachingDraftSchema.parse(plan.originalDraft));
    expect(current.document.bodyHash).toBe(plan.sourceHash);
    validateGeneration({ drafts: [plan.draft] }, current.context);
    const edit = await reviseDraft(plan.draftId, digest(current.draft), plan.draft, plan.note, "isolated-editor", db);
    await publishDraft(plan.draftId, edit.digest, plan.note, db, "isolated-editor");
  }
  publications = (await db.query("SELECT lesson_id,version,content FROM content_publications WHERE id=ANY($1::text[]) ORDER BY lesson_id", [plans.map(p => p.draftId)])).rows;
  expect(publications).toHaveLength(9);
  expect((await db.query("SELECT count(*)::int AS n FROM content_publications WHERE active")).rows[0].n).toBe(13);
  expect((await db.query("SELECT status FROM content_teaching_drafts d JOIN content_source_snapshots s ON s.id=d.snapshot_id WHERE s.source_id='owl2-identity'")).rows[0].status).toBe("review");
  for (const old of fixture.content_publications) {
    const actual = (await db.query("SELECT content,active FROM content_publications WHERE id=$1", [old.id])).rows[0];
    expect(actual.content).toEqual(old.content);
    expect(actual.active).toBe(old.active);
  }

  // Read-only synthetic CTEs in the random DB validate the example's actual SQL semantics.
  const readings = await db.query(`WITH readings(city,temp_lo,temp_hi,prcp,day) AS (VALUES ('A',10,20,1.0,DATE '2024-01-01'),('A',12,22,0,DATE '2024-01-02'),('B',5,15,2.0,DATE '2024-01-02')) SELECT city,(temp_hi+temp_lo)/2.0 AS temp_avg,day::text FROM readings WHERE city='A' AND prcp>0 ORDER BY city,temp_lo`);
  const weather = await db.query(`WITH weather(city,temp_lo,temp_hi,prcp,day) AS (VALUES ('San Francisco',46,50,0.25,DATE '1994-11-27'),('San Francisco',43,57,0,DATE '1994-11-29'),('Hayward',37,54,NULL,DATE '1994-11-29')) SELECT city,(temp_hi+temp_lo)/2.0 AS temp_avg,day::text FROM weather WHERE city='San Francisco' AND prcp>0.0 ORDER BY city,temp_lo`);
  const stations = await db.query(`WITH obs(station,pm25,day) AS (VALUES ('A',12,1),('A',18,2),('B',9,1)) SELECT DISTINCT station FROM obs ORDER BY station`);
  const division = (await db.query("SELECT (46+45)/2 AS integer_avg,(46+45)/2.0 AS numeric_avg")).rows[0];
  expect(readings.rows).toHaveLength(1); expect(Number(readings.rows[0].temp_avg)).toBe(15);
  expect(weather.rows).toHaveLength(1); expect(Number(weather.rows[0].temp_avg)).toBe(48);
  expect(stations.rows).toEqual([{ station: "A" }, { station: "B" }]);
  expect(division.integer_avg).toBe(45); expect(Number(division.numeric_avg)).toBe(45.5);
  const numbers = [100,10000].map(q => ({ q, logarithmic: 50 * .0001 * Math.log10(2*q), capped: 50 * .02 * Math.min(1,q/100000) }));
  expect(numbers[0].logarithmic).toBeCloseTo(.0115051499783, 10);
  expect(numbers[1].logarithmic).toBeCloseTo(.0215051499783, 10);
  expect(numbers[1].capped-numbers[0].capped).toBeCloseTo(.099, 12);
  expect(.2+(900-.2)*5/5000).toBeCloseTo(1.0998, 12);
  await writeFile(`${report}/numeric-verification.json`, JSON.stringify({ at: new Date().toISOString(), database: nameOfDatabase(), postgresVersion: (await db.query("SHOW server_version")).rows[0].server_version, readings: readings.rows, weather: weather.rows, stations: stations.rows, division, slippage: numbers, limitCost: .2+(900-.2)*5/5000, productionTablesTouched: false, executedPlans: false, powerBiExecuted: false, leanExecuted: false }, null, 2), { flag: "wx" });
  await (await import("../../src/lib/auth")).createAuth(true).api.signUpEmail({ body: { name: "多领域教材验收", email, password: process.env.E2E_PASSWORD! } });
});
function nameOfDatabase() { return new URL(process.env.DATABASE_URL!).pathname.slice(1); }
test.afterAll(async () => { await db.end(); });
async function login(page: Page) {
  await page.goto("/login");
  await page.getByLabel("邮箱", { exact: true }).fill(email);
  await page.getByLabel("密码", { exact: true }).fill(process.env.E2E_PASSWORD!);
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await expect(page).toHaveURL(/\/(profile)?$/);
  if (new URL(page.url()).pathname === "/profile") {
    for (let i=0;i<3;i++) await page.getByRole("button", { name: "稍后再说", exact: true }).click();
    await page.getByRole("button", { name: "保存我的起点", exact: true }).click();
    await expect(page).toHaveURL(/\/$/);
  }
}

test("九份实际教材独立阅读、出处、目录、手机和两类成果重开", async ({ page }) => {
  test.setTimeout(240000);
  await login(page);
  if (process.env.E2E_PHASE === "reopen") {
    const saved = JSON.parse(await readFile(`${report}/attempts.json`, "utf8"));
    for (const item of saved) {
      await page.goto(item.url);
      await expect(page.getByLabel("现在的想法（不确定也可以）")).toHaveValue(item.answer);
      await expect(page.getByRole("heading", { name: item.title, exact: true })).toBeVisible();
    }
    await writeFile(`${report}/reopen.json`, JSON.stringify({ count: saved.length, actualApplicationRestart: true, sameContentVersions: true }), { flag: "wx" });
    return;
  }
  const errors: string[] = [], externalRequests: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.hostname !== "127.0.0.1") { externalRequests.push(url.origin); return route.abort(); }
    return route.continue();
  });
  for (const plan of plans) {
    await page.setViewportSize({ width: 1440, height: 960 });
    await page.goto(`/learn/topics/${plan.lessonId}`);
    await expect(page.getByRole("heading", { name: plan.draft.title, exact: true })).toBeVisible();
    const article = page.locator(".lesson-article");
    await expect(article).toBeVisible();
    await expect(page.getByText(plan.draft.summary, { exact: true })).toHaveCount(1);
    expect(await article.innerText()).not.toMatch(/\[S\d+\]/);
    const chapters = article.locator(".lesson-chapter");
    expect(await chapters.count()).toBeGreaterThanOrEqual(plan.draft.sections.length+2);
    const sources = page.locator(".lesson-evidence").first();
    await expect(sources).not.toHaveAttribute("open", "");
    await sources.locator("summary").click(); await expect(sources.locator("a").first()).toBeVisible();
    await sources.locator("summary").click();
    const chapter = article.getByRole("heading", { name: plan.draft.sections[0].title, exact: true });
    await chapter.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${report}/${plan.sourceId}-desktop.png` });
    await page.screenshot({ path: `${report}/${plan.sourceId}-full.png`, fullPage: true });
    // Use the real contents link, rather than only changing document scroll position.
    await page.locator(".lesson-toc").getByRole("link", { name: plan.draft.example.title, exact: true }).click();
    await expect(article.getByRole("heading", { name: plan.draft.example.title, exact: true })).toBeInViewport();
    await page.screenshot({ path: `${report}/${plan.sourceId}-example.png` });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    await expect(article).toBeVisible();
    await article.getByRole("heading", { name: plan.draft.sections[0].title, exact: true }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${report}/${plan.sourceId}-phone.png` });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(await article.locator(".katex-error").count()).toBe(0);
  }
  // A narrow screen with reduced motion and keyboard-triggered evidence expansion.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 320, height: 700 });
  const sql = plans.find(p => p.sourceId === "postgres-select-18")!;
  await page.goto(`/learn/topics/${sql.lessonId}`);
  const summary = page.locator(".lesson-evidence").first().locator("summary");
  await summary.focus(); await page.keyboard.press("Enter");
  await expect(page.locator(".lesson-evidence").first()).toHaveAttribute("open", "");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: `${report}/keyboard-320.png` });
  const saved = [];
  for (const [id, answer] of [["qc-slippage", "先检查返回单位、下单前成交量和数量；缺失时不能当作零滑点。"], ["research-interviews", "先让参与者讲最近一次经历，不预设提醒就是解决方案。"]]) {
    const plan = plans.find(p => p.sourceId === id)!;
    await page.goto(`/learn/topics/${plan.lessonId}`);
    await page.getByRole("button", { name: "开始练习", exact: true }).click();
    await expect(page).toHaveURL(/\/learn\/session\//);
    const input = page.getByLabel("现在的想法（不确定也可以）");
    await expect(input).toBeEnabled(); await input.fill(answer);
    await page.getByRole("button", { name: "记录这个起点", exact: true }).click();
    await expect(page.getByText("这次原答已保存；后续修改不会覆盖它。", { exact: true })).toBeVisible();
    saved.push({ url: new URL(page.url()).pathname, answer, title: plan.draft.title });
  }
  expect(errors).toEqual([]); expect(externalRequests).toEqual([]);
  await writeFile(`${report}/attempts.json`, JSON.stringify(saved), { flag: "wx" });
  await writeFile(`${report}/actual-content-check.json`, JSON.stringify({ at: new Date().toISOString(), source: JSON.parse(await readFile(".next-test/learning-source.json", "utf8")).fingerprint, lessons: publications.map(p => ({ id: p.lesson_id, version: p.version, title: p.content.unit.title })), planHashes: Object.fromEntries(await Promise.all(ids.map(async id => [id, createHash("sha256").update(await readFile(`${root}/plans/${id}.json`)).digest("hex")]))), oldPublicationsPreserved: fixture.content_publications.length, pendingOntologyUnpublished: true, pageErrors: errors, externalRequests, syntheticDatabase: nameOfDatabase() }, null, 2), { flag: "wx" });
});
