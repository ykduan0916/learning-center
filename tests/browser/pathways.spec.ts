import { test, expect, type Page, type BrowserContext } from "@playwright/test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { contentHash } from "../../src/lib/learning/content";
import { blankDraft, snapshotSchema } from "../../src/lib/learning/schema";
import { assertTestDatabase } from "../database-cleanup";
import { unitIds } from "../../src/lib/learning/units";
const email = "first-learning-path@example.test",
  password = process.env.E2E_PASSWORD!,
  report = process.env.LEARNING_ACCEPTANCE_DIR!;
let user = "",
  db: typeof import("../../src/lib/db").pool;
test.beforeAll(async () => {
  db = (await import("../../src/lib/db")).pool;
  await assertTestDatabase(
    db,
    new URL(process.env.DATABASE_URL!).pathname.slice(1),
  );
  const { createAuth } = await import("../../src/lib/auth");
  let u = (await db.query('SELECT id FROM "user" WHERE email=$1', [email]))
    .rows[0];
  if (!u && process.env.E2E_PHASE !== "reopen")
    u = (
      await createAuth(true).api.signUpEmail({
        body: { name: "首次学习合成试用", email, password },
      })
    ).user;
  user = u.id;
  await mkdir(report, { recursive: true });
});
test.afterAll(async () => {
  await db.end();
});
async function login(page: Page) {
  await page.goto("/login");
  await page.getByLabel("邮箱", { exact: true }).fill(email);
  await page.getByLabel("密码", { exact: true }).fill(password);
  for (let n = 0; n < 2; n++) {
    const [r] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.url().endsWith("/api/auth/sign-in/email") &&
          r.request().method() === "POST",
      ),
      page.getByRole("button", { name: "登录", exact: true }).click(),
    ]);
    if (r.status() === 429 && n === 0) {
      const seconds = Number(r.headers()["retry-after"] || 11);
      expect(seconds).toBeLessThanOrEqual(60);
      await page.waitForTimeout((seconds + 0.2) * 1000);
      continue;
    }
    expect(r.status()).toBe(200);
    break;
  }
  await expect(page).toHaveURL(/\/(?:profile)?$/);
}
async function shot(page: Page, name: string) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(
      document
        .getAnimations()
        .filter(
          (animation) =>
            animation.effect?.getComputedTiming().iterations !== Infinity,
        )
        .map((animation) => animation.finished.catch(() => {})),
    );
  });
  await page.screenshot({ path: `${report}/${name}.png`, fullPage: true });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
}
async function account(context: BrowserContext) {
  const r = await context.request.get("/api/learning", {
    headers: { "X-Learning-User": user },
  });
  expect(r.status()).toBe(200);
  return r.json();
}
const firstOnly = () =>
  test.skip(
    process.env.E2E_PHASE === "reopen",
    "初始流程已完成，另有应用重开读回",
  );
