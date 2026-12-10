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

test("D89: 全屏活体游戏地图、立体悬浮目标、无连线纯风探索、关系全景与丝滑动效", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });

  await page.setViewportSize({ width: 1440, height: 860 });
  await login(page);
  await page.goto("/star-map");

  const glCanvas = page.locator('canvas[data-renderer="living-island-webgl"]');
  const hudCanvas = page.locator('canvas[data-renderer="living-island-hud"]');
  await expect(glCanvas).toBeVisible({ timeout: 15000 });
  await expect(hudCanvas).toBeVisible({ timeout: 15000 });
  await page.waitForTimeout(1000);

  // Strictly verify ZERO demo/debug copy, ZERO legacy views, ZERO native <select> dropdown, 100% fullscreen default
  await expect(
    page.getByText(
      /地形细节显影|风草微距|希卡星盘|四阶手绘活体地图|持久化同步进度|重置云海|跟随时间|世界群岛|全站星图/,
    ),
  ).toHaveCount(0);
  await expect(page.locator('canvas[data-renderer="world-canvas"]')).toHaveCount(0);
  await expect(page.locator("select")).toHaveCount(0);
  await expect(page.locator(".li-sheet")).toHaveAttribute("data-open", "false");

  const pubTab = page.getByRole("button", { name: "公共知识", exact: true });
  const personalTab = page.getByRole("button", { name: "我的知识", exact: true });
  const graphLensBtn = page.getByTestId("li-graph-lens-btn");
  const atlasBtn = page.getByTestId("li-atlas-btn");
  await expect(pubTab).toBeVisible();
  await expect(personalTab).toBeVisible();
  await expect(graphLensBtn).toBeVisible();
  await expect(atlasBtn).toBeVisible();

  if (process.env.E2E_PHASE !== "reopen") {
    // 1. 100% Fullscreen Exploration Overview (zero sidebar, zero lines, floating targets)
    await page.screenshot({
      path: `${reportDir}/01-fullscreen-explore.png`,
      fullPage: false,
    });

    // 1b. Pan island downward to inspect northern ocean perimeter (verify zero rectangular border seam!)
    await page.mouse.move(720, 420);
    await page.mouse.down();
    await page.mouse.move(720, 620, { steps: 10 });
    await page.mouse.up();
    await page.waitForTimeout(600);
    await page.screenshot({
      path: `${reportDir}/01b-pan-ocean-border.png`,
      fullPage: false,
    });
    await page.getByRole("button", { name: "重置视角" }).click();
    await page.waitForTimeout(550);

    // 2. Toggle `✦ 关系全景` -> dark slate constellation mode + inline legend appears
    await graphLensBtn.click();
    await expect(graphLensBtn).toHaveAttribute("data-active", "true");
    await page.waitForTimeout(650);
    await page.screenshot({
      path: `${reportDir}/02-graph-panorama.png`,
      fullPage: false,
    });
    await graphLensBtn.click();
    await page.waitForTimeout(450);

    // 3. Verify strict Fog Unlock Gate at 0% progress: fog MUST stay sealed until 3 West lessons are mastered!
    const deniedPatch = await page.request.patch("/api/star-map/exploration", {
      headers: { "X-Learning-User": userId },
      data: { unlockEastRidge: true },
    });
    expect(deniedPatch.status()).toBe(403);

    await atlasBtn.click();
    await expect(page.locator(".li-sheet")).toHaveAttribute("data-open", "true");
    await page.waitForTimeout(500);
    await expect(page.getByTestId("li-east-locked-card")).toBeVisible();
    await expect(page.getByTestId("li-sync-east-btn")).toHaveCount(0);
    await expect(page.getByTestId("li-east-goto-prereq-btn")).toBeVisible();

    // Trying an East Wind Route while locked MUST NOT clear fog — opens locked inspect card instead!
    await page.getByTestId("li-wind-preset-llm-engineering").click();
    await page.waitForTimeout(500);
    await expect(page.getByTestId("li-east-locked-inspect")).toBeVisible();
    await page.screenshot({
      path: `${reportDir}/02b-east-fog-locked.png`,
      fullPage: false,
    });

    // 3b. Complete West Ridge root course `AI 应用` (3 lessons -> outcome) to legitimately satisfy unlock condition!
    const { randomUUID } = await import("node:crypto");
    const { mutateLearning } = await import("../../src/lib/learning/store");
    for (const unitId of [
      "public-course-ai-foundations-1",
      "public-course-ai-foundations-2",
      "public-course-ai-foundations-3",
    ]) {
      await mutateLearning(userId, {
        requestId: randomUUID(),
        operation: {
          type: "start",
          id: randomUUID(),
          unitId,
          goalId: null,
          acknowledgeInternal: true,
        },
      });
    }
    await db.query(
      "UPDATE learning_sessions SET stage = 'outcome' WHERE user_id = $1",
      [userId],
    );

    await page.goto("/star-map");
    await expect(hudCanvas).toBeVisible({ timeout: 15000 });
    await page.waitForTimeout(700);

    // Now condition IS met -> Atlas shows unlock trigger -> PATCH succeeds (200) and disperses East Cloud Sea!
    await atlasBtn.click();
    await expect(page.locator(".li-sheet")).toHaveAttribute("data-open", "true");
    await page.waitForTimeout(500);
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
    await page.waitForTimeout(1100);
    await page.screenshot({
      path: `${reportDir}/03-east-unlocked.png`,
      fullPage: false,
    });

    // 4. Open Agent Engineering course -> verify graceful slide-out card + real lessons & Knowledge Relationships
    await atlasBtn.click();
    await page.waitForTimeout(450);
    await page.getByTestId("li-course-item-agent-engineering").click();
    await page.waitForTimeout(900);
    await expect(page.getByText("知识关系", { exact: true })).toBeVisible();
    await expect(page.getByText("包含课节", { exact: true })).toBeVisible();
    await page.screenshot({
      path: `${reportDir}/04-course-inspect.png`,
      fullPage: false,
    });

    // 5. Open Lesson 3 -> verify REAL concept chips (NO raw markdown "## 学完能做什么"!) + winding difficulty road
    await page.getByRole("button", { name: /停止条件与端到端评测/ }).click();
    await page.waitForTimeout(1100);
    await expect(page.getByText("核心知识概念（4）")).toBeVisible();
    await expect(page.getByRole("button", { name: "端到端评测", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "环境反馈", exact: true })).toBeVisible();
    await expect(page.getByText("学完能做什么")).toHaveCount(0);
    await page.screenshot({
      path: `${reportDir}/05-lesson-micro-concepts.png`,
      fullPage: false,
    });

    // 6. Click concept chip -> verify smooth cascade to concept detail & direct anchor link
    await page.getByRole("button", { name: "端到端评测", exact: true }).click();
    await expect(page.getByRole("link", { name: /阅读正文讲解/ })).toBeVisible();

    // 6b. Verify 6-concept difficulty road (`结构化契约 · L3 间接提示注入攻防`) — organic winding road, ZERO ring, ZERO title truncation!
    await page.goto("/star-map?focus=lesson:public-course-structured-prompt-contracts-3");
    await expect(hudCanvas).toBeVisible({ timeout: 15000 });
    await page.waitForTimeout(1200);
    await page.screenshot({
      path: `${reportDir}/05b-l3-injection-6-concepts.png`,
      fullPage: false,
    });

    // 6c. Verify 5-concept difficulty road (`结构化契约 · L1 CFG 约束解码`)
    await page.goto("/star-map?focus=lesson:public-course-structured-prompt-contracts-1");
    await expect(hudCanvas).toBeVisible({ timeout: 15000 });
    await page.waitForTimeout(1200);
    await page.screenshot({
      path: `${reportDir}/05c-cfg-5-concepts.png`,
      fullPage: false,
    });
    await page.goto("/star-map");
    await expect(hudCanvas).toBeVisible({ timeout: 15000 });
    await page.waitForTimeout(700);

    // 7. Switch to `我的知识` -> stays on the EXACT SAME unified hand-painted island
    await personalTab.click();
    await page.waitForTimeout(600);
    await expect(page).toHaveURL(/\/star-map\?layer=personal$/);
    await expect(hudCanvas).toBeVisible();
    await page.screenshot({
      path: `${reportDir}/06-personal-explore.png`,
      fullPage: false,
    });

    // Switch back to `公共知识`, test learning route switch via Region Atlas
    await pubTab.click();
    await page.waitForTimeout(450);
    await atlasBtn.click();
    await page.waitForTimeout(450);
    await page.getByTestId("li-wind-preset-llm-engineering").click();
    await expect(page.getByTestId("li-route-summary")).toContainText("大模型工程");

    // 8. Switch domain directly via Region Atlas (AI -> 软件与数据库)
    await atlasBtn.click();
    await page.waitForTimeout(450);
    await page.getByTestId("li-domain-item-software-databases").click();
    await expect(page).toHaveURL(/domain=software-databases/);
    await expect(hudCanvas).toBeVisible({ timeout: 15000 });
    await page.waitForTimeout(900);
    await page.screenshot({
      path: `${reportDir}/07-software-domain.png`,
      fullPage: false,
    });

    // Return to AI domain for mobile viewport verification
    await page.goto("/star-map");
    await expect(hudCanvas).toBeVisible({ timeout: 15000 });

    // 9. Mobile 390px responsiveness check (0 horizontal overflow)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(450);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
    await page.screenshot({
      path: `${reportDir}/08-mobile-390.png`,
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
    expect(st.eastRidgeUnlocked).toBe(true);

    await page.goto("/star-map?layer=personal");
    await expect(hudCanvas).toBeVisible({ timeout: 15000 });
    await expect(page.locator(".li-region-name")).toHaveText("我的知识");
  }

  expect((await page.request.get("/api/star-map/exploration")).status()).toBe(
    403,
  );
  expect(errors).toEqual([]);
});
