import { test, expect, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { assertTestDatabase } from "../database-cleanup";

const catalog = JSON.parse(
  readFileSync("content/curriculum/v1/catalog.json", "utf8"),
) as {
  courses: {
    id: string;
    domainId: string;
    trackId?: string;
    title: string;
    prerequisiteCourseIds: string[];
    lessons: { id: string; title: string }[];
  }[];
};

const tracksFile = JSON.parse(
  readFileSync("content/curriculum/v1/tracks.json", "utf8"),
) as { tracks: { id: string; domainId: string; courseIds: string[] }[] };

const linksFile = JSON.parse(
  readFileSync("content/curriculum/v1/lesson-links.json", "utf8"),
) as {
  links: {
    from: string;
    fromSection?: string;
    to: string;
    toSection?: string;
    kind: string;
  }[];
};

const email = "d87-lesson-guidance@example.test";
const reportDir = `${process.env.LEARNING_ACCEPTANCE_DIR}/d87-lesson-guidance`;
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
          name: "D87三层阅读引导验收",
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
}

async function seedLessonProgress(
  unitId: string,
  stage: "practice" | "outcome",
) {
  const { mutateLearning } = await import("../../src/lib/learning/store");
  const opened = await mutateLearning(userId, {
    requestId: crypto.randomUUID(),
    operation: {
      type: "start",
      id: crypto.randomUUID(),
      unitId,
      goalId: null,
      acknowledgeInternal: true,
    },
  });
  await db.query(
    "UPDATE learning_sessions SET stage = $1 WHERE id = $2 AND user_id = $3",
    [stage, opened.id, userId],
  );
}

