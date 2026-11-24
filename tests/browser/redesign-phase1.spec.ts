import { test, expect, type Page } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { assertTestDatabase } from "../database-cleanup";

// 前端重设计 Phase-1（方向 A：阅读书桌＋观星台）真实视觉验收。
// 范围＝首页＋正文阅读＋共享外壳；合成隔离账号，不触碰正式数据。
const email = "redesign-phase1@example.test";
const report = `${process.env.LEARNING_ACCEPTANCE_DIR}/redesign-phase1`;
const lesson = "public-course-sql-foundations-1";
let db: typeof import("../../src/lib/db").pool;
let expected: { domains: number; courses: number; lessons: number };
const firstOnly = () =>
  test.skip(process.env.E2E_PHASE === "reopen", "视觉验收只在首轮检查");

const OBSERVATORY_BG = "rgb(11, 18, 32)"; // --bg #0b1220
const DESK_BG = "rgb(247, 248, 246)"; // --bg #f7f8f6
const OBSERVATORY_INK = "rgb(238, 242, 248)"; // --ink #eef2f8
const DESK_INK = "rgb(26, 34, 48)"; // --ink #1a2230
const STAR_NODE = "rgb(143, 211, 199)"; // --star-node #8fd3c7
const OLD_BLUE = "157, 204, 255"; // 已移除的 #9dccff 主按钮蓝

test.beforeAll(async () => {
  db = (await import("../../src/lib/db")).pool;
  await assertTestDatabase(
    db,
    new URL(process.env.DATABASE_URL!).pathname.slice(1),
  );
  await mkdir(report, { recursive: true });
  const row = (await db.query('SELECT id FROM "user" WHERE email=$1', [email]))
    .rows[0];
  if (!row && process.env.E2E_PHASE !== "reopen")
    await (
      await import("../../src/lib/auth")
    ).createAuth(true).api.signUpEmail({
      body: {
        name: "重设计Phase1合成",
        email,
        password: process.env.E2E_PASSWORD!,
      },
    });
  // 真实目录计数交叉核对：与首页 StarPreview 同一来源（readPathways），不写死。
  const { readPathways } = await import("../../src/lib/pathways/catalog");
  const paths = await readPathways();
  expected = {
    domains: new Set(paths.map((p) => p.domain)).size,
    courses: paths.length,
    lessons: paths.reduce((n, p) => n + p.lessons.length, 0),
  };
});
test.afterAll(async () => {
  await db.end();
});

async function login(page: Page) {
  await page.goto("/login");
  await page.getByLabel("邮箱", { exact: true }).fill(email);
  await page.getByLabel("密码", { exact: true }).fill(process.env.E2E_PASSWORD!);
  for (let attempt = 0; attempt < 3; attempt++) {
    const [response] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.url().endsWith("/api/auth/sign-in/email") &&
          r.request().method() === "POST",
      ),
      page.getByRole("button", { name: "登录", exact: true }).click(),
    ]);
    if (response.status() !== 429) break;
    const wait = Number(response.headers()["retry-after"] || 10);
    await page.waitForTimeout(Math.min(30, wait) * 1000 + 500);
  }
  await expect(page).toHaveURL(/\/(profile)?$/);
}
async function completeProfile(page: Page) {
  const current = await (await page.request.get("/api/profile")).json();
  const result = await page.request.put("/api/profile", {
    headers: { Origin: "http://127.0.0.1:3211" },
    data: {
      revision: current.revision,
      requestId: randomUUID(),
      profile: {
        ...current.profile,
        onboardingStep: 3,
        onboardingCompleted: true,
        background: "合成跨领域学习者",
        workExperience: "10+",
        goal: {
          ...current.profile.goal,
          topic: "知识建模",
          outcome: "为业务对象建立可查询的语义模型",
          familiarity: "read",
        },
      },
    },
  });
  expect(result.status()).toBe(200);
}
async function settle(page: Page) {
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(
    () =>
      new Promise<void>((r) =>
        requestAnimationFrame(() => requestAnimationFrame(() => r())),
      ),
  );
}
async function shot(page: Page, name: string, fullPage = true) {
  await settle(page);
  await page.screenshot({
    path: `${report}/${name}.png`,
    fullPage,
    animations: "disabled",
  });
}
const noOverflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

