import { test, expect, type Page, type BrowserContext } from "@playwright/test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { assertTestDatabase } from "../database-cleanup";
import type {
  LearningDetail,
  LearningOperation,
  LearningCatalog,
} from "../../src/lib/learning/schema";
const email = "experiment@example.test",
  otherEmail = "experiment-other@example.test",
  password = process.env.E2E_PASSWORD!,
  evidence = process.env.LEARNING_ACCEPTANCE_DIR!;
let owner = "",
  other = "";
test.beforeAll(async () => {
  const { pool } = await import("../../src/lib/db");
  await assertTestDatabase(
    pool,
    new URL(process.env.DATABASE_URL!).pathname.slice(1),
  );
  const { createAuth } = await import("../../src/lib/auth");
  try {
    for (const mail of [email, otherEmail]) {
      let u = (await pool.query('SELECT id FROM "user" WHERE email=$1', [mail]))
        .rows[0];
      if (!u && process.env.E2E_PHASE !== "reopen")
        u = (
          await createAuth(true).api.signUpEmail({
            body: { name: "代码实验合成验收", email: mail, password },
          })
        ).user;
      if (mail === email) owner = u.id;
      else other = u.id;
    }
  } finally {
    await pool.end();
  }
  await mkdir(evidence, { recursive: true });
});
async function login(page: Page, mail = email) {
  await page.goto("/login");
  await page.getByLabel("邮箱", { exact: true }).fill(mail);
  await page.getByLabel("密码", { exact: true }).fill(password);
  const submit = async () => {
    const [r] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.url().endsWith("/api/auth/sign-in/email") &&
          r.request().method() === "POST",
      ),
      page.getByRole("button", { name: "登录", exact: true }).click(),
    ]);
    return r;
  };
  let r = await submit();
  if (r.status() === 429) {
    const delay = Number(r.headers()["retry-after"] || 11);
    expect(delay).toBeLessThanOrEqual(60);
    await page.waitForTimeout((delay + 0.2) * 1000);
    r = await submit();
  }
  expect(r.status()).toBe(200);
  await expect(page).toHaveURL(/\/(?:profile)?$/);
  await page.goto("/learn");
}
async function detail(
  context: BrowserContext,
  id: string,
  user = owner,
): Promise<LearningDetail> {
  const r = await context.request.get(`/api/learning/${id}`, {
    headers: { "X-Learning-User": user },
  });
  expect(r.status()).toBe(200);
  return r.json();
}
async function catalog(context: BrowserContext): Promise<LearningCatalog> {
  const r = await context.request.get("/api/learning", {
    headers: { "X-Learning-User": owner },
  });
  expect(r.status()).toBe(200);
  return r.json();
}
async function api(
  context: BrowserContext,
  operation: LearningOperation,
  user = owner,
) {
  return context.request.post("/api/learning", {
    headers: { Origin: "http://127.0.0.1:3211", "X-Learning-User": user },
    data: { requestId: randomUUID(), operation },
  });
}
async function saved(page: Page) {
  await expect(page.locator(".learn-save [role=status]")).toHaveText(
    "已保存到账号",
    { timeout: 15000 },
  );
}
async function stage(page: Page, name: string) {
  await page
    .getByRole("navigation", { name: "学习步骤" })
    .getByRole("button", { name: new RegExp(name) })
    .click();
  await saved(page);
}
async function shot(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getTiming().iterations !== Infinity)
        .map((a) => a.finished.catch(() => {})),
    ),
  );
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  await page.screenshot({ path: `${evidence}/${name}.png`, fullPage: true });
}
async function start(page: Page, kind: "quant-cost" | "sales-discovery") {
  await page
    .locator(`.learn-choice.${kind}`)
    .getByRole("button", { name: "开始这次试学" })
    .click();
  await expect(page).toHaveURL(/\/learn\/session\/[a-f0-9-]+/);
  return new URL(page.url()).pathname.split("/").at(-1)!;
}
async function openCode(page: Page) {
  const panel = page.locator(".learn-code-experiment");
  if (!(await panel.getAttribute("open"))) {
    if (!(await panel.evaluate((e) => (e as HTMLDetailsElement).open)))
      await panel.locator("summary").first().click();
  }
}
async function execute(page: Page, code?: string, language?: "sql" | "python") {
  if (language)
    await page.getByLabel("使用语言", { exact: true }).selectOption(language);
  if (code !== undefined) await page.locator("#experiment-code").fill(code);
  await saved(page);
  await page.getByRole("button", { name: "运行代码", exact: true }).click();
  await expect(page.locator(".learn-code-result")).toBeVisible({
    timeout: 40000,
  });
  await expect(page.locator("iframe[title='独立计算环境']")).toHaveCount(0);
  await expect.poll(() => page.workers().length).toBe(0);
}
async function saveRun(page: Page) {
  await page.getByRole("button", { name: "保存这次运行", exact: true }).click();
  await expect(page.locator(".learn-code-result")).toHaveCount(0);
  await expect(page.locator(".learn-code-actions [role=status]")).toHaveText(
    "这次运行已保存到账号",
  );
  await saved(page);
}
test("SQL与Python：运行、明确保存、历史固定、重开与响应丢失", async ({
  page,
  context,
}) => {
  test.setTimeout(180000);
  page.on("dialog", (d) => d.accept());
  await login(page);
  if (process.env.E2E_PHASE === "reopen") {
    const data = JSON.parse(
      await readFile(".runtime/experiment-e2e.json", "utf8"),
    );
    await page.goto(`/learn/session/${data.id}`);
    await openCode(page);
    const d = await detail(context, data.id);
    expect(d.codeRuns).toHaveLength(2);
    expect(d.codeRuns.map((r) => r.provenance)).toEqual([
      "client_reported",
      "client_reported",
    ]);
    expect(d.draft.code?.sql).toContain("SELECT 987");
    await page.locator(".learn-code-history summary").first().click();
    await expect(page.locator(".learn-code-history")).toContainText("1020");
    await shot(page, "代码运行-重开读回");
    return;
  }
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const id = await start(page, "quant-cost");
  await stage(page, "练习");
  await openCode(page);
  await execute(page);
  await expect(page.locator(".learn-code-result")).toContainText("1080");
  await expect(page.locator(".learn-code-result")).toContainText("1020");
  expect((await detail(context, id)).codeRuns).toHaveLength(0);
  await shot(page, "SQL完成-尚未保存");
  // Editing after execution must not rewrite the original code attached to this result.
  await page.locator("#experiment-code").fill("SELECT 987 AS newer_draft;");
  await saved(page);
  await page.reload();
  await openCode(page);
  await expect(page.locator(".learn-code-result")).toContainText("1080");
  let lost = false;
  await page.route("**/api/learning", async (route) => {
    if (
      !lost &&
      route.request().method() === "POST" &&
      route.request().postDataJSON()?.operation?.type === "save-code-run"
    ) {
      lost = true;
      await route.fetch();
      await route.abort();
    } else await route.continue();
  });
  await page.getByRole("button", { name: "保存这次运行", exact: true }).click();
  await expect(page.getByText(/连接中断，结果尚未确认/)).toBeVisible();
  const beforeRetry = await detail(context, id);
  expect(beforeRetry.codeRuns).toHaveLength(1);
  await page.getByRole("button", { name: "重试原请求", exact: true }).click();
  await expect(page.locator(".learn-code-result")).toHaveCount(0);
  expect((await detail(context, id)).revision).toBe(beforeRetry.revision);
  expect((await detail(context, id)).codeRuns[0].report.code).toContain(
    "FROM strategies",
  );
  await page.unroute("**/api/learning");
  await execute(page, undefined, "python");
  await expect(page.locator(".learn-code-result")).toContainText("1080");
  await expect(page.locator(".learn-code-result")).toContainText("1020");
  await saveRun(page);
  await page.locator(".learn-code-history summary").first().click();
  await shot(page, "Python保存-完整记录");
  const d = await detail(context, id);
  expect(d.codeRuns).toHaveLength(2);
  expect(d.codeRuns[0].report.language).toBe("sql");
  expect(d.codeRuns[1].report.language).toBe("python");
  expect(d.codeRuns[0].dataset.sha256).toBe(
    d.content.experimentDataset?.sha256,
  );
  const exported = await context.request.get(`/api/learning/${id}?export=1`, {
    headers: { "X-Learning-User": owner },
  });
  expect(exported.status()).toBe(200);
  const file = await exported.json();
  expect(file.format).toBe("learning-center/learning-outcome");
  expect(file.record.codeRuns).toEqual(d.codeRuns);
  expect(file.record.draft.code).toEqual(d.draft.code);
  expect(errors).toEqual([]);
  await writeFile(".runtime/experiment-e2e.json", JSON.stringify({ id }), {
    mode: 0o600,
  });
});
test("运行边界：错误、超时、停止、输出限额、来源隔离与安全文本", async ({
  page,
  context,
}) => {
  test.skip(
    process.env.E2E_PHASE === "reopen",
    "只在初始阶段执行运行边界，重开由首项验证",
  );
  test.setTimeout(180000);
  page.on("dialog", (d) => d.accept());
  await login(page);
  const id = await start(page, "quant-cost");
  await stage(page, "练习");
  await openCode(page);
  await execute(page, "SELECT missing_column FROM strategies");
  await expect(page.locator(".learn-code-actions [role=status]")).toHaveText(
    "运行失败，代码已保留",
  );
  await saveRun(page);
  await execute(page, "SELECT SUM(SIN(i)) FROM range(10000000000) t(i)");
  await expect(page.locator(".learn-code-actions [role=status]")).toHaveText(
    "已超时，代码已保留",
  );
  await saveRun(page);
  await execute(page, "while True:\n    pass", "python");
  await expect(page.locator(".learn-code-actions [role=status]")).toHaveText(
    "已超时，代码已保留",
  );
  await saveRun(page);
  await page.locator("#experiment-code").fill("while True:\n    pass");
  await saved(page);
  await page.getByRole("button", { name: "运行代码", exact: true }).click();
  await expect(page.locator(".learn-code-actions [role=status]")).toHaveText(
    "正在计算…",
    { timeout: 30000 },
  );
  const frame = page
    .frames()
    .find((f) => f.url().startsWith("http://learning-runtime.localhost:3228"))!;
  expect(
    await frame.evaluate(() => {
      try {
        return parent.document.title;
      } catch {
        return "blocked";
      }
    }),
  ).toBe("blocked");
  expect(await frame.evaluate(() => document.cookie)).not.toContain(
    "better-auth",
  );
  await page.evaluate(() =>
    window.postMessage(
      {
        type: "result",
        result: { kind: "text", text: "forged", truncated: false },
      },
      location.origin,
    ),
  );
  await expect(page.locator(".learn-code-result")).toHaveCount(0);
  await page.getByRole("button", { name: "停止运行", exact: true }).click();
  await expect(page.locator(".learn-code-actions [role=status]")).toHaveText(
    "已停止，代码已保留",
  );
  await expect(page.locator("iframe[title='独立计算环境']")).toHaveCount(0);
  await saveRun(page);
  await execute(page, "SELECT * FROM range(1000)", "sql");
  await expect(page.locator(".learn-code-result tbody tr")).toHaveCount(100);
  await expect(page.locator(".learn-code-result")).toContainText("已截断");
  await execute(
    page,
    "SELECT -0.001::DECIMAL(10,3) AS n, 12345678901234567890.123456789::DECIMAL(38,9) AS n, 42 AS n, NULL AS empty_value",
    "sql",
  );
  expect(await page.locator(".learn-code-result td").allTextContents()).toEqual(
    ["-0.001", "12345678901234567890.123456789", "42", "NULL"],
  );
  await execute(page, "print('汉' * 30000)", "python");
  const text = await page.locator(".learn-code-result pre").textContent();
  expect(new TextEncoder().encode(text!).byteLength).toBe(60000);
  await expect(page.locator(".learn-code-result")).toContainText("已截断");
  const attempted: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("forbidden-probe")) attempted.push(r.url());
  });
  await execute(
    page,
    "from js import fetch\ntry:\n    await fetch('http://127.0.0.1:3211/api/profile?forbidden-probe=1')\n    print('UNEXPECTED')\nexcept Exception:\n    print('network blocked')\nprint('<img src=x onerror=alert(1)>')",
    "python",
  );
  await expect(page.locator(".learn-code-result")).toContainText(
    "network blocked",
  );
  await expect(page.locator(".learn-code-result img")).toHaveCount(0);
  expect(attempted).toEqual([]);
  await execute(page, "LOAD httpfs; SELECT 1;", "sql");
  await expect(page.locator(".learn-code-actions [role=status]")).toHaveText(
    "运行失败，代码已保留",
  );
  await shot(page, "运行限制-错误与历史");
  const d = await detail(context, id);
  expect(d.codeRuns.map((r) => r.report.status)).toEqual([
    "failed",
    "timed_out",
    "timed_out",
    "stopped",
  ]);
});
test("代码稿连续输入、会话恢复、归档保留与响应式真实检查", async ({
  page,
  context,
}) => {
  test.skip(process.env.E2E_PHASE === "reopen", "首项覆盖重开");
  test.setTimeout(180000);
  page.on("dialog", (d) => d.accept());
  await login(page);
  const id = await start(page, "quant-cost");
  await stage(page, "练习");
  await openCode(page);
  let release: (() => void) | undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let delayed = false;
  await page.route("**/api/learning", async (route) => {
    if (
      !delayed &&
      route.request().method() === "POST" &&
      route.request().postDataJSON()?.operation?.type === "save"
    ) {
      delayed = true;
      const r = await route.fetch();
      await held;
      await route.fulfill({ response: r });
    } else await route.continue();
  });
  await page.locator("#experiment-code").fill("SELECT 1;");
  await expect.poll(() => delayed).toBe(true);
  await page.locator("#experiment-code").fill("SELECT 222 AS retained;");
  release!();
  await saved(page);
  await page.unroute("**/api/learning");
  expect((await detail(context, id)).draft.code?.sql).toBe(
    "SELECT 222 AS retained;",
  );
  await execute(
    page,
    "SELECT 'A' AS strategy, 123456789.012345 AS very_long_result_value, 6 AS cost UNION ALL SELECT 'B', 987654321.123456, 6;",
  );
  await expect(page.locator(".learn-code-result td").nth(1)).toHaveText(
    "123456789.012345",
  );
  await expect(page.locator(".learn-code-result td").nth(4)).toHaveText(
    "987654321.123456",
  );
  const db = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    await assertTestDatabase(
      db,
      new URL(process.env.DATABASE_URL!).pathname.slice(1),
    );
    await db.query('DELETE FROM "session" WHERE "userId"=$1', [owner]);
  } finally {
    await db.end();
  }
  await page.getByRole("button", { name: "保存这次运行", exact: true }).click();
  await expect(page.getByRole("heading", { name: "欢迎回来" })).toBeVisible();
  await page.getByLabel("邮箱", { exact: true }).fill(email);
  await page.getByLabel("密码", { exact: true }).fill(password);
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await expect(page.locator(".learn-code-result")).toHaveCount(0);
  await saved(page);
  await page.locator(".learn-code-history summary").first().click();
  for (const width of [1440, 1024, 821, 820, 601, 600, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await shot(page, `代码实验-宽度${width}`);
  }
  const table = page
    .getByRole("region", { name: "代码运行输出，宽表可横向滚动" })
    .last();
  await table.scrollIntoViewIfNeeded();
  await table.focus();
  await page.keyboard.press("ArrowRight");
  await expect
    .poll(() => table.evaluate((e) => e.scrollLeft))
    .toBeGreaterThan(0);
  await page.screenshot({ path: `${evidence}/代码宽表-键盘横滚实际视窗.png` });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.locator("#experiment-code").focus();
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("button", { name: "运行代码", exact: true }),
  ).toBeFocused();
  await page.screenshot({ path: `${evidence}/代码实验-键盘焦点.png` });
  await page.getByRole("button", { name: "归档这次记录", exact: true }).click();
  await page.getByRole("button", { name: "确认归档", exact: true }).click();
  await expect(page.locator(".learn-save [role=status]")).toHaveText(
    "已归档，内容保留",
  );
  expect((await detail(context, id)).codeRuns).toHaveLength(1);
  await expect(page.locator("#experiment-code")).toBeDisabled();
  const d = await detail(context, id);
  expect(
    (
      await api(context, {
        type: "archive",
        id,
        revision: d.revision,
        archived: false,
      })
    ).status(),
  ).toBe(200);
  await page.reload();
  await openCode(page);
  await expect(page.locator("#experiment-code")).toBeEnabled();
  expect((await detail(context, id)).codeRuns).toHaveLength(1);
  const restored = await detail(context, id);
  const output = restored.codeRuns[0].report.output;
  expect(output?.kind).toBe("table");
  if (output?.kind === "table")
    expect(output.rows[0][1]).toBe("123456789.012345");
});