test("D87 / M2-35 三层阅读引导：课首承接、小节延伸与锚点跳转、三态学习进度、课末进阶/回退与课程页对称区块", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);

  // 1. 找一节至少有 3 条跨单元延伸且含小节级推荐的非精编课节，用于验证三态学习进度与锚点跳转
  const { getCuratedLessonRewrite } = await import(
    "../../src/lib/learning/curated-rewrites"
  );
  const byLesson = new Map<string, typeof linksFile.links>();
  for (const l of linksFile.links) {
    if (!getCuratedLessonRewrite(l.from) && l.fromSection) {
      const list = byLesson.get(l.from) ?? [];
      list.push(l);
      byLesson.set(l.from, list);
    }
  }
  const richLessonEntry = [...byLesson.entries()].find(
    ([, list]) =>
      list.length >= 3 && list.some((x) => !!x.toSection && !getCuratedLessonRewrite(x.to)),
  ) ?? [...byLesson.entries()][0];
  expect(richLessonEntry, "lesson-links.json 应至少包含含小节级推荐的课节").toBeTruthy();

  const [richLessonId, richLinks] = richLessonEntry!;
  const distinctTargets = [...new Set(richLinks.map((x) => x.to))];
  if (distinctTargets.length >= 2) {
    await seedLessonProgress(distinctTargets[0]!, "outcome");
    await seedLessonProgress(distinctTargets[1]!, "practice");
  }

  // 打开该课节（桌面端）
  await page.goto(`/learn/topics/${richLessonId}`, { waitUntil: "networkidle" });
  await expect(page.getByTestId("section-extension-strip").first()).toBeVisible();
  await expect(page.getByTestId("lesson-continue-section")).toBeVisible();
  await expect(page.getByTestId("lesson-extensions-group")).toBeVisible();

  // 确认「继续学习」位于「读完了，动手试一次」之后
  const endBox = await page.locator(".lesson-reading-end").boundingBox();
  const contBox = await page.getByTestId("lesson-continue-section").boundingBox();
  expect(endBox && contBox && contBox.y > endBox.y).toBeTruthy();

  // 确认界面不显示推荐理由或关系类型标签
  const continueText = await page.getByTestId("lesson-continue-section").innerText();
  const stripText = await page.getByTestId("section-extension-strip").first().innerText();
  for (const forbidden of ["为什么推荐", "应用延伸", "视角对照", "可选补强", "非必修"]) {
    expect(continueText).not.toContain(forbidden);
    expect(stripText).not.toContain(forbidden);
  }

  // 确认左侧目录含小节延伸标记与「本节延伸」锚点
  await expect(page.locator(".lesson-desktop-contents .lesson-toc-ext-anchor")).toBeVisible();

  // 确认学习状态（未学 / 学过 / 已学完）区分与排序：已学完排在最后
  const extCards = page.getByTestId("lesson-extension-card");
  const cardCount = await extCards.count();
  expect(cardCount).toBeGreaterThan(0);
  expect(cardCount).toBeLessThanOrEqual(4);
  if (distinctTargets.length >= 3) {
    const statuses: string[] = [];
    for (let i = 0; i < cardCount; i++) {
      statuses.push((await extCards.nth(i).getAttribute("data-study-status")) ?? "");
    }
    expect(statuses).toContain("unstarted");
    expect(statuses).toContain("in_progress");
    expect(statuses).toContain("completed");
    expect(statuses.indexOf("unstarted")).toBeLessThan(statuses.indexOf("in_progress"));
    expect(statuses.indexOf("in_progress")).toBeLessThan(statuses.indexOf("completed"));
  }

  // 无横向溢出 + 截图（桌面端小节延伸 + 底部继续学习）
  const overflowDesktop = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflowDesktop).toBeLessThanOrEqual(2);

  await page.getByTestId("section-extension-strip").first().scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${reportDir}/01-desktop-section-strip.png` });

  await page.getByTestId("lesson-continue-section").scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${reportDir}/02-desktop-continue-three-states.png` });

  // 键盘焦点可达测试
  const firstExtLink = page.getByTestId("section-extension-strip").first().locator("a").first();
  await firstExtLink.focus();
  await expect(firstExtLink).toBeFocused();

  // 小节锚点精准跳转验证
  const anchorLink = richLinks.find((x) => x.toSection && !getCuratedLessonRewrite(x.to));
  if (anchorLink) {
    const targetLocator = page
      .locator(`a[href^="/learn/topics/${anchorLink.to}#chapter-"]`)
      .first();
    await expect(targetLocator).toBeVisible();
    const href = (await targetLocator.getAttribute("href"))!;
    const hash = href.split("#")[1]!;
    await targetLocator.click();
    await page.waitForURL(new RegExp(`/learn/topics/${anchorLink.to}#${hash}$`));
    const headingText = await page.locator(`#${hash}`).innerText();
    expect(headingText.trim()).toContain(anchorLink.toSection!.replace(/^【[^】]+】\s*/, "").slice(0, 8));
  }

  // 2. 进阶课第 1 节：顶部可关闭先修承接条
  const advCourse = catalog.courses.find((c) => c.prerequisiteCourseIds.length > 0)!;
  await page.goto(`/learn/topics/${advCourse.lessons[0]!.id}`, { waitUntil: "networkidle" });
  const banner = page.getByTestId("lesson-prereq-banner");
  await expect(banner).toBeVisible();
  await page.screenshot({ path: `${reportDir}/03-desktop-prereq-banner.png` });
  await banner.getByRole("button", { name: "关闭前置课程提示" }).click();
  await expect(banner).toHaveCount(0);

  // 3. 有后续进阶课的课程最后一节 → 显示「进阶下一门」
  const parentCourse = catalog.courses.find((c) =>
    catalog.courses.some((other) => other.prerequisiteCourseIds.includes(c.id)),
  )!;
  await page.goto(
    `/learn/topics/${parentCourse.lessons[parentCourse.lessons.length - 1]!.id}`,
    { waitUntil: "networkidle" },
  );
  await expect(page.getByTestId("lesson-progression-group")).toContainText("进阶下一门");

  // 4. 无后续进阶课但同子方向有其他非先修祖先课的最后一节 → 回退显示「同方向其他课」
  const byCourseId = new Map(catalog.courses.map((c) => [c.id, c]));
  const ancestorsOf = (id: string, seen = new Set<string>()): Set<string> => {
    for (const p of byCourseId.get(id)?.prerequisiteCourseIds ?? []) {
      if (!seen.has(p)) {
        seen.add(p);
        ancestorsOf(p, seen);
      }
    }
    return seen;
  };
  const successorSet = new Set(catalog.courses.flatMap((c) => c.prerequisiteCourseIds));
  const fallbackCourse = catalog.courses.find((c) => {
    if (successorSet.has(c.id) || !c.trackId) return false;
    const t = tracksFile.tracks.find((x) => x.id === c.trackId);
    const anc = ancestorsOf(c.id);
    return !!t && t.courseIds.some((id) => id !== c.id && !anc.has(id));
  });
  expect(fallbackCourse).toBeTruthy();
  await page.goto(
    `/learn/topics/${fallbackCourse!.lessons[fallbackCourse!.lessons.length - 1]!.id}`,
    { waitUntil: "networkidle" },
  );
  await expect(page.getByTestId("lesson-progression-group")).toContainText("同方向其他课");

  // 5. 课程页（/explore/[id]）：对称展示「学完这门课之后」，不干扰既有 .course-bridges
  await page.goto(`/explore/${parentCourse.id}`, { waitUntil: "networkidle" });
  await expect(page.getByTestId("course-after-guidance")).toBeVisible();
  await page.getByTestId("course-after-guidance").scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${reportDir}/04-desktop-course-after.png` });

  // 6. 390px 窄屏响应式验收（零横向溢出 + 截图）
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/learn/topics/${richLessonId}`, { waitUntil: "networkidle" });
  const overflowMobile = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflowMobile).toBeLessThanOrEqual(2);
  await page.getByTestId("section-extension-strip").first().scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${reportDir}/05-mobile-390-section-strip.png` });
  await page.getByTestId("lesson-continue-section").scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${reportDir}/06-mobile-390-continue.png` });
});