test("全新用户跳过画像也有内容，确认路线后完成首节并返回继续下一节", async ({
  page,
  context,
}) => {
  firstOnly();
  test.setTimeout(120000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await login(page);
  for (let i = 0; i < 3; i++)
    await page.getByRole("button", { name: "稍后再说" }).click();
  await page.getByRole("button", { name: "保存我的起点" }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.setViewportSize({ width: 1440, height: 960 });
  await expect(page.locator(".study-current")).toBeVisible();
  expect((await account(context)).entries.length).toBe(0);
  await shot(page, "首次首页-未知目标");
  await page.screenshot({ path: `${report}/首页-桌面首屏.png` });
  // M2-10：领域目录在“课程”页。
  await page.goto("/courses");
  await page.getByRole("button",{name:"金融与投资研究",exact:true}).click();
  await expect(page.locator(".curriculum-course")).toHaveCount(2);
  await page.getByRole("button",{name:"全部领域",exact:true}).click();
  await expect(page.locator(".course-domain-overview article")).toHaveCount(17);
  await page.goto("/");
  await page.setViewportSize({ width: 390, height: 844 });
  await shot(page, "首次首页-手机");
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto("/explore/ai-systems");
  await expect(
    page.getByRole("heading", { name: "这条路线的学习目标" }),
  ).toBeVisible();
  await page.getByText("开始前需要了解什么", { exact: true }).first().click();
  await shot(page, "路线依据-展开");
  await page.getByRole("button", { name: "采用路线，开始第一节" }).click();
  await expect(page).toHaveURL(/\/learn\/session\/[^/]+$/);
  const id = page.url().split("/").pop()!;
  // A slow first load must not accept input before React and the saved draft are ready.
  let releaseScripts!: () => void;
  const scriptsReady = new Promise<void>((resolve) => {
    releaseScripts = resolve;
  });
  const scripts = /\/_next\/static\/.*\.js(?:\?|$)/;
  await page.route(scripts, async (route) => {
    await scriptsReady;
    await route.continue();
  });
  try {
    await page.reload({ waitUntil: "commit" });
    await expect(page.getByLabel("现在的想法（不确定也可以）")).toBeDisabled();
    await expect(
      page.getByRole("button", { name: "记录这个起点", exact: true }),
    ).toBeDisabled();
    await expect(
      page.getByText("正在准备学习记录…", { exact: true }),
    ).toBeVisible();
  } finally {
    releaseScripts();
  }
  await expect(page.getByLabel("现在的想法（不确定也可以）")).toBeEnabled();
  await page.unroute(scripts);
  await page
    .getByLabel("现在的想法（不确定也可以）")
    .fill("同名未必同实体，需要确认对象层次与标识的来源。");
  await page.getByRole("button", { name: "记录这个起点", exact: true }).click();
  await expect(
    page.getByText("这次原答已保存；后续修改不会覆盖它。", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "进入讲解", exact: true }).click();
  await expect(
    page.locator(".learn-lesson h2").filter({ hasText: /^把问题讲清楚/ }),
  ).toBeVisible();
  await page
    .locator(".learn-lesson h2")
    .filter({ hasText: /^一个具体例子/ })
    .scrollIntoViewIfNeeded();
  await shot(page, "首节正文-例子");
  await page.getByRole("button", { name: "继续：练习", exact: true }).click();
  await page
    .getByLabel("你的练习答案与判断依据")
    .fill(
      "简称和电话只能做候选线索。法人标识还要核对有效期；门店与法人不能合并。",
    );
  await page.getByRole("button", { name: "记录这次练习", exact: true }).click();
  await expect(
    page.getByText("这次原答已保存；后续修改不会覆盖它。", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "查看提示 1", exact: true }),
  ).toBeEnabled();
  await page.getByRole("button", { name: "查看提示 1", exact: true }).click();
  await expect(
    page.getByText("查看提示 1 · 已记录展示", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "继续：换个情境", exact: true })
    .click();
  await page
    .getByLabel("你的方案、依据和仍不确定的地方")
    .fill(
      "历史订单先保留事件时的主体；核对合并生效与承接约定，不按品牌名覆盖。",
    );
  await page.getByRole("button", { name: "保存这次原答", exact: true }).click();
  await expect(
    page.getByText("最近一次原答已保存，开放判断未人工评议。"),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "继续：留下成果", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "带着这次成果继续" }),
  ).toBeVisible();
  await page
    .getByLabel("下次从哪里继续？也可以写仍有疑问的地方")
    .fill("下一节用同样的证据边界检查 Agent 的决策范围。");
  await expect(page.getByText("已保存到账号", { exact: true })).toBeVisible();
  const nextAction = page.getByRole("link", {
    name: "查看路线与下一节",
    exact: true,
  });
  const contrast = () =>
    nextAction.evaluate((a) => {
      const style = getComputedStyle(a);
      const luminance = (value: string) => {
        const c = value
          .match(/[\d.]+/g)!
          .slice(0, 3)
          .map(Number)
          .map((v) => {
            const n = v / 255;
            return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
          });
        return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
      };
      const foreground = luminance(style.color),
        background = luminance(style.backgroundColor);
      return (
        (Math.max(foreground, background) + 0.05) /
        (Math.min(foreground, background) + 0.05)
      );
    });
  expect(await contrast()).toBeGreaterThanOrEqual(4.5);
  await nextAction.hover();
  expect(await contrast()).toBeGreaterThanOrEqual(4.5);
  await shot(page, "成果与下一步");
  await page.getByRole("link", { name: "首页", exact: true }).click();
  await expect(page.locator(".study-current h2")).toHaveText("Agent的决策边界");
  await expect(
    page.getByRole("link", { name: "开始下一节", exact: true }),
  ).toBeVisible();
  await shot(page, "首页-首节之后的目标");
  await page.goto(`/learn/session/${id}#outcome`);
  await page
    .getByRole("link", { name: "查看路线与下一节", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "开始这一节", exact: true }),
  ).toBeVisible();
  await shot(page, "路线-首节作答已保存");
  await page.getByRole("button", { name: "开始这一节", exact: true }).click();
  await expect(page).toHaveURL(/\/learn\/session\/[^/]+$/);
  await expect(page.getByText("已保存到账号", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Agent的决策边界", exact: true }),
  ).toBeVisible();
  await page.getByRole("link", { name: "首页", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "这次要做到", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "继续学习", exact: true }),
  ).toBeVisible();
  await shot(page, "学习首页-目标与正在学");
  const entries = (await account(context)).entries;
  expect(entries.length).toBe(2);
  expect(entries.find((e: any) => e.id === id).submissions).toBe(3);
  expect(errors).toEqual([]);
  await writeFile(
    `${report}/journey.json`,
    JSON.stringify(
      {
        firstId: id,
        routeId: entries[0].path.routeId,
        entries: entries.map((e: any) => ({
          unit: e.unitId,
          submissions: e.submissions,
          path: e.path,
        })),
      },
      null,
      2,
    ),
  );
});
test("总目标可直接保存，有对应主题给出理由，未覆盖目标保留缺口", async ({
  page,
}) => {
  firstOnly();
  await login(page);
  await page.getByText(/^(写下目标|修改目标)$/).click();
  await page.getByLabel("主题", { exact: true }).fill("SQL 分析与数据口径");
  await page
    .getByLabel("想做出的成果")
    .fill("写出不会重复计数的查询，并读懂执行计划。");
  await page.getByRole("button", { name: "保存目标", exact: true }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "已保存" }),
  ).toBeVisible();
  // 有对应主题：首页不显示“尚未覆盖”的缺口提示（未覆盖目标的提示见下方）。
  await expect(page.locator(".study-gap")).toHaveCount(0);
  const preview = await page.context().newPage();
  await preview.goto("/explore/sql-analysis");
  await expect(preview.locator(".study-path-goal")).toContainText(
    "你的目标提到了",
  );
  await preview.close();
  await shot(page, "主页-总目标与当前目标");
  await page.getByLabel("主题", { exact: true }).fill("管弦乐编曲");
  await page.getByLabel("想做出的成果").fill("编写一段室内乐");
  await expect(page.locator(".study-gap")).toContainText("还没有专门讲");
  await page.reload();
  await expect(page.locator(".home-intro h1")).toHaveText("管弦乐编曲");
  await page.getByText(/^(写下目标|修改目标)$/).click();
  await page.getByLabel("主题", { exact: true }).fill("本体与 Agent");
  await page
    .getByLabel("想做出的成果")
    .fill("设计对象身份规则与研究任务边界");
  await expect(
    page.getByRole("status").filter({ hasText: "已保存" }),
  ).toBeVisible();
});
test("所有新主题正文和任务可打开，公式表格、窄屏与减少动画实际渲染", async ({
  page,
}) => {
  firstOnly();
  test.setTimeout(120000);
  await login(page);
  for (const id of unitIds) {
    await page.goto(`/learn/topics/${id}`);
    await expect(page.locator(".study-reading")).toBeVisible();
    await page
      .locator(".learn-lesson details")
      .evaluateAll((ds) =>
        ds.forEach((d) => ((d as HTMLDetailsElement).open = true)),
      );
    await expect(page.locator(".study-reading table").first()).toBeVisible();
    await expect(page.locator(".knowledge-math-error")).toHaveCount(0);
    await expect(page.locator(".lesson-chapter h2").last()).toBeVisible();
    await shot(page, `正文-${id}`);
    await page.locator(".study-reading table").first().scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${report}/讲解实看-${id}.png` });
  }
  await page.goto("/");
  await page.getByText(/^(写下目标|修改目标)$/).click();
  await page
    .getByLabel("主题", { exact: true })
    .fill(
      "本体与 Agent：把不同来源的对象、知识与证据组织起来，理解适用边界，能够解释自己方案中的判断依据",
    );
  await page
    .getByLabel("想做出的成果")
    .fill(
      "为实际研究任务写出一份可以检查的方案，区分事实、推断和未知；识别哪些步骤需要人工确认，保留来源、版本以及下一次可以继续验证的问题。",
    );
  await expect(
    page.getByRole("status").filter({ hasText: "已保存" }),
  ).toBeVisible();
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const width of [320, 390, 700, 900, 1440]) {
    await page.setViewportSize({ width, height: width === 900 ? 620 : 900 });
    await page.goto("/");
    await expect(page.locator(".study-current")).toBeVisible();
    await shot(page, `首页-${width}`);
    await page.goto("/explore/sql-analysis");
    await page.getByText("开始前需要了解什么", { exact: true }).first().click();
    await shot(page, `路线-${width}`);
  }
  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe(
    "BODY",
  );
  expect(
    await page.evaluate(
      () =>
        document.getAnimations().filter((a) => a.playState === "running")
          .length,
    ),
  ).toBe(0);
});
test("量化路线直接阅读站内推导，调整示范并保存练习，全程不依赖外部网页", async ({
  page,
  context,
}) => {
  firstOnly();
  test.setTimeout(120000);
  await login(page);
  const external: string[] = [];
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname === "127.0.0.1" && url.port === "3211")
      await route.continue();
    else {
      external.push(url.origin);
      await route.abort();
    }
  });
  await page.goto("/explore/quant-research");
  await expect(page.locator(".study-lesson-preview")).toHaveCount(2);
  await page
    .getByRole("link", {
      name: /^阅读这节讲解\s*：收益领先，扣完成本以后呢？$/,
    })
    .click();
  await expect(page).toHaveURL(/\/learn\/topics\/quant-cost$/);
  await expect(
    page.getByRole("heading", { name: "公式是怎样推出来的", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".lesson-references")).not.toHaveAttribute(
    "open",
    "",
  );
  await expect(page.locator(".knowledge-math-error")).toHaveCount(0);
  await page.getByRole("button", { name: "合计 5 bps", exact: true }).click();
  await expect(page.locator(".lesson-cost-result")).toContainText(
    "A 的净结果较高",
  );
  await expect(page.locator(".lesson-cost-row").first()).toContainText(
    "12 万净盈亏",
  );
  await page.getByRole("button", { name: "合计 8 bps", exact: true }).click();
  await expect(page.locator(".lesson-cost-result")).toContainText(
    "B 的净结果较高",
  );
  await expect(page.locator(".lesson-cost-row").first()).toContainText(
    "8.4 万净盈亏",
  );
  await page.locator(".lesson-cost-example").scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${report}/量化-交互算例.png` });
  await page.getByLabel("平均不利滑点：6 bps", { exact: true }).focus();
  await page.keyboard.press("ArrowLeft");
  await expect(
    page.getByLabel("平均不利滑点：5.5 bps", { exact: true }),
  ).toHaveValue("5.5");
  for (const width of [320, 390, 800, 801, 1000, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({
      reducedMotion: width === 390 ? "reduce" : "no-preference",
    });
    const contents = page.locator(
      width <= 800 ? ".lesson-mobile-contents" : ".lesson-desktop-contents",
    );
    if (width <= 800 && (await contents.getAttribute("open")) === null)
      await contents.locator("summary").click();
    await contents
      .getByRole("link", { name: "公式是怎样推出来的", exact: true })
      .click();
    await expect(page).toHaveURL(/#chapter-4$/);
    await expect(
      page.getByRole("heading", { name: "公式是怎样推出来的", exact: true }),
    ).toBeInViewport();
    await page.screenshot({ path: `${report}/推导定位-${width}.png` });
    await page.locator(".lesson-cost-example").scrollIntoViewIfNeeded();
    await shot(page, `量化阅读-${width}`);
    await page.screenshot({ path: `${report}/算例实看-${width}.png` });
  }
  expect(external).toEqual([]);
  expect(
    (await account(context)).entries.some(
      (e: any) => e.unitId === "quant-cost",
    ),
  ).toBe(false);
  await page
    .getByRole("button", { name: "开始练习", exact: true })
    .first()
    .click();
  await expect(page).toHaveURL(/\/learn\/session\/[^/]+$/);
  const id = page.url().split("/").pop()!;
  await page
    .getByLabel("现在的想法（不确定也可以）")
    .fill("成本率按成交额收取，要先乘成交额倍数换回资金分母。");
  await page.getByRole("button", { name: "记录这个起点", exact: true }).click();
  await expect(
    page.getByText("这次原答已保存；后续修改不会覆盖它。", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "进入讲解", exact: true }).click();
  await page.getByRole("button", { name: "继续：练习", exact: true }).click();
  await page
    .getByLabel("解释变化：什么条件会改变你的结论？")
    .fill(
      "A 在 8 bps 下净结果为 8.4%，B 为 9.6%。这是固定资金与线性成本的比较，不能证明真实可交易收益。",
    );
  await page.getByRole("button", { name: "记录这次练习", exact: true }).click();
  await expect(
    page.getByText("这次原答已保存；后续修改不会覆盖它。", { exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByLabel("解释变化：什么条件会改变你的结论？"),
  ).toHaveValue(/不能证明真实可交易收益/);
  const entry = (await account(context)).entries.find((e: any) => e.id === id);
  expect(entry.unitVersion).toBe("1.1.0");
  expect(entry.submissions).toBe(2);
  await writeFile(
    `${report}/onsite-quant.json`,
    JSON.stringify({ id, entry, externalRequests: external }, null, 2),
  );
});
test("路线确认响应丢失后重试不重复，公共单元导出可用且不打开未授权辅导", async ({
  page,
  context,
}) => {
  firstOnly();
  await login(page);
  await page.goto("/explore/marketing-growth");
  await page.route("**/api/routes", async (route) => {
    if (route.request().method() === "POST") {
      await route.fetch();
      await route.abort();
    } else await route.continue();
  });
  await page.getByRole("button", { name: "采用路线，开始第一节" }).click();
  await expect(page.locator(".learn-error[role=alert]")).toContainText(
    "连接中断",
  );
  await shot(page, "路线确认-中断保留");
  await page.unroute("**/api/routes");
  await page.getByRole("button", { name: "重试原请求", exact: true }).click();
  await expect(page).toHaveURL(/\/learn\/session\/[^/]+$/);
  const id = page.url().split("/").pop()!;
  const exported = await context.request.get(`/api/learning/${id}?export=1`, {
    headers: { "X-Learning-User": user },
  });
  expect(exported.status()).toBe(200);
  expect((await exported.json()).tutoring).toEqual([]);
  const tutor = await context.request.get(
    `/api/learning/${id}/tutor?mode=catalog&stage=start`,
    { headers: { "X-Learning-User": user } },
  );
  expect(tutor.status()).toBe(409);
  await expect(page.getByText("AI 辅导", { exact: true })).toHaveCount(1);
  const r = await context.request.get("/api/routes", {
    headers: { "X-Learning-User": user },
  });
  expect(
    (await r.json()).routes.filter(
      (x: any) => x.guidance?.templateId === "marketing-growth",
    ).length,
  ).toBe(1);
  // A directly opened lesson must not inherit another saved pathway on home.
  await page.goto("/learn/topics/research-question");
  await page
    .getByRole("button", { name: "开始练习", exact: true })
    .first()
    .click();
  await expect(page).toHaveURL(/\/learn\/session\/[^/]+$/);
  await expect(page.getByText("已保存到账号", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "首页", exact: true }).click();
  await expect(page.locator(".study-current h2")).toHaveText(
    "从功能愿望追到实际行为",
  );
  await expect(page.locator(".study-current .study-mini-path li")).toHaveCount(
    1,
  );
  await expect(
    page.getByRole("link", { name: "整条路线", exact: true }),
  ).toHaveCount(0);
  await shot(page, "首页-单独学习不混入其他路线");
});
test("首页单层导航、课程筛选与星图搜索入口可用", async ({ page }) => {
  firstOnly();
  await login(page);
  await page.setViewportSize({ width: 1440, height: 960 });
  await expect(page.locator("body > .header")).toBeHidden();
  await expect(page.getByRole("navigation", { name: "主导航" })).toHaveCount(
    1,
  );
  await page.getByRole("link", { name: "跳到主要内容", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("main#main")).toBeFocused();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(
    page.getByRole("link", { name: "搜索", exact: true }),
  ).toBeVisible();
  await page.getByRole("link", { name: "搜索", exact: true }).click();
  await expect(page).toHaveURL(/\/search$/);
  await page.goto("/");
  // M2-10：首页不再重复导航入口，统一走页头主导航（手机端先展开菜单）。
  const menu = page.getByRole("button", { name: "打开菜单" });
  if (await menu.isVisible()) await menu.click();
  await page
    .getByRole("navigation", { name: "主导航" })
    .getByRole("link", { name: "星图", exact: true })
    .click();
  await expect(page).toHaveURL(/\/star-map$/);
  await page.goto("/courses");
  await expect(page.locator(".course-domain-list")).toBeHidden();
  await page.locator(".course-mobile-domain").click();
  await page.getByRole("button", {name:"语言与职场沟通",exact:true}).click();
  await expect(page.locator(".course-domain-list")).toBeHidden();
  await expect(page.locator(".curriculum-course")).toHaveCount(2);
  await page.locator(".curriculum-course").first().click();
  await expect(page).toHaveURL(/\/explore\/structured-communication$/);
  await page.goto("/");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.reload();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => document.activeElement?.tagName)).toBe("A");
  expect(
    await page.evaluate(
      () =>
        document.getAnimations().filter((a) => a.playState === "running")
          .length,
    ),
  ).toBe(0);
  await shot(page, "首页-键盘与减少动画");
});
test("旧学习记录保留原版，可在新窗口读新版讲解", async ({ page, context }) => {
  firstOnly();
  const old = snapshotSchema.parse(
    JSON.parse(await readFile("content/library/v1/data-grain.json", "utf8")),
  );
  const hash = contentHash(old),
    id = randomUUID();
  await db.query(
    "INSERT INTO teaching_snapshots(id,unit_id,unit_version,dataset_id,dataset_version,rubric_id,rubric_version,rules_version,content) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT(id) DO NOTHING",
    [
      hash,
      old.unit.id,
      old.unit.version,
      old.dataset.id,
      old.dataset.version,
      old.assessment.id,
      old.assessment.version,
      old.rulesVersion,
      JSON.stringify(old),
    ],
  );
  await db.query(
    "INSERT INTO learning_sessions(user_id,id,snapshot_id,revision,stage,draft) VALUES($1,$2,$3,1,'start',$4)",
    [
      user,
      id,
      hash,
      JSON.stringify({
        ...blankDraft(),
        answers: { baseline: "保留这条旧版起点" },
      }),
    ],
  );
  await login(page);
  await page.goto(`/learn/session/${id}`);
  await expect(page.locator(".lesson-version-notice")).toContainText("1.0.0");
  await expect(page.getByLabel("现在的想法（不确定也可以）")).toHaveValue(
    "保留这条旧版起点",
  );
  const popup = context.waitForEvent("page");
  await page
    .getByRole("link", { name: "阅读新版讲解（新窗口）", exact: true })
    .click();
  const updated = await popup;
  await expect(updated).toHaveURL(/\/learn\/topics\/data-grain$/);
  await expect(updated.locator(".lesson-article")).toContainText(
    "SUM(DISTINCT",
  );
  await updated.close();
  await page.reload();
  await expect(page.getByLabel("现在的想法（不确定也可以）")).toHaveValue(
    "保留这条旧版起点",
  );
  await shot(page, "旧版记录-新讲解入口");
});
test("退出重登及应用重开后首页、路线、原答与提示可接续", async ({
  page,
  context,
}) => {
  await login(page);
  await page.goto("/profile");
  const [signedOut] = await Promise.all([
    page.waitForResponse(
      (r) =>
        r.url().endsWith("/api/auth/sign-out") &&
        r.request().method() === "POST",
    ),
    page.getByRole("button", { name: "退出账号", exact: true }).click(),
  ]);
  expect(signedOut.status()).toBe(200);
  await expect(page).toHaveURL(/\/login$/);
  await login(page);
  await expect(
    page.getByRole("heading", { name: "这次要做到", exact: true }),
  ).toBeVisible();
  const entries = (await account(context)).entries;
  const first = entries.find((e: any) => e.unitId === "entity-identity");
  expect(first.submissions).toBe(3);
  expect(first.submittedStages.sort()).toEqual([
    "practice",
    "start",
    "transfer",
  ]);
  await page.goto(`/learn/session/${first.id}#outcome`);
  await expect(
    page.getByLabel("下次从哪里继续？也可以写仍有疑问的地方"),
  ).toHaveValue("下一节用同样的证据边界检查 Agent 的决策范围。");
  await shot(
    page,
    process.env.E2E_PHASE === "reopen"
      ? "应用重开-成果仍在"
      : "退出重登-成果仍在",
  );
  const quant = entries.find((e: any) => e.unitId === "quant-cost");
  expect(quant.unitVersion).toBe("1.1.0");
  expect(quant.submissions).toBe(2);
  await page.goto(`/learn/session/${quant.id}`);
  await expect(
    page.getByLabel("解释变化：什么条件会改变你的结论？"),
  ).toHaveValue(/不能证明真实可交易收益/);
  await shot(
    page,
    process.env.E2E_PHASE === "reopen"
      ? "应用重开-量化原答仍在"
      : "退出重登-量化原答仍在",
  );
});
