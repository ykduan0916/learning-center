import { test, expect, type Page, type BrowserContext } from "@playwright/test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { assertTestDatabase } from "../database-cleanup";
import { sampleRoute } from "../fixtures/route-samples";
const email = "routes@example.test",
  second = "routes-other@example.test",
  password = process.env.E2E_PASSWORD!,
  evidence = process.env.LEARNING_ACCEPTANCE_DIR!;
let owner = "",
  other = "";
test.beforeAll(async () => {
  const { createAuth } = await import("../../src/lib/auth"),
    { pool } = await import("../../src/lib/db");
  try {
    await assertTestDatabase(
      pool,
      new URL(process.env.DATABASE_URL!).pathname.slice(1),
    );
    for (const mail of [email, second]) {
      let u = (await pool.query('SELECT id FROM "user" WHERE email=$1', [mail]))
        .rows[0];
      if (!u && process.env.E2E_PHASE !== "reopen")
        u = (
          await createAuth(true).api.signUpEmail({
            body: { name: "路线合成验收", email: mail, password },
          })
        ).user;
      if (mail === email) owner = u.id;
      else other = u.id;
    }
  } finally {
    await pool.end();
  }
  await mkdir(evidence, { recursive: true });
});
async function login(page: Page, mail = email) {
  await page.goto("/login");
  await page.getByLabel("邮箱", { exact: true }).fill(mail);
  await page.getByLabel("密码", { exact: true }).fill(password);
  async function submit() {
    const [r] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.url().endsWith("/api/auth/sign-in/email") &&
          r.request().method() === "POST",
      ),
      page.getByRole("button", { name: "登录", exact: true }).click(),
    ]);
    return r;
  }
  let r = await submit();
  if (r.status() === 429) {
    const wait = Number(r.headers()["retry-after"] || 11);
    expect(wait).toBeLessThanOrEqual(60);
    await page.waitForTimeout((wait + 0.2) * 1000);
    r = await submit();
  }
  expect(r.status()).toBe(200);
  await expect(page).toHaveURL(/\/(?:profile)?$/);
  await page.goto("/routes");
}
async function catalog(context: BrowserContext, user = owner) {
  const r = await context.request.get("/api/routes", {
    headers: { "X-Learning-User": user },
  });
  expect(r.status()).toBe(200);
  return r.json();
}
async function detail(context: BrowserContext, id: string, version = 0) {
  const r = await context.request.get(`/api/routes/${id}?version=${version}`, {
    headers: { "X-Learning-User": owner },
  });
  expect(r.status()).toBe(200);
  return r.json();
}
async function api(context: BrowserContext, operation: unknown, user = owner) {
  return context.request.post("/api/routes", {
    headers: { Origin: "http://127.0.0.1:3211", "X-Learning-User": user },
    data: { requestId: randomUUID(), operation },
  });
}
async function knowledge(context: BrowserContext, operation: unknown) {
  const r = await context.request.post("/api/knowledge", {
    headers: { Origin: "http://127.0.0.1:3211" },
    data: { requestId: randomUUID(), operation },
  });
  expect(r.status()).toBe(200);
  return r.json();
}
async function note(context: BrowserContext) {
  const domainId = randomUUID(),
    nodeId = randomUUID(),
    noteId = randomUUID();
  await knowledge(context, {
    type: "domain.create",
    data: { id: domainId, title: "路线浏览器验收", description: "合成资料" },
  });
  await knowledge(context, {
    type: "node.create",
    data: {
      id: nodeId,
      domainId,
      title: "需求判断材料",
      summary: "合成",
      note: {
        id: noteId,
        format: "markdown-math",
        formatVersion: 1,
        body: "PRIVATE_NOTE_BODY_NOT_IN_ROUTES",
      },
      sources: [],
    },
  });
  return { nodeId, noteId };
}
async function saved(page: Page) {
  await expect(page.locator(".route-status")).toHaveText("已保存到账号", {
    timeout: 15000,
  });
}
async function shot(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: `${evidence}/${name}.png`, fullPage: true });
}
async function seed(context: BrowserContext, title: string) {
  const { plan } = await sampleRoute("sales-discovery"),
    n = await note(context);
  plan.title = title;
  plan.prerequisites = [];
  plan.materials[0].source = { type: "note", ...n, revision: 1 };
  const r = await api(context, { type: "save", revision: 0, plan });
  expect(r.status()).toBe(200);
  return plan;
}

