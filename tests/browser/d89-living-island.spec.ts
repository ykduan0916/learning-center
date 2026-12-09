import { test, expect, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { assertTestDatabase } from "../database-cleanup";

const email = "d89-living-island@example.test";
const reportDir = `${process.env.LEARNING_ACCEPTANCE_DIR}/d89-living-island`;
let db: typeof import("../../src/lib/db").pool;
let userId = "";

test.beforeAll(async () => {
  db = (await import("../../src/lib/db")).pool;
  await assertTestDatabase(
    db,
    new URL(process.env.DATABASE_URL!).pathname.slice(1),
  );
  await mkdir(reportDir, { recursive: true });
  const existing = (
    await db.query('SELECT id FROM "user" WHERE email=$1', [email])
  ).rows[0];
  if (!existing && process.env.E2E_PHASE !== "reopen") {
    const res = await (await import("../../src/lib/auth"))
      .createAuth(true)
      .api.signUpEmail({
        body: {
          name: "D89知识地图验收",
          email,
          password: process.env.E2E_PASSWORD!,
        },
      });
    userId = res.user.id;
  } else if (existing) {
    userId = existing.id;
  }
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
    const [res] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.url().endsWith("/api/auth/sign-in/email") &&
          r.request().method() === "POST",
      ),
      page.getByRole("button", { name: "登录", exact: true }).click(),
    ]);
    if (res.status() === 429 && i === 0) {
      const delay = Number(res.headers()["retry-after"] || 11);
      await page.waitForTimeout((delay + 0.2) * 1000);
      continue;
    }
    expect(res.status()).toBe(200);
    break;
  }
  await expect(page).toHaveURL(/\/(profile)?$/);
}

