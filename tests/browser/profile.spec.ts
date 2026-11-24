import { test, expect, type Page } from "@playwright/test";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { Pool } from "pg";
import { assertTestDatabase } from "../database-cleanup";
import { randomUUID } from "node:crypto";
const email = "pilot@example.test";
const password = process.env.E2E_PASSWORD!;
const evidence =
  process.env.LEARNING_ACCEPTANCE_DIR || "work/profile-acceptance";
async function login(page: Page, address = email) {
  await page.goto("/login");
  await page.getByLabel("邮箱", { exact: true }).fill(address);
  await page.getByLabel("密码", { exact: true }).fill(password);
  async function submitLogin() {
    const [response] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.url().endsWith("/api/auth/sign-in/email") &&
          r.request().method() === "POST",
      ),
      page.getByRole("button", { name: "登录", exact: true }).click(),
    ]);
    return response;
  }
  let response = await submitLogin();
  if (response.status() === 429) {
    const seconds = Number(response.headers()["retry-after"] || 11);
    expect(Number.isFinite(seconds) && seconds >= 0 && seconds <= 60).toBe(
      true,
    );
    console.log(`合成画像登录收到 HTTP 429，遵守 Retry-After ${seconds} 秒。`);
    await page.waitForTimeout((seconds + 0.2) * 1000);
    response = await submitLogin();
  }
  expect(response.status()).toBe(200);
  await expect(page).toHaveURL(/\/(?:profile)?$/);
  await page.goto("/profile");
}
async function saved(page: Page) {
  await expect(page.getByRole("status")).toHaveText("已保存");
}
async function shot(page: Page, name: string) {
  await mkdir(evidence, { recursive: true });
  await page.screenshot({ path: `${evidence}/${name}.png`, fullPage: true });
}
function layout() {
  const content = document.querySelector(".panel-content")!;
  const footer = document
    .querySelector(".panel-bottom")!
    .getBoundingClientRect();
  const bottom = Math.max(
    ...[...content.querySelectorAll("*")]
      .filter(
        (el) =>
          el.checkVisibility({ checkVisibilityCSS: true }) &&
          el.getClientRects().length,
      )
      .map((el) => el.getBoundingClientRect().bottom),
  );
  const answer = document.querySelector(".answer")!.getBoundingClientRect();
  const nav = document.querySelector(".navigation")!.getBoundingClientRect();
  return {
    gap: footer.top - bottom,
    overflow: document.documentElement.scrollWidth > innerWidth,
    overlap:
      answer.left < nav.right &&
      answer.right > nav.left &&
      answer.top < nav.bottom &&
      answer.bottom > nav.top,
  };
}

