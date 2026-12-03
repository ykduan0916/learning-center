import { test, expect, type Page } from "@playwright/test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { assertTestDatabase } from "../database-cleanup";

const curriculum = JSON.parse(
  readFileSync("content/curriculum/v1/catalog.json", "utf8"),
) as {
  courses: {
    id: string;
    domainId: string;
    title: string;
    lessons: { id: string; title: string }[];
  }[];
};

const email = "d80-quantitative@example.test";
const reportDir = `${process.env.LEARNING_ACCEPTANCE_DIR}/d80-quantitative`;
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
          name: "D80量化闭环合成验收",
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

test("D80 4 号量化与预测 10 门 40 节新课、双向折叠卡片、深色模式与手机渲染验收", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);

  if (process.env.E2E_PHASE === "reopen") {
    await page.goto(
      "/learn/topics/public-course-statistical-arbitrage-and-trend-strategies-2",
    );
    await expect(page.locator("h1")).toContainText("Kalman");
    await expect(page.locator(".knowledge-math-error")).toHaveCount(0);
    await page.goto(
      "/learn/topics/public-course-quant-risk-sizing-and-strategy-lifecycle-3",
    );
    await expect(page.locator("h1")).toContainText("退役");
    await expect(page.locator(".knowledge-math-error")).toHaveCount(0);
    return;
  }

  // 1. Domain #4 catalog (10 courses across 6 tracks incl. 2 new courses)
  await page.goto("/courses?domain=quantitative");
  await expect(page.locator(".curriculum-course")).toHaveCount(10);
  await expect(
    page.getByText(
      "统计套利、CTA 趋势、Carry 与波动率量化策略：跨范式核心收益来源建模",
    ),
  ).toBeVisible();
  await expect(
    page.getByText(
      "仓位几何、尾部生存与策略全生命周期治理：Kelly、动态熔断与模拟盘退役闭环",
    ),
  ).toBeVisible();
  await capture(page, "01-courses-quantitative-1440");

  // 2. New Stat-Arb L2 (Kalman Filter: BOTH fast bridge card via Enter AND optional deep-dive card via click)
  await page.goto(
    "/learn/topics/public-course-statistical-arbitrage-and-trend-strategies-2",
  );
  await expect(page.locator("h1")).toContainText("Kalman");
  const kalmanFast = page.locator('.lesson-bridge-card[data-bridge-kind="fast"]').first();
  await expect(kalmanFast).toBeVisible();
  await kalmanFast.scrollIntoViewIfNeeded();
  await kalmanFast.locator("> summary.lesson-bridge-summary").focus();
  await page.keyboard.press("Enter");
  await expect(kalmanFast).toHaveAttribute("open", "");
  await expect(page.locator(".knowledge-math-error")).toHaveCount(0);
  await capture(page, "02-quant-kalman-bridge-1440");

  const kalmanOpt = page.locator('.lesson-bridge-card[data-bridge-kind="optional"]').first();
  await expect(kalmanOpt).toBeVisible();
  await kalmanOpt.scrollIntoViewIfNeeded();
  await kalmanOpt.locator("> summary.lesson-bridge-summary").click();
  await expect(kalmanOpt).toHaveAttribute("open", "");
  await expect(page.locator(".knowledge-math-error")).toHaveCount(0);
  await capture(page, "03-quant-kalman-optional-deep-1440");

  // 3. Portfolio L4 (CVXPY & Boyd Multi-Period Convex Opt) in Dark Mode + optional KKT card
  await page.goto("/learn/topics/public-course-portfolio-research-4");
  await expect(page.locator("h1")).toContainText("CVXPY");
  const boydOpt = page.locator('.lesson-bridge-card[data-bridge-kind="optional"]').first();
  await expect(boydOpt).toBeVisible();
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "dark";
  });
  await boydOpt.scrollIntoViewIfNeeded();
  await boydOpt.locator("> summary.lesson-bridge-summary").click();
  await expect(boydOpt).toHaveAttribute("open", "");
  await expect(page.locator(".knowledge-math-error")).toHaveCount(0);
  await capture(page, "04-quant-boyd-cvxpy-dark-1440");
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "light";
  });

  // 4. New Risk & Lifecycle L3 (Paper Trading Reconciliation & 6-Ring Capstone) at 1280x800
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(
    "/learn/topics/public-course-quant-risk-sizing-and-strategy-lifecycle-3",
  );
  await expect(page.locator("h1")).toContainText("退役");
  await expect(page.locator("pre").first()).toBeVisible();
  await expect(page.locator(".knowledge-math-error")).toHaveCount(0);
  await capture(page, "05-quant-lifecycle-capstone-1280");

  // 5. Mobile 390x844 + Reduced Motion on Kelly Volatility Drag bridge card + KaTeX
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(
    "/learn/topics/public-course-quant-risk-sizing-and-strategy-lifecycle-1",
  );
  await expect(page.locator("h1")).toContainText("Kelly");
  const kellyBridge = page.locator(".lesson-bridge-card").first();
  await expect(kellyBridge).toBeVisible();
  await kellyBridge.scrollIntoViewIfNeeded();
  await kellyBridge.locator("> summary.lesson-bridge-summary").click();
  await expect(kellyBridge).toHaveAttribute("open", "");
  await expect(page.locator(".knowledge-math-error")).toHaveCount(0);
  await capture(page, "06-quant-kelly-mobile-390");
});

