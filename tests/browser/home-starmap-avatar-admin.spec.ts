import { test, expect, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { Pool } from "pg";
import { assertTestDatabase } from "../database-cleanup";

const report = process.env.LEARNING_ACCEPTANCE_DIR!;
const ownerEmail = (
  process.env.LEARNING_ADMIN_OWNER_EMAIL || "dwfwxc@gmail.com"
)
  .trim()
  .toLowerCase();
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
      ["Chak", ownerEmail],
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
    // 额外注入 20 条模拟学习者记录以真实检验后端多页分页（共 >= 23 人）
    for (let i = 1; i <= 20; i++) {
      const padded = String(i).padStart(2, "0");
      const mail = `page-user-${padded}@example.test`;
      await db.query(
        `INSERT INTO "user"(id, name, email, "emailVerified", "createdAt", "updatedAt")
         VALUES ($1, $2, $3, true, NOW() - ($4::int * INTERVAL '1 hour'), NOW())
         ON CONFLICT (email) DO NOTHING`,
        [`e2e-page-user-${padded}`, `分页试学-${padded}`, mail, i + 2],
      );
    }
    // 让本人账号直接跳过首次引导以便验证一键切换直达个人学习工作台
    const ownerRow = (
      await db.query<{ id: string }>(
        'SELECT id FROM "user" WHERE lower(email)=$1 LIMIT 1',
        [ownerEmail],
      )
    ).rows[0];
    if (ownerRow) {
      const { writeProfile, readProfile } = await import(
        "../../src/lib/profiles"
      );
      const { emptyProfile } = await import("../../src/lib/profile-schema");
      const cur = await readProfile(ownerRow.id);
      if (cur.revision === 0) {
        await writeProfile(ownerRow.id, {
          revision: 0,
          requestId: crypto.randomUUID(),
          profile: {
            ...emptyProfile,
            onboardingStep: 3,
            onboardingCompleted: true,
          },
        });
      }
    }
  }
});

test.afterAll(async () => {
  await db.end();
});

async function signInLearner(page: Page, mail: string, pwd: string) {
  await page.goto("/login");
  await page.getByLabel("邮箱", { exact: true }).fill(mail);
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

async function signInAdminConsole(page: Page, identifier: string, pwd: string) {
  await page.goto("/admin/login");
  await expect(page.getByTestId("admin-login-card")).toBeVisible();
  if (process.env.E2E_PHASE !== "reopen") {
    await page.screenshot({ path: `${report}/00b-admin-login-page.png` });
  }
  await page.getByTestId("admin-login-identifier").fill(identifier);
  await page.getByTestId("admin-login-password").fill(pwd);
  for (let i = 0; i < 2; i++) {
    const [response] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.url().endsWith("/api/admin/login") &&
          r.request().method() === "POST",
      ),
      page.getByTestId("admin-login-submit").click(),
    ]);
    if (response.status() === 429 && i === 0) {
      const delay = Number(response.headers()["retry-after"] || 11);
      await page.waitForTimeout((delay + 0.2) * 1000);
      continue;
    }
    expect(response.status()).toBe(200);
    break;
  }
  await expect(page).toHaveURL(/\/admin$/);
}

