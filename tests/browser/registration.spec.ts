import { test, expect, type Page } from "@playwright/test";
import { readFile, mkdir } from "node:fs/promises";
import { Pool } from "pg";
import { assertTestDatabase } from "../database-cleanup";
const evidence = process.env.LEARNING_ACCEPTANCE_DIR!;
const name = new URL(process.env.DATABASE_URL!).pathname.slice(1);
const pass = process.env.E2E_PASSWORD!;
const address = `registration-qa-${"long-name-".repeat(4)}@example.test`;
async function shot(page: Page, label: string) {
  await mkdir(evidence, { recursive: true });
  await page.screenshot({ path: `${evidence}/${label}.png`, fullPage: true });
}
async function latestCode(email: string) {
  if (!/^learning_e2e_[a-f0-9]{32}$/.test(name))
    throw Error("拒绝非隔离邮件读取");
  const lines = (await readFile(`.runtime/${name}-mail.jsonl`, "utf8"))
    .trim()
    .split("\n");
  return lines
    .map((line) => JSON.parse(line))
    .filter((row) => row.email === email)
    .at(-1).code as string;
}
async function checkLayout(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  const button = page.locator(".registration-form .primary");
  await button.scrollIntoViewIfNeeded();
  await expect(button).toBeInViewport();
}
async function sendCode(page: Page, email: string) {
  await page.getByLabel("邮箱", { exact: true }).fill(email);
  await page.getByRole("button", { name: "发送验证码", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "查收一封验证码邮件" }),
  ).toBeVisible();
}

