import { test, expect, type Page } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { assertTestDatabase } from "../database-cleanup";
const email = "shell-review@example.test",
  report = `${process.env.LEARNING_ACCEPTANCE_DIR}/shell`;
let db: typeof import("../../src/lib/db").pool;
const firstOnly = () =>
  test.skip(process.env.E2E_PHASE === "reopen", "外壳只在首轮检查");
test.beforeAll(async () => {
  db = (await import("../../src/lib/db")).pool;
  await assertTestDatabase(
    db,
    new URL(process.env.DATABASE_URL!).pathname.slice(1),
  );
  await mkdir(report, { recursive: true });
  const row = (await db.query('SELECT id FROM "user" WHERE email=$1', [email]))
    .rows[0];
  if (!row && process.env.E2E_PHASE !== "reopen")
    await (
      await import("../../src/lib/auth")
    ).createAuth(true).api.signUpEmail({
      body: {
        name: "外壳验收合成",
        email,
        password: process.env.E2E_PASSWORD!,
      },
    });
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
  // 连续多轮登录会触发既有限流：按 Retry-After 等待后重试，不改限流规则。
  for (let attempt = 0; attempt < 3; attempt++) {
    const [response] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.url().endsWith("/api/auth/sign-in/email") &&
          r.request().method() === "POST",
      ),
      page.getByRole("button", { name: "登录", exact: true }).click(),
    ]);
    if (response.status() !== 429) break;
    const wait = Number(response.headers()["retry-after"] || 10);
    await page.waitForTimeout(Math.min(30, wait) * 1000 + 500);
  }
  await expect(page).toHaveURL(/\/(profile)?$/);
}
async function completeProfile(page: Page) {
  const current = await (await page.request.get("/api/profile")).json();
  const result = await page.request.put("/api/profile", {
    headers: { Origin: "http://127.0.0.1:3211" },
    data: {
      revision: current.revision,
      requestId: randomUUID(),
      profile: {
        ...current.profile,
        onboardingStep: 3,
        onboardingCompleted: true,
        background: "合成跨领域学习者",
        workExperience: "10+",
        goal: {
          ...current.profile.goal,
          topic: "知识建模",
          outcome: "为业务对象建立可查询的语义模型",
          familiarity: "read",
        },
      },
    },
  });
  expect(result.status()).toBe(200);
}
async function settle(page: Page) {
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(
    () =>
      new Promise<void>((r) =>
        requestAnimationFrame(() => requestAnimationFrame(() => r())),
      ),
  );
}
async function shot(page: Page, name: string, fullPage = false) {
  await settle(page);
  await page.screenshot({
    path: `${report}/${name}.png`,
    fullPage,
    animations: "disabled",
  });
}
test("统一页头在全部主要页面只出现一次并标出当前位置", async ({ page }) => {
  firstOnly();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await login(page);
  const avatarTrigger = page.getByTestId("user-avatar-trigger");
  await expect(avatarTrigger).toBeVisible();
  await avatarTrigger.click();
  await page.getByRole("link", { name: "画像与账号设置" }).click();
  await page.getByRole("button", { name: "跳过", exact: true }).click().catch(
    () => {},
  );
  const pages: [string, RegExp][] = [
    ["/courses", /^课程$/],
    ["/knowledge", /^我的知识$/],
    ["/star-map", /^星图$/],
    ["/learn", /^学习记录$/],
    ["/routes", /^路线$/],
    ["/updates", /^更新$/],
    ["/search", /^搜索$/],
  ];
  for (const [path, label] of pages) {
    await page.goto(path);
    await expect(page.locator("header.site-header")).toHaveCount(1);
    await expect(page.locator("body > .header")).toHaveCount(0);
    await expect(
      page.locator(
        `header.site-header a[aria-current="page"]:has-text("${label.source.replace(/^\^|\$$/g, "")}")`,
      ),
    ).toHaveCount(1);
    await shot(page, `page${path.replace(/\//g, "-")}`);
  }
  expect(errors).toEqual([]);
  await writeFile(
    `${report}/shell.json`,
    JSON.stringify({ pages: pages.length, errors }, null, 2),
  );
});
test("手机菜单可展开、可关闭、可用键盘退出", async ({ page }) => {
  firstOnly();
  await login(page);
  await completeProfile(page);
  await page.goto("/");
  await page.setViewportSize({ width: 1440, height: 960 });
  await shot(page, "home-desktop", true);
  await page.setViewportSize({ width: 390, height: 844 });
  await shot(page, "home-mobile", true);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/courses");
  const nav = page.getByRole("navigation", { name: "主导航" });
  await expect(nav).toBeHidden();
  await page.getByRole("button", { name: "打开菜单" }).click();
  await expect(nav).toBeVisible();
  await shot(page, "mobile-menu-open");
  await page.keyboard.press("Escape");
  await expect(nav).toBeHidden();
  await page.getByRole("button", { name: "打开菜单" }).click();
  await nav.getByRole("link", { name: "我的知识" }).click();
  await expect(page).toHaveURL(/\/knowledge$/);
  await expect(nav).toBeHidden();
  await shot(page, "mobile-knowledge");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});