test("M5-06：普通登录隐藏 admin、独立 /admin 控制台（概览/万级分页/审核/系统体检）、本人白名单一键切换与前台预览全链路", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));

  if (process.env.E2E_PHASE === "reopen") {
    // 服务重启后通过独立 /admin/login 登录，验证头像持久化与注销结果保留
    await signInAdminConsole(page, "admin", adminPassword);
    await expect(page.getByTestId("admin-console-shell")).toBeVisible();
    const meRes = await page.request.get("/api/account/me");
    expect(meRes.status()).toBe(200);
    const meJson = await meRes.json();
    expect(meJson.user.isAdmin).toBe(true);
    expect(meJson.user.displayIdentifier).toBe("admin");
    expect(meJson.user.image).toBe("avatar:nebula");
    expect(meJson.users).toBeUndefined();

    const victimSearch = await (
      await page.request.get(
        `/api/admin/users?q=${encodeURIComponent(victimEmail)}`,
      )
    ).json();
    expect(victimSearch.total).toBe(0);
    const regularSearch = await (
      await page.request.get(
        `/api/admin/users?q=${encodeURIComponent(regularEmail)}`,
      )
    ).json();
    expect(regularSearch.total).toBe(0);
    expect(errors).toEqual([]);
    return;
  }

  // 1. 验证普通 /login 页面彻底不出现 admin 信息，且原公开 admin-prepare 已 404 废除，普通登录接口拒绝管理员邮箱
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto("/login");
  const loginText = await page.locator("main#main").innerText();
  expect(loginText.toLowerCase()).not.toContain("admin");
  expect(loginText).not.toContain("管理员");
  await expect(page.locator('input[name="email"]')).toHaveAttribute(
    "type",
    "email",
  );
  await page.screenshot({ path: `${report}/00-clean-login-no-admin.png` });

  const oldPrepRes = await page.request.post("/api/account/admin-prepare", {
    data: { identifier: "admin" },
  });
  expect(oldPrepRes.status()).toBe(404);

  const directAdminOnPublicLogin = await page.request.post(
    "/api/auth/sign-in/email",
    {
      headers: { Origin: "http://127.0.0.1:3211" },
      data: { email: "admin@learning-center.local", password: adminPassword },
    },
  );
  expect(directAdminOnPublicLogin.status()).toBe(401);

  // 2. 通过独立 /admin/login 登录，直达专属 /admin 管理控制台（无普通学习侧栏、无全局小星浮标）
  await signInAdminConsole(page, "admin", adminPassword);
  await expect(page.getByTestId("admin-console-shell")).toBeVisible();
  await expect(page.locator(".site-header")).toHaveCount(0);
  await expect(page.getByTestId("tutor-bot-fab")).toHaveCount(0);
  await expect(page.getByTestId("admin-overview-section")).toBeVisible();
  const kpiLearners = Number(
    (await page.getByTestId("kpi-learner-count").innerText()).replace(/,/g, ""),
  );
  expect(kpiLearners).toBeGreaterThanOrEqual(23);
  await page.screenshot({
    path: `${report}/01-admin-overview-desktop.png`,
    fullPage: true,
  });

  // 深色模式切换
  await page.locator(".admin-sidebar").getByRole("button", { name: /深色|浅色|切换主题/ }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.waitForTimeout(250);
  await page.screenshot({
    path: `${report}/02-admin-overview-dark.png`,
    fullPage: true,
    animations: "disabled",
  });
  await page.locator(".admin-sidebar").getByRole("button", { name: /深色|浅色|切换主题/ }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");

  // 3. 万级用户真 SQL 分页、检索与防误删二次确认注销
  await page.getByTestId("admin-tab-users").click();
  await expect(page.getByTestId("admin-users-section")).toBeVisible();
  await page.getByTestId("admin-users-pagesize").selectOption("10");
  await expect(page.getByTestId("admin-page-indicator")).toContainText("第 1 / 3 页");
  await expect(page.locator('[data-testid="admin-users-table"] tbody tr')).toHaveCount(10);
  await page.screenshot({
    path: `${report}/03-admin-users-paginated.png`,
    fullPage: true,
  });

  // 翻到第 2 页
  await page.getByTestId("admin-page-next").click();
  await expect(page.getByTestId("admin-page-indicator")).toContainText("第 2 / 3 页");
  await expect(page.locator('[data-testid="admin-users-table"] tbody tr')).toHaveCount(10);

  // 搜索定位待注销用户并执行邮箱输入二次确认注销
  await page.getByTestId("admin-users-search").fill(victimEmail);
  await expect(page.locator('[data-testid="admin-users-table"] tbody tr')).toHaveCount(1, {
    timeout: 10000,
  });
  await page.getByTestId(`admin-delete-user-${victimEmail}`).click();
  await expect(page.getByTestId("admin-delete-modal")).toBeVisible();
  await expect(page.getByTestId("admin-delete-confirm-submit")).toBeDisabled();
  await page.getByTestId("admin-delete-confirm-input").fill(victimEmail);
  await expect(page.getByTestId("admin-delete-confirm-submit")).toBeEnabled();
  await page.getByTestId("admin-delete-confirm-submit").click();
  await expect(page.getByTestId("admin-users-notice")).toContainText(victimEmail);

  const victimDb = await db.query('SELECT id FROM "user" WHERE email=$1', [
    victimEmail,
  ]);
  expect(victimDb.rowCount).toBe(0);

  // 验证管理员自身受保护不能注销
  const selfDelRes = await page.request.delete("/api/account/me", {
    headers: { Origin: "http://127.0.0.1:3211" },
  });
  expect(selfDelRes.status()).toBe(403);

  // 4. D74 知识来源治理与安全系统状态体检 + 手机端 390x844 零溢出
  await page.getByTestId("admin-tab-updates").click();
  await expect(page.getByTestId("admin-updates-section")).toBeVisible();
  await expect(page.getByTestId("admin-sources-table")).toBeVisible();
  await expect(page.getByTestId("admin-source-row-openalex-ai-llm-agents")).toBeVisible();
  await page.getByTestId("source-toggle-gh-vllm-releases").click();
  await expect(page.getByTestId("admin-sources-notice")).toContainText("已更新来源");
  await expect(page.getByTestId("source-toggle-gh-vllm-releases")).toHaveText("启用");
  await page.getByTestId("source-toggle-gh-vllm-releases").click();
  await expect(page.getByTestId("source-toggle-gh-vllm-releases")).toHaveText("停用");
  await page.screenshot({
    path: `${report}/03b-admin-source-governance.png`,
    fullPage: true,
    animations: "disabled",
  });
  await page.getByTestId("admin-tab-system").click();
  await expect(page.getByTestId("admin-system-section")).toBeVisible();
  await page.screenshot({
    path: `${report}/04-admin-system-status.png`,
    fullPage: true,
    animations: "disabled",
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(200);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1,
    ),
  ).toBe(true);
  await page.screenshot({
    path: `${report}/05-admin-mobile-390.png`,
    fullPage: false,
    animations: "disabled",
  });
  await page.setViewportSize({ width: 1440, height: 960 });

  // 5. 切换到前台学习视角（/?preview=1），验证学习者首页、头像菜单已彻底瘦身且可切头像，以及 WebGL2 星图
  await page.getByTestId("admin-learner-preview-link").click();
  await expect(page).toHaveURL(/\/\?preview=1$/);
  await expect(page.getByTestId("home-workbench")).toBeVisible();
  await expect(page.getByTestId("tutor-bot-fab")).toBeVisible();
  await page.getByTestId("user-avatar-trigger").click();
  await expect(page.getByTestId("user-avatar-popover")).toBeVisible();
  // 确认左下角头像弹窗已不再塞入全量用户列表
  await expect(page.getByTestId("admin-user-management")).toHaveCount(0);
  await expect(page.getByTestId("enter-admin-console-link")).toBeVisible();
  await page.getByTestId("avatar-preset-nebula").click();
  await expect(page.locator(".uam-notice")).toContainText("极光星尘");
  await page.screenshot({ path: `${report}/06-admin-preview-slim-popover.png` });

  // Three.js WebGL2 超空间星图回归
  await page.goto("/star-map");
  await expect(page.locator(".sgm-universe canvas")).toHaveAttribute(
    "data-renderer",
    "webgl",
    { timeout: 20000 },
  );
  await expect(page.locator(".sgm-loading")).toHaveCount(0);
  await page.waitForTimeout(600);

  // 6. 防篡改校验：尝试传他人邮箱切号必须返回 400；随后通过白名单按钮安全一键切至本人学习账号
  const forgedSwitch = await page.request.post("/api/admin/switch-to-owner", {
    headers: { Origin: "http://127.0.0.1:3211" },
    data: { email: regularEmail },
  });
  expect(forgedSwitch.status()).toBe(400);

  await page.goto("/admin");
  await page.getByTestId("admin-switch-owner-btn").click();
  await expect(page).toHaveURL(/\/$/);
  const ownerMe = await (await page.request.get("/api/account/me")).json();
  expect(ownerMe.user.email).toBe(ownerEmail);
  expect(ownerMe.user.isAdmin).toBe(false);

  // 确认普通学习者（即使是本人学习账号）访问 /admin 重定向回 /，且调管理 API 返回 403
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/$/);
  const forbiddenUsers = await page.request.get("/api/admin/users");
  expect(forbiddenUsers.status()).toBe(403);

  // 7. 退出并登录普通账号，验证普通账号自助注销仍完整正常
  await page.getByTestId("user-avatar-trigger").click();
  await page.getByRole("button", { name: "退出登录" }).click();
  await expect(page).toHaveURL(/\/login$/);

  await signInLearner(page, regularEmail, password);
  await page.getByTestId("user-avatar-trigger").click();
  await expect(page.getByTestId("admin-popover-shortcuts")).toHaveCount(0);
  await page.getByTestId("self-delete-account-btn").click();
  await page.getByTestId("confirm-self-delete-btn").click();
  await expect(page).toHaveURL(/\/login$/);

  const regularDb = await db.query('SELECT id FROM "user" WHERE email=$1', [
    regularEmail,
  ]);
  expect(regularDb.rowCount).toBe(0);

  expect(errors).toEqual([]);
});