test("D80 4 号量化与预测全部 40 节桌面与 390 手机逐页渲染、代码块、折叠卡与零公式报错核查", async ({
  page,
}) => {
  test.skip(process.env.E2E_PHASE === "reopen", "首次执行全量核查全部 40 节");
  test.setTimeout(240000);
  await login(page);
  const qCourses = curriculum.courses.filter(
    (c) => c.domainId === "quantitative",
  );
  const expectedLessons = qCourses.reduce((n, c) => n + c.lessons.length, 0);
  expect(expectedLessons).toBe(40);
  const rows: any[] = [];
  const labUnits = new Set([
    "public-course-quant-validation-1",
    "public-course-alpha-factor-orthogonality-2",
  ]);
  for (const c of qCourses) {
    for (const l of c.lessons) {
      await page.setViewportSize({ width: 1440, height: 960 });
      await page.goto(`/learn/topics/${l.id}`);
      await expect(page.locator("h1").first()).toBeVisible();
      await expect(page.locator(".knowledge-math-error")).toHaveCount(0);
      const preCount = await page.locator(".study-reading pre").count();
      const labCount = await page.locator(".flab-card").count();
      if (labUnits.has(l.id)) {
        expect(labCount, `${l.id} 必须挂载交互实战实验室`).toBeGreaterThanOrEqual(
          1,
        );
      } else {
        expect(preCount, `${l.id} 必须含可执行代码块`).toBeGreaterThanOrEqual(1);
        const sourceLinks = await page
          .locator('.study-reading a[href^="http"]')
          .count();
        expect(sourceLinks, `${l.id} 必须含权威来源外链`).toBeGreaterThanOrEqual(
          1,
        );
      }
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth + 1,
        ),
        `${l.id} 桌面端横向溢出`,
      ).toBe(true);
      const bridgeCards = page.locator(".lesson-bridge-card");
      const bridgeCount = await bridgeCards.count();
      if (bridgeCount > 0) {
        const firstBridge = bridgeCards.first();
        await firstBridge.locator("> summary.lesson-bridge-summary").click();
        await expect(firstBridge).toHaveAttribute("open", "");
        await firstBridge.locator("> summary.lesson-bridge-summary").click();
      }
      await page.setViewportSize({ width: 390, height: 844 });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth + 1,
        ),
        `${l.id} 手机端 390px 横向溢出`,
      ).toBe(true);
      rows.push({
        lesson: l.id,
        pre: preCount,
        lab: labCount,
        bridges: bridgeCount,
        tables: await page.locator(".study-reading table").count(),
      });
    }
  }
  expect(rows).toHaveLength(expectedLessons);
  await writeFile(
    `${reportDir}/quantitative-40-coverage.json`,
    JSON.stringify(
      {
        source: JSON.parse(
          await readFile(".next-test/learning-source.json", "utf8"),
        ).fingerprint,
        rows,
      },
      null,
      2,
    ),
  );
});
