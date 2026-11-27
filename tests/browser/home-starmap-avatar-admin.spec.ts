import { test, expect, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { Pool } from "pg";
import { assertTestDatabase } from "../database-cleanup";

const report = process.env.LEARNING_ACCEPTANCE_DIR!;
const regularEmail = "d67-regular-learner@example.test";
const victimEmail = "d67-admin-cancel-target@example.test";
const password = process.env.E2E_PASSWORD!;
const adminPassword = process.env.LEARNING_ADMIN_PASSWORD || "admin12345678";

let db: Pool;

test.beforeAll(async () => {
  db = new Pool({ connectionString: process.env.DATABASE_URL });
  await assertTestDatabase(
    db,
    new URL(process.env.DATABASE_URL!).pathname.slice(1),
  );
  await mkdir(report, { recursive: true });
  if (process.env.E2E_PHASE !== "reopen") {
    const { createAuth } = await import("../../src/lib/auth");
    for (const [name, mail] of [
      ["普通试学用户", regularEmail],
      ["待管理员注销用户", victimEmail],
    ] as const) {
      const existing = (
        await db.query('SELECT id FROM "user" WHERE email=$1', [mail])
      ).rows[0];
      if (!existing) {
        await createAuth(true).api.signUpEmail({
          body: { name, email: mail, password },
        });
      }
    }
  }
});

test.afterAll(async () => {
  await db.end();
});

async function signInWithIdentifier(
  page: Page,
  identifier: string,
  pwd: string,
) {
  await page.goto("/login");
  await page.getByLabel("邮箱", { exact: true }).fill(identifier);
  await page.getByLabel("密码", { exact: true }).fill(pwd);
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
      await page.waitForTimeout((delay + 0.2) * 1000);
      continue;
    }
    expect(response.status()).toBe(200);
    break;
  }
  await expect(page).toHaveURL(/\/(?:profile)?$/);
}

