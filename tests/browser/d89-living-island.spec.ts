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
          name: "D89手绘活体岛验收",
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

test("D89: AI 活体岛默认入口、实时本机时钟昼夜、四阶渐进缩放、东麓同步、风动路线与世界群岛切换", async ({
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

  // Wait for hand-painted map textures to stream & settle
  await page.waitForTimeout(1100);

  // Verify default solar clock mode is active and displays live HH:MM + phase label
  const clockBadge = page.getByTestId("li-solar-clock");
  await expect(clockBadge).toBeVisible();
  await expect(clockBadge).toContainText(/\d{2}:\d{2} · (晨曦|白昼|暮色|星夜)/);

  if (process.env.E2E_PHASE !== "reopen") {
    // 1. Capture live local-clock atmosphere on default entry
    await page.screenshot({
      path: `${reportDir}/01-island-auto-clock.png`,
      fullPage: false,
    });

    // 2. Switch to Daylight preview for sharp visual QA of watercolor textures
    const [dayRes] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.url().endsWith("/api/star-map/exploration") &&
          r.request().method() === "PATCH",
      ),
      page.getByRole("button", { name: "白昼", exact: true }).click(),
    ]);
    expect(dayRes.status()).toBe(200);
    await page.waitForTimeout(900);
    await page.screenshot({
      path: `${reportDir}/02-island-day-overview.png`,
      fullPage: false,
    });

    // 3. East-Ridge Tower Sync (persisted to PostgreSQL)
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
    await page.waitForTimeout(1600);
    await page.screenshot({
      path: `${reportDir}/03-island-east-synced.png`,
      fullPage: false,
    });

    // 4. Progressive Zoom Tier 3 (4.5x Agent Engineering + Lessons)
    await page.getByRole("button", { name: "Agent 工程", exact: true }).click();
    await page.waitForTimeout(1100);
    await expect(page.getByTestId("li-stage-badge")).toContainText("3 · 超清地貌");
    await expect(page.getByTestId("li-zoom-badge")).toContainText(/4\.\d\d×/);
    await page.screenshot({
      path: `${reportDir}/04-island-zoom-45x-lessons.png`,
      fullPage: false,
    });

    // 5. Progressive Zoom Tier 4 (7.5x Wind Micro + Sheikah Astrolabe)
    await page.getByRole("button", { name: "风动微距", exact: true }).click();
    await page.waitForTimeout(1100);
    await expect(page.getByTestId("li-stage-badge")).toContainText("4 · 风动微距");
    await expect(page.getByTestId("li-zoom-badge")).toContainText(/7\.\d\d×/);
    await expect(page.getByRole("link", { name: /打开正文与练习/ })).toBeVisible();
    await page.screenshot({
      path: `${reportDir}/05-island-zoom-75x-micro.png`,
      fullPage: false,
    });

    // 6. Starlit Night micro shot, then switch back to Auto real-clock mode & persist
    const [nightRes] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.url().endsWith("/api/star-map/exploration") &&
          r.request().method() === "PATCH",
      ),
      page.getByRole("button", { name: "星夜", exact: true }).click(),
    ]);
    expect(nightRes.status()).toBe(200);
    await page.waitForTimeout(900);
    await page.screenshot({
      path: `${reportDir}/06-island-night-micro.png`,
      fullPage: false,
    });

    // Return to overview & switch Guiding Wind route + restore Auto real-clock mode
    await page.getByRole("button", { name: "返回总览", exact: true }).click();
    await page.getByRole("button", { name: "全岛", exact: true }).click();
    await page.waitForTimeout(450);

    const routeSummary = page.getByTestId("li-route-summary");
    await page.getByTestId("li-wind-preset-llm-engineering").click();
    await expect(routeSummary).toContainText("大模型工程");

    const [autoRes] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.url().endsWith("/api/star-map/exploration") &&
          r.request().method() === "PATCH",
      ),
      page.getByRole("button", { name: /跟随时间/ }).click(),
    ]);
    expect(autoRes.status()).toBe(200);

    // 7. Seamless switch to 11-Province World Archipelago and back to Living Island
    await page.getByRole("button", { name: "世界群岛 (11省)" }).click();
    await expect(
      page.locator('canvas[data-renderer="world-canvas"]'),
    ).toBeVisible({ timeout: 15000 });
    await page.getByRole("button", { name: "AI 活体岛" }).click();
    await expect(hudCanvas).toBeVisible({ timeout: 15000 });

    // 8. Mobile 390px responsiveness check (0 horizontal overflow)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(450);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
    await page.screenshot({
      path: `${reportDir}/07-island-mobile-390.png`,
      fullPage: false,
    });
  } else {
    // Reopen phase: verify PostgreSQL persistence across server restart
    const stateRes = await page.request.get("/api/star-map/exploration", {
      headers: { "X-Learning-User": userId },
    });
    expect(stateRes.status()).toBe(200);
    const st = await stateRes.json();
    expect(st.unlockedDomainIds).toContain("ai-agents");
    expect(st.mapTheme).toBe("auto");
    await expect(page.getByText("✓ 东麓云海已散开")).toBeVisible();
  }

  // API auth & multi-user isolation guards
  expect((await page.request.get("/api/star-map/exploration")).status()).toBe(
    403,
  );
  expect(errors).toEqual([]);
});
