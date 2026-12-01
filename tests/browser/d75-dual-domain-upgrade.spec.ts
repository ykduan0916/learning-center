import { test, expect, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { assertTestDatabase } from "../database-cleanup";

const email = "d75-dual-domain@example.test";
const reportDir = `${process.env.LEARNING_ACCEPTANCE_DIR}/d75-dual-domain`;
let db: typeof import("../../src/lib/db").pool;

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
    await (await import("../../src/lib/auth"))
      .createAuth(true)
      .api.signUpEmail({
        body: {
          name: "D75双域课纲合成验收",
          email,
          password: process.env.E2E_PASSWORD!,
        },
      });
  }
});

test.afterAll(async () => {
  await db.end();
});

async function login(page: Page) {
  await page.goto("/login");
  await page.getByLabel("邮箱", { exact: true }).fill(email);
  await page.getByLabel("密码", { exact: true }).fill(process.env.E2E_PASSWORD!);
  const [res] = await Promise.all([
    page.waitForResponse(
      (r) =>
        r.url().endsWith("/api/auth/sign-in/email") &&
        r.request().method() === "POST",
    ),
    page.getByRole("button", { name: "登录", exact: true }).click(),
  ]);
  expect(res.status()).toBe(200);
  await expect(page).toHaveURL(/\/(profile)?$/);
}

async function capture(page: Page, name: string, fullPage = false) {
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  await page.screenshot({
    path: `${reportDir}/${name}.png`,
    fullPage,
    animations: "disabled",
  });
  const overflowDiag = await page.evaluate(() => {
    const sw = document.documentElement.scrollWidth;
    const iw = window.innerWidth;
    if (sw <= iw + 1) return { ok: true, sw, iw, offenders: [] as string[] };
    const offenders: string[] = [];
    for (const el of document.querySelectorAll("*")) {
      const r = el.getBoundingClientRect();
      if (r.right > iw + 2) {
        offenders.push(`${el.tagName}.${el.className}(right=${Math.round(r.right)})`);
        if (offenders.length >= 6) break;
      }
    }
    return { ok: false, sw, iw, offenders };
  });
  expect(
    overflowDiag.ok,
    `horizontal overflow on ${name}: scrollWidth=${overflowDiag.sw} > innerWidth=${overflowDiag.iw}, offenders=${overflowDiag.offenders.join(", ")}`,
  ).toBe(true);
}

