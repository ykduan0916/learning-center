import { test, expect, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { assertTestDatabase } from "../database-cleanup";

const email = "d76-software-db@example.test";
const reportDir = `${process.env.LEARNING_ACCEPTANCE_DIR}/d76-software-databases`;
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
          name: "D76软工数据库合成验收",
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

test("D76 2 号软件与数据库 14 门 52 节新课、可折叠速通卡、安全代码与手机渲染验收", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);

  if (process.env.E2E_PHASE === "reopen") {
    await page.goto("/learn/topics/public-course-database-internals-and-operations-1");
    await expect(page.locator("h1")).toContainText("B+树");
    await expect(page.locator(".knowledge-math-error")).toHaveCount(0);
    await page.goto("/learn/topics/public-course-distributed-systems-and-resilience-1");
    await expect(page.locator("h1")).toContainText("Raft");
    await expect(page.locator(".knowledge-math-error")).toHaveCount(0);
    return;
  }

  // 1. Domain #2 catalog (14 courses across 8 tracks incl. 2 new flagship courses)
  await page.goto("/courses?domain=software-databases");
  await expect(
    page.getByText("数据库内核、存储引擎与生产运维：B+树/LSM、MVCC/WAL 与多模演进"),
  ).toBeVisible();
  await expect(
    page.getByText("分布式系统、共识与高可用弹性工程：复制、Raft、Outbox/Saga 与 SRE 防护"),
  ).toBeVisible();
  await capture(page, "01-courses-software-db-1440");

  // 2. Brand-new DB Internals course + collapsible 8KB page bridge card (keyboard Enter)
  await page.goto("/learn/topics/public-course-database-internals-and-operations-1");
  await expect(page.locator("h1")).toContainText("B+树");
  const dbBridge = page.locator(".lesson-bridge-card").first();
  await expect(dbBridge).toBeVisible();
  await dbBridge.scrollIntoViewIfNeeded();
  await dbBridge.locator("> summary.lesson-bridge-summary").focus();
  await page.keyboard.press("Enter");
  await expect(dbBridge).toHaveAttribute("open", "");
  await expect(page.locator(".knowledge-math-error")).toHaveCount(0);
  await capture(page, "02-db-internals-bridge-expanded-1440");

  // 3. Brand-new Distributed Systems course + collapsible Raft bridge card
  await page.goto("/learn/topics/public-course-distributed-systems-and-resilience-1");
  await expect(page.locator("h1")).toContainText("Raft");
  const raftBridge = page.locator(".lesson-bridge-card").first();
  await expect(raftBridge).toBeVisible();
  await raftBridge.scrollIntoViewIfNeeded();
  await raftBridge.locator("> summary.lesson-bridge-summary").click();
  await expect(raftBridge).toHaveAttribute("open", "");
  await expect(page.locator(".knowledge-math-error")).toHaveCount(0);
  await capture(page, "03-distributed-raft-bridge-1440");

  // 4. Upgraded Application Security Lesson 3 (SQLi parameterized code!) in Dark Mode
  await page.goto("/learn/topics/public-course-application-security-3");
  await expect(page.locator("h1")).toContainText("SQL 注入");
  await expect(page.locator("pre").first()).toBeVisible();
  await expect(page.locator(".knowledge-math-error")).toHaveCount(0);
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "dark";
  });
  await page.locator("pre").first().scrollIntoViewIfNeeded();
  await capture(page, "04-security-sqli-code-dark-1440");
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "light";
  });

  // 5. Upgraded Frontend Applications Lesson 4 (Next.js App Router RSC + History API)
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/learn/topics/public-course-frontend-applications-4");
  await expect(page.locator("h1")).toContainText("Server Components");
  await expect(page.locator("pre").first()).toBeVisible();
  await expect(page.locator(".knowledge-math-error")).toHaveCount(0);
  await capture(page, "05-frontend-rsc-1280");

  // 6. Mobile 390x844 + Reduced Motion on `database-internals-and-operations-3` (zero-downtime + pgvector + DuckDB)
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/learn/topics/public-course-database-internals-and-operations-3");
  await expect(page.locator("h1")).toContainText("pgvector");
  await expect(page.locator(".knowledge-math-error")).toHaveCount(0);
  await capture(page, "06-db-pgvector-mobile-390");
});
