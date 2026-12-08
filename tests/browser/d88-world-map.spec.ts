import { test, expect, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { assertTestDatabase } from "../database-cleanup";

const email = "d88-world-map@example.test";
const reportDir = `${process.env.LEARNING_ACCEPTANCE_DIR}/d88-world-map`;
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
          name: "D88开放世界知识大陆验收",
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
  await page.getByLabel("密码", { exact: true }).fill(process.env.E2E_PASSWORD!);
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

test("D88: 开放世界知识大陆常驻迷雾、出生点登塔同步、4 档缩放、三模式、夜色主题与持久化", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });

  await page.setViewportSize({ width: 1360, height: 820 });
  await login(page);
  await page.goto("/star-map?view=world");

  const canvas = page.locator('canvas[data-renderer="world-canvas"]');
  await expect(canvas).toBeVisible({ timeout: 15000 });
  await page.waitForTimeout(600);

  // Verify Fog of War has NO cheat toggle button on top bar!
  await expect(page.getByRole("button", { name: /全景透雾|迷雾：关/ })).toHaveCount(0);

  if (process.env.E2E_PHASE !== "reopen") {
    // Brand-new account must NOT hardcode software-databases unlocked; shows spawn picker!
    await expect(page.getByText("选择你的第一座起始主塔（出生点）")).toBeVisible();
    await page.screenshot({ path: `${reportDir}/01-new-user-fogged.png`, fullPage: false });

    // Unlock Software & AI provinces via Tower Sync (persisted to PostgreSQL)
    const swRow = page.locator(".wm-row-btn", { hasText: "软件与数据库" }).first();
    const [unlockRes] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.url().endsWith("/api/star-map/exploration") &&
          r.request().method() === "PATCH",
      ),
      swRow.getByRole("button", { name: "登塔同步" }).click(),
    ]);
    expect(unlockRes.status()).toBe(200);
    await page.waitForTimeout(1900);
    await page.screenshot({ path: `${reportDir}/02-tower-unlocked-day.png`, fullPage: false });

    // Verify 4-tier progressive zoom via zoom controls (zoom directly into unlocked Software province!)
    const badge = page.getByTestId("wm-zoom-badge");
    await page.getByRole("button", { name: "全图", exact: true }).click();
    await page.waitForTimeout(550);
    await expect(badge).toContainText("群岛");

    await swRow.getByRole("button", { name: "定位" }).click();
    await page.waitForTimeout(550);
    for (let k = 0; k < 3; k++) {
      await page.getByRole("button", { name: "放大地图" }).click();
      await page.waitForTimeout(360);
    }
    await expect(badge).toContainText(/课节|微距/);
    await page.screenshot({ path: `${reportDir}/03-zoom-lod2-lessons.png`, fullPage: false });

    // Mode 2: 插旗远征 (Expedition GPS)
    await page.getByRole("tab", { name: "插旗远征" }).click();
    await page.waitForTimeout(600);
    await expect(page.getByText("远征主线行程")).toBeVisible();
    await page.screenshot({ path: `${reportDir}/04-expedition-gps.png`, fullPage: false });

    // Mode 3: 概念地脉 (6 Cross-Continent Concept Ley-Lines)
    await page.getByRole("tab", { name: "概念地脉" }).click();
    await page.waitForTimeout(600);
    await expect(page.getByText("契约、边界与合规").first()).toBeVisible();
    await page.screenshot({ path: `${reportDir}/05-veins-day.png`, fullPage: false });

    // Switch to Night Atlas theme & return to Explore
    await page.getByRole("tab", { name: "探索与复苏" }).click();
    await page.getByRole("button", { name: "夜色海图" }).click();
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${reportDir}/06-night-atlas.png`, fullPage: false });

    // Accessible Knowledge List Dialog + Navigation to Course + Return
    await page.getByRole("button", { name: "知识列表", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "知识大陆目录列表" });
    await expect(dialog).toBeVisible();
    await dialog.getByLabel("搜索课程或行省").fill("数据库内核");
    await expect(dialog).toContainText("数据库内核");
    await dialog.getByRole("button", { name: "关闭", exact: true }).click();

    // Switch to personal star-map layer cleanly
    await page
      .getByRole("navigation", { name: "知识范围" })
      .getByRole("link", { name: "我的知识", exact: true })
      .click();
    await expect(page).toHaveURL(/\/star-map\?layer=personal$/);
    await page.goto("/star-map?view=world");
    await expect(canvas).toBeVisible();

    // Mobile 390px responsiveness check (zero horizontal overflow!)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(350);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
    await page.screenshot({ path: `${reportDir}/07-mobile-390.png`, fullPage: false });
  } else {
    // Reopen phase: verify PostgreSQL persistence across server restart!
    const stateRes = await page.request.get("/api/star-map/exploration", {
      headers: { "X-Learning-User": userId },
    });
    expect(stateRes.status()).toBe(200);
    const st = await stateRes.json();
    expect(st.spawnDomainId).toBe("software-databases");
    expect(st.unlockedDomainIds).toContain("software-databases");
    expect(st.mapTheme).toBe("night");
    await expect(page.getByText("已开图 1/11 省")).toBeVisible();
  }

  // API auth & multi-user isolation guards
  expect((await page.request.get("/api/star-map/exploration")).status()).toBe(403);
  const wrongUser = await page.request.patch("/api/star-map/exploration", {
    headers: { "X-Learning-User": "not-the-logged-in-user" },
    data: { unlockDomainId: "ai-agents" },
  });
  expect(wrongUser.status()).toBe(403);

  expect(errors).toEqual([]);
});
