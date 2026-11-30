import { test, expect, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { assertTestDatabase } from "../database-cleanup";

const email = "tutor-bot@example.test";
const password = process.env.E2E_PASSWORD!;
const evidence = process.env.LEARNING_ACCEPTANCE_DIR!;

test.beforeAll(async () => {
  const { pool } = await import("../../src/lib/db");
  await assertTestDatabase(
    pool,
    new URL(process.env.DATABASE_URL!).pathname.slice(1),
  );
  const { createAuth } = await import("../../src/lib/auth");
  try {
    const existing = (
      await pool.query('SELECT id FROM "user" WHERE email=$1', [email])
    ).rows[0];
    if (!existing && process.env.E2E_PHASE !== "reopen") {
      await createAuth(true).api.signUpEmail({
        body: { name: "小星助教验收", email, password },
      });
    }
  } finally {
    await pool.end();
  }
  await mkdir(evidence, { recursive: true });
});

async function login(page: Page) {
  await page.goto("/login");
  await page.getByLabel("邮箱", { exact: true }).fill(email);
  await page.getByLabel("密码", { exact: true }).fill(password);
  const submit = async () => {
    const [r] = await Promise.all([
      page.waitForResponse(
        (res) =>
          res.url().endsWith("/api/auth/sign-in/email") &&
          res.request().method() === "POST",
      ),
      page.getByRole("button", { name: "登录", exact: true }).click(),
    ]);
    return r;
  };
  let r = await submit();
  if (r.status() === 429) {
    const delay = Number(r.headers()["retry-after"] || 11);
    await page.waitForTimeout((delay + 0.2) * 1000);
    r = await submit();
  }
  expect(r.status()).toBe(200);
  await expect(page).toHaveURL(/\/(?:profile)?$/);
}

test("D70 / M3-08 side AI Tutor Bot on reader & workspace, Enter send, transparent context, real memory & help persistence", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") consoleErrors.push(m.text());
  });
  page.on("pageerror", (e) => pageErrors.push(String(e)));

  await login(page);

  if (process.env.E2E_PHASE === "reopen") {
    await page.goto("/memory");
    await expect(page.locator("body")).toContainText("跨源实体对齐基础");
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
    return;
  }

  // 0. Day-1 new-user quick-skip on /profile onboarding -> lands directly on / workbench
  await page.setViewportSize({ width: 1440, height: 900 });
  if (page.url().endsWith("/profile")) {
    const quickSkip = page.getByTestId("onboarding-quick-skip");
    await expect(quickSkip).toBeVisible();
    await page.screenshot({
      path: `${evidence}/00-onboarding-quick-skip.png`,
      animations: "disabled",
    });
    await quickSkip.click();
    await expect(page).toHaveURL(/\/$/, { timeout: 15_000 });
    await expect(page.getByTestId("home-starter-card")).toBeVisible();
  }

  // 1. Reader page: open cute robot FAB, verify transparent context bar, Enter to send, save to memory
  await page.goto(
    "/learn/topics/public-course-cross-system-identity-reconciliation-1",
  );
  await expect(page.getByTestId("tutor-bot-fab")).toBeVisible();
  await page.getByTestId("tutor-bot-fab").click();
  await expect(page.getByTestId("tutor-bot-drawer")).toBeVisible();

  await page.getByTestId("tutor-bot-ctx-toggle").click();
  await expect(page.getByTestId("tutor-bot-ctx-panel")).toBeVisible();
  await page.getByTestId("tutor-bot-ctx-toggle").click();

  const input = page.getByTestId("tutor-bot-input");
  await input.fill("为什么不能只靠名称相似度阈值来防止误合并？");
  await input.press("Enter");
  await expect(page.getByTestId("tutor-bot-messages")).toContainText("出处：", {
    timeout: 15_000,
  });

  await page.getByTestId("tbot-save-explanation").first().click();
  await expect(page.getByTestId("tbot-save-explanation").first()).toContainText(
    "已存为有效讲法",
  );
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: `${evidence}/01-reader-tutor-bot-light.png`,
    animations: "disabled",
  });

  // 2. Enter practice workspace: verify Socratic hint + honest help_recorded + dark mode
  await page.getByTestId("tutor-bot-minimize").click();
  await page.getByTestId("flab-enter-workspace-btn").click();
  await expect(page).toHaveURL(/\/learn\/session\/[a-f0-9-]+#practice/);

  await page.locator("#interpretation").fill("我打算直接把阈值提高到 0.75。");
  await page.getByTestId("tutor-bot-fab").click();
  await page.getByTestId("tutor-bot-ctx-toggle").click();
  await page.getByTestId("tutor-bot-attach-draft").check();
  await page.getByTestId("tutor-bot-ctx-toggle").click();
  await page.locator('[data-tbot-intent="review"]').click();

  await page.getByTestId("tutor-bot-input").fill("帮我检查一下这个思路有没有漏洞？");
  await page.getByTestId("tutor-bot-input").press("Enter");
  await expect(page.getByTestId("tutor-bot-messages")).toContainText(
    "已诚实记入本次工作区帮助记录",
    { timeout: 15_000 },
  );

  await page.getByRole("button", { name: /深色|浅色|切换主题/ }).click();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: `${evidence}/02-workspace-tutor-bot-dark.png`,
    animations: "disabled",
  });
  await page.getByRole("button", { name: /深色|浅色|切换主题/ }).click();

  // 3. Private note ("我的知识") Tutor Bot: verify single FAB (no global duplicate), default privacy protection & explicit opt-in
  await page.setViewportSize({ width: 1440, height: 900 });
  const meJson = (await (await page.request.get("/api/account/me")).json()) as {
    user: { id: string };
  };
  const domainId = crypto.randomUUID();
  const saveDomain = await page.request.post("/api/knowledge", {
    headers: {
      Origin: "http://127.0.0.1:3211",
      "X-Learning-User": meJson.user.id,
    },
    data: {
      requestId: crypto.randomUUID(),
      operation: {
        type: "domain.create",
        data: {
          id: domainId,
          title: "系统工程笔记",
          description: "执行计划与高并发缓存复盘",
        },
      },
    },
  });
  expect(saveDomain.status()).toBe(200);
  const noteId = crypto.randomUUID();
  const saveNote = await page.request.post("/api/knowledge", {
    headers: {
      Origin: "http://127.0.0.1:3211",
      "X-Learning-User": meJson.user.id,
    },
    data: {
      requestId: crypto.randomUUID(),
      operation: {
        type: "node.create",
        data: {
          id: noteId,
          domainId,
          title: "高并发缓存与索引复盘笔记",
          summary: "整理执行计划与缓存击穿防护边界",
          note: {
            id: crypto.randomUUID(),
            format: "markdown-math",
            formatVersion: 1,
            body: "绝密私有笔记正文：千万别只看平均延迟，要同时核对 P99 和回表 Filter 丢弃率。",
          },
          sources: [],
        },
      },
    },
  });
  expect(saveNote.status()).toBe(200);

  await page.goto(`/knowledge/${noteId}`);
  // Ensure GlobalTutorBot suppressed — strictly 1 FAB on page
  await expect(page.getByTestId("tutor-bot-fab")).toHaveCount(1);
  await page.getByTestId("tutor-bot-fab").click();
  await expect(page.getByTestId("tutor-bot-drawer")).toBeVisible();
  await expect(page.getByTestId("tutor-bot-drawer")).toContainText("笔记伴学");
  await expect(page.getByTestId("tutor-bot-ctx-toggle")).toContainText("未发送私密正文");

  // Default privacy send (attachNoteBody=false)
  await page.getByTestId("tutor-bot-input").fill("帮我梳理一下这篇笔记的结构要点");
  await page.getByTestId("tutor-bot-input").press("Enter");
  await expect(page.getByTestId("tutor-bot-messages")).toContainText(
    "默认隐私保护态（未发送笔记全文",
    { timeout: 15_000 },
  );

  // Explicit opt-in to attach private note body
  await page.getByTestId("tutor-bot-ctx-toggle").click();
  await page.getByTestId("tutor-bot-attach-note").check();
  await expect(page.getByTestId("tutor-bot-ctx-toggle")).toContainText("已授权正文");
  await page.getByTestId("tutor-bot-ctx-toggle").click();
  await page.locator('[data-tbot-intent="review"]').click();
  await page.getByTestId("tutor-bot-input").fill("帮我挑一下正文里的边界漏洞");
  await page.getByTestId("tutor-bot-input").press("Enter");
  await expect(page.getByTestId("tutor-bot-messages")).toContainText(
    "已结合你本次显式授权的笔记正文",
    { timeout: 15_000 },
  );
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: `${evidence}/04-knowledge-private-tutor-bot.png`,
    animations: "disabled",
  });

  // 4. Mobile 390x844 bottom-sheet zero overflow
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => window.scrollTo(0, 0));
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1,
    ),
  ).toBe(true);
  await page.screenshot({
    path: `${evidence}/03-workspace-tutor-bot-mobile-390.png`,
    animations: "disabled",
  });

  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
});
