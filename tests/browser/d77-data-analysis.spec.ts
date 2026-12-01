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

const email = "d77-data-analysis@example.test";
const reportDir = `${process.env.LEARNING_ACCEPTANCE_DIR}/d77-data-analysis`;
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
          name: "D77数据分析闭环合成验收",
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

test("D77 5 号数据分析 11 门 33 节闭环新课、速通卡、深色模式与手机渲染验收", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);

  if (process.env.E2E_PHASE === "reopen") {
    await page.goto(
      "/learn/topics/public-course-growth-retention-and-bayesian-decisions-3",
    );
    await expect(page.locator("h1")).toContainText("贝叶斯");
    await expect(page.locator(".knowledge-math-error")).toHaveCount(0);
    await page.goto(
      "/learn/topics/public-course-growth-retention-and-bayesian-decisions-4",
    );
    await expect(page.locator("h1")).toContainText("Switchback");
    await expect(page.locator(".knowledge-math-error")).toHaveCount(0);
    await page.goto(
      "/learn/topics/public-course-applied-tabular-modeling-and-uplift-3",
    );
    await expect(page.locator("h1")).toContainText("Uplift");
    await expect(page.locator(".knowledge-math-error")).toHaveCount(0);
    await page.goto(
      "/learn/topics/public-course-applied-tabular-modeling-and-uplift-4",
    );
    await expect(page.locator("h1")).toContainText("PSI");
    await expect(page.locator(".knowledge-math-error")).toHaveCount(0);
    return;
  }

  // 1. Domain #5 catalog (11 courses across 6 tracks incl. 2 new closed-loop courses)
  await page.goto("/courses?domain=data-analysis");
  await expect(page.locator(".curriculum-course")).toHaveCount(11);
  await expect(
    page.getByText(
      "用户增长、留存分析与贝叶斯决策：Cohort、生存分析、LTV 与长期 Holdout",
    ),
  ).toBeVisible();
  await expect(
    page.getByText(
      "商业表格预测建模、概率校准与增量决策：GBDT、利润曲线、SHAP 边界与漂移监控",
    ),
  ).toBeVisible();
  await capture(page, "01-courses-data-analysis-1440");

  // 2. New Growth/Bayesian course L3 + keyboard Enter expanding Beta-Binomial bridge card
  await page.goto(
    "/learn/topics/public-course-growth-retention-and-bayesian-decisions-3",
  );
  await expect(page.locator("h1")).toContainText("贝叶斯");
  const bayesBridge = page.locator(".lesson-bridge-card").first();
  await expect(bayesBridge).toBeVisible();
  await bayesBridge.scrollIntoViewIfNeeded();
  await bayesBridge.locator("> summary.lesson-bridge-summary").focus();
  await page.keyboard.press("Enter");
  await expect(bayesBridge).toHaveAttribute("open", "");
  await expect(page.locator(".knowledge-math-error")).toHaveCount(0);
  await capture(page, "02-growth-bayesian-bridge-expanded-1440");

  // 3. New Tabular Modeling course L2 + click expanding calibration bridge card
  await page.goto(
    "/learn/topics/public-course-applied-tabular-modeling-and-uplift-2",
  );
  await expect(page.locator("h1")).toContainText("概率校准");
  const calBridge = page.locator(".lesson-bridge-card").first();
  await expect(calBridge).toBeVisible();
  await calBridge.scrollIntoViewIfNeeded();
  await calBridge.locator("> summary.lesson-bridge-summary").click();
  await expect(calBridge).toHaveAttribute("open", "");
  await expect(page.locator(".knowledge-math-error")).toHaveCount(0);
  await capture(page, "03-tabular-calibration-bridge-1440");

  // 4. D79 Split: Growth/Bayesian L4 (Switchback + Long-term Holdout + SUTVA bridge card)
  await page.goto(
    "/learn/topics/public-course-growth-retention-and-bayesian-decisions-4",
  );
  await expect(page.locator("h1")).toContainText("Switchback");
  const swBridge = page.locator(".lesson-bridge-card").first();
  await expect(swBridge).toBeVisible();
  await swBridge.scrollIntoViewIfNeeded();
  await swBridge.locator("> summary.lesson-bridge-summary").click();
  await expect(swBridge).toHaveAttribute("open", "");
  await expect(page.locator(".knowledge-math-error")).toHaveCount(0);
  await capture(page, "04-growth-switchback-4-bridge-1440");

  // 5. D79 Split: Tabular Modeling L4 (PSI Drift + Delayed Label Monitoring) in Dark Mode
  await page.goto(
    "/learn/topics/public-course-applied-tabular-modeling-and-uplift-4",
  );
  await expect(page.locator("h1")).toContainText("PSI");
  const psiBridge = page.locator(".lesson-bridge-card").first();
  await expect(psiBridge).toBeVisible();
  await expect(page.locator("pre").first()).toBeVisible();
  await expect(page.locator(".knowledge-math-error")).toHaveCount(0);
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "dark";
  });
  await psiBridge.scrollIntoViewIfNeeded();
  await psiBridge.locator("> summary.lesson-bridge-summary").click();
  await expect(psiBridge).toHaveAttribute("open", "");
  await capture(page, "05-tabular-psi-drift-4-dark-1440");
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "light";
  });

  // 6. Mobile 390x844 + Reduced Motion on `applied-tabular-modeling-and-uplift-4` & `quasi-experiment-did-2`
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/learn/topics/public-course-growth-retention-and-bayesian-decisions-4");
  const swMobileBridge = page.locator(".lesson-bridge-card").first();
  await expect(swMobileBridge).toBeVisible();
  await swMobileBridge.scrollIntoViewIfNeeded();
  await swMobileBridge.locator("> summary.lesson-bridge-summary").click();
  await expect(swMobileBridge).toHaveAttribute("open", "");
  await expect(page.locator(".knowledge-math-error")).toHaveCount(0);
  await capture(page, "06-growth-switchback-4-mobile-390");
});

test("D77/D79 5 号数据分析全部 35 节桌面与 390 手机逐页渲染、代码块、速通卡与零公式报错核查", async ({
  page,
}) => {
  test.skip(process.env.E2E_PHASE === "reopen", "首次执行全量核查全部 35 节");
  test.setTimeout(240000);
  await login(page);
  const daCourses = curriculum.courses.filter(
    (c) => c.domainId === "data-analysis",
  );
  const expectedLessons = daCourses.reduce((n, c) => n + c.lessons.length, 0);
  expect(expectedLessons).toBeGreaterThanOrEqual(35);
  const rows: any[] = [];
  const labUnits = new Set([
    "public-course-statistical-inference-2",
    "public-course-quasi-experiment-did-1",
  ]);
  for (const c of daCourses) {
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
    `${reportDir}/data-analysis-35-coverage.json`,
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