test("真实编排、自动保存、固定版本、删除和明确确认恢复旧包", async ({
  page,
  context,
}) => {
  test.setTimeout(180000);
  await login(page);
  if (process.env.E2E_PHASE === "reopen") {
    const c = await catalog(context);
    expect(
      c.routes.some((r: any) => r.title === "工作中的需求判断"),
    ).toBeTruthy();
    await page
      .getByRole("navigation", { name: "我的路线", exact: true })
      .getByRole("button", { name: /工作中的需求判断/ })
      .click();
    await expect(page.getByLabel("路线名称", { exact: true })).toHaveValue(
      "工作中的需求判断",
    );
    return;
  }
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await shot(page, "路线-空态-桌面");
  const n = await note(context);
  await page.reload();
  await page.getByRole("button", { name: "新建路线", exact: true }).click();
  await page.getByLabel("路线名称", { exact: true }).fill("工作中的需求判断");
  await page.getByLabel("主题或方向").fill("销售与客户经营");
  await page
    .getByLabel("期望成果", { exact: true })
    .fill("能用证据解释下一次沟通该核对什么");
  await page.getByRole("button", { name: "添加目标", exact: true }).click();
  await page.getByLabel("目标 1", { exact: true }).fill("区分说法与证据");
  await page.getByLabel("我的起点").fill("接触过客户访谈；并非专业能力认证");
  await saved(page);
  await shot(page, "路线-目标-桌面");
  await page.getByRole("button", { name: "材料", exact: true }).click();
  await page.getByLabel("引用自己的笔记").selectOption(n.noteId);
  await page.getByRole("button", { name: "加入笔记引用" }).click();
  await saved(page);
  await page.getByRole("button", { name: "学习安排", exact: true }).click();
  await page.getByRole("button", { name: "添加阶段", exact: true }).click();
  await page.getByLabel("阶段 1 名称").fill("理解并核验");
  await page.getByLabel("阶段 1 成果").fill("一份有依据的沟通计划");
  for (const kind of ["learn", "check"]) {
    await page.getByRole("button", { name: "添加步骤", exact: true }).click();
    await page
      .getByLabel("步骤名称", { exact: true })
      .fill(kind === "learn" ? "阅读材料并解释" : "在新情境中判断");
    await page.getByLabel("步骤用途").selectOption(kind);
    await page.getByLabel("活动类型").selectOption("scenario");
    await page.getByLabel("区分说法与证据", { exact: true }).check();
    await page
      .getByLabel("做什么", { exact: true })
      .fill("区分已知和假设，并给出核验问题");
    await page.getByLabel("留下什么成果").fill("有来源的解释与问题清单");
    const material = (
      await detail(context, (await catalog(context)).routes[0].id)
    ).plan.materials[0].id;
    await page.getByRole("button", { name: "材料定位", exact: true }).click();
    await page.getByLabel("添加步骤材料").selectOption(material);
    await page.getByRole("button", { name: "关联材料", exact: true }).click();
    await page.getByLabel("实际章节、段落或时间段").fill("第二段访谈摘录");
    await page.getByLabel("这段材料的用途").fill("检验判断所依据的事实");
    if (kind === "check") {
      await page.getByRole("button", { name: "评价标准", exact: true }).click();
      await page.getByRole("button", { name: "添加评价维度" }).click();
      await page.getByLabel("评价维度 1", { exact: true }).fill("证据与假设");
      await page
        .getByLabel("维度 1 的判断标准")
        .fill("指明材料支持什么，哪些结论仍不能推出");
    }
    await saved(page);
  }
  await shot(page, "路线-安排-桌面");
  await page.getByRole("button", { name: "步骤 2 上移" }).focus();
  await page.keyboard.press("Enter");
  await saved(page);
  await page.getByRole("button", { name: "步骤 1 下移" }).click();
  await saved(page);
  await page.getByRole("button", { name: "检查与版本", exact: true }).click();
  await page
    .getByLabel("为什么这样排序")
    .fill("先理解事实和假设，再在新情境中给出依据");
  await page
    .getByLabel("为什么选择这些材料")
    .fill("用同一份材料核对解释，不只凭标题学习");
  await saved(page);
  await expect(page.locator(".route-inspection-heading")).toContainText(
    "结构齐备",
  );
  await shot(page, "路线-检查-桌面");
  await page.getByRole("button", { name: "确认并固定这个版本" }).click();
  await page.getByRole("button", { name: "确认固定版本", exact: true }).click();
  await expect(page.locator(".route-status")).toHaveText("固定版本 1");
  const id = (await catalog(context)).routes[0].id;
  expect((await detail(context, id, 1)).plan.title).toBe("工作中的需求判断");
  await page.getByRole("button", { name: "路线文件", exact: true }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "导出已保存路线" }).click();
  const file = await download;
  const pkg = JSON.parse(await readFile((await file.path())!, "utf8"));
  expect(JSON.stringify(pkg)).not.toContain("PRIVATE_NOTE_BODY_NOT_IN_ROUTES");
  await page.getByRole("button", { name: "关闭对话框" }).click();
  await page.getByRole("button", { name: "回到当前草稿" }).click();
  await page.getByRole("button", { name: "删除路线", exact: true }).click();
  await page.getByRole("button", { name: "确认删除路线" }).click();
  await expect(page.locator(".route-notice")).toContainText("路线已删除");
  await knowledge(context, { type: "node.delete", id: n.nodeId, revision: 1 });
  await page.getByRole("button", { name: "路线文件", exact: true }).click();
  await page.getByLabel("选择路线文件").setInputFiles({
    name: "old-route.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(pkg)),
  });
  await expect(page.locator(".route-import-list")).toContainText("曾删除");
  await expect(
    page.getByRole("button", { name: "确认导入路线" }),
  ).toBeDisabled();
  await shot(page, "路线-恢复前确认");
  await page.getByLabel("我确认恢复上面曾删除的路线").check();
  await page.getByRole("button", { name: "确认导入路线" }).click();
  await expect(page.locator(".route-notice")).toContainText("恢复 1 条");
  await page
    .getByRole("navigation", { name: "我的路线", exact: true })
    .getByRole("button", { name: /工作中的需求判断/ })
    .click();
  await page.getByRole("button", { name: "材料", exact: true }).click();
  await expect(page.locator(".route-source-status")).toContainText(
    "来源已删除",
  );
  await page.getByRole("button", { name: "版本 1", exact: true }).click();
  await expect(page.locator(".route-inspection")).toContainText(
    "来源笔记已删除",
  );
  await shot(page, "路线-旧版来源缺口");
  expect(errors).toEqual([]);
});