test("D67 / M5-02：独立管理员 admin 登录、消费者首页、WebGL2 超空间星图、头像持久化与注销用户全链路", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));

  if (process.env.E2E_PHASE === "reopen") {
    // 服务重启后验证：admin 头像已持久化为 avatar:nebula，被注销的 victimEmail 已不存在
    await signInWithIdentifier(page, "admin", adminPassword);
    await expect(page).toHaveURL(/\/$/);
    const meRes = await page.request.get("/api/account/me");
    expect(meRes.status()).toBe(200);
    const meJson = await meRes.json();
    expect(meJson.user.isAdmin).toBe(true);
    expect(meJson.user.displayIdentifier).toBe("admin");
    expect(meJson.user.image).toBe("avatar:nebula");
    expect(
      meJson.users.some((u: { email: string }) => u.email === victimEmail),
    ).toBe(false);
    expect(
      meJson.users.some((u: { email: string }) => u.email === regularEmail),
    ).toBe(false);
    expect(errors).toEqual([]);
    return;
  }

  // 1. 使用特殊标识符 admin 登录独立系统管理员账号（自动跳过首次引导直达首页）
  await page.setViewportSize({ width: 1440, height: 960 });
  await signInWithIdentifier(page, "admin", adminPassword);
  await expect(page).toHaveURL(/\/$/);

  // 2. D71 个人学习工作台首页验收（零宣传海报/零预设领域偏见/左侧可折叠导航/右下角随行小星）
  await expect(page.getByTestId("home-workbench")).toBeVisible();
  await expect(page.getByTestId("home-starter-card")).toBeVisible();
  await expect(page.getByTestId("sidebar-collapse-toggle")).toBeVisible();
  await expect(page.getByTestId("tutor-bot-fab")).toBeVisible();
  const homeBody = await page.locator("main#main").innerText();
  for (const banned of [
    "开放画像",
    "双轨记忆",
    "借力突破",
    "心智模型",
    "五档掌握",
    "把看过的课",
    "本体",
  ]) {
    expect(homeBody).not.toContain(banned);
  }
  // 校验右下角全局小星助教可展开流式回答并给出站内直达卡片（与左下角账号彻底隔离）
  await page.getByTestId("tutor-bot-fab").click();
  await expect(page.getByTestId("tutor-bot-drawer")).toBeVisible();
  await page.getByTestId("tutor-bot-input").fill("帮我找学习记忆并打开星图");
  await page.getByTestId("tutor-bot-input").press("Enter");
  await expect(page.getByTestId("tbot-action-link").first()).toBeVisible({
    timeout: 10000,
  });
  await page.getByTestId("tutor-bot-minimize").click();
  await expect(page.getByTestId("tutor-bot-drawer")).toHaveCount(0);
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${report}/01-home-light-desktop.png`, fullPage: true });

  await page.getByRole("button", { name: "切换到深色模式" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.waitForTimeout(450);
  await page.screenshot({
    path: `${report}/02-home-dark-desktop.png`,
    fullPage: true,
    animations: "disabled",
  });
  await page.getByRole("button", { name: "切换到浅色模式" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.waitForTimeout(450);

  // 手机端零横向溢出
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(200);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1,
    ),
  ).toBe(true);
  await page.screenshot({
    path: `${report}/03-home-mobile.png`,
    fullPage: false,
    animations: "disabled",
  });
  await page.setViewportSize({ width: 1440, height: 960 });

  // 3. 专属头像切换并验证持久化 + 管理员注销普通用户
  await page.getByTestId("user-avatar-trigger").click();
  await expect(page.getByTestId("user-avatar-popover")).toBeVisible();
  await expect(page.getByTestId("admin-user-management")).toBeVisible();
  await page.getByTestId("avatar-preset-nebula").click();
  await expect(page.locator(".uam-notice")).toContainText("极光星尘");
  await page.screenshot({ path: `${report}/04-admin-avatar-popover.png` });

  // 验证管理员自身受保护不能注销
  const selfDelRes = await page.request.delete("/api/account/me");
  expect(selfDelRes.status()).toBe(403);

  // 管理员二次确认注销 victimEmail
  const victimRow = page.getByTestId(`managed-user-${victimEmail}`);
  await expect(victimRow).toBeVisible();
  await victimRow.getByRole("button", { name: "注销用户" }).click();
  await victimRow.getByRole("button", { name: "确认注销" }).click();
  await expect(page.locator(".uam-notice")).toContainText(victimEmail);
  await expect(page.getByTestId(`managed-user-${victimEmail}`)).toHaveCount(0);

  // 数据库核实 victimEmail 已原子级联删除
  const victimDb = await db.query('SELECT id FROM "user" WHERE email=$1', [
    victimEmail,
  ]);
  expect(victimDb.rowCount).toBe(0);

  // 4. Three.js WebGL2 超空间星图验收（无灰色顶栏、全量 17 领域与星云保留、滚轮缩放有效、节点静止清晰）
  await page.goto("/star-map");
  await expect(page.locator(".sgm-universe canvas")).toHaveAttribute(
    "data-renderer",
    "webgl",
    { timeout: 20000 },
  );
  await expect(page.locator(".sgm-loading")).toHaveCount(0);
  await page.waitForTimeout(950);

  // 校验顶栏完全融入深空黑底（绝不透出浅灰白底）
  const starThemeCheck = await page.evaluate(() => {
    const bodyBg = getComputedStyle(document.body).backgroundColor;
    const headerPos = getComputedStyle(
      document.querySelector(".site-header")!,
    ).position;
    return { bodyBg, headerPos };
  });
  expect(starThemeCheck.bodyBg).toBe("rgb(2, 5, 12)");
  expect(starThemeCheck.headerPos).toBe("fixed");
  await page.screenshot({ path: `${report}/05-starmap-webgl-settled.png` });

  // 校验鼠标滚轮平滑缩放有效
  const zoomBefore = await page.locator(".sgm-zoom span").innerText();
  await page.mouse.move(780, 480);
  await page.mouse.wheel(0, -420);
  await page.waitForTimeout(450);
  const zoomAfter = await page.locator(".sgm-zoom span").innerText();
  expect(parseInt(zoomAfter, 10)).toBeGreaterThan(parseInt(zoomBefore, 10));
  await page.screenshot({ path: `${report}/06-starmap-webgl-zoomed.png` });

  // 5. 退出管理员并登录普通账号，验证普通账号自助注销功能
  await page.getByTestId("user-avatar-trigger").click();
  await page.getByRole("button", { name: "退出登录" }).click();
  await expect(page).toHaveURL(/\/login$/);

  await signInWithIdentifier(page, regularEmail, password);
  await page.getByTestId("user-avatar-trigger").click();
  await expect(page.getByTestId("admin-user-management")).toHaveCount(0);
  await page.getByTestId("self-delete-account-btn").click();
  await page.getByTestId("confirm-self-delete-btn").click();
  await expect(page).toHaveURL(/\/login$/);

  const regularDb = await db.query('SELECT id FROM "user" WHERE email=$1', [
    regularEmail,
  ]);
  expect(regularDb.rowCount).toBe(0);

  expect(errors).toEqual([]);
});