test("D75 6 号本体与 1 号 AI 新课程、双主线目录、可折叠速通卡与公式真机渲染验收", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);

  if (process.env.E2E_PHASE === "reopen") {
    // Reopen phase: verify newly published courses and D79 split 4th lessons still work cleanly after server restart
    await page.goto("/learn/topics/public-course-semantic-layer-and-enterprise-qa-1");
    await expect(page.locator("h1")).toContainText("Text-to-SQL");
    await expect(page.locator(".knowledge-math-error")).toHaveCount(0);
    await page.goto("/learn/topics/public-course-deep-learning-4");
    await expect(page.locator("h1")).toContainText("后训练");
    await expect(page.locator(".knowledge-math-error")).toHaveCount(0);
    await page.goto("/learn/topics/public-course-agent-memory-and-protocols-4");
    await expect(page.locator("h1")).toContainText("沙盒");
    await expect(page.locator(".knowledge-math-error")).toHaveCount(0);
    return;
  }

  // 1. Domain #6 Ontology course catalog (11 courses incl. new Semantic Layer QA)
  await page.goto("/courses?domain=ontology");
  await expect(
    page.getByText("业务语义层与精准问数：本体如何解决 Text-to-SQL 与口径灾难"),
  ).toBeVisible();
  await expect(
    page.getByText("图谱检索、Agent 记忆与操作型本体闭环：Action、LightRAG 与双时态记忆"),
  ).toBeVisible();
  await capture(page, "01-courses-ontology-1440");

  // 2. Domain #1 AI & Agent dual-track course catalog (11 courses incl. new Memory/MCP/A2A/Skills)
  await page.goto("/courses?domain=ai-agents");
  await expect(
    page.getByText("上下文工程、Agent 记忆与 MCP / A2A / Skills 协议生态"),
  ).toBeVisible();
  await expect(
    page.getByText("大模型推理引擎与量化部署：Prefill/Decode、KV Cache 与端侧加速"),
  ).toBeVisible();
  await capture(page, "02-courses-ai-agents-1440");

  // 3. Domain #6 brand-new Course #10 Lesson 1 (Semantic Layer & Text-to-SQL)
  await page.goto("/learn/topics/public-course-semantic-layer-and-enterprise-qa-1");
  await expect(page.locator("h1")).toContainText("Text-to-SQL");
  await expect(page.locator(".knowledge-math-error")).toHaveCount(0);
  await capture(page, "03-ontology-semantic-layer-1440");

  // 4. Domain #6 Lesson with Collapsible 10-Min Syntax Bridge Card (collapsed -> keyboard/click expand)
  await page.goto("/learn/topics/public-course-knowledge-modeling-2");
  const ontoBridge = page.locator(".lesson-bridge-card").first();
  await expect(ontoBridge).toBeVisible();
  await ontoBridge.scrollIntoViewIfNeeded();
  await expect(ontoBridge).not.toHaveAttribute("open", "");
  await capture(page, "04-ontology-bridge-collapsed-1440");
  const summary = ontoBridge.locator("> summary.lesson-bridge-summary");
  await summary.focus();
  await page.keyboard.press("Enter");
  await expect(ontoBridge).toHaveAttribute("open", "");
  await expect(ontoBridge.locator(".lesson-bridge-body")).toBeVisible();
  await ontoBridge.scrollIntoViewIfNeeded();
  await expect(page.locator(".knowledge-math-error")).toHaveCount(0);
  await capture(page, "05-ontology-bridge-expanded-1440");

  // 5. Domain #1 brand-new Course #5 Lesson 2 (MCP + Agent Skills) in Dark Mode
  await page.goto("/learn/topics/public-course-agent-memory-and-protocols-2");
  await expect(page.locator("h1")).toContainText("MCP");
  await expect(page.locator(".knowledge-math-error")).toHaveCount(0);
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "dark";
  });
  await capture(page, "06-ai-mcp-skills-dark-1440");
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "light";
  });

  // 6. Domain #1 Track B Math Collapsible Bridge Card + KaTeX + Mobile 390x844 + Reduced Motion
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/learn/topics/public-course-machine-learning-1");
  const mlBridge = page.locator(".lesson-bridge-card").first();
  await expect(mlBridge).toBeVisible();
  await mlBridge.locator("> summary.lesson-bridge-summary").click();
  await expect(mlBridge).toHaveAttribute("open", "");
  await expect(page.locator(".knowledge-math-error")).toHaveCount(0);
  await capture(page, "07-ai-ml-bridge-mobile-390");

  // 7. Domain #6 Optional Deep Dive Collapsible Card (`semantic-query-3`)
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/learn/topics/public-course-semantic-query-3");
  const optBridge = page.locator('.lesson-bridge-card[data-bridge-kind="optional"]');
  await expect(optBridge).toBeVisible();
  await optBridge.scrollIntoViewIfNeeded();
  await optBridge.locator("> summary.lesson-bridge-summary").click();
  await expect(optBridge).toHaveAttribute("open", "");
  await optBridge.scrollIntoViewIfNeeded();
  await expect(page.locator(".knowledge-math-error")).toHaveCount(0);
  await capture(page, "08-ontology-optional-bridge-1280");

  // 8. D79 Split: deep-learning-4 (Post-training SFT/RLHF/DPO/GRPO + Bradley-Terry bridge card)
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/learn/topics/public-course-deep-learning-4");
  await expect(page.locator("h1")).toContainText("后训练");
  const dpoBridge = page.locator(".lesson-bridge-card").first();
  await expect(dpoBridge).toBeVisible();
  await dpoBridge.scrollIntoViewIfNeeded();
  await dpoBridge.locator("> summary.lesson-bridge-summary").click();
  await expect(dpoBridge).toHaveAttribute("open", "");
  await expect(page.locator(".knowledge-math-error")).toHaveCount(0);
  await capture(page, "09-ai-deep-learning-4-dpo-bridge-1440");

  // 9. D79 Split: agent-memory-and-protocols-4 (Coding & Computer-Use Sandbox + bridge card)
  await page.goto("/learn/topics/public-course-agent-memory-and-protocols-4");
  await expect(page.locator("h1")).toContainText("沙盒");
  const sandboxBridge = page.locator(".lesson-bridge-card").first();
  await expect(sandboxBridge).toBeVisible();
  await sandboxBridge.scrollIntoViewIfNeeded();
  await sandboxBridge.locator("> summary.lesson-bridge-summary").click();
  await expect(sandboxBridge).toHaveAttribute("open", "");
  await expect(page.locator(".knowledge-math-error")).toHaveCount(0);
  await capture(page, "10-ai-agent-sandbox-4-bridge-1440");
});