test("保存响应丢失、修订冲突、会话失效与账号隔离", async ({
  page,
  context,
  browser,
}) => {
  test.setTimeout(150000);
  if (process.env.E2E_PHASE === "reopen") return;
  await login(page);
  const plan = await seed(context, "异常恢复测试");
  await page.reload();
  await page
    .getByRole("navigation", { name: "我的路线", exact: true })
    .getByRole("button", { name: /异常恢复测试/ })
    .click();
  let lost = false;
  await page.route("**/api/routes", async (r) => {
    if (r.request().method() === "POST" && !lost) {
      lost = true;
      await r.fetch();
      await r.abort("failed");
    } else await r.continue();
  });
  await page
    .getByLabel("期望成果", { exact: true })
    .fill("保存响应丢失也不能重复覆盖");
  await expect(page.locator(".route-error")).toContainText("连接中断");
  const revision = (await detail(context, plan.id)).revision;
  await page.getByRole("button", { name: "重试原请求" }).click();
  await saved(page);
  expect((await detail(context, plan.id)).revision).toBe(revision);
  await page.unroute("**/api/routes");
  // Keep editing while a successful save response is delayed: the newer text must survive.
  let held = false;
  let release!: () => void;
  const responseGate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/routes", async (r) => {
    if (r.request().method() === "POST" && !held) {
      held = true;
      const response = await r.fetch();
      await responseGate;
      await r.fulfill({ response });
    } else await r.continue();
  });
  await page.getByLabel("期望成果", { exact: true }).fill("请求发出时的内容");
  await expect.poll(() => held).toBe(true);
  await page
    .getByLabel("期望成果", { exact: true })
    .fill("保存途中继续输入的新内容");
  release();
  await saved(page);
  expect((await detail(context, plan.id)).plan.outcome).toBe(
    "保存途中继续输入的新内容",
  );
  await page.unroute("**/api/routes");
  const before = await detail(context, plan.id);
  await api(context, {
    type: "save",
    revision: before.revision,
    plan: { ...before.plan, topic: "另一窗口的新主题" },
  });
  await page.getByLabel("期望成果", { exact: true }).fill("冲突时保留的草稿");
  await expect(page.locator(".route-error")).toContainText("另一处已更新");
  await expect(page.locator(".route-status")).toHaveText(
    "保存未完成，草稿保留",
  );
  await expect(page.getByLabel("期望成果", { exact: true })).toHaveValue(
    "冲突时保留的草稿",
  );
  await shot(page, "路线-修订冲突");
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "读回已保存版本" }).click();
  await expect(page.getByLabel("主题或方向")).toHaveValue("另一窗口的新主题");
  const db = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    await assertTestDatabase(
      db,
      new URL(process.env.DATABASE_URL!).pathname.slice(1),
    );
    await db.query('DELETE FROM "session" WHERE "userId"=$1', [owner]);
  } finally {
    await db.end();
  }
  await page.getByLabel("期望成果", { exact: true }).fill("会话恢复后的内容");
  await expect(
    page.getByRole("heading", { name: "重新登录原账号" }),
  ).toBeVisible();
  await page.getByLabel("邮箱", { exact: true }).fill(email);
  await page.getByLabel("密码", { exact: true }).fill(password);
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await saved(page);
  expect((await detail(context, plan.id)).plan.outcome).toBe(
    "会话恢复后的内容",
  );
  const alien = await browser.newContext();
  const q = await alien.newPage();
  await login(q, second);
  expect(
    (
      await alien.request.get(`/api/routes/${plan.id}`, {
        headers: { "X-Learning-User": other },
      })
    ).status(),
  ).toBe(404);
  expect(
    (
      await api(alien, { type: "delete", id: plan.id, revision: 1 }, owner)
    ).status(),
  ).toBe(401);
  const anonymous = await browser.newContext();
  expect((await anonymous.request.get("/api/routes")).status()).toBe(401);
  await anonymous.close();
  await alien.close();
});