test("讲解可以收进我的知识，读回后能回到原课程", async ({ page }) => {
  firstOnly();
  await login(page);
  const lesson = "public-course-sql-foundations-1";
  await page.goto(`/learn/topics/${lesson}`);
  await page
    .getByRole("button", { name: "收进我的知识" })
    .first()
    .click();
  await expect(
    page.getByRole("link", { name: /已在我的知识/ }).first(),
  ).toBeVisible();
  await shot(page, "lesson-collected");
  await page.goto("/knowledge");
  const entry = page
    .locator(".knowledge-list li")
    .filter({ hasText: "表、键与结果粒度" });
  await expect(entry).toBeVisible();
  await expect(entry.getByText("来自课程")).toBeVisible();
  await shot(page, "knowledge-from-course");
  await entry.getByRole("link").click();
  await expect(
    page.getByRole("link", { name: "原课程讲解", exact: true }),
  ).toHaveAttribute("href", `/learn/topics/${lesson}`);
  await shot(page, "knowledge-reader-origin");
  await page.goto(`/learn/topics/${lesson}`);
  await expect(
    page.getByRole("link", { name: /已在我的知识/ }).first(),
  ).toBeVisible();
});

// ———— M2-10 收尾：客户端切换、离开保护、星图返回、控件重叠 ————
const overlap = (a: DOMRect | null, b: DOMRect | null) =>
  !!a &&
  !!b &&
  a.left < b.right &&
  b.left < a.right &&
  a.top < b.bottom &&
  b.top < a.bottom;
