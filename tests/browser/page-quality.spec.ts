import { test, expect, type Page } from "@playwright/test";
import { readFile, writeFile } from "node:fs/promises";
import { unitIds } from "../../src/lib/learning/units";
import { assertTestDatabase } from "../database-cleanup";
const report = process.env.LEARNING_ACCEPTANCE_DIR!;
const fixture = JSON.parse(
  await readFile("work/page-quality-20261110/public-fixture.json", "utf8"),
);
const email = "page-quality@example.test";
const active = fixture.content_publications.filter((p: any) => p.active);
let db: typeof import("../../src/lib/db").pool;
test.beforeAll(async () => {
  db = (await import("../../src/lib/db")).pool;
  await assertTestDatabase(
    db,
    new URL(process.env.DATABASE_URL!).pathname.slice(1),
  );
  if (process.env.E2E_PHASE === "reopen") return;
  const c = await db.connect();
  try {
    await c.query("BEGIN");
    for (const t of Object.keys(fixture))
      for (const original of fixture[t]) {
        const row =
          t === "content_source_state"
            ? { ...original, snapshot_id: null, previous_snapshot_id: null }
            : original;
        await c.query(
          `INSERT INTO ${t} SELECT * FROM jsonb_populate_record(NULL::${t},$1::jsonb)`,
          [JSON.stringify(row)],
        );
      }
    for (const r of fixture.content_source_state)
      await c.query(
        "UPDATE content_source_state SET snapshot_id=$2,previous_snapshot_id=$3 WHERE source_id=$1",
        [r.source_id, r.snapshot_id, r.previous_snapshot_id],
      );
    await c.query("COMMIT");
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
  await (await import("../../src/lib/auth")).createAuth(true).api.signUpEmail({
    body: {
      name: "阅读质量验收",
      email,
      password: process.env.E2E_PASSWORD!,
    },
  });
});
test.afterAll(async () => {
  test.setTimeout(15000);
  console.log("Reader audit database shutdown", {total: db.totalCount, idle: db.idleCount, waiting: db.waitingCount});
  await db.end();
  console.log("Reader audit database closed");
});
async function settle(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(document.getAnimations().filter(a => a.effect?.getComputedTiming().iterations !== Infinity).map(a => a.finished.catch(() => {})));
  });
}
async function login(page: Page) {
  await page.goto("/login");
  await page.getByLabel("邮箱", { exact: true }).fill(email);
  await page
    .getByLabel("密码", { exact: true })
    .fill(process.env.E2E_PASSWORD!);
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await expect(page).toHaveURL(/\/(profile)?$/);
  if (new URL(page.url()).pathname === "/profile") {
    for (let i = 0; i < 3; i++)
      await page.getByRole("button", { name: "稍后再说", exact: true }).click();
    await page
      .getByRole("button", { name: "保存我的起点", exact: true })
      .click();
    await expect(page).toHaveURL(/\/$/);
  }
}
test("实际已发布教材与共用阅读页面", async ({ page }) => {
  test.setTimeout(600000);
  await login(page);
  if (process.env.E2E_PHASE === "reopen") {
    const saved = JSON.parse(await readFile(`${report}/saved.json`, "utf8"));
    for (const item of saved) {
      await page.goto(item.path);
      await page.getByRole("button", { name: "起点", exact: true }).click();
      await expect(page.getByLabel("现在的想法（不确定也可以）")).toHaveValue(
        item.answer,
      );
      await page.getByRole("button", { name: "理解", exact: true }).click();
      await expect(page.locator(".lesson-article")).toBeVisible();
      await expect(
        page.getByText(item.title, { exact: true }).first(),
      ).toBeVisible();
    }
    await writeFile(
      `${report}/reopen.json`,
      JSON.stringify({
        at: new Date().toISOString(),
        actualAppRestart: true,
        attempts: saved.length,
      }),
      { flag: "wx" },
    );
    return;
  }

  await page.setViewportSize({ width: 1440, height: 960 });
  const spin = active.find((p: any) => p.lesson_id.includes("spin-"));
  await page.goto(`/learn/topics/${spin.lesson_id}`);
  if (process.env.PAGE_AUDIT_BEFORE === "1") {
    const sources = page.locator(".lesson-sources");
    await sources.locator("summary").click();
    await sources.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${report}/spin-sources-before.png` });
    await page.screenshot({
      path: `${report}/spin-full-before.png`,
      fullPage: true,
    });
    await page
      .getByRole("button", { name: "开始练习", exact: true })
      .click();
    await expect(page).toHaveURL(/\/learn\/session\//);
    await page.getByRole("button", { name: "理解", exact: true }).click();
    await page.screenshot({
      path: `${report}/spin-workspace-before.png`,
      fullPage: true,
    });
    return;
  }

  const errors: string[] = [],
    external: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", (r) => {
    const u = new URL(r.request().url());
    if (!["127.0.0.1", "learning-runtime.localhost"].includes(u.hostname)) {
      external.push(u.origin);
      return r.abort();
    }
    return r.continue();
  });
  const coverage: any[] = [];
  for (const id of [...unitIds, ...active.map((p: any) => p.lesson_id)]) {
    await page.setViewportSize({ width: 1440, height: 960 });
    const response = await page.goto(`/learn/topics/${id}`);
    expect(response?.status()).toBe(200);
    const article = page.locator(".lesson-article");
    await expect(article).toBeVisible();
    expect(await article.innerText()).not.toMatch(
      /实际获取正文|正文块|本稿|未取得的部分|页面注明图片内容尚未解析/,
    );
    await expect(
      page.locator(".knowledge-math-error,.katex-error"),
    ).toHaveCount(0);
    const headers = await article
      .locator(".lesson-chapter > h2")
      .allTextContents();
    expect(headers.length).toBeGreaterThanOrEqual(5);
    const toc = page.locator(".lesson-desktop-contents");
    await toc.getByRole("link", { name: headers[1], exact: true }).click();
    await expect(
      article.getByRole("heading", { name: headers[1], exact: true }),
    ).toBeInViewport();
    await page.screenshot({ path: `${report}/${id}-reading.png` });
    const references = page.locator(".lesson-references");
    await references.locator(":scope > summary").click();
    await references.scrollIntoViewIfNeeded();
    await expect(references.locator("a").first()).toBeVisible();
    expect(await references.innerText()).not.toMatch(
      /结构块|未取得的部分|不等于独立核实/,
    );
    const refCount = await references.locator("a").count();
    expect(refCount).toBeGreaterThan(0);
    const sourceLocations = references.locator(".lesson-reference-location");
    for (let i = 0; i < (await sourceLocations.count()); i++)
      await sourceLocations.nth(i).locator("summary").click();
    if (id.includes("spin-")) {
      await page.screenshot({ path: `${report}/spin-references.png` });
      await article
        .getByRole("heading", { name: "使用时注意", exact: true })
        .scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${report}/spin-scope.png` });
    }
    await page.screenshot({ path: `${report}/${id}-full.png`, fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    await expect(article).toBeVisible();
    await article
      .getByRole("heading", { name: headers[1], exact: true })
      .scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${report}/${id}-phone.png` });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    coverage.push({
      kind: "lesson",
      id,
      chapters: headers,
      references: refCount,
      desktop: [1440, 960],
      phone: [390, 844],
    });
  }
  // Saved attempts use the same reader and preserve their original immutable content.
  const saved = [];
  for (const id of [spin.lesson_id, "quant-cost"]) {
    await page.setViewportSize({ width: 1440, height: 960 });
    await page.goto(`/learn/topics/${id}`);
    const title = await page.locator("h1").innerText();
    await page
      .getByRole("button", { name: "开始练习", exact: true })
      .click();
    await expect(page).toHaveURL(/\/learn\/session\//);
    const answer =
      id === "quant-cost"
        ? "先核对成交额与资金口径，再计算成本。"
        : "客户认同只能说明优先级，损失和因果还要用实际记录核对。";
    const input = page.getByLabel("现在的想法（不确定也可以）");
    await expect(input).toBeEnabled();
    await input.fill(answer);
    await page
      .getByRole("button", { name: "记录这个起点", exact: true })
      .click();
    await expect(
      page.getByText("这次原答已保存；后续修改不会覆盖它。", { exact: true }),
    ).toBeVisible();
    saved.push({ path: new URL(page.url()).pathname, answer, title });
    await page.getByRole("button", { name: "理解", exact: true }).click();
    await expect(page.locator(".lesson-article")).toBeVisible();
    expect(await page.locator(".lesson-article").innerText()).not.toMatch(
      /实际获取正文|正文块|本稿/,
    );
    if (id.includes("spin-")) {
      const source = page.locator(".lesson-evidence").first();
      await source.locator("summary").focus();
      await page.keyboard.press("Enter");
      await expect(source).toHaveAttribute("open", "");
      await expect(source.locator("a").first()).toBeVisible();
      await source.locator("summary").click();
    } else {
      const slider = page.getByLabel(/^平均不利滑点/);
      await slider.fill("4");
      await expect(page.locator(".lesson-cost-rows")).toContainText(
        "2 + 4 = 6",
      );
    }
    await page.screenshot({
      path: `${report}/${id}-workspace.png`,
      fullPage: true,
    });
    await page.getByRole("button", { name: "继续：练习", exact: true }).click();
    await expect(page.locator(".learn-stage")).toBeVisible();
    await page.screenshot({
      path: `${report}/${id}-practice.png`,
      fullPage: true,
    });
  }
  // Every standard page template; full interaction regressions run separately.
  for (const path of [
    "/",
    "/learn",
    "/knowledge",
    "/routes",
    "/memory",
    "/search",
    "/recommend",
    "/updates",
    "/star-map",
    "/profile",
    ...[
      "ai-systems",
      "sql-analysis",
      "quant-research",
      "investment-research",
      "customer-discovery",
      "marketing-growth",
      "user-research",
      "collaboration",
    ].map((p) => "/explore/" + p),
  ]) {
    await page.setViewportSize({ width: 1440, height: 960 });
    await page.goto(path);
    await expect(page.locator("main")).toBeVisible();
    await expect(page.locator("h1").first()).toBeVisible();
    await settle(page);
    const file = path.replaceAll("/", "-") || "home";
    await page.screenshot({
      path: `${report}/page${file}-desktop.png`,
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    await expect(page.locator("main")).toBeVisible();
    await settle(page);
    await page.screenshot({
      path: `${report}/page${file}-phone.png`,
      fullPage: true,
    });
    for (const [label, fraction] of [["top", 0], ["middle", 0.5], ["bottom", 1]] as const) {
      await page.evaluate(f => scrollTo({top: (document.documentElement.scrollHeight-innerHeight)*f, behavior:"instant"}), fraction);
      await settle(page);
      await page.screenshot({path:`${report}/page${file}-phone-${label}.png`});
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    coverage.push({
      kind: "page",
      path,
      heading: await page.locator("h1").first().innerText(),
    });
  }
  // Focus and reduced motion, plus breakpoint sides, with the real expanded reference content.
  for (const width of [320, 767, 768, 1023, 1024]) {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width, height: 780 });
    await page.goto(`/learn/topics/${spin.lesson_id}`);
    const ref = page.locator(".lesson-references");
    await ref.locator(":scope > summary").focus();
    await page.keyboard.press("Enter");
    await expect(ref).toHaveAttribute("open", "");
    await ref.scrollIntoViewIfNeeded();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({ path: `${report}/spin-keyboard-${width}.png` });
  }
  for (const old of fixture.content_publications) {
    const r = (
      await db.query(
        "SELECT content,active FROM content_publications WHERE id=$1",
        [old.id],
      )
    ).rows[0];
    expect(r.content).toEqual(old.content);
    expect(r.active).toBe(old.active);
  }
  expect(errors).toEqual([]);
  expect(external).toEqual([]);
  await writeFile(`${report}/saved.json`, JSON.stringify(saved), {
    flag: "wx",
  });
  await writeFile(
    `${report}/coverage.json`,
    JSON.stringify(
      {
        at: new Date().toISOString(),
        source: JSON.parse(
          await readFile(".next-test/learning-source.json", "utf8"),
        ).fingerprint,
        coverage,
        errors,
        external,
        publicSnapshotsUnchanged: fixture.content_publications.length,
      },
      null,
      2,
    ),
    { flag: "wx" },
  );
});

test("公开入口与失效链接的真实页面状态", async ({ page }) => {
  if (
    process.env.PAGE_AUDIT_BEFORE === "1" ||
    process.env.E2E_PHASE === "reopen"
  ) {
    test.skip();
    return;
  }
  for (const path of ["/register", "/login", "/setup", "/mail-setup"]) {
    await page.setViewportSize({ width: 1440, height: 960 });
    await page.goto(path);
    await expect(page.locator("main")).toBeVisible();
    await page.screenshot({
      path: `${report}/public-${path.slice(1)}-desktop.png`,
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    await expect(page.locator("main")).toBeVisible();
    await settle(page);
    await page.screenshot({
      path: `${report}/public-${path.slice(1)}-phone.png`,
      fullPage: true,
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
  await login(page);
  for (const path of [
    "/knowledge/11111111-1111-4111-8111-111111111111",
    "/paths/11111111-1111-4111-8111-111111111111",
    "/learn/topics/missing-topic",
  ]) {
    await page.goto(path);
    if (path === "/learn/topics/missing-topic") {
      await expect(page.getByRole("heading", { name: "这节内容暂时无法打开" })).toBeVisible();
      await expect(page.getByRole("link", { name: "查看我的学习记录", exact: true })).toHaveAttribute("href", "/learn");
      await expect(page.getByRole("link", { name: "回学习首页", exact: true })).toHaveAttribute("href", "/");
    }
    await page.screenshot({
      path: `${report}/missing-${path.split("/")[1]}.png`,
      fullPage: true,
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
});
