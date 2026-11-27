import { test, expect, type Page } from "@playwright/test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { assertTestDatabase } from "../database-cleanup";
import { sourceFingerprint } from "../../scripts/build-stamp.mjs";
import type { KnowledgeGraph } from "../../src/lib/star-map/model";
import { Pool } from "pg";
import {readCoursePackage} from "../../src/lib/curriculum/content";
import {curriculum} from "../../src/lib/curriculum/catalog";
import {unitIds} from "../../src/lib/learning/units";
const curriculumPacks=await Promise.all(curriculum.courses.flatMap(c=>c.lessons.map(l=>readCoursePackage(l.id))));
const expectedCourses=curriculum.courses.length;
const expectedLessons=curriculum.courses.reduce((n,c)=>n+c.lessons.length,0);
const expectedBuiltins=unitIds.length;
const expectedConcepts=curriculumPacks.reduce((n,p)=>n+(p?.concepts.length??0),0);
const fixture = JSON.parse(
  await readFile("work/page-quality-20261110/public-fixture.json", "utf8"),
);
const active = fixture.content_publications.filter(
  (p: { active: boolean }) => p.active,
);
const report = `${process.env.LEARNING_ACCEPTANCE_DIR}/public`;
const email = "public-star-new-account@example.test";
let owner = "",
  db: typeof import("../../src/lib/db").pool;

test.beforeAll(async () => {
  db = new Pool({ connectionString: process.env.DATABASE_URL });
  await assertTestDatabase(
    db,
    new URL(process.env.DATABASE_URL!).pathname.slice(1),
  );
  await mkdir(report, { recursive: true });
  const existing = (
    await db.query('SELECT id FROM "user" WHERE email=$1', [email])
  ).rows[0];
  if (process.env.E2E_PHASE !== "reopen" && !existing) {
    const c = await db.connect();
    try {
      await c.query("BEGIN");
      for (const t of Object.keys(fixture)) {
        if (!/^content_[a-z_]+$/.test(t))
          throw Error("Only reviewed public content fixtures are allowed");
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
    const result = await (
      await import("../../src/lib/auth")
    )
      .createAuth(true)
      .api.signUpEmail({
        body: {
          name: "没有私人知识的验收账号",
          email,
          password: process.env.E2E_PASSWORD!,
        },
      });
    owner = result.user.id;
  } else
    owner = (await db.query('SELECT id FROM "user" WHERE email=$1', [email]))
      .rows[0].id;
});
test.afterAll(async () => {
  await db.end();
});
async function login(page: Page) {
  await page.goto("/login");
  await page.getByLabel("邮箱", { exact: true }).fill(email);
  await page
    .getByLabel("密码", { exact: true })
    .fill(process.env.E2E_PASSWORD!);
  for (let i = 0; i < 2; i++) {
    const [response] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.url().endsWith("/api/auth/sign-in/email") &&
          r.request().method() === "POST",
      ),
      page.getByRole("button", { name: "登录", exact: true }).click(),
    ]);
    if (response.status() === 429 && i === 0) {
      const delay = Number(response.headers()["retry-after"] || 11);
      expect(delay).toBeLessThanOrEqual(60);
      await page.waitForTimeout((delay + 0.2) * 1000);
      continue;
    }
    expect(response.status()).toBe(200);
    break;
  }
  await expect(page).toHaveURL(/\/(profile)?$/);
  await page.goto("/star-map");
}
async function ready(page: Page) {
  await expect(page.locator(".sgm-universe canvas")).toHaveAttribute(
    "data-renderer",
    "webgl",
    { timeout: 20000 },
  );
  await expect(page.locator(".sgm-loading")).toHaveCount(0);
  await page.waitForTimeout(750);
}
async function screenshot(page: Page, name: string) {
  await page.screenshot({ path: `${report}/${name}.png`, fullPage: true });
}
async function data(page: Page, layer = "public"): Promise<KnowledgeGraph> {
  const response = await page.request.get(`/api/star-map?layer=${layer}`, {
    headers: { "X-Learning-User": owner },
  });
  expect(response.status()).toBe(200);
  expect(response.headers()["cache-control"]).toContain("no-store");
  return response.json();
}
async function openList(page: Page) {
  await page.getByRole("button", { name: "知识列表", exact: true }).click();
}