test("邮箱验证码真实界面、错误恢复、窄屏、密码可见与稳定身份重登", async ({
  page,
  context,
}) => {
  test.setTimeout(90000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  if (process.env.E2E_PHASE === "reopen") {
    await page.goto("/login");
    await page.getByLabel("邮箱", { exact: true }).fill(address);
    await page.getByLabel("密码", { exact: true }).fill(pass);
    for (let attempt = 0; attempt < 2; attempt++) {
      const [response] = await Promise.all([
        page.waitForResponse(
          (r) =>
            r.url().endsWith("/api/auth/sign-in/email") &&
            r.request().method() === "POST",
        ),
        page.getByRole("button", { name: "登录", exact: true }).click(),
      ]);
      if (response.status() === 429 && attempt === 0) {
        const seconds = Number(response.headers()["retry-after"] || 11);
        expect(Number.isFinite(seconds) && seconds >= 0 && seconds <= 60).toBe(
          true,
        );
        console.log(
          `合成注册重登收到 HTTP 429，遵守 Retry-After ${seconds} 秒。`,
        );
        await page.waitForTimeout((seconds + 0.2) * 1000);
        continue;
      }
      expect(response.status()).toBe(200);
      break;
    }
    await expect(page).toHaveURL(/\/(?:profile)?$/);
    const session = await (
      await context.request.get("/api/auth/get-session")
    ).json();
    expect(session.user.email).toBe(address);
    expect(session.user.emailVerified).toBe(true);
    return;
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/register");
  await shot(page, "注册专项-1440-邮箱");
  await sendCode(page, address);
  await expect(
    page.getByRole("heading", { name: "查收一封验证码邮件" }),
  ).toBeFocused();
  await expect(
    page.getByRole("button", { name: /秒后可重新发送/ }),
  ).toBeDisabled();
  const actualCode = await latestCode(address);
  const wrong = actualCode === "000000" ? "111111" : "000000";
  await page.getByLabel("邮箱验证码", { exact: true }).fill(wrong);
  await page.getByRole("button", { name: "验证并继续" }).click();
  await expect(
    page.locator(".registration-form").getByRole("alert"),
  ).toContainText("验证码不正确");
  await expect(page.getByLabel("邮箱验证码", { exact: true })).toHaveValue(
    wrong,
  );
  for (const size of [
    { width: 320, height: 568 },
    { width: 390, height: 844 },
    { width: 760, height: 700 },
    { width: 1280, height: 600 },
  ]) {
    await page.setViewportSize(size);
    await checkLayout(page);
    await shot(page, `注册专项-${size.width}-验证码错误`);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByLabel("邮箱验证码", { exact: true }).fill(actualCode);
  await page.getByRole("button", { name: "验证并继续" }).click();
  await expect(
    page.getByRole("heading", { name: "设置你的登录密码" }),
  ).toBeFocused();
  await page
    .getByLabel("怎么称呼你（可选）", { exact: true })
    .fill("注册验收用户");
  await page.getByLabel("设置密码", { exact: true }).fill(pass);
  await page.getByRole("button", { name: "显示密码" }).click();
  await expect(page.getByLabel("设置密码", { exact: true })).toHaveAttribute(
    "type",
    "text",
  );
  await page.getByRole("button", { name: "隐藏密码" }).click();
  await expect(page.getByLabel("设置密码", { exact: true })).toHaveAttribute(
    "type",
    "password",
  );
  await page.emulateMedia({ reducedMotion: "reduce" });
  await checkLayout(page);
  await shot(page, "注册专项-390-密码");
  await page.setViewportSize({ width: 320, height: 568 });
  await checkLayout(page);
  await shot(page, "注册专项-320-密码");
  await page.setViewportSize({ width: 1440, height: 1000 });
  await shot(page, "注册专项-1440-密码");
  await page.getByRole("button", { name: "创建账号并开始" }).click();
  await expect(page).toHaveURL(/\/(?:profile)?$/);
  const first = await (
    await context.request.get("/api/auth/get-session")
  ).json();
  expect(first.user.emailVerified).toBe(true);
  expect(first.user.id).toBeTruthy();
  await context.request.post("/api/auth/sign-out", {
    headers: { origin: "http://127.0.0.1:3211" },
    data: {},
  });
  await page.goto("/login");
  await page.getByLabel("邮箱", { exact: true }).fill(address);
  await page.getByLabel("密码", { exact: true }).fill(pass);
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await expect(page).toHaveURL(/\/(?:profile)?$/);
  const second = await (
    await context.request.get("/api/auth/get-session")
  ).json();
  expect(second.user.id).toBe(first.user.id);
  expect(errors).toEqual([]);
});

test("修改邮箱清空流程，服务端重发限制不能由刷新绕过", async ({
  page,
  context,
}) => {
  test.skip(process.env.E2E_PHASE === "reopen");
  await page.goto("/register");
  await sendCode(page, "registration-edit@example.test");
  const response = await context.request.post("/api/register", {
    headers: { origin: "http://127.0.0.1:3211" },
    data: { action: "send", email: "registration-edit@example.test" },
  });
  expect(response.status()).toBe(429);
  await page.getByRole("button", { name: "修改邮箱" }).click();
  await expect(page.getByLabel("邮箱", { exact: true })).toHaveValue(
    "registration-edit@example.test",
  );
  await sendCode(page, "registration-edited@example.test");
  await expect(page.getByLabel("邮箱验证码", { exact: true })).toHaveValue("");
  await page
    .getByLabel("邮箱验证码", { exact: true })
    .fill(await latestCode("registration-edited@example.test"));
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "验证并继续" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("heading", { name: "设置你的登录密码" }),
  ).toBeFocused();
  await page.getByRole("button", { name: "修改邮箱" }).click();
  await expect(page.getByLabel("邮箱", { exact: true })).toHaveValue(
    "registration-edited@example.test",
  );
  await expect(page.getByLabel("设置密码", { exact: true })).toHaveCount(0);
});

test("邮件服务失败保留邮箱、可重试；旧设置入口跳转且禁止免验证码开户", async ({
  page,
  context,
}) => {
  test.skip(process.env.E2E_PHASE === "reopen");
  await page.goto("/setup");
  await expect(page).toHaveURL(/\/register$/);
  await page.route("**/api/register", (route) =>
    route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({
        message: "验证码邮件暂时不可用，请稍后再试。已有账号可以继续登录。",
      }),
    }),
  );
  await page
    .getByLabel("邮箱", { exact: true })
    .fill("registration-unavailable@example.test");
  await page.getByRole("button", { name: "发送验证码", exact: true }).click();
  await expect(
    page.locator(".registration-form").getByRole("alert"),
  ).toContainText("验证码邮件暂时不可用");
  await expect(page.getByLabel("邮箱", { exact: true })).toHaveValue(
    "registration-unavailable@example.test",
  );
  await expect(
    page.getByRole("button", { name: "发送验证码", exact: true }),
  ).toBeEnabled();
  await page.setViewportSize({ width: 390, height: 844 });
  await shot(page, "注册专项-发信失败");
  await page.unroute("**/api/register");
  const denied = await context.request.post("/api/auth/sign-up/email", {
    headers: { origin: "http://127.0.0.1:3211" },
    data: {
      email: "registration-bypass@example.test",
      name: "不可创建",
      password: pass,
      emailVerified: true,
    },
  });
  expect(denied.status()).toBe(403);
  expect(
    (await context.request.post("/api/setup", { data: {} })).status(),
  ).toBe(410);
});