test("先修顺序、择一分支和固定版来源变化可见", async ({ page, context }) => {
  test.setTimeout(120000);
  if (process.env.E2E_PHASE === "reopen") return;
  await login(page);
  const plan = await seed(context, "关系与来源复核");
  await page.reload();
  await page
    .getByRole("navigation", { name: "我的路线", exact: true })
    .getByRole("button", { name: /关系与来源复核/ })
    .click();
  await page.getByRole("button", { name: "学习安排", exact: true }).click();
  await page.getByText(/^先后关系与替代分支/).click();
  await page.getByRole("button", { name: "添加关系", exact: true }).click();
  await page.getByLabel("关系 1 类型").selectOption("necessary");
  await page.getByLabel("关系 1 依据").fill("先区分事实和假设，再检验新情境");
  await page.getByLabel("已核对来源依据").check();
  await saved(page);
  await page.getByRole("button", { name: "步骤 2 上移" }).click();
  await saved(page);
  await page.getByRole("button", { name: "检查与版本", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "确认并固定这个版本" }),
  ).toBeDisabled();
  await expect(page.locator(".route-inspection")).toContainText("顺序");
  await shot(page, "路线-必要顺序缺口");
  await page.getByRole("button", { name: "学习安排", exact: true }).click();
  await page.getByRole("button", { name: "步骤 1 下移" }).click();
  await page.getByText(/^先后关系与替代分支/).click();
  await page.getByRole("button", { name: "添加择一组" }).click();
  await page.getByLabel("替代组 1 名称").fill("两种活动试配");
  await page
    .getByLabel("选择条件", { exact: true })
    .fill("此处刻意把学习与检验放成择一，检查遗漏");
  await page.getByLabel("本版本选择").selectOption(plan.steps[0].id);
  await saved(page);
  await page.getByRole("button", { name: "检查与版本", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "确认并固定这个版本" }),
  ).toBeDisabled();
  await expect(page.locator(".route-inspection")).toContainText("检验");
  await page.getByRole("button", { name: "学习安排", exact: true }).click();
  await page.getByText(/^先后关系与替代分支/).click();
  await page.getByRole("button", { name: "移除替代组" }).click();
  await page.getByRole("button", { name: "时间与环境", exact: true }).click();
  await page.getByLabel("最少分钟", { exact: true }).fill("10");
  await page.getByLabel("最多分钟", { exact: true }).fill("20");
  await page.getByLabel("时间估计依据").fill("合成估计，未经试学");
  await saved(page);
  await shot(page, "路线-时间与环境");
  await page.getByRole("button", { name: "检查与版本", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "确认并固定这个版本" }),
  ).toBeEnabled();
  await page.getByRole("button", { name: "确认并固定这个版本" }).click();
  await page.getByRole("button", { name: "确认固定版本", exact: true }).click();
  await expect(page.locator(".route-status")).toHaveText("固定版本 1");
  await expect(
    page.getByRole("link", { name: "打开材料（新窗口）" }),
  ).toBeVisible();
  const source = plan.materials[0].source;
  if (source.type !== "note") throw Error("Expected synthetic note");
  await knowledge(context, {
    type: "node.delete",
    id: source.nodeId,
    revision: 1,
  });
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.locator(".route-inspection")).toContainText(
    "来源笔记已删除",
  );
  await expect(
    page.getByRole("link", { name: "打开材料（新窗口）" }),
  ).toHaveCount(0);
  await shot(page, "路线-固定版实时缺口");
});