test("空私人账号默认显示全部已发布教材与分开的领域，点星到站内正文再返回", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await login(page);
  await ready(page);
  const graph = await data(page);
  // The content-update suite publishes another lesson before the full-run restart.
  const publishedIds: string[] = process.env.E2E_PHASE === "reopen"
    ? (await db.query("SELECT lesson_id FROM content_publications WHERE active ORDER BY lesson_id")).rows.map(r => r.lesson_id)
    : active.map((p: { lesson_id: string }) => p.lesson_id);
  expect(graph.nodes.filter(n => n.kind === "course")).toHaveLength(expectedCourses);
  expect(graph.nodes.filter(n => n.kind === "concept")).toHaveLength(expectedConcepts);
  expect(graph.nodes.filter(n => n.kind === "lesson")).toHaveLength(expectedLessons + expectedBuiltins + publishedIds.length);
  expect(graph.domains).toHaveLength(17);
  expect(graph.relations.some(r => r.fromId === "course:knowledge-modeling" && r.toId === "course:ontology-engineering" && r.kind === "prerequisite")).toBe(true);
  expect((await data(page, "personal")).nodes).toHaveLength(0);
  expect(new Set(graph.nodes.map((n) => n.id)).size).toBe(graph.nodes.length);
  expect(graph.nodes.filter((n) => n.noteLength > 0)).toHaveLength(0);
  for (const id of publishedIds)
    expect(graph.nodes.some((n) => n.publicLesson?.id === id)).toBe(true);
  await expect(
    page
      .getByRole("navigation", { name: "知识范围" })
      .getByRole("link", { name: "公共知识", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  for (const name of [
    "本体与语义建模",
    "AI 与 Agent",
    "量化与预测",
    "金融与投资研究",
    "销售与客户经营",
  ])
    await expect(
      page.getByRole("button", { name: new RegExp(name) }),
    ).toBeVisible();
  if (process.env.E2E_PHASE !== "reopen") {
    await page.getByRole("button", { name: "暂停漂移", exact: true }).click();
    await screenshot(page, "新账号公共全景");
  }
  await page.getByRole("button", { name: /量化与预测/ }).click();
  await page.getByLabel("搜索图谱知识").fill("按当时可得信息验证预测");
  await expect(page.locator('.sgm-label:not([hidden])')).toHaveCount(1);
  await page.getByRole("button", { name: "放大图谱" }).click();
  await page.waitForTimeout(800);
  const before = await page.locator(".sgm-zoom span").textContent();
  const label = page.locator('[data-graph-node="lesson:point-in-time"]');
  await expect(label).toBeVisible();
  await label.click();
  await expect(page).toHaveURL(
    /\/learn\/topics\/point-in-time\?from=star-map$/,
  );
  await expect(page.locator(".lesson-article")).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "按当时可得信息验证预测", exact: true }),
  ).toBeVisible();
  await page.getByRole("link", { name: "返回知识星图", exact: true }).click();
  await ready(page);
  await expect(page.getByLabel("搜索图谱知识")).toHaveValue(
    "按当时可得信息验证预测",
  );
  await expect(page.locator(".sgm-zoom span")).toHaveText(before!);
  await expect(label).toBeVisible();
  await page
    .getByRole("navigation", { name: "知识范围" })
    .getByRole("link", { name: "我的知识", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "从你的第一个知识点开始" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "探索公共知识", exact: true }).click();
  await ready(page);
  await expect(page.getByLabel("搜索图谱知识")).toHaveValue(
    "按当时可得信息验证预测",
  );
  const saved = JSON.parse(
    (await page.evaluate(
      (id) => sessionStorage.getItem(`learning-star-view:${id}:public`),
      owner,
    )) || "null",
  );
  expect(saved.focus).toBe("lesson:point-in-time");
  expect(Object.keys(saved).sort()).toEqual(
    [
      "domain",
      "detail",
      "course",
      "focus",
      "mode",
      "notesOnly",
      "paused",
      "pose",
      "query",
      "track",
      "version",
    ].sort(),
  );
  expect((await data(page, "personal")).nodes).toHaveLength(0);
  expect(errors).toEqual([]);
  await writeFile(
    `${report}/${process.env.E2E_PHASE === "reopen" ? "reopen" : "coverage"}.json`,
    JSON.stringify(
      {
        at: new Date().toISOString(),
        source: await sourceFingerprint(),
        nodes: graph.nodes.length,
        domains: graph.domains,
        relations: graph.relations.length,
        emptyPersonal: true,
        readAndReturn: true,
        automaticPrivateWrites: false,
        errors,
      },
      null,
      2,
    ),
  );
});