test("本机维护配置有凭据保护；隔离浏览器不发送真实邮件或写正式配置", async ({
  page,
  context,
  browser,
}) => {
  test.skip(process.env.E2E_PHASE === "reopen");
  const denied = await context.request.post("/api/mail-setup", {
    headers: { origin: "http://127.0.0.1:3211" },
    data: { action: "status" },
  });
  expect(denied.status()).toBe(403);
  await page.goto("/mail-setup");
  await expect(
    page.getByText("请通过项目内“配置发信邮箱”入口打开。", { exact: false }),
  ).toBeVisible();
  const token = (await readFile(".runtime/e2e-token", "utf8")).trim();
  await page.goto("/login");
  await page.goto(`/mail-setup#${token}`);
  await expect(page.getByLabel("发件邮箱", { exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/mail-setup$/);
  for (const viewport of [
    { width: 1440, height: 1000 },
    { width: 390, height: 844 },
    { width: 320, height: 568 },
  ]) {
    const isolated = await browser.newContext({
      viewport,
      reducedMotion: "reduce",
    });
    try {
      const screen = await isolated.newPage();
      await screen.goto(`http://127.0.0.1:3211/mail-setup#${token}`);
      await expect(
        screen.getByLabel("发件邮箱", { exact: true }),
      ).toBeVisible();
      await expect(screen.locator("h1")).toHaveCount(1);
      await expect(screen.locator("form")).toHaveCount(1);
      await screen.evaluate(() => document.fonts.ready);
      await screen.evaluate(
        () =>
          new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(resolve)),
          ),
      );
      expect(
        await screen.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await shot(screen, `发信维护-${viewport.width}-独立窗口`);
      await screen
        .getByRole("button", { name: "验证连接并保存" })
        .scrollIntoViewIfNeeded();
      await expect(
        screen.getByRole("button", { name: "验证连接并保存" }),
      ).toBeInViewport();
      await screen.screenshot({
        path: `${evidence}/发信维护-${viewport.width}-滚动.png`,
      });
    } finally {
      await isolated.close();
    }
  }
  const oversized = await context.request.post("/api/mail-setup", {
    headers: { origin: "http://127.0.0.1:3211", "x-mail-setup-token": token },
    data: { action: "status", excess: "x".repeat(5000) },
  });
  expect(oversized.status()).toBe(413);
  const refused = await context.request.post("/api/mail-setup", {
    headers: { origin: "http://127.0.0.1:3211", "x-mail-setup-token": token },
    data: { action: "test" },
  });
  expect(refused.status()).toBe(403);
  const db = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    await assertTestDatabase(db, name);
    expect(
      (
        await db.query('SELECT count(*)::int AS n FROM "user" WHERE email=$1', [
          "registration-bypass@example.test",
        ])
      ).rows[0].n,
    ).toBe(0);
  } finally {
    await db.end();
  }
});

test("独立窗口密码页与真实粘贴，短屏滚动可达", async ({ browser }) => {
  test.skip(process.env.E2E_PHASE === "reopen");
  for (const viewport of [
    { width: 1440, height: 1000 },
    { width: 1280, height: 600 },
  ]) {
    const context = await browser.newContext({
      viewport,
      permissions: ["clipboard-read", "clipboard-write"],
    });
    try {
      const page = await context.newPage();
      const email = `fresh-visual-${viewport.width}@example.test`;
      await page.goto("http://127.0.0.1:3211/register");
      await sendCode(page, email);
      const code = await latestCode(email);
      await page.evaluate((code) => navigator.clipboard.writeText(code), code);
      await page.getByLabel("邮箱验证码", { exact: true }).focus();
      await page.keyboard.press(
        process.platform === "darwin" ? "Meta+V" : "Control+V",
      );
      await expect(page.getByLabel("邮箱验证码", { exact: true })).toHaveValue(
        code,
      );
      await page.getByRole("button", { name: "验证并继续" }).click();
      await expect(
        page.getByRole("heading", { name: "设置你的登录密码" }),
      ).toBeVisible();
      await expect(page.locator(".registration-form")).toHaveCount(1);
      await page.getByLabel("设置密码", { exact: true }).fill(pass);
      await page.evaluate(() => document.fonts.ready);
      await page.evaluate(
        () =>
          new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(resolve)),
          ),
      );
      await page.screenshot({
        path: `${evidence}/注册专项-${viewport.width}-密码独立窗口.png`,
        fullPage: true,
      });
      await checkLayout(page);
      await page.screenshot({
        path: `${evidence}/注册专项-${viewport.width}-密码滚动.png`,
      });
    } finally {
      await context.close();
    }
  }
});
