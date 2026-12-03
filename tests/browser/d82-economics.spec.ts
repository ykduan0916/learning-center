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

const email = "d82-economics@example.test";
const reportDir = `${process.env.LEARNING_ACCEPTANCE_DIR}/d82-economics`;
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
          name: "D82经济行研合成验收",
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

test("D82 7 号经济与行业研究 10 门 38 节新课、双向折叠卡片、深色模式与手机渲染验收", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);

  if (process.env.E2E_PHASE === "reopen") {
    await page.goto(
      "/learn/topics/public-course-game-theory-auctions-and-market-design-1",
    );
    await expect(page.locator("h1")).toContainText("纳什均衡");
    await expect(page.locator(".knowledge-math-error")).toHaveCount(0);
    await page.goto(
      "/learn/topics/public-course-applied-econometrics-and-policy-evaluation-3",
    );
    await expect(page.locator("h1")).toContainText("工具变量");
    await expect(page.locator(".knowledge-math-error")).toHaveCount(0);
    return;
  }

  // 1. Domain #7 catalog (10 courses across 6 tracks incl. 4 new courses)
  await page.goto("/courses?domain=economics");
  await expect(page.locator(".curriculum-course")).toHaveCount(10);
  await expect(
    page.getByText(
      "策略博弈、拍卖理论与双边市场设计：纳什均衡、动态承诺、VCG 与稳定匹配",
    ),
  ).toBeVisible();
  await expect(
    page.getByText(
      "实证经济学与政策因果评估：面板固定效应、工具变量、断点回归与合成控制",
    ),
  ).toBeVisible();
  await capture(page, "01-courses-economics-1440");

  // 2. Growth L1 (Solow-Swan + Romer: fast bridge via Enter + optional deep via click)
  await page.goto(
    "/learn/topics/public-course-economic-growth-business-cycles-and-labor-1",
  );
  await expect(page.locator("h1")).toContainText("索洛增长模型");
  const solowFast = page.locator('.lesson-bridge-card[data-bridge-kind="fast"]').first();
  await expect(solowFast).toBeVisible();
  await solowFast.scrollIntoViewIfNeeded();
  await solowFast.locator("> summary.lesson-bridge-summary").focus();
  await page.keyboard.press("Enter");
  await expect(solowFast).toHaveAttribute("open", "");
  await expect(page.locator(".knowledge-math-error")).toHaveCount(0);
  await capture(page, "02-econ-solow-bridge-1440");

  const romerOpt = page.locator('.lesson-bridge-card[data-bridge-kind="optional"]').first();
  await expect(romerOpt).toBeVisible();
  await romerOpt.scrollIntoViewIfNeeded();
  await romerOpt.locator("> summary.lesson-bridge-summary").click();
  await expect(romerOpt).toHaveAttribute("open", "");
  await expect(page.locator(".knowledge-math-error")).toHaveCount(0);
  await capture(page, "03-econ-romer-optional-deep-1440");

  // 3. Leontief Input-Output L2 optional card in Dark Mode
  await page.goto(
    "/learn/topics/public-course-industry-research-practice-and-sector-memos-2",
  );
  await expect(page.locator("h1")).toContainText("列昂惕夫");
  const ioOpt = page.locator('.lesson-bridge-card[data-bridge-kind="optional"]').first();
  await expect(ioOpt).toBeVisible();
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "dark";
  });
  await ioOpt.scrollIntoViewIfNeeded();
  await ioOpt.locator("> summary.lesson-bridge-summary").click();
  await expect(ioOpt).toHaveAttribute("open", "");
  await expect(page.locator(".knowledge-math-error")).toHaveCount(0);
  await capture(page, "04-econ-leontief-dark-1440");
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "light";
  });

  // 4. Sector Research Memo Capstone at 1280x800
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(
    "/learn/topics/public-course-industry-research-practice-and-sector-memos-3",
  );
  await expect(page.locator("h1")).toContainText("行业深度研究备忘录");
  await expect(page.locator("pre").first()).toBeVisible();
  await expect(page.locator(".knowledge-math-error")).toHaveCount(0);
  await capture(page, "05-econ-sector-memo-1280");

  // 5. Mobile 390x844 + Reduced Motion on Game Theory L1 fast bridge card
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(
    "/learn/topics/public-course-game-theory-auctions-and-market-design-1",
  );
  await expect(page.locator("h1")).toContainText("纳什均衡");
  const gameBridge = page.locator(".lesson-bridge-card").first();
  await expect(gameBridge).toBeVisible();
  await gameBridge.scrollIntoViewIfNeeded();
  await gameBridge.locator("> summary.lesson-bridge-summary").click();
  await expect(gameBridge).toHaveAttribute("open", "");
  await expect(page.locator(".knowledge-math-error")).toHaveCount(0);
  await capture(page, "06-econ-game-theory-mobile-390");
});

test("D82 7 号经济与行业研究全部 38 节桌面与 390 手机逐页渲染、代码块、折叠卡与零公式报错核查", async ({
  page,
}) => {
  test.skip(process.env.E2E_PHASE === "reopen", "首次执行全量核查全部 38 节");
  test.setTimeout(240000);
  await login(page);
  const eCourses = curriculum.courses.filter(
    (c) => c.domainId === "economics",
  );
  const expectedLessons = eCourses.reduce((n, c) => n + c.lessons.length, 0);
  expect(expectedLessons).toBe(38);
  const rows: any[] = [];
  for (const c of eCourses) {
    for (const l of c.lessons) {
      await page.setViewportSize({ width: 1440, height: 960 });
      await page.goto(`/learn/topics/${l.id}`);
      await expect(page.locator("h1").first()).toBeVisible();
      await expect(page.locator(".knowledge-math-error")).toHaveCount(0);
      const preCount = await page.locator(".study-reading pre").count();
      expect(preCount, `${l.id} 必须含可执行代码块`).toBeGreaterThanOrEqual(1);
      const sourceLinks = await page
        .locator('.study-reading a[href^="http"]')
        .count();
      expect(sourceLinks, `${l.id} 必须含权威来源外链`).toBeGreaterThanOrEqual(1);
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
        bridges: bridgeCount,
        tables: await page.locator(".study-reading table").count(),
      });
    }
  }
  expect(rows).toHaveLength(expectedLessons);
  await writeFile(
    `${reportDir}/economics-38-coverage.json`,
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