test("真实开户、断点续填、确认保存、重登及异常恢复", async ({
  page,
  context,
}) => {
  test.setTimeout(90000);
  if (process.env.E2E_PHASE === "reopen") {
    await login(page);
    await expect(
      page.getByRole("heading", { name: "这是你的学习起点" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "调整学习目标" }).click();
    await expect(page.getByLabel("想了解的主题", { exact: true })).toHaveValue(
      "登录失效时的草稿",
    );
    const result = await (await context.request.get("/api/profile")).json();
    expect(result.profile.workExperience).toBe("3-5");
    expect(result.profile.learningIntent).toBe(
      "先研究行业，再决定系统学习的方向",
    );
    expect(result.profile.onboardingCompleted).toBe(true);
    return;
  }
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/login");
  await page.getByRole("link", { name: "注册账号", exact: true }).click();
  await shot(page, "注册-邮箱");
  await page.getByLabel("邮箱", { exact: true }).fill(email);
  await page.getByRole("button", { name: "发送验证码", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "查收一封验证码邮件" }),
  ).toBeVisible();
  const dbName = new URL(process.env.DATABASE_URL!).pathname.slice(1);
  if (!/^learning_e2e_[a-f0-9]{32}$/.test(dbName))
    throw Error("只能读取本轮隔离邮件");
  const messages = (await readFile(`.runtime/${dbName}-mail.jsonl`, "utf8"))
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  const code = messages.filter((m) => m.email === email).at(-1).code;
  await page.getByLabel("邮箱验证码", { exact: true }).fill(code);
  await page.getByRole("button", { name: "验证并继续", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "设置你的登录密码" }),
  ).toBeVisible();
  await page.getByLabel("怎么称呼你（可选）", { exact: true }).fill("试用者");
  await page.getByLabel("设置密码", { exact: true }).fill(password);
  await page.getByRole("button", { name: "创建账号并开始" }).click();
  await expect(
    page.getByRole("heading", { name: "你目前主要从事什么？" }),
  ).toBeVisible();
  await page.getByLabel("输入行业或工作内容").fill("建筑与空间设计");
  await saved(page);
  await shot(page, "正式引导-行业");
  await page.getByRole("button", { name: "继续", exact: true }).click();
  await page.getByRole("button", { name: "3–5 年", exact: true }).click();
  await saved(page);
  await expect
    .poll(
      async () =>
        (await (await context.request.get("/api/profile")).json()).profile
          .onboardingStep,
    )
    .toBe(1);
  const [signOut] = await Promise.all([
    page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/auth/sign-out") &&
        response.request().method() === "POST",
    ),
    page.getByRole("button", { name: "退出账号", exact: true }).click(),
  ]);
  expect(signOut.status()).toBe(200);
  await expect(page).toHaveURL(/\/login$/);
  await login(page);
  await expect(
    page.getByRole("heading", { name: "目前工作多久了？" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "3–5 年", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "继续", exact: true }).click();
  await page.getByText("都不太符合？说说自己的想法", { exact: true }).click();
  await page
    .getByLabel("自己的使用目的")
    .fill("先研究行业，再决定系统学习的方向");
  await saved(page);
  await shot(page, "正式引导-自定义方式");
  await page.getByRole("button", { name: "核对我的起点" }).click();
  await saved(page);
  await page.route("**/api/profile", (route) =>
    route.request().method() === "PUT" ? route.abort() : route.continue(),
  );
  await page.getByRole("button", { name: "保存我的起点" }).click();
  await expect(page.getByRole("status")).toHaveText("保存未完成");
  await expect(
    page.getByRole("heading", { name: "不用全部想好，也可以开始。" }),
  ).toBeVisible();
  expect(
    (await (await context.request.get("/api/profile")).json()).profile
      .onboardingCompleted,
  ).toBe(false);
  await shot(page, "最终保存失败-保留确认页");
  await page.unroute("**/api/profile");
  await page.getByRole("button", { name: "重试保存", exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.goto("/profile");
  await expect(
    page.getByRole("heading", { name: "这是你的学习起点" }),
  ).toBeVisible();
  await saved(page);
  await shot(page, "个人起点-桌面");
  for (const width of [320, 390, 760, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.reload();
    await expect(
      page.getByRole("heading", { name: "这是你的学习起点" }),
    ).toBeVisible();
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
    });
    // M2-10：入口统一在全站页头（窄屏收进菜单按钮）。
    await expect(page.locator("header.site-header")).toBeVisible();
    await expect(page.locator("header.site-header")).toHaveCount(1);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
    ).toBe(false);
    await shot(page, `个人起点-紧凑入口-${width}`);
    if (width === 320) {
      await page.screenshot({ path: `${evidence}/个人起点-320-首屏.png` });
      await page
        .getByRole("button", { name: "画像文件", exact: false })
        .scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${evidence}/个人起点-320-滚动后.png` });
      expect(await page.locator("header.site-header").count()).toBe(1);
      await page.evaluate(() => scrollTo(0, 0));
    }
  }
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.getByRole("button", { name: "补充学习目标" }).click();
  await page.locator(".compact-entry summary").click();
  await page.getByRole("button", { name: "整理资料", exact: false }).click();
  await page.getByLabel("想了解的主题", { exact: true }).fill("财报与行业研究");
  await page
    .getByLabel("学了以后，你希望能做什么")
    .fill("对照原始财报，解释公司的收入构成。");
  await saved(page);
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "财报与行业研究", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "调整学习目标" }).click();
  await expect(page.getByLabel("主题熟悉度（自评）")).toHaveValue("");
  await shot(page, "按需补充-目标");
  await page.route("**/api/profile", (route) =>
    route.request().method() === "PUT" ? route.abort() : route.continue(),
  );
  await page
    .getByLabel("想了解的主题", { exact: true })
    .fill("网络失败时保留的主题");
  await expect(page.getByRole("status")).toHaveText("保存未完成");
  await expect(page.getByLabel("想了解的主题", { exact: true })).toHaveValue(
    "网络失败时保留的主题",
  );
  await page.unroute("**/api/profile");
  await page.getByRole("button", { name: "重试保存", exact: true }).click();
  await saved(page);
  const before = await (await context.request.get("/api/profile")).json();
  await page.route("**/api/profile", async (route) => {
    if (route.request().method() === "PUT") {
      await route.fetch();
      await route.abort();
    } else await route.continue();
  });
  await page
    .getByLabel("想了解的主题", { exact: true })
    .fill("响应丢失后的内容");
  await expect(page.getByRole("status")).toHaveText("保存未完成");
  await page.unroute("**/api/profile");
  await page.getByRole("button", { name: "重试保存", exact: true }).click();
  await saved(page);
  expect(
    (await (await context.request.get("/api/profile")).json()).revision,
  ).toBe(before.revision + 1);
  const other = await context.newPage();
  await other.goto("/profile");
  await other.getByRole("button", { name: "调整学习目标" }).click();
  await page.getByLabel("想了解的主题", { exact: true }).fill("窗口甲的新修订");
  await saved(page);
  await other
    .getByLabel("想了解的主题", { exact: true })
    .fill("窗口乙未保存草稿");
  await expect(
    other.getByRole("alert").filter({ hasText: "另一处已更新" }),
  ).toContainText("另一处已更新");
  await expect(other.getByLabel("想了解的主题", { exact: true })).toHaveValue(
    "窗口乙未保存草稿",
  );
  await shot(other, "冲突-保留草稿");
  other.on("dialog", (dialog) => dialog.accept());
  await other.close({ runBeforeUnload: true });
  const db = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    await assertTestDatabase(
      db,
      new URL(process.env.DATABASE_URL!).pathname.slice(1),
    );
    await db.query("DELETE FROM session");
  } finally {
    await db.end();
  }
  await page
    .getByLabel("想了解的主题", { exact: true })
    .fill("登录失效时的草稿");
  await expect(
    page.getByText("请重新登录。当前画像表单会保留。"),
  ).toBeVisible();
  await page.getByLabel("邮箱", { exact: true }).fill(email);
  await page.getByLabel("密码", { exact: true }).fill(password);
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await saved(page);
  await page
    .getByRole("button", { name: "返回我的起点", exact: false })
    .click();
  await page.setViewportSize({ width: 390, height: 844 });
  await shot(page, "个人起点-手机");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBeTruthy();
  const exported = await (
    await context.request.get("/api/profile/export")
  ).json();
  expect(exported.version).toBe(2);
  expect(exported.profile.goal.topic).toBe("登录失效时的草稿");
  expect(exported.profile.workExperience).toBe("3-5");
  expect(exported.profile.learningIntent).toBe(
    "先研究行业，再决定系统学习的方向",
  );
  const publicSignup = await context.request.post("/api/auth/sign-up/email", {
    headers: { origin: "http://127.0.0.1:3211" },
    data: { email: "other@example.test", password, name: "关闭注册" },
  });
  expect(publicSignup.ok()).toBeFalsy();
  const repeat = await context.request.post("/api/setup", {
    headers: { origin: "http://127.0.0.1:3211" },
    data: { email: "other@example.test", password, name: "关闭开户" },
  });
  expect(repeat.status()).toBe(410);
  expect(errors).toEqual([]);
});

test("全跳过、正式页面响应式、键盘与减少动画", async ({ page, context }) => {
  test.skip(
    process.env.E2E_PHASE === "reopen",
    "重启阶段由首个用例检查已保存事实",
  );
  test.setTimeout(90000);
  const { createAuth } = await import("../../src/lib/auth");
  const { pool } = await import("../../src/lib/db");
  await assertTestDatabase(
    pool,
    new URL(process.env.DATABASE_URL!).pathname.slice(1),
  );
  const address = `visual-${randomUUID()}@example.test`;
  await createAuth(true).api.signUpEmail({
    body: { name: "界面验收", email: address, password },
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await login(page, address);
  for (let i = 0; i < 3; i++)
    await page.getByRole("button", { name: "稍后再说" }).click();
  await page.getByRole("button", { name: "保存我的起点" }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.goto("/profile");
  await expect(
    page.getByRole("heading", { name: "这是你的学习起点" }),
  ).toBeVisible();
  const unknown = (await (await context.request.get("/api/profile")).json())
    .profile;
  expect(unknown.entry).toBeNull();
  expect(unknown.workExperience).toBeNull();
  expect(unknown.learningMode).toBeNull();
  expect(unknown.goal.familiarity).toBeNull();
  expect(unknown.onboardingCompleted).toBe(true);
  await page
    .getByRole("button", { name: "调整背景与方式", exact: false })
    .click();
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.getByRole("button", { name: "继续", exact: true }).click();
  const motion = await page.evaluate(async () => {
    const frames = [];
    const start = performance.now();
    do {
      await new Promise(requestAnimationFrame);
      const content = document.querySelector(".panel-content")!;
      const bottom = Math.max(
        ...[...content.querySelectorAll("*")]
          .filter(
            (el) =>
              el.checkVisibility({ checkVisibilityCSS: true }) &&
              el.getClientRects().length,
          )
          .map((el) => el.getBoundingClientRect().bottom),
      );
      frames.push({
        elapsed: performance.now() - start,
        opacity: getComputedStyle(content).opacity,
        animations: content.getAnimations().length,
        gap:
          document.querySelector(".panel-bottom")!.getBoundingClientRect().top -
          bottom,
      });
    } while (performance.now() - start < 300);
    return frames;
  });
  expect(motion.some((frame) => frame.animations > 0)).toBe(true);
  expect(motion.every((frame) => frame.gap >= 23)).toBe(true);
  await page.getByRole("button", { name: "返回上一步" }).click();
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .map((animation) => animation.finished.catch(() => {})),
    ),
  );
  await page.emulateMedia({ reducedMotion: "reduce" });
  const records = [];
  for (const [width, height] of [
    [1440, 900],
    [1280, 800],
    [1366, 768],
    [1001, 800],
    [1000, 800],
    [960, 600],
    [820, 1180],
    [768, 1024],
    [760, 800],
    [720, 450],
    [390, 844],
    [375, 667],
    [320, 568],
    [844, 390],
  ]) {
    await page.setViewportSize({ width, height });
    await page
      .getByLabel("输入行业或工作内容")
      .fill("职业与兴趣可以不一样，保留我自己的学习方向");
    for (let step = 0; step < 3; step++) {
      const dimensions = await page.evaluate(layout);
      records.push({ width, height, step, state: "normal", ...dimensions });
      expect(dimensions.gap).toBeGreaterThanOrEqual(23);
      expect(dimensions.overflow).toBe(false);
      expect(dimensions.overlap).toBe(false);
      if (step < 2)
        await page.getByRole("button", { name: "继续", exact: true }).click();
    }
    const summary = page.locator(".custom-purpose summary");
    if (
      !((await page.locator(".custom-purpose").getAttribute("open")) !== null)
    )
      await summary.click();
    await page
      .getByLabel("自己的使用目的")
      .fill(
        "希望整理自己的资料，弄清先学什么、后学什么，再找到学到的知识能用在哪里。".repeat(
          2,
        ),
      );
    const expanded = await page.evaluate(layout);
    records.push({ width, height, step: 2, state: "expanded", ...expanded });
    expect(expanded.gap).toBeGreaterThanOrEqual(23);
    expect(expanded.overflow).toBe(false);
    expect(expanded.overlap).toBe(false);
    if ([1440, 768, 320].includes(width))
      await shot(page, `正式流程-${width}x${height}-展开`);
    await summary.click();
    await expect(page.getByLabel("自己的使用目的")).not.toBeVisible();
    await summary.click();
    await expect(page.getByLabel("自己的使用目的")).toBeVisible();
    await page.getByRole("button", { name: "核对我的起点" }).click();
    const checked = await page.evaluate(layout);
    records.push({ width, height, step: 3, state: "review", ...checked });
    expect(checked.gap).toBeGreaterThanOrEqual(23);
    expect(checked.overflow).toBe(false);
    expect(checked.overlap).toBe(false);
    for (let i = 0; i < 3; i++)
      await page.getByRole("button", { name: "返回上一步" }).click();
  }
  await page.setViewportSize({ width: 768, height: 1024 });
  for (let i = 0; i < 2; i++)
    await page.getByRole("button", { name: "继续", exact: true }).click();
  await page.locator(".mode").last().focus();
  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => document.activeElement?.tagName)).toBe(
    "SUMMARY",
  );
  await page.keyboard.press("Enter");
  await shot(page, "正式流程-键盘焦点");
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
  await saved(page);
  await page.getByRole("button", { name: "核对我的起点" }).click();
  await page.getByRole("button", { name: "保存我的起点" }).click();
  await expect(
    page.getByRole("heading", { name: "这是你的学习起点" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "画像文件", exact: false }).click();
  await shot(page, "画像文件-管理");
  const current = await (
    await context.request.get("/api/profile/export")
  ).json();
  const {
    workExperience,
    learningMode,
    learningIntent,
    onboardingStep,
    onboardingCompleted,
    ...legacy
  } = current.profile;
  legacy.entry = "materials";
  legacy.goal.topic = "旧格式导入保留的主题";
  await page.getByLabel("导入画像", { exact: false }).setInputFiles({
    name: "old-profile.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({ ...current, version: 1, profile: legacy }),
    ),
  });
  await expect(
    page.getByText("将用文件替换当前画像", { exact: false }),
  ).toBeVisible();
  await page.getByRole("button", { name: "确认替换并保存" }).click();
  await saved(page);
  await expect
    .poll(
      async () =>
        (await (await context.request.get("/api/profile")).json()).profile.goal
          .topic,
    )
    .toBe("旧格式导入保留的主题");
  await writeFile(
    `${evidence}/正式流程布局测量.json`,
    JSON.stringify(
      { browser: context.browser()?.version(), records, motion },
      null,
      2,
    ),
  );
});