test("首页＝观星台深色面：星座签名＋真实计数＋青色主按钮", async ({ page }) => {
  firstOnly();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await login(page);
  await completeProfile(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await settle(page);

  // 深色观星台面：首页不声明 desk，body 背景为深色令牌。
  await expect(page.locator('main[data-surface="desk"]')).toHaveCount(0);
  const home = await page.evaluate(() => {
    const cs = getComputedStyle(document.body);
    const primary = document.querySelector(".study-primary") as HTMLElement;
    const pcs = getComputedStyle(primary);
    const block = document.querySelector(".constellation-block") as HTMLElement;
    const course = document.querySelector(".star-nodes .course") as SVGElement;
    return {
      bodyBg: cs.backgroundColor,
      primaryImage: pcs.backgroundImage,
      primaryColor: pcs.color,
      blockImage: getComputedStyle(block).backgroundImage,
      courseFill: getComputedStyle(course).fill,
      brandColor: getComputedStyle(
        document.querySelector(".site-brand") as HTMLElement,
      ).color,
    };
  });
  expect(home.bodyBg).toBe(OBSERVATORY_BG);
  expect(home.brandColor).toBe(OBSERVATORY_INK);
  // 主按钮＝共享青色渐变，旧蓝色覆写已移除。
  expect(home.primaryImage).toContain("linear-gradient");
  expect(home.primaryImage).toContain("143, 211, 199");
  expect(home.primaryImage).not.toContain(OLD_BLUE);
  // 星座签名：辉光背景＋令牌驱动星点颜色（首页唯一的大胆之处）。
  expect(home.blockImage).toContain("radial-gradient");
  expect(home.courseFill).toBe(STAR_NODE);

  // 真实目录计数：与 readPathways 同源，逐项核对，非写死。
  const counts = await page
    .locator(".star-note strong")
    .allTextContents();
  expect(counts.map((c) => Number(c.trim()))).toEqual([
    expected.domains,
    expected.courses,
    expected.lessons,
  ]);
  expect(expected.courses).toBeGreaterThan(0);
  await expect(
    page.locator('.constellation-head a[href="/star-map"]'),
  ).toHaveText(/进入星图/);
  // 外壳只出现一次。
  await expect(page.locator("header.site-header")).toHaveCount(1);
  await expect(page.locator("body > .header")).toHaveCount(0);

  const sizes: [number, number][] = [
    [1440, 900],
    [390, 844],
    [320, 568],
  ];
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    await settle(page);
    expect(await noOverflow(page), `首页 ${width} 横向溢出`).toBe(true);
    await shot(page, `home-${width}`);
  }
  expect(errors).toEqual([]);
  await writeFile(
    `${report}/home.json`,
    JSON.stringify({ home, expected, counts, errors }, null, 2),
  );
});

