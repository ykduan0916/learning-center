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

test("D89: 四战区迷雾渐进解锁、全岛连通多样式路网（河桥/木栈/石阶/渡船/索桥）与多地貌概念路径", async ({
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
    // 1. 0% Exploration Initial View: ~91% of courses (Zones 1, 2, 3) shrouded in regional cloud sea; ONLY Zone 0 (`AI 应用` Starter Cape) is sunlit!
    await page.screenshot({
      path: `${reportDir}/01-initial-85pct-fog.png`,
      fullPage: false,
    });

    // 2. Verify strict Server-Side Fog Gate at 0% progress: Zone 1, Zone 2, and Zone 3 ALL reject premature unlock with HTTP 403!
    for (const zone of [1, 2, 3] as const) {
      const denied = await page.request.patch("/api/star-map/exploration", {
        headers: { "X-Learning-User": userId },
        data: { unlockFogZone: { domainId: "ai-agents", zone } },
      });
      expect(denied.status()).toBe(403);
    }
    const deniedLegacy = await page.request.patch("/api/star-map/exploration", {
      headers: { "X-Learning-User": userId },
      data: { unlockEastRidge: true },
    });
    expect(deniedLegacy.status()).toBe(403);

    await atlasBtn.click();
    await expect(page.locator(".li-sheet")).toHaveAttribute("data-open", "true");
    await page.waitForTimeout(500);
    await expect(page.getByTestId("li-east-locked-card")).toBeVisible();
    await expect(page.getByTestId("li-fog-zone-row-1")).toBeVisible();
    await expect(page.getByTestId("li-fog-zone-row-2")).toBeVisible();
    await expect(page.getByTestId("li-fog-zone-row-3")).toBeVisible();
    await expect(page.getByTestId("li-unlock-zone-1")).toHaveCount(0);
    await expect(page.getByTestId("li-sync-east-btn")).toHaveCount(0);
    await expect(page.getByTestId("li-east-goto-prereq-btn")).toBeVisible();

    // Selecting a locked Wind Route MUST NOT disperse fog — opens the Locked Zone Inspect card instead!
    await page.getByTestId("li-wind-preset-llm-engineering").click();
    await page.waitForTimeout(500);
    await expect(page.getByTestId("li-east-locked-inspect")).toBeVisible();
    await page.screenshot({
      path: `${reportDir}/02-fog-locked-inspect.png`,
      fullPage: false,
    });

    // 3. Progressive Zone Unlocking:
    // Step 3a: Complete Lesson 1 of `AI 应用` -> Zone 1 becomes eligible (200), while Zone 2 & Zone 3 remain sealed (403)!
    const { randomUUID } = await import("node:crypto");
    const { mutateLearning } = await import("../../src/lib/learning/store");
    await mutateLearning(userId, {
      requestId: randomUUID(),
      operation: {
        type: "start",
        id: randomUUID(),
        unitId: "public-course-ai-foundations-1",
        goalId: null,
        acknowledgeInternal: true,
      },
    });
    await db.query(
      "UPDATE learning_sessions SET stage = 'outcome' WHERE user_id = $1",
      [userId],
    );

    const z2StillLocked = await page.request.patch("/api/star-map/exploration", {
      headers: { "X-Learning-User": userId },
      data: { unlockFogZone: { domainId: "ai-agents", zone: 2 } },
    });
    expect(z2StillLocked.status()).toBe(403);

    await page.goto("/star-map");
    await expect(hudCanvas).toBeVisible({ timeout: 15000 });
    await page.waitForTimeout(650);
    await atlasBtn.click();
    await page.waitForTimeout(450);
    const unlockZ1Btn = page.getByTestId("li-unlock-zone-1");
    await expect(unlockZ1Btn).toBeVisible();
    await expect(page.getByTestId("li-unlock-zone-2")).toHaveCount(0);
    await expect(page.getByTestId("li-sync-east-btn")).toHaveCount(0);
    const [z1Res] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.url().endsWith("/api/star-map/exploration") &&
          r.request().method() === "PATCH",
      ),
      unlockZ1Btn.click(),
    ]);
    expect(z1Res.status()).toBe(200);
    await page.waitForTimeout(1000);
    await page.getByRole("button", { name: "重置视角" }).click();
    await page.waitForTimeout(650);
    await page.screenshot({
      path: `${reportDir}/03a-zone1-unlocked-midlands.png`,
      fullPage: false,
    });

    // Step 3b: Complete Lessons 2 & 3 of `AI 应用` -> unlock Zone 2 & Zone 3 to reveal the 100% connected island-wide network!
    for (const unitId of [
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
    await page.waitForTimeout(650);

    // Unlock Zone 2 via UI
    await atlasBtn.click();
    await page.waitForTimeout(450);
    const unlockZ2Btn = page.getByTestId("li-unlock-zone-2");
    await expect(unlockZ2Btn).toBeVisible();
    const [z2Res] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.url().endsWith("/api/star-map/exploration") &&
          r.request().method() === "PATCH",
      ),
      unlockZ2Btn.click(),
    ]);
    expect(z2Res.status()).toBe(200);
    await page.waitForTimeout(550);

    // Unlock Zone 3 via UI
    await atlasBtn.click();
    await page.waitForTimeout(450);
    const syncBtn = page.getByTestId("li-sync-east-btn");
    await expect(syncBtn).toBeVisible();
    const [z3Res] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.url().endsWith("/api/star-map/exploration") &&
          r.request().method() === "PATCH",
      ),
      syncBtn.click(),
    ]);
    expect(z3Res.status()).toBe(200);
    await page.waitForTimeout(900);

    // Reset to 1.0x Full Island Overview: ALL 11 courses connected across stone bridges, coastal ferry sailboat, boardwalks, stairs, and snow trails!
    await page.getByRole("button", { name: "重置视角" }).click();
    await page.waitForTimeout(850);
    await page.screenshot({
      path: `${reportDir}/03b-full-connected-world-routes.png`,
      fullPage: false,
    });

    // Toggle `✦ 关系全景` constellation mode over full unlocked island
    await graphLensBtn.click();
    await expect(graphLensBtn).toHaveAttribute("data-active", "true");
    await page.waitForTimeout(650);
    await page.screenshot({
      path: `${reportDir}/03c-graph-panorama.png`,
      fullPage: false,
    });
    await graphLensBtn.click();
    await page.waitForTimeout(450);

    // 4. Open `Agent 工程` (Terraces & Cliff Stairways biome) -> inspect Meso L1->L2->L3 carved stairs & incoming/outgoing spurs
    await atlasBtn.click();
    await page.waitForTimeout(450);
    await page.getByTestId("li-course-item-agent-engineering").click();
    await page.waitForTimeout(950);
    await expect(page.getByText("知识关系", { exact: true })).toBeVisible();
    await expect(page.getByText("包含课节", { exact: true })).toBeVisible();
    await page.screenshot({
      path: `${reportDir}/04-course-cliff-stairs.png`,
      fullPage: false,
    });

    // 5a. Lesson Micro Biome 1: `AI 评测校准 · L1` -> River Causeway + Flowing Turquoise Creek + Arched Stone Bridge!
    await page.goto("/star-map?focus=lesson:public-course-ai-evaluation-1");
    await expect(hudCanvas).toBeVisible({ timeout: 15000 });
    await page.waitForTimeout(1150);
    await page.locator(".li-sheet-close").click();
    await page.waitForTimeout(550);
    await page.screenshot({
      path: `${reportDir}/05a-river-creek-stone-bridge.png`,
      fullPage: false,
    });

    // 5b. Lesson Micro Biome 2: `RAG 检索重排 · L2` -> Elevated Cedar Plank Boardwalk + Pine Groves + Forest Stream Bridge!
    await page.goto("/star-map?focus=lesson:public-course-rag-evidence-reranking-2");
    await expect(hudCanvas).toBeVisible({ timeout: 15000 });
    await page.waitForTimeout(1150);
    await page.locator(".li-sheet-close").click();
    await page.waitForTimeout(550);
    await page.screenshot({
      path: `${reportDir}/05b-forest-cedar-boardwalk.png`,
      fullPage: false,
    });

    // 5c. Lesson Micro Biome 3: `多智能体编排 · L1` -> Alpine Snow Trail + Glacier Crevasse + Swaying Rope Suspension Bridge + Fire Braziers!
    await page.goto("/star-map?focus=lesson:public-course-multi-agent-orchestration-safety-1");
    await expect(hudCanvas).toBeVisible({ timeout: 15000 });
    await page.waitForTimeout(1150);
    await page.locator(".li-sheet-close").click();
    await page.waitForTimeout(550);
    await page.screenshot({
      path: `${reportDir}/05c-alpine-crevasse-rope-bridge.png`,
      fullPage: false,
    });

    // 5d. Lesson Micro Biome 4: `结构化契约 · L3 间接提示注入攻防` -> 6 difficulty-ordered concepts along native upgraded road
    await page.goto("/star-map?focus=lesson:public-course-structured-prompt-contracts-3");
    await expect(hudCanvas).toBeVisible({ timeout: 15000 });
    await page.waitForTimeout(1150);
    await page.locator(".li-sheet-close").click();
    await page.waitForTimeout(550);
    await page.screenshot({
      path: `${reportDir}/05d-crossroads-6-concepts.png`,
      fullPage: false,
    });

    // 5e. Exact user-reported scene: `AI 应用 · L3 评测与失败归因` -> ONE unified upgraded background road, ZERO duplicate railroad track!
    await page.goto("/star-map?focus=lesson:public-course-ai-foundations-3");
    await expect(hudCanvas).toBeVisible({ timeout: 15000 });
    await page.waitForTimeout(1150);
    await page.locator(".li-sheet-close").click();
    await page.waitForTimeout(550);
    await page.screenshot({
      path: `${reportDir}/05e-ai-foundations-l3-unified-road.png`,
      fullPage: false,
    });

    // 6. Switch to `我的知识` -> stays on the unified hand-painted island
    await page.goto("/star-map");
    await expect(hudCanvas).toBeVisible({ timeout: 15000 });
    await page.waitForTimeout(600);
    await personalTab.click();
    await page.waitForTimeout(600);
    await expect(page).toHaveURL(/\/star-map\?layer=personal$/);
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

    // 7. Switch domain directly via Region Atlas (AI -> 软件与数据库 at 0% -> verify 93% initial fog + starter `编程` cape + 3 regional signal towers!)
    await atlasBtn.click();
    await page.waitForTimeout(450);
    await page.getByTestId("li-domain-item-software-databases").click();
    await expect(page).toHaveURL(/domain=software-databases/);
    await expect(hudCanvas).toBeVisible({ timeout: 15000 });
    await page.waitForTimeout(900);
    await page.screenshot({
      path: `${reportDir}/07-software-domain-initial-fog.png`,
      fullPage: false,
    });

    // Return to AI domain for mobile viewport verification
    await page.goto("/star-map");
    await expect(hudCanvas).toBeVisible({ timeout: 15000 });

    // 8. Mobile 390px responsiveness check (0 horizontal overflow)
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
    // Reopen phase: verify PostgreSQL persistence of all 3 unlocked fog zones + backup/restore survival
    const stateRes = await page.request.get("/api/star-map/exploration", {
      headers: { "X-Learning-User": userId },
    });
    expect(stateRes.status()).toBe(200);
    const st = await stateRes.json();
    expect(st.unlockedDomainIds).toContain("ai-agents");
    expect(st.unlockedFogTokens).toContain("zone:ai-agents:1");
    expect(st.unlockedFogTokens).toContain("zone:ai-agents:2");
    expect(st.unlockedFogTokens).toContain("zone:ai-agents:3");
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