test("关系可查看类型、理由和建议依据，列表键盘跳转覆盖全部教材", async ({
  page,
}) => {
  test.skip(process.env.E2E_PHASE === "reopen", "初始流程已覆盖");
  await login(page);
  await ready(page);
  await page.getByRole("button", { name: "查看关系", exact: true }).click();
  await page.getByRole("button", { name: "单元", exact: true }).click();
  await openList(page);
  while (await page.getByRole("button", { name: /^继续显示知识/ }).count())
    await page.getByRole("button", { name: /^继续显示知识/ }).click();
  await expect(
    page.getByRole("dialog").locator(".sgm-list-scroll > a"),
  ).toHaveCount(expectedCourses + expectedLessons + expectedBuiltins + active.length);
  const link = page
    .getByRole("dialog")
    .getByRole("link", { name: /实体身份与跨来源对齐/ });
  await link.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#sgm-detail-title")).toBeFocused();
  await expect(page.locator(".sgm-detail")).toContainText("教学建议，待审核");
  const relation = page
    .locator(".sgm-relation")
    .filter({ hasText: "Agent的决策边界" });
  await relation.getByText("关系依据", { exact: true }).click();
  await expect(relation).toContainText("非通用必要先修");
  await screenshot(page, "公共关系与依据");

  // 验证「按当时可得信息验证预测」详情抽屉：跨课知识点精确归属、无内部ID泄漏、徽标与按钮垂直居中
  await openList(page);
  await page
    .getByRole("dialog")
    .getByRole("link", { name: /按当时可得信息验证预测/ })
    .click();
  await expect(page.locator("#sgm-detail-title")).toHaveText(
    "按当时可得信息验证预测",
  );
  await expect(page.locator(".sgm-detail")).toContainText(
    "核心知识点：信息时点有效性（Point-in-Time）与前视偏差",
  );
  await expect(page.locator(".sgm-detail")).toContainText(
    "Quantitative Research Hygiene: Point-in-Time Data & Walk-Forward Split",
  );
  const detailText = await page.locator(".sgm-detail").innerText();
  expect(detailText).not.toContain("kp:course-");
  expect(detailText).not.toContain("（outcome）");
  expect(detailText).not.toContain("词云权重依据");
  expect(detailText).not.toContain("T2 主干节点");
  // D68 / D71 回归防线：公共星图打开详情抽屉时 WebGL2 画布永远铺满星图舞台并贴紧右边界（零黑墙）
  const publicCanvasCheck = await page.evaluate(() => {
    const canvas = document
      .querySelector(".sgm-universe canvas")!
      .getBoundingClientRect();
    const stage = document
      .querySelector(".sgm-exploration")!
      .getBoundingClientRect();
    return {
      width: canvas.width,
      right: canvas.right,
      stageWidth: stage.width,
      innerWidth: window.innerWidth,
    };
  });
  expect(publicCanvasCheck.width).toBeGreaterThanOrEqual(
    publicCanvasCheck.stageWidth - 2,
  );
  expect(publicCanvasCheck.right).toBeGreaterThanOrEqual(
    publicCanvasCheck.innerWidth - 2,
  );
  await screenshot(page, "按当时可得信息详情抽屉");

  await openList(page);
  await page
    .getByRole("dialog")
    .getByRole("link", { name: /实体身份与跨来源对齐/ })
    .click();
  await relation.getByRole("link").click();
  await expect(page).toHaveURL(
    /\/learn\/topics\/agent-boundary\?from=star-map/,
  );
  await expect(page.locator(".lesson-article")).toContainText("Agent");
});

test("教材更新及撤下随刷新反映，不取草稿或旧版本；失败可重试", async ({
  page,
}) => {
  test.skip(process.env.E2E_PHASE === "reopen", "初始流程已覆盖");
  await login(page);
  await ready(page);
  const original = active[0],
    updated = structuredClone(original.content);
  updated.unit.title = "隔离测试：已发布讲解修订";
  updated.unit.version = "2.0.0";
  await assertTestDatabase(
    db,
    new URL(process.env.DATABASE_URL!).pathname.slice(1),
  );
  try {
    await db.query("UPDATE content_publications SET content=$2 WHERE id=$1", [
      original.id,
      JSON.stringify(updated),
    ]);
    await page.getByRole("button", { name: "刷新知识", exact: true }).click();
    await page.getByLabel("搜索图谱知识").fill("隔离测试：已发布讲解修订");
    await expect(page.locator('.sgm-label:not([hidden])')).toHaveCount(1);
    const refreshed = await data(page);
    expect(
      refreshed.nodes.find((n) => n.publicLesson?.id === original.lesson_id)
        ?.publicLesson?.version,
    ).toBe("2.0.0");
    await db.query("UPDATE content_publications SET active=false WHERE id=$1", [
      original.id,
    ]);
    await page.getByRole("button", { name: "刷新知识", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "这个范围还没有知识点" }),
    ).toBeVisible();
    expect((await data(page)).nodes.some(n => n.publicLesson?.id === original.lesson_id)).toBe(false);
    await page.route("**/api/star-map?layer=public", (route) =>
      route.fulfill({
        status: 503,
        json: { message: "隔离读取失败，请重试。" },
      }),
    );
    await page.getByRole("button", { name: "刷新知识", exact: true }).click();
    await expect(page.locator(".sgm-alert")).toContainText("读取失败");
    await page.unroute("**/api/star-map?layer=public");
  } finally {
    await db.query(
      "UPDATE content_publications SET content=$2,active=true WHERE id=$1",
      [original.id, JSON.stringify(original.content)],
    );
  }
  await page.getByRole("button", { name: "回到全景" }).click();
  await page.getByRole("button", { name: "刷新知识", exact: true }).click();
  await expect(page.locator(".sgm-caption")).toContainText(`17 领域 · ${expectedCourses} 课程 · ${expectedConcepts} 概念`);
  expect((await data(page)).nodes.some(n => n.publicLesson?.id === original.lesson_id)).toBe(true);
});

