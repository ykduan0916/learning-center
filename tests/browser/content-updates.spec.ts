import { test, expect, type Page } from "@playwright/test";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { assertTestDatabase } from "../database-cleanup";
import { sampleBody, syntheticDraft } from "../fixtures/content-pipeline";
import { contentCycle } from "../../src/lib/content-pipeline/worker";
import { syncIncrementalSources } from "../../src/lib/content-pipeline/incremental";
import { registeredSources } from "../../src/lib/content-pipeline/registry";
import { registerSources } from "../../src/lib/content-pipeline/store";
const email = "content-pipeline@example.test",
  password = process.env.E2E_PASSWORD!,
  report = process.env.LEARNING_ACCEPTANCE_DIR!;
const source = registeredSources[0];
const originalTitle = "合成验收：判断两个方案能否比较";
const editedTitle = "合成验收：可核对的方案比较";
let db: typeof import("../../src/lib/db").pool,
  user = "",
  draftId = "",
  lessonId = "",
  hadPreviousSource = false;
test.beforeAll(async () => {
  db = (await import("../../src/lib/db")).pool;
  await assertTestDatabase(
    db,
    new URL(process.env.DATABASE_URL!).pathname.slice(1),
  );
  let u = (await db.query('SELECT id FROM "user" WHERE email=$1', [email]))
    .rows[0];
  if (!u && process.env.E2E_PHASE !== "reopen")
    u = (
      await (
        await import("../../src/lib/auth")
      )
        .createAuth(true)
        .api.signUpEmail({
          body: { name: "内容链路浏览器验收", email, password },
        })
    ).user;
  user = u.id;
  await mkdir(report, { recursive: true });
  const findDraft = () => db.query(
    `SELECT d.id,d.lesson_id FROM content_teaching_drafts d
     JOIN content_source_snapshots s ON s.id=d.snapshot_id
     WHERE s.source_id=$1 AND d.draft->>'topicKey'='comparison-evidence'
     ORDER BY d.created_at LIMIT 1`,
    [source.id],
  );
  if (process.env.E2E_PHASE !== "reopen" && !(await findDraft()).rowCount) {
    await registerSources(db);
    await db.query("UPDATE content_source_state SET next_check_at=now() WHERE source_id=$1", [source.id]);
    await contentCycle(db, {
      sourceIds: [source.id],
      // Exercise the existing standalone-topic workflow alongside the course pipeline.
      curriculum: false,
      fetch: async () => ({
        status: "body",
        body: sampleBody().replace("<main>", '<main id="docContent">'),
        etag: "browser-v1",
        modified: "",
      }),
      generate: async (c) => ({
        drafts: [syntheticDraft(c)],
        model: "synthetic-only",
        requestId: "browser",
        usage: { input: 10, output: 20, total: 30 },
      }),
    });
    await db.query(
      "UPDATE content_source_state SET status='failed',error_code='HTTP_503',checked_at=now() WHERE source_id='hf-agent-unit1'",
    );
  }
  const d = (await findDraft()).rows[0];
  expect(d, "The synthetic topic must be selected by its source and topic identity").toBeTruthy();
  draftId = d.id;
  lessonId = d.lesson_id;
  hadPreviousSource = !!(await db.query("SELECT previous_snapshot_id FROM content_source_state WHERE source_id=$1", [source.id])).rows[0].previous_snapshot_id;
});
test.afterAll(async () => {
  await db.end();
});
const initial = () =>
  test.skip(process.env.E2E_PHASE === "reopen", "另有实际重开读回用例");
