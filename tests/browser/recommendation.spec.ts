import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { assertTestDatabase } from "../database-cleanup";
import { emptyProfile } from "../../src/lib/profile-schema";
import { recommendationFixture as fake } from "../fixtures/recommendation";
import type { RecommendationProvider } from "../../src/lib/recommendation/provider";
const email = "recommendation@example.test",
  password = process.env.E2E_PASSWORD!,
  report = process.env.LEARNING_ACCEPTANCE_DIR!;
let user = "",
  db: typeof import("../../src/lib/db").pool,
  store: typeof import("../../src/lib/recommendation/store"),
  profiles: typeof import("../../src/lib/profiles");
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
        body: { name: "推荐合成浏览器", email, password },
      })
    ).user;
  user = u.id;
  store = await import("../../src/lib/recommendation/store");
  profiles = await import("../../src/lib/profiles");
  if (
    process.env.E2E_PHASE !== "reopen" &&
    (await profiles.readProfile(user)).revision === 0
  ) {
    await profiles.writeProfile(user, {
      requestId: randomUUID(),
      revision: 0,
      profile: {
        ...structuredClone(emptyProfile),
        onboardingStep: 3,
        onboardingCompleted: true,
        goal: {
          id: null,
          topic: "SQL执行计划",
          outcome: "从实际材料判断估算与测量的区别",
          familiarity: "deeper",
        },
        weeklyMinutes: 90,
      },
    });
  }
  await mkdir(report, { recursive: true });
});
test.afterAll(async () => {
  await db.end();
});
async function login(page: Page) {
  await page.goto("/login");
  await page.getByLabel("邮箱", { exact: true }).fill(email);
  await page.getByLabel("密码", { exact: true }).fill(password);
  for (let i = 0; i < 2; i++) {
    const [r] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.url().endsWith("/api/auth/sign-in/email") &&
          r.request().method() === "POST",
      ),
      page.getByRole("button", { name: "登录", exact: true }).click(),
    ]);
    if (r.status() === 429 && i === 0) {
      await page.waitForTimeout(
        (Number(r.headers()["retry-after"] || 11) + 0.2) * 1000,
      );
      continue;
    }
    expect(r.status()).toBe(200);
    break;
  }
  await expect(page).toHaveURL(/\/(?:profile)?$/);
  await page.goto("/recommend");
  await expect(
    page.getByRole("heading", { name: "下一步，学点什么" }),
  ).toBeVisible();
}
async function intercept(
  page: Page,
  provider: RecommendationProvider = fake,
  drop = false,
) {
  let calls = 0;
  await page.route("**/api/recommendation", async (route) => {
    const r = route.request();
    if (r.method() !== "POST" || r.postDataJSON()?.action !== "send")
      return route.continue();
    expect(r.headers()["x-learning-user"]).toBe(user);
    calls++;
    const result = await store.generateRecommendation(
      user,
      r.postDataJSON(),
      provider,
    );
    if (drop) await route.abort("failed");
    else await route.fulfill({ status: 200, json: result });
  });
  return () => calls;
}
async function select(page: Page) {
  await page
    .getByRole("combobox", { name: "领域", exact: true })
    .selectOption("数据与分析");
  const card = page.locator(".rec-material").filter({
    has: page.getByRole("heading", {
      name: "读懂 SQL 执行计划",
      exact: true,
    }),
  });
  await card.getByRole("checkbox").check();
  await page
    .getByRole("button", { name: "预览 1 份材料", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toBeVisible();
}
async function generate(page: Page) {
  await select(page);
  await page
    .getByRole("button", { name: "确认内容，发送并生成", exact: true })
    .click();
  await expect(page.locator(".rec-result").first()).toBeVisible();
}
async function snap(page: Page, name: string) {
  await page.screenshot({ path: `${report}/${name}.png`, fullPage: false });
}
test("选择、真实预览排除、生成保存、反馈撤销与归档恢复", async ({ page }) => {
  await login(page);
  if (process.env.E2E_PHASE === "reopen") {
    await page.getByRole("button", { name: "我的推荐", exact: true }).click();
    await expect(page.locator(".rec-result").first()).toBeVisible();
    await snap(page, "reopened");
    return;
  }
  const calls = await intercept(page);
  expect(await page.getByRole("checkbox", { checked: true }).count()).toBe(0);
  await select(page);
  expect(calls()).toBe(0);
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "排除", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "预览 0 份材料" }),
  ).toBeDisabled();
  await select(page);
  await snap(page, "preview-desktop");
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("button", { name: "预览 1 份材料" }),
  ).toBeFocused();
  await generate(page);
  expect(calls()).toBe(1);
  const first = page.locator(".rec-batch").first();
  await first.getByRole("button", { name: "太基础", exact: true }).click();
  await expect(
    first.getByRole("button", { name: "太基础", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "选择材料", exact: true }).click();
  await page
    .getByRole("combobox", { name: "领域", exact: true })
    .selectOption("已选");
  await expect(page.getByText("上次反馈：太基础；仍可选择")).toBeVisible();
  await page
    .getByLabel("本次目标", { exact: true })
    .selectOption("goal:explore");
  await expect(page.getByText("上次反馈：太基础；仍可选择")).toHaveCount(0);
  await page.getByRole("button", { name: "我的推荐", exact: true }).click();
  await first.getByRole("button", { name: "太基础", exact: true }).click();
  await expect(
    first.getByRole("button", { name: "太基础", exact: true }),
  ).toHaveAttribute("aria-pressed", "false");
  await first.getByRole("button", { name: "归档这批推荐" }).click();
  await page.getByRole("button", { name: "归档", exact: true }).click();
  await expect(page.locator(".rec-result").first()).toBeVisible();
  await page
    .locator(".rec-batch")
    .first()
    .getByRole("button", { name: "恢复这批推荐" })
    .click();
  await page.getByRole("button", { name: "我的推荐", exact: true }).click();
  await expect(page.locator(".rec-result").first()).toBeVisible();
  await snap(page, "result-desktop");
  await page.setViewportSize({ width: 390, height: 844 });
  await first.locator(".rec-result summary").click();
  await first.locator(".rec-result h2").scrollIntoViewIfNeeded();
  await snap(page, "result-mobile");
});
test("预览之后改目标拒绝发送，API不绕过鉴权或默认测试凭证保护", async ({
  page,
  context,
}) => {
  test.skip(process.env.E2E_PHASE === "reopen", "初始路径已覆盖");
  await login(page);
  await select(page);
  const profile = await profiles.readProfile(user);
  await profiles.writeProfile(user, {
    requestId: randomUUID(),
    revision: profile.revision,
    profile: {
      ...profile.profile,
      goal: { ...profile.profile.goal, outcome: "变化后的比较目标" },
    },
  });
  await page.getByRole("button", { name: "确认内容，发送并生成" }).click();
  await expect(page.locator("main").getByRole("alert")).toContainText("预览");
  const noId = await context.request.get("/api/recommendation");
  expect(noId.status()).toBe(401);
  const c = await store.readRecommendations(user),
    selection = [c.defaultGoal, "public:postgres-plan-18"];
  const p = await store.previewRecommendation(user, {
    action: "preview",
    selection,
  });
  const r = await context.request.post("/api/recommendation", {
    headers: { Origin: "http://127.0.0.1:3211", "X-Learning-User": user },
    data: {
      action: "send",
      requestId: randomUUID(),
      selection,
      packetHash: p.context.packetHash,
    },
  });
  expect(r.status()).toBe(200);
  expect((await r.json()).code).toBe("TEST_CLOUD_DISABLED");
});
test("响应丢失可以查回，不重复调用模型", async ({ page }) => {
  test.skip(process.env.E2E_PHASE === "reopen", "初始路径已覆盖");
  await login(page);
  const calls = await intercept(page, fake, true);
  await select(page);
  await page.getByRole("button", { name: "确认内容，发送并生成" }).click();
  await expect(
    page.getByRole("button", { name: "查回这次请求" }),
  ).toBeEnabled();
  await page.getByRole("button", { name: "查回这次请求" }).click();
  await expect(page.locator(".rec-result").first()).toBeVisible();
  expect(calls()).toBe(1);
});
test("取消后可继续选材，迟到结果不能回填", async ({ page }) => {
  test.skip(process.env.E2E_PHASE === "reopen", "初始路径已覆盖");
  await login(page);
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  await intercept(page, async (c) => {
    await gate;
    return fake(c);
  });
  await select(page);
  await page.getByRole("button", { name: "确认内容，发送并生成" }).click();
  await expect(page.getByRole("button", { name: "取消等待" })).toBeVisible();
  await page.getByRole("button", { name: "取消等待" }).click();
  await expect(
    page.getByRole("button", { name: "预览 1 份材料" }),
  ).toBeEnabled();
  release();
  await expect(page.locator("main").getByRole("alert")).toContainText("取消");
  await expect(page.locator(".rec-result")).toHaveCount(0);
});
test("真实窄屏、展开材料、长文字、键盘与减少动画", async ({
  page,
  browser,
}) => {
  test.skip(process.env.E2E_PHASE === "reopen", "视觉场景单独覆盖");
  await login(page);
  const sizes = [
    [1440, 950],
    [1024, 768],
    [820, 900],
    [761, 900],
    [760, 900],
    [480, 820],
    [390, 844],
    [320, 740],
  ];
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(100);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    ).toBe(true);
    await snap(page, `shelf-${width}`);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page
    .getByRole("combobox", { name: "领域", exact: true })
    .selectOption("本体与AI");
  const first = page.locator(".rec-material").first();
  await first.locator("summary").click();
  await first.getByRole("link", { name: "查看来源" }).scrollIntoViewIfNeeded();
  await snap(page, "material-expanded-mobile");
  await page
    .getByRole("combobox", { name: "领域", exact: true })
    .selectOption("数据与分析");
  await select(page);
  await page
    .getByRole("button", { name: "确认内容，发送并生成" })
    .scrollIntoViewIfNeeded();
  await snap(page, "preview-mobile");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByLabel("在材料中找").fill("没有任何匹配材料的关键词");
  await expect(
    page.getByRole("heading", { name: "还没有找到合适材料" }),
  ).toBeVisible();
  await snap(page, "empty-mobile");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.getByLabel("在材料中找").fill("");
  await page.keyboard.press("Tab");
  const focused = await page.evaluate(() => document.activeElement?.tagName);
  expect(focused).not.toBe("BODY");
  await writeFile(
    `${report}/browser-environment.json`,
    JSON.stringify(
      { browser: browser.version(), sizes, reducedMotion: true },
      null,
      2,
    ),
  );
});
test("归档后依据变化立即清除旧说明，恢复不能复活", async ({ page }) => {
  test.skip(process.env.E2E_PHASE === "reopen", "初始路径已覆盖");
  await login(page);
  await intercept(page);
  await generate(page);
  const [archivedResponse] = await Promise.all([
    page.waitForResponse(
      (r) =>
        r.request().method() === "POST" &&
        r.url().endsWith("/api/recommendation") &&
        r.request().postDataJSON()?.action === "archive",
    ),
    page
      .locator(".rec-batch")
      .first()
      .getByRole("button", { name: "归档这批推荐" })
      .click(),
  ]);
  expect(archivedResponse.status()).toBe(200);
  await expect(
    page.getByRole("button", { name: "重新载入", exact: true }),
  ).toBeEnabled();
  const profile = await profiles.readProfile(user);
  await profiles.writeProfile(user, {
    requestId: randomUUID(),
    revision: profile.revision,
    profile: {
      ...profile.profile,
      goal: { ...profile.profile.goal, outcome: "新的学习目标：理解连接估算" },
    },
  });
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await page.getByRole("button", { name: "归档", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "依据已变化，需要重新检查" }).first(),
  ).toBeVisible();
  await expect(page.locator(".rec-result")).toHaveCount(0);
  await page
    .locator(".rec-batch")
    .first()
    .getByRole("button", { name: "恢复这批推荐" })
    .click();
  await page.getByRole("button", { name: "我的推荐", exact: true }).click();
  await expect(page.locator(".rec-result")).toHaveCount(0);
  await snap(page, "invalidated-restored");
  await page.getByRole("button", { name: "选择材料", exact: true }).click();
  await generate(page); // A fresh, explicitly requested result is recoverable after restart.
});