test("公共星图手机、短屏和减少动画可阅读，控制区不重叠", async ({ page }) => {
  test.skip(process.env.E2E_PHASE === "reopen", "初始流程已覆盖");
  await login(page);
  await ready(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const [width, height] of [
    [1440, 900],
    [1024, 650],
    [390, 844],
    [320, 568],
  ]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(700);
    await expect(
      page.getByRole("button", { name: "已减少动画" }),
    ).toBeDisabled();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    const a = (await page.locator(".sgm-intro").boundingBox())!,
      b = (await page.locator(".sgm-search").boundingBox())!;
    expect(
      a.x + a.width <= b.x ||
        b.x + b.width <= a.x ||
        a.y + a.height <= b.y ||
        b.y + b.height <= a.y,
    ).toBe(true);
    expect(await page.locator(".sgm-label:visible").count()).toBeGreaterThan(0);
    const domains = (await page.locator(".sgm-domains").boundingBox())!;
    expect(a.y + a.height + 8).toBeLessThanOrEqual(domains.y);
    await screenshot(page, `公共全景-${width}x${height}`);
    await page.getByLabel("搜索图谱知识").fill("现金流与折现率要匹配");
    await openList(page);
    const target = page
      .getByRole("dialog")
      .getByRole("link", { name: /现金流与折现率要匹配/ });
    await target.focus();
    await page.keyboard.press("Enter");
    await expect(page.locator(".lesson-article")).toBeVisible();
    await page.getByRole("link", { name: "返回知识星图", exact: true }).click();
    await ready(page);
    await page.getByRole("button", { name: "回到全景" }).click();
  }
});

test("公共星图WebGL失败仍可阅读，未登录或账号头错误不得读取", async ({
  page,
  context,
}) => {
  test.skip(process.env.E2E_PHASE === "reopen", "初始流程已覆盖");
  expect((await page.request.get("/api/star-map")).status()).toBe(401);
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      kind: string,
      ...args: unknown[]
    ) {
      return kind.includes("webgl")
        ? null
        : Reflect.apply(original, this, [kind, ...args]);
    } as typeof original;
  });
  await login(page);
  await expect(
    page.getByRole("heading", { name: "空间画面暂时不可用" }),
  ).toBeVisible();
  expect(
    (
      await page.request.get("/api/star-map", {
        headers: { "X-Learning-User": "other-account" },
      })
    ).status(),
  ).toBe(403);
  await page.getByRole("button", { name: "打开知识列表" }).click();
  while (await page.getByRole("button", { name: /^继续显示知识/ }).count())
    await page.getByRole("button", { name: /^继续显示知识/ }).click();
  await expect(
    page.getByRole("dialog").locator(".sgm-list-scroll > a"),
  ).toHaveCount(expectedCourses);
  await screenshot(page, "无WebGL列表");
  await page.getByRole("button", { name: "关闭知识列表" }).click();
  await page.getByLabel("搜索图谱知识").fill("Agent的决策边界");
  await page.getByRole("button", { name: "打开知识列表" }).click();
  await page
    .getByRole("dialog")
    .getByRole("link", { name: /Agent的决策边界/ })
    .click();
  await expect(page.locator(".lesson-article")).toBeVisible();
  await page.getByRole("link", { name: "返回知识星图", exact: true }).click();
  await context.clearCookies();
  await page.getByRole("button", { name: "刷新知识", exact: true }).click();
  await expect(page.locator(".sgm-alert")).toContainText("登录已失效");
  await expect(page.locator(".sgm-label")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "知识列表", exact: true }),
  ).toBeDisabled();
});