test("D89: 公共知识与我的知识统一使用手绘活体地图、零调试文案、真实课程概念与知识关系网络", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });

  await page.setViewportSize({ width: 1360, height: 820 });
  await login(page);
  await page.goto("/star-map");

  const glCanvas = page.locator('canvas[data-renderer="living-island-webgl"]');
  const hudCanvas = page.locator('canvas[data-renderer="living-island-hud"]');
  await expect(glCanvas).toBeVisible({ timeout: 15000 });
  await expect(hudCanvas).toBeVisible({ timeout: 15000 });
  await page.waitForTimeout(1000);

  // Strictly verify ZERO demo/debug copy & ZERO legacy World Map / Nebula controls exist
  await expect(
    page.getByText(
      /地形细节显影|风草微距|希卡星盘|四阶手绘活体地图|持久化同步进度|重置云海|跟随时间|世界群岛|全站星图/,
    ),
  ).toHaveCount(0);
  await expect(page.locator('canvas[data-renderer="world-canvas"]')).toHaveCount(0);

  // Verify unified 2-tab top navigation (`公共知识` | `我的知识`) & relation legend
  const pubTab = page.getByRole("button", { name: "公共知识", exact: true });
  const personalTab = page.getByRole("button", { name: "我的知识", exact: true });
  await expect(pubTab).toBeVisible();
  await expect(personalTab).toBeVisible();
  await expect(page.getByText("→ 先修")).toBeVisible();
  await expect(page.getByText("→ 应用")).toBeVisible();
  await expect(page.getByText("↔ 对照")).toBeVisible();

  if (process.env.E2E_PHASE !== "reopen") {
    // 1. Clean public knowledge overview (all west courses + relation curves + real-time solar lighting)
    await page.screenshot({
      path: `${reportDir}/01-public-overview.png`,
      fullPage: false,
    });

    // 2. Unlock East Ridge courses (persisted to PostgreSQL)
    const syncBtn = page.getByTestId("li-sync-east-btn");
    await expect(syncBtn).toBeVisible();
    const [syncRes] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.url().endsWith("/api/star-map/exploration") &&
          r.request().method() === "PATCH",
      ),
      syncBtn.click(),
    ]);
    expect(syncRes.status()).toBe(200);
    await page.waitForTimeout(1200);
    await page.screenshot({
      path: `${reportDir}/02-east-unlocked.png`,
      fullPage: false,
    });

    // 3. Open Agent Engineering course -> verify real lessons & real Knowledge Relationships
    await page.getByRole("button", { name: "全部课程", exact: true }).click();
    await page.getByTestId("li-course-item-agent-engineering").click();
    await page.waitForTimeout(950);
    await expect(page.getByText("知识关系", { exact: true })).toBeVisible();
    await expect(page.getByText("包含课节（3 节）")).toBeVisible();
    await page.screenshot({
      path: `${reportDir}/03-course-relations.png`,
      fullPage: false,
    });

    // 4. Open Lesson 3 -> verify REAL concept nodes (NO raw markdown "## 学完能做什么"!) + cross-course links
    await page.getByRole("button", { name: /停止条件与端到端评测/ }).click();
    await page.waitForTimeout(1100);
    await expect(page.getByText("核心知识概念（4）")).toBeVisible();
    await expect(page.getByRole("button", { name: "端到端评测", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "环境反馈", exact: true })).toBeVisible();
    await expect(page.getByText("学完能做什么")).toHaveCount(0);
    await page.screenshot({
      path: `${reportDir}/04-lesson-concepts.png`,
      fullPage: false,
    });

    // 5. Click concept node -> verify parent course attribution & direct anchor link
    await page.getByRole("button", { name: "端到端评测", exact: true }).click();
    await expect(page.getByText("所属课程：Agent 工程")).toBeVisible();
    await expect(page.getByRole("link", { name: /阅读正文讲解/ })).toBeVisible();

    // 6. Switch to `我的知识` -> stays on the EXACT SAME hand-painted living island (NO old nebula!)
    await personalTab.click();
    await page.waitForTimeout(600);
    await expect(page).toHaveURL(/\/star-map\?layer=personal$/);
    await expect(hudCanvas).toBeVisible();
    await expect(page.getByText(/我的知识笔记/)).toBeVisible();
    await page.screenshot({
      path: `${reportDir}/05-personal-layer-island.png`,
      fullPage: false,
    });

    // Switch back to `公共知识`, test drawer collapse + route switch
    await pubTab.click();
    await page.waitForTimeout(500);
    await page.getByRole("button", { name: "收起", exact: true }).click();
    await expect(page.getByRole("button", { name: "课程与关系", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "课程与关系", exact: true }).click();
    await page.getByTestId("li-wind-preset-llm-engineering").click();
    await expect(page.getByTestId("li-route-summary")).toContainText("大模型工程");

    // 7. Switch domain directly on the unified living island (AI -> 软件与数据库)
    await page.getByTestId("li-domain-select").selectOption("software-databases");
    await expect(page).toHaveURL(/domain=software-databases/);
    await expect(hudCanvas).toBeVisible({ timeout: 15000 });
    await expect(page.getByText("软件与数据库（15 门）")).toBeVisible();
    await page.waitForTimeout(900);
    await page.screenshot({
      path: `${reportDir}/06-software-domain-island.png`,
      fullPage: false,
    });

    // Return to AI domain for mobile viewport verification
    await page.getByTestId("li-domain-select").selectOption("ai-agents");
    await expect(hudCanvas).toBeVisible({ timeout: 15000 });

    // 8. Mobile 390px responsiveness check (0 horizontal overflow)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(450);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
    await page.screenshot({
      path: `${reportDir}/07-mobile-390.png`,
      fullPage: false,
    });
  } else {
    // Reopen phase: verify PostgreSQL persistence + direct /star-map?layer=personal entry
    const stateRes = await page.request.get("/api/star-map/exploration", {
      headers: { "X-Learning-User": userId },
    });
    expect(stateRes.status()).toBe(200);
    const st = await stateRes.json();
    expect(st.unlockedDomainIds).toContain("ai-agents");
    await expect(page.getByText("模型与底层（4 门）")).toBeVisible();

    await page.goto("/star-map?layer=personal");
    await expect(hudCanvas).toBeVisible({ timeout: 15000 });
    await expect(page.getByText(/我的知识笔记/)).toBeVisible();
  }

  expect((await page.request.get("/api/star-map/exploration")).status()).toBe(
    403,
  );
  expect(errors).toEqual([]);
});