const topicCard = (page: Page, title: string) => page.locator("article.updates-topic").filter({
  has: page.getByRole("heading", { name: title, exact: true }),
});
async function login(page: Page) {
  await page.goto("/login");
  await page.getByLabel("邮箱", { exact: true }).fill(email);
  await page.getByLabel("密码", { exact: true }).fill(password);
  const submit = async () => {
    const [r] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.url().endsWith("/api/auth/sign-in/email") &&
          r.request().method() === "POST",
      ),
      page.getByRole("button", { name: "登录", exact: true }).click(),
    ]);
    return r;
  };
  let r = await submit();
  if (r.status() === 429) {
    const delay = Number(r.headers()["retry-after"] || 11);
    expect(delay).toBeLessThanOrEqual(60);
    await page.waitForTimeout((delay + 0.2) * 1000);
    r = await submit();
  }
  expect(r.status()).toBe(200);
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
async function shot(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: `${report}/${name}.png`, fullPage: true });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
}
test("普通账号可以阅读自动讲解和出处，但不能发布或修订公共内容", async ({
  page,
  context,
}) => {
  initial();
  await login(page);
  await page.goto("/updates");
  await page.getByRole("button", { name: "待核对讲解", exact: true }).click();
  await topicCard(page, originalTitle).getByRole("button", { name: "查看完整讲解", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "检验自己是否会用" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "发布这份讲解" })).toHaveCount(
    0,
  );
  await page.getByText("查看练习参考思路", { exact: true }).click();
  await expect(
    page.getByText("当前不能直接比较，应补充抽样范围与时间口径。", {
      exact: true,
    }),
  ).toBeVisible();
  await shot(page, "自动讲解-完整阅读");
  const d = await (
    await context.request.get(`/api/content-updates?id=${draftId}`, {
      headers: { "X-Learning-User": user },
    })
  ).json();
  const r = await context.request.post("/api/content-updates", {
    headers: { Origin: "http://127.0.0.1:3211", "X-Learning-User": user },
    data: {
      action: "publish",
      id: draftId,
      digest: d.digest,
      note: "未经维护权限的普通账号不能发布内容。",
      checks: {
        explanation: true,
        sources: true,
        examples: true,
        assessment: true,
        limits: true,
      },
    },
  });
  expect(r.status()).toBe(403);
  expect(
    (
      await context.request.post("/api/content-updates", {
        headers: { Origin: "http://127.0.0.1:3211", "X-Learning-User": user },
        data: { action: "create-revision", id: draftId, digest: d.digest },
      })
    ).status(),
  ).toBe(403);
  expect(
    (
      await context.request.post("/api/content-updates", {
        headers: { Origin: "https://other.invalid", "X-Learning-User": user },
        data: { action: "refresh", sourceId: null },
      })
    ).status(),
  ).toBe(403);
});
test("维护者修订分类与正文，核对后发布；从阅读进入学习并保存原答", async ({
  page,
}) => {
  initial();
  test.setTimeout(90000);
  await login(page);
  const token = (await readFile(".runtime/e2e-token", "utf8")).trim();
  await page.goto(`/updates#review=${token}`);
  await expect(page).toHaveURL(/\/updates$/);
  await topicCard(page, originalTitle).getByRole("button", { name: "查看完整讲解", exact: true }).click();
  await page.getByRole("button", { name: "修订内容与分类" }).click();
  await page
    .getByLabel("专题标题", { exact: true })
    .fill("合成验收：可核对的方案比较");
  await page.getByLabel("科研与前沿", { exact: true }).check();
  await page
    .getByLabel("本次修订说明", { exact: true })
    .fill("核对案例与目标后修正标题和分类，保留合成案例限制。");
  await shot(page, "维护者-编辑展开");
  await page.getByRole("button", { name: "保存修订，返回阅读" }).click();
  await expect(
    page.getByRole("heading", {
      name: "合成验收：可核对的方案比较",
      exact: true,
    }),
  ).toBeVisible();
  for (const label of [
    "讲解完整，目标与内容一致",
    "出处确实支持对应陈述",
    "合成案例、计算和反例可核对",
    "练习、参考思路与评价一致",
    "版本、授权和适用边界已检查",
  ])
    await page.getByLabel(label, { exact: true }).check();
  await page
    .getByLabel("审核结论", { exact: true })
    .fill("本次仅验收流程；例子与答案逐项核对，专业正确性不由合成验收证明。");
  await shot(page, "维护者-发布核对");
  await page.getByRole("button", { name: "发布这份讲解" }).click();
  await expect(
    page.getByText("已发布。现在可以进入站内学习并保存练习。", { exact: true }),
  ).toBeVisible();
  await page.getByRole("link", { name: "开始学习并保存练习" }).click();
  await expect(page).toHaveURL(new RegExp(`/learn/topics/${lessonId}$`));
  await page
    .getByRole("button", { name: "开始练习", exact: true })
    .first()
    .click();
  await expect(page).toHaveURL(/\/learn\/session\//);
  await expect(page.getByLabel("现在的想法（不确定也可以）")).toBeEnabled();
  await page
    .getByLabel("现在的想法（不确定也可以）")
    .fill("先核对比较对象、样本范围和时间口径。");
  await page.getByRole("button", { name: "记录这个起点", exact: true }).click();
  await expect(
    page.getByText("这次原答已保存；后续修改不会覆盖它。", { exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("现在的想法（不确定也可以）")).toHaveValue(
    "先核对比较对象、样本范围和时间口径。",
  );
  await writeFile(
    `${report}/browser-lesson.json`,
    JSON.stringify({ lessonId, attemptUrl: new URL(page.url()).pathname }),
  );
});
test("发布内容进入首页与关键词搜索，失败来源与手动检查可见", async ({
  page,
}) => {
  initial();
  await login(page);
  await page.goto("/");
  // M2-10：知识更新入口在页头主导航。
  await expect(
    page
      .getByRole("navigation", { name: "主导航" })
      .getByRole("link", { name: "更新", exact: true }),
  ).toHaveCount(1);
  await page.goto("/updates");
  await page
    .getByRole("link", { name: /可核对的方案比较/ })
    .first()
    .click();
  await expect(page).toHaveURL(new RegExp(lessonId));
  await page.goto("/search");
  await page.getByLabel("搜索自己的资料与教学单元").fill("可核对的方案比较");
  await page.getByRole("button", { name: "查找", exact: true }).click();
  await expect(
    page.getByRole("link", { name: /可核对的方案比较/ }).first(),
  ).toBeVisible();
  await page.goto("/updates");
  await page.getByRole("button", { name: "来源动态", exact: true }).click();
  await expect(page.getByText("来源返回 503", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "检查全部来源", exact: true }).click();
  await expect(
    page.getByText("已加入检查队列，进度会在这里更新。", { exact: true }),
  ).toBeVisible();
  const firstSource = page.locator(".updates-source-list article").filter({
    has: page.getByRole("heading", { name: source.title, exact: true }),
  });
  await firstSource.getByText("查看正文版本与影响", { exact: true }).click();
  await expect(firstSource.getByText(hadPreviousSource ? /当前保存版本与此前保存版本对照/ : /首次取得这份正文/)).toBeVisible();
  await expect(
    firstSource.locator("p").filter({ has: page.locator('a[href="/learn/topics/plan-cardinality"]') }),
  ).toContainText(
    hadPreviousSource ? "既有教材引用的来源有变化，需要复核" : "既有教材引用；尚未绑定本次取得的正文版本",
  );
  await expect(
    firstSource.locator(`a[href="/learn/topics/${lessonId}"]`),
  ).toBeVisible();
  await expect(
    firstSource.getByRole("link", {
      name: "合成验收：可核对的方案比较",
      exact: true,
    }),
  ).toBeVisible();
  await shot(page, "来源动态-失败和队列");
});
test("已发布教材可创建修订稿，重新发布保留旧学习快照", async ({ page }) => {
  initial();
  await login(page);
  const token = (await readFile(".runtime/e2e-token", "utf8")).trim();
  const previous = (
    await db.query(
      "SELECT content FROM content_publications WHERE lesson_id=$1 AND active",
      [lessonId],
    )
  ).rows[0].content;
  await page.goto(`/updates#review=${token}`);
  await page.getByRole("button", { name: "可学习专题", exact: true }).click();
  await topicCard(page, editedTitle).getByRole("button", { name: "查看发布稿", exact: true }).click();
  await page.getByRole("button", { name: "创建修订稿", exact: true }).click();
  await expect(
    page.getByText(
      "修订稿已准备好。原教材继续可用，重新核对并发布后才会更新。",
      { exact: true },
    ),
  ).toBeVisible();
  await page.getByRole("button", { name: "修订内容与分类" }).click();
  const body = page.getByRole("textbox", { name: "章节正文（Markdown）", exact: true }).first();
  await body.fill(
    (await body.inputValue()) + "\n\n格式核验：$$x=2$$；金额 $20 保留原样。",
  );
  await page
    .getByLabel("本次修订说明", { exact: true })
    .fill("补充公式格式核验，原稿、个人原答和旧版本均保留。");
  await page.getByRole("button", { name: "保存修订，返回阅读" }).click();
  await expect(page.locator(".lesson-article .katex")).toHaveCount(1);
  for (const label of [
    "讲解完整，目标与内容一致",
    "出处确实支持对应陈述",
    "合成案例、计算和反例可核对",
    "练习、参考思路与评价一致",
    "版本、授权和适用边界已检查",
  ])
    await page.getByLabel(label, { exact: true }).check();
  await page
    .getByLabel("审核结论", { exact: true })
    .fill("合成验收核对公式渲染和版本保留，不代表专业或学习效果评估。");
  await shot(page, "维护者-教材纠错新版本");
  await page.getByRole("button", { name: "发布这份讲解" }).click();
  await expect(
    page.getByText("已发布。现在可以进入站内学习并保存练习。", { exact: true }),
  ).toBeVisible();
  const current = (
    await db.query(
      "SELECT content FROM content_publications WHERE lesson_id=$1 AND active",
      [lessonId],
    )
  ).rows[0].content;
  expect(current.unit.version).not.toBe(previous.unit.version);
  const saved = JSON.parse(
    await readFile(`${report}/browser-lesson.json`, "utf8"),
  );
  await page.goto(saved.attemptUrl);
  await expect(page.getByLabel("现在的想法（不确定也可以）")).toHaveValue(
    "先核对比较对象、样本范围和时间口径。",
  );
});
test("来源改版提示受影响的新旧教材，保留原讲解和已保存作答", async ({
  page,
}) => {
  initial();
  await login(page);
  await page.goto("/learn/topics/plan-cardinality");
  const article = await page.locator(".lesson-article").innerText();
  await db.query("UPDATE content_source_state SET next_check_at=now() WHERE source_id=$1", [source.id]);
  await contentCycle(db, {
    sourceIds: [source.id],
    curriculum: false,
    maxJobs: 0,
    fetch: async () => ({
      status: "body",
      body: sampleBody("来源改版").replace("<main>", '<main id="docContent">'),
      etag: "browser-v2",
      modified: "",
    }),
    generate: async (c) => ({
      drafts: [syntheticDraft(c)],
      model: "synthetic-only",
      requestId: "browser-v2",
      usage: { input: 10, output: 20, total: 30 },
    }),
  });
  await page.reload();
  await expect(
    page.getByRole("status").filter({ hasText: "参考来源有变化" }),
  ).toBeVisible();
  expect(await page.locator(".lesson-article").innerText()).toBe(article);
  await shot(page, "既有教材-来源变化保留正文");
  await page.goto(`/learn/topics/${lessonId}`);
  await expect(
    page.getByRole("status").filter({ hasText: "来源有了新版本" }),
  ).toBeVisible();
  const saved = JSON.parse(
    await readFile(`${report}/browser-lesson.json`, "utf8"),
  );
  await page.goto(saved.attemptUrl);
  await expect(page.getByLabel("现在的想法（不确定也可以）")).toHaveValue(
    "先核对比较对象、样本范围和时间口径。",
  );
  await page.goto("/updates");
  await page.getByRole("button", { name: "来源动态", exact: true }).click();
  const firstSource = page.locator(".updates-source-list article").filter({
    has: page.getByRole("heading", { name: source.title, exact: true }),
  });
  await firstSource.getByText("查看正文版本与影响", { exact: true }).click();
  await expect(
    firstSource.getByText(/当前保存版本与此前保存版本对照/),
  ).toBeVisible();
  await expect(
    firstSource.getByText(/既有教材引用的来源有变化，需要复核/),
  ).toBeVisible();
  await shot(page, "来源改版-差异与教材影响");
});
test("窄屏、键盘、减少动画与长讲解可阅读，无横向溢出", async ({
  page,
  context,
}) => {
  initial();
  await login(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/updates");
  await expect(
    topicCard(page, editedTitle).getByRole("link", { name: "阅读并开始学习" }),
  ).toBeVisible();
  await shot(page, "知识更新-手机目录");
  await topicCard(page, editedTitle).getByRole("link", { name: "阅读并开始学习" }).click();
  await page.getByText("本节目录", { exact: true }).last().click();
  await shot(page, "新专题-手机正文目录");
  for (const width of [320, 720, 721, 768]) {
    const fresh = await context.newPage();
    await fresh.setViewportSize({ width, height: 900 });
    await fresh.emulateMedia({ reducedMotion: "reduce" });
    await fresh.goto(`/learn/topics/${lessonId}`);
    await expect(
      fresh.getByRole("heading", {
        name: "合成验收：可核对的方案比较",
        exact: true,
      }),
    ).toHaveCount(1);
    await fresh.getByText("本节目录", { exact: true }).last().click();
    await shot(fresh, `新专题-固定宽度${width}`);
    await fresh.close();
  }
  await page.goto("/updates");
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await shot(page, "知识更新-桌面键盘");
});
test("应用重开后读取同一发布、来源、修订历史和原答", async ({
  page,
  context,
}) => {
  test.skip(process.env.E2E_PHASE !== "reopen", "仅在真实应用重开后运行");
  await login(page);
  const saved = JSON.parse(
    await readFile(`${report}/browser-lesson.json`, "utf8"),
  );
  await page.goto(`/learn/topics/${saved.lessonId}`);
  await expect(
    page.getByRole("heading", {
      name: "合成验收：可核对的方案比较",
      exact: true,
    }),
  ).toBeVisible();
  await page.goto(saved.attemptUrl);
  await expect(page.getByLabel("现在的想法（不确定也可以）")).toHaveValue(
    "先核对比较对象、样本范围和时间口径。",
  );
  const r = await context.request.get("/api/content-updates", {
    headers: { "X-Learning-User": user },
  });
  expect(r.status()).toBe(200);
  expect(
    (await r.json()).published.some((p: any) => p.lesson_id === saved.lessonId),
  ).toBe(true);
  expect(
    (
      await db.query(
        "SELECT jsonb_array_length(edit_history) AS n FROM content_teaching_drafts WHERE id=$1",
        [draftId],
      )
    ).rows[0].n,
  ).toBe(1);
  await shot(page, "发布后-应用重开读回");
});

test("D74 高信号演进双闸门过滤、学习者自主核验收进我的知识与课程页挂载", async ({
  page,
  context,
}) => {
  initial();
  // 1. Seed one high-citation OpenAlex paper + one GitHub release feed containing b12844 noise
  await syncIncrementalSources(db, {
    sourceId: "openalex-ai-llm-agents",
    forceDue: true,
    enableLlm: false,
    fetch: async () => ({
      status: "body",
      etag: '"d74-oa-e2e-v1"',
      modified: "",
      body: JSON.stringify({
        results: [
          {
            id: "https://openalex.org/W99881001",
            doi: "https://doi.org/10.48550/arxiv.2611.99881",
            title: "Deterministic Tool Guardrails for Multi-Step AI Agents",
            publication_date: "2026-11-27",
            cited_by_count: 860,
            primary_location: {
              source: { display_name: "ICLR 2026" },
            },
            authorships: [{ author: { display_name: "Prof. Ada Lin" } }],
            abstract_inverted_index: {
              A: [0],
              rigorous: [1],
              study: [2],
              proving: [3],
              deterministic: [4],
              schema: [5],
              guards: [6],
              reduce: [7],
              multi: [8],
              agent: [9],
              tool: [10],
              execution: [11],
              failures: [12],
              across: [13],
              production: [14],
              "workflows.": [15],
            },
          },
        ],
      }),
    }),
  });
  await syncIncrementalSources(db, {
    sourceId: "gh-pytorch-releases",
    forceDue: true,
    enableLlm: false,
    fetch: async () => ({
      status: "body",
      etag: '"d74-pt-e2e-v1"',
      modified: "",
      body: `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>PyTorch Releases</title>
  <entry>
    <id>tag:github.com,2008:Repository/65600975/b12844</id>
    <updated>2026-11-27T11:00:00Z</updated>
    <title>ggml-org b12844 fix 12B label</title>
    <content>fix 12B label typo</content>
    <link href="https://github.com/pytorch/pytorch/releases/tag/b12844" rel="alternate"/>
  </entry>
  <entry>
    <id>tag:github.com,2008:Repository/65600975/v2.9.0</id>
    <updated>2026-11-27T12:00:00Z</updated>
    <title>PyTorch v2.9.0 Compiler &amp; Attention Release</title>
    <content>Major compiler optimization with FlexAttention kernels and distributed tensor checkpointing.</content>
    <link href="https://github.com/pytorch/pytorch/releases/tag/v2.9.0" rel="alternate"/>
  </entry>
</feed>`,
    }),
  });

  await login(page);
  await page.setViewportSize({ width: 1440, height: 900 });

  // 2. /courses 3-tier grouping regression
  await page.goto("/courses");
  await expect(page.getByTestId("course-tier-core")).toBeVisible();
  await expect(page.getByTestId("course-tier-professional")).toBeVisible();
  await expect(page.getByTestId("course-tier-deferred")).toBeVisible();
  await expect(page.getByTestId("course-tier-core")).toContainText("AI 与 Agent");
  await shot(page, "D74-课程目录三级分层");

  // 3. Regular learner visits /updates (NO maintainer token!) -> sees high-signal items directly, ZERO b12844 noise, ZERO "仅管理员可审核" scolding
  await page.goto("/updates");
  await expect(page.getByTestId("updates-deltas-panel")).toBeVisible();
  await expect(page.locator("body")).not.toContainText("b12844");
  await expect(page.locator("body")).not.toContainText("仅管理员");

  const oaCard = page
    .getByTestId("delta-patch-card")
    .filter({ hasText: "Deterministic Tool Guardrails for Multi-Step AI Agents" });
  await expect(oaCard).toBeVisible();
  await expect(oaCard).toContainText("S1");
  await expect(oaCard).toContainText("来源已认证 · 模型提炼摘要");
  await shot(page, "D74-学习者前沿知识演进");

  // 4. Learner clicks "核验并收进我的知识" -> creates real private note and shows note link
  await oaCard.getByRole("button", { name: "核验并收进我的知识" }).click();
  await expect(oaCard).toContainText("已收进我的知识 ✓");
  const noteLink = oaCard.getByRole("link", { name: "打开已收录笔记 →" });
  await expect(noteLink).toBeVisible();
  await shot(page, "D74-自主核验收进我的知识");

  // 5. Learner hides PyTorch card for themselves only -> moves to "我已隐藏" and can restore
  const ptCard = page
    .getByTestId("delta-patch-card")
    .filter({ hasText: "PyTorch v2.9.0" });
  await expect(ptCard).toBeVisible();
  await ptCard.getByRole("button", { name: "暂不关注" }).click();
  await expect(ptCard).toHaveCount(0);
  await page.locator('[data-delta-filter="dismissed"]').click();
  await expect(ptCard).toBeVisible();
  await ptCard.getByRole("button", { name: "恢复显示" }).click();
  await page.locator('[data-delta-filter="all"]').click();
  await expect(ptCard).toBeVisible();

  // 6. Open the saved note in /knowledge/[id] to verify real persistence
  await oaCard.getByRole("link", { name: "打开已收录笔记 →" }).click();
  await expect(page).toHaveURL(/\/knowledge\/[0-9a-f-]+/);
  await expect(page.locator("body")).toContainText(
    "Deterministic Tool Guardrails for Multi-Step AI Agents",
  );
  await page.waitForTimeout(350);
  await shot(page, "D74-已收录个人知识笔记");

  // 7. Verify mounted Delta card appears on target lesson page with honesty provenance & adopted badge
  const res = await context.request.get("/api/content-updates", {
    headers: { "X-Learning-User": user },
  });
  const data = await res.json();
  const pubDelta = data.deltas.find(
    (d: any) =>
      d.title === "Deterministic Tool Guardrails for Multi-Step AI Agents",
  );
  expect(pubDelta.status).toBe("published");
  expect(pubDelta.user_decision).toBe("adopted");
  expect(pubDelta.user_note_id).toBeTruthy();
  const targetLessonId = pubDelta.target_lesson_ids[0];
  expect(targetLessonId).toBeTruthy();

  await page.goto(`/learn/topics/${targetLessonId}`);
  const mountedPanel = page.getByTestId("lesson-deltas-panel");
  await expect(mountedPanel).toBeVisible();
  await expect(mountedPanel).toContainText(
    "Deterministic Tool Guardrails for Multi-Step AI Agents",
  );
  await expect(mountedPanel).toContainText("已收进我的知识 ✓");
  await shot(page, "D74-课程阅读页挂载前沿演进");
});
