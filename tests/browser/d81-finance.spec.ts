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

const email = "d81-finance@example.test";
const reportDir = `${process.env.LEARNING_ACCEPTANCE_DIR}/d81-finance`;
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
          name: "D81金融投研合成验收",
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

test("D81 3 号金融与投资研究 9 门 34 节新课、双向折叠卡片、深色模式与手机渲染验收", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);

  if (process.env.E2E_PHASE === "reopen") {
    await page.goto(
      "/learn/topics/public-course-corporate-finance-capital-allocation-and-ma-1",
    );
    await expect(page.locator("h1")).toContainText("资本结构");
    await expect(page.locator(".knowledge-math-error")).toHaveCount(0);
    await page.goto(
      "/learn/topics/public-course-fixed-income-and-credit-analysis-1",
    );
    await expect(page.locator("h1")).toContainText("债券定价");
    await expect(page.locator(".knowledge-math-error")).toHaveCount(0);
    return;
  }

  // 1. Domain #3 catalog (9 courses across 5 tracks incl. 2 new courses)
  await page.goto("/courses?domain=finance");
  await expect(page.locator(".curriculum-course")).toHaveCount(9);
  await expect(
    page.getByText(
      "公司金融、资本配置与并购研究：资本结构、分红回购、M&A 与买方投研备忘录闭环",
    ),
  ).toBeVisible();
  await expect(
    page.getByText(
      "固定收益定价、利率曲线与信用分析：拔靴法、久期免疫、PD/LGD 利差与含权债",
    ),
  ).toBeVisible();
  await capture(page, "01-courses-finance-1440");

  // 2. New CorpFin L1 (MM Theorem & Optimal Capital Structure: fast bridge via Enter + optional deep via click)
  await page.goto(
    "/learn/topics/public-course-corporate-finance-capital-allocation-and-ma-1",
  );
  await expect(page.locator("h1")).toContainText("资本结构");
  const mmFast = page.locator('.lesson-bridge-card[data-bridge-kind="fast"]').first();
  await expect(mmFast).toBeVisible();
  await mmFast.scrollIntoViewIfNeeded();
  await mmFast.locator("> summary.lesson-bridge-summary").focus();
  await page.keyboard.press("Enter");
  await expect(mmFast).toHaveAttribute("open", "");
  await expect(page.locator(".knowledge-math-error")).toHaveCount(0);
  await capture(page, "02-finance-mm-bridge-1440");

  const mmOpt = page.locator('.lesson-bridge-card[data-bridge-kind="optional"]').first();
  await expect(mmOpt).toBeVisible();
  await mmOpt.scrollIntoViewIfNeeded();
  await mmOpt.locator("> summary.lesson-bridge-summary").click();
  await expect(mmOpt).toHaveAttribute("open", "");
  await expect(page.locator(".knowledge-math-error")).toHaveCount(0);
  await capture(page, "03-finance-mm-optional-deep-1440");

  // 3. Financial Risk L2 (Options & Greeks + BSM PDE optional card) in Dark Mode
  await page.goto("/learn/topics/public-course-financial-risk-2");
  await expect(page.locator("h1")).toContainText("期权");
  const bsmOpt = page.locator('.lesson-bridge-card[data-bridge-kind="optional"]').first();
  await expect(bsmOpt).toBeVisible();
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "dark";
  });
  await bsmOpt.scrollIntoViewIfNeeded();
  await bsmOpt.locator("> summary.lesson-bridge-summary").click();
  await expect(bsmOpt).toHaveAttribute("open", "");
  await expect(page.locator(".knowledge-math-error")).toHaveCount(0);
  await capture(page, "04-finance-bsm-greeks-dark-1440");
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "light";
  });

  // 4. New Buy-Side Investment Memo & Pre-Mortem Capstone at 1280x800
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(
    "/learn/topics/public-course-corporate-finance-capital-allocation-and-ma-4",
  );
  await expect(page.locator("h1")).toContainText("备忘录");
  await expect(page.locator("pre").first()).toBeVisible();
  await expect(page.locator(".knowledge-math-error")).toHaveCount(0);
  await capture(page, "05-finance-investment-memo-1280");

  // 5. Mobile 390x844 + Reduced Motion on Behavioral Finance Prospect Theory bridge card
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/learn/topics/public-course-asset-allocation-4");
  await expect(page.locator("h1")).toContainText("行为金融");
  const behBridge = page.locator(".lesson-bridge-card").first();
  await expect(behBridge).toBeVisible();
  await behBridge.scrollIntoViewIfNeeded();
  await behBridge.locator("> summary.lesson-bridge-summary").click();
  await expect(behBridge).toHaveAttribute("open", "");
  await expect(page.locator(".knowledge-math-error")).toHaveCount(0);
  await capture(page, "06-finance-behavioral-mobile-390");
});

test("D81 3 号金融与投资研究全部 34 节桌面与 390 手机逐页渲染、代码块、折叠卡与零公式报错核查", async ({
  page,
}) => {
  test.skip(process.env.E2E_PHASE === "reopen", "首次执行全量核查全部 34 节");
  test.setTimeout(240000);
  await login(page);
  const fCourses = curriculum.courses.filter(
    (c) => c.domainId === "finance",
  );
  const expectedLessons = fCourses.reduce((n, c) => n + c.lessons.length, 0);
  expect(expectedLessons).toBe(34);
  const rows: any[] = [];
  const labUnits = new Set([
    "public-course-valuation-research-1",
    "public-course-financial-risk-3",
  ]);
  for (const c of fCourses) {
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
    `${reportDir}/finance-34-coverage.json`,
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