test("站内切换不整页刷新，页头常驻并触发视图过渡", async ({ page }) => {
  firstOnly();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await login(page);
  await completeProfile(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  await page.evaluate(() => {
    const w = window as unknown as { __doc: string; __vt: number };
    w.__doc = "same";
    w.__vt = 0;
    const original = document.startViewTransition.bind(document);
    document.startViewTransition = ((...a: unknown[]) => {
      w.__vt++;
      return (original as (...x: unknown[]) => ViewTransition)(...a);
    }) as typeof document.startViewTransition;
    (document.querySelector("header.site-header") as HTMLElement).dataset.keep = "1";
  });
  const nav = page.getByRole("navigation", { name: "主导航" });
  for (const [label, url] of [
    ["课程", /\/courses$/],
    ["我的知识", /\/knowledge$/],
    ["学习记录", /\/learn$/],
    ["更新", /\/updates$/],
    ["首页", /\/$/],
  ] as const) {
    await nav.getByRole("link", { name: label, exact: true }).click();
    await expect(page).toHaveURL(url);
    await expect(
      nav.getByRole("link", { name: label, exact: true }),
    ).toHaveAttribute("aria-current", "page");
  }
  const state = await page.evaluate(() => {
    const w = window as unknown as { __doc?: string; __vt?: number };
    return {
      doc: w.__doc,
      vt: w.__vt,
      header: (document.querySelector("header.site-header") as HTMLElement)
        .dataset.keep,
    };
  });
  expect(state.doc).toBe("same");
  expect(state.header).toBe("1");
  expect(state.vt).toBeGreaterThanOrEqual(4);
  // 首页简介不露出 Markdown 列表符号，也不再重复导航入口。
  await expect(page.locator(".home-doors")).toHaveCount(0);
  const excerpt = await page.locator(".hero-sub").textContent();
  expect(excerpt?.trim()).not.toMatch(/^[-*]\s|\]\(/);
  expect(errors).toEqual([]);
});
test("有未保存内容时离开仍走浏览器离开确认，草稿保留", async ({ page }) => {
  firstOnly();
  await login(page);
  await page.goto("/learn/topics/public-course-sql-foundations-3");
  await page.getByRole("button", { name: "收进我的知识" }).first().click();
  await page.getByRole("link", { name: /已在我的知识/ }).first().click();
  await expect(page).toHaveURL(/\/knowledge\/[0-9a-f-]+/);
  const title = page.getByLabel("知识标题");
  await title.click();
  await title.fill("未保存的合成标题");
  let dialog = "";
  page.once("dialog", async (d) => {
    dialog = d.type();
    await d.dismiss();
  });
  await page
    .getByRole("navigation", { name: "主导航" })
    .getByRole("link", { name: "课程", exact: true })
    .click();
  await expect.poll(() => dialog).toBe("beforeunload");
  await expect(page).toHaveURL(/\/knowledge\//);
  await expect(title).toHaveValue("未保存的合成标题");
});
test("星图进入课程再返回时直接复原，不重新展开", async ({ page }) => {
  firstOnly();
  await login(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/star-map");
  const loading = page.getByText("正在展开知识关系…");
  await expect(loading).toBeHidden({ timeout: 20000 });
  await page.evaluate(() => {
    (window as unknown as { __doc: string }).__doc = "same";
  });
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: width > 600 ? 800 : 844 });
    const rects = await page.evaluate(() => [
      document.querySelector(".sgm-search")?.getBoundingClientRect() ?? null,
      document.querySelector(".sgm-list-toggle")?.getBoundingClientRect() ?? null,
    ]);
    expect(overlap(rects[0], rects[1]), `宽 ${width} 搜索与列表按钮重叠`).toBe(
      false,
    );
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  await shot(page, "star-map-desktop");
  await page
    .getByRole("navigation", { name: "主导航" })
    .getByRole("link", { name: "课程", exact: true })
    .click();
  await expect(page).toHaveURL(/\/courses$/);
  const started = Date.now();
  await page.goBack();
  await expect(page).toHaveURL(/\/star-map/);
  await expect(page.locator(".star-map-page canvas")).toHaveCount(1);
  await expect(loading).toBeHidden({ timeout: 20000 });
  const elapsed = Date.now() - started;
  expect(
    await page.evaluate(() => (window as unknown as { __doc?: string }).__doc),
  ).toBe("same");
  expect(elapsed).toBeLessThan(2500);
  await writeFile(
    `${report}/star-map-return.json`,
    JSON.stringify({ returnMs: elapsed }, null, 2),
  );
});
test("同页多个收进入口状态一致", async ({ page }) => {
  firstOnly();
  await login(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/learn/topics/public-course-sql-foundations-2");
  await page.getByRole("button", { name: "收进我的知识" }).first().click();
  await expect(page.getByRole("button", { name: "收进我的知识" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /已在我的知识/ })).toHaveCount(2);
  await expect(page.locator(".study-reader-aside .study-goal-list")).toHaveCount(0);
  await shot(page, "lesson-desktop");
  await page.setViewportSize({ width: 390, height: 844 });
  await shot(page, "lesson-mobile");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  ).toBe(true);
});
test("减少动画时站内切换照常且无过渡动画", async ({ browser }) => {
  firstOnly();
  const context = await browser.newContext({ reducedMotion: "reduce" });
  const page = await context.newPage();
  await login(page);
  await page.goto("/courses");
  await page
    .getByRole("navigation", { name: "主导航" })
    .getByRole("link", { name: "我的知识", exact: true })
    .click();
  await expect(page).toHaveURL(/\/knowledge$/);
  const running = await page.evaluate(
    () =>
      document
        .getAnimations()
        .filter(
          (a) =>
            a.playState === "running" &&
            ((a.effect as KeyframeEffect | null)?.pseudoElement ?? "").startsWith(
              "::view-transition",
            ),
        ).length,
  );
  expect(running).toBe(0);
  await context.close();
});