test("另一窗口删除后迟到的保存响应不能重新显示旧路线", async ({
  page,
  context,
}) => {
  test.setTimeout(90000);
  if (process.env.E2E_PHASE === "reopen") return;
  await login(page);
  const plan = await seed(context, "删除后的迟到响应");
  await page.reload();
  await page
    .getByRole("navigation", { name: "我的路线", exact: true })
    .getByRole("button", { name: /删除后的迟到响应/ })
    .click();
  let held = false;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/routes", async (r) => {
    if (r.request().method() === "POST") {
      const response = await r.fetch();
      held = true;
      await gate;
      await r.fulfill({ response });
    } else await r.continue();
  });
  const secondPage = await context.newPage();
  try {
    await page
      .getByLabel("期望成果", { exact: true })
      .fill("这次保存的响应暂时延迟");
    await expect.poll(() => held).toBe(true);
    await secondPage.goto("/routes");
    await secondPage
      .getByRole("navigation", { name: "我的路线", exact: true })
      .getByRole("button", { name: /删除后的迟到响应/ })
      .click();
    await secondPage
      .getByRole("button", { name: "删除路线", exact: true })
      .click();
    await secondPage
      .getByRole("button", { name: "确认删除路线", exact: true })
      .click();
    await expect(page.locator(".route-notice")).toContainText("另一处删除");
    const arrived = page.waitForResponse(
      (r) => r.url().endsWith("/api/routes") && r.request().method() === "POST",
    );
    release();
    await arrived;
    await page.evaluate(
      () =>
        new Promise<void>((r) =>
          requestAnimationFrame(() => requestAnimationFrame(() => r())),
        ),
    );
    await expect(page.locator(".route-status")).toHaveCount(0);
    await expect(page.locator(".route-welcome")).toBeVisible();
    expect(
      (await catalog(context)).routes.some((r: any) => r.id === plan.id),
    ).toBe(false);
    expect(
      await page.evaluate(
        (key) => sessionStorage.getItem(key),
        `learning-route:draft:${owner}`,
      ),
    ).toBeNull();
    await shot(page, "路线-删除后丢弃迟到响应");
  } finally {
    release();
    await page.unroute("**/api/routes");
    await secondPage.close();
  }
});

test("长文本、材料展开、响应式、键盘焦点和减少动画", async ({
  page,
  context,
}) => {
  test.setTimeout(120000);
  if (process.env.E2E_PHASE === "reopen") return;
  await login(page);
  const plan = await seed(
    context,
    "跨领域学习：先理解研究材料，再把证据和判断组织成可复查的成果",
  );
  await page.reload();
  await page
    .getByRole("navigation", { name: "我的路线", exact: true })
    .getByRole("button", { name: /跨领域学习：/ })
    .click();
  await page.getByRole("button", { name: "学习安排", exact: true }).click();
  const rows = [];
  for (const [width, height] of [
    [1440, 1000],
    [1024, 768],
    [941, 900],
    [940, 900],
    [651, 850],
    [650, 850],
    [390, 844],
    [320, 740],
  ]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(
      () =>
        new Promise<void>((r) =>
          requestAnimationFrame(() => requestAnimationFrame(() => r())),
        ),
    );
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth + 1,
    );
    rows.push({ width, height, overflow });
    expect(overflow).toBe(false);
    await shot(page, `路线-布局-${width}`);
  }
  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(
    await page
      .locator(".route-panel")
      .evaluate((e) => getComputedStyle(e).animationName),
  ).toBe("none");
  await page.getByRole("button", { name: "材料", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("heading", { name: "给资料一个明确的用途" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "添加外部材料" }).click();
  await page
    .getByLabel("材料标题", { exact: true })
    .fill("一段尚未取得正文的长标题材料，用来验证换行和可得性反馈".repeat(3));
  await page
    .getByLabel("材料链接", { exact: true })
    .fill("https://example.test/long-reference");
  await saved(page);
  await page.getByRole("button", { name: "材料", exact: true }).focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  await expect(
    page.getByRole("button", { name: "材料", exact: true }),
  ).toBeFocused();
  expect(
    await page
      .getByRole("button", { name: "材料", exact: true })
      .evaluate((e) => getComputedStyle(e).outlineStyle),
  ).not.toBe("none");
  await shot(page, "路线-窄屏材料与键盘");
  await writeFile(
    `${evidence}/layout-results.json`,
    JSON.stringify({ rows, reducedMotion: true, keyboard: true }, null, 2),
  );
});