test("正文＝书桌浅色面：宋体正文＋外壳随面切换", async ({ page }) => {
  firstOnly();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await login(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/learn/topics/${lesson}`);
  await settle(page);

  await expect(page.locator('main[data-surface="desk"]')).toHaveCount(1);
  const desk = await page.evaluate(() => {
    const article = document.querySelector(".lesson-article") as HTMLElement;
    return {
      bodyBg: getComputedStyle(document.body).backgroundColor,
      articleFont: getComputedStyle(article).fontFamily,
      brandColor: getComputedStyle(
        document.querySelector(".site-brand") as HTMLElement,
      ).color,
      headerBg: getComputedStyle(
        document.querySelector("header.site-header") as HTMLElement,
      ).backgroundColor,
    };
  });
  expect(desk.bodyBg).toBe(DESK_BG);
  // 外壳（site-brand 用 --ink）随书桌 face 变深色文字，证明共享外壳换令牌。
  expect(desk.brandColor).toBe(DESK_INK);
  // 正文＝宋体（--font-body 在 desk 面覆写为 serif），不是无衬线。
  expect(desk.articleFont).toMatch(/Songti|Source Han Serif|Noto Serif|STSong/);
  await expect(page.locator("header.site-header")).toHaveCount(1);

  const sizes: [number, number][] = [
    [1440, 900],
    [390, 844],
    [320, 568],
  ];
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    await page.goto(`/learn/topics/${lesson}`);
    await settle(page);
    expect(await noOverflow(page), `正文 ${width} 横向溢出`).toBe(true);
    await shot(page, `reading-${width}`);
  }
  expect(errors).toEqual([]);
  await writeFile(
    `${report}/reading.json`,
    JSON.stringify({ desk, errors }, null, 2),
  );
});

test("共享外壳在首页与正文之间切换主题", async ({ page }) => {
  firstOnly();
  await login(page);
  await completeProfile(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  const probe = () =>
    page.evaluate(() => ({
      bodyBg: getComputedStyle(document.body).backgroundColor,
      brand: getComputedStyle(
        document.querySelector(".site-brand") as HTMLElement,
      ).color,
    }));
  await page.goto("/");
  await settle(page);
  const atHome = await probe();
  await page.goto(`/learn/topics/${lesson}`);
  await settle(page);
  const atReading = await probe();
  await page.goto("/");
  await settle(page);
  const backHome = await probe();
  expect(atHome).toEqual({ bodyBg: OBSERVATORY_BG, brand: OBSERVATORY_INK });
  expect(atReading).toEqual({ bodyBg: DESK_BG, brand: DESK_INK });
  expect(backHome).toEqual(atHome);
  await writeFile(
    `${report}/theme-switch.json`,
    JSON.stringify({ atHome, atReading, backHome }, null, 2),
  );
});

test("键盘焦点在主操作上可见", async ({ page }) => {
  firstOnly();
  await login(page);
  await completeProfile(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  await settle(page);
  await page.locator(".study-primary").scrollIntoViewIfNeeded();
  let found = false;
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press("Tab");
    if (
      await page.evaluate(() =>
        document.activeElement?.classList.contains("study-primary"),
      )
    ) {
      found = true;
      break;
    }
  }
  expect(found, "Tab 未能聚焦主操作").toBe(true);
  const focus = await page.evaluate(() => {
    const cs = getComputedStyle(document.activeElement as HTMLElement);
    return { outlineStyle: cs.outlineStyle, outlineWidth: cs.outlineWidth };
  });
  expect(focus.outlineStyle).toBe("solid");
  expect(parseFloat(focus.outlineWidth)).toBeGreaterThanOrEqual(2);
  await shot(page, "keyboard-focus", false);
  await writeFile(
    `${report}/keyboard.json`,
    JSON.stringify(focus, null, 2),
  );
});

test("减少动画时首页与正文均无运行动画", async ({ browser }) => {
  firstOnly();
  const context = await browser.newContext({ reducedMotion: "reduce" });
  const page = await context.newPage();
  await login(page);
  await completeProfile(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  await settle(page);
  const homeAnims = await page.evaluate(
    () => document.getAnimations().filter((a) => a.playState === "running").length,
  );
  await page.goto(`/learn/topics/${lesson}`);
  await settle(page);
  const readingAnims = await page.evaluate(
    () => document.getAnimations().filter((a) => a.playState === "running").length,
  );
  expect(homeAnims).toBe(0);
  expect(readingAnims).toBe(0);
  await writeFile(
    `${report}/reduced-motion.json`,
    JSON.stringify({ homeAnims, readingAnims }, null, 2),
  );
  await context.close();
});