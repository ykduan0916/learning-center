import { test, expect, type Page } from "@playwright/test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
const curriculum = JSON.parse(
  readFileSync("content/curriculum/v1/catalog.json", "utf8"),
) as {
  courses: {
    id: string;
    title: string;
    topic: string;
    domainId: string;
    keywords: string[];
    lessons: { id: string; title: string }[];
  }[];
};
import { contentDomains } from "../../src/lib/content-pipeline/domains";
import { assertTestDatabase } from "../database-cleanup";
const email = "curriculum-journey@example.test",
  report = `${process.env.LEARNING_ACCEPTANCE_DIR}/curriculum`;
let db: typeof import("../../src/lib/db").pool,
  owner = "";
const firstOnly = () =>
  test.skip(process.env.E2E_PHASE === "reopen", "另有实际应用重开读回");
test.beforeAll(async () => {
  db = (await import("../../src/lib/db")).pool;
  await assertTestDatabase(
    db,
    new URL(process.env.DATABASE_URL!).pathname.slice(1),
  );
  await mkdir(report, { recursive: true });
  let row = (await db.query('SELECT id FROM "user" WHERE email=$1', [email]))
    .rows[0];
  if (!row && process.env.E2E_PHASE !== "reopen")
    row = (
      await (
        await import("../../src/lib/auth")
      )
        .createAuth(true)
        .api.signUpEmail({
          body: {
            name: "课程流程合成验收",
            email,
            password: process.env.E2E_PASSWORD!,
          },
        })
    ).user;
  owner = row.id;
});
test.afterAll(async () => {
  await db.end();
});
async function login(page: Page) {
  await page.goto("/login");
  await page.getByLabel("邮箱", { exact: true }).fill(email);
  await page
    .getByLabel("密码", { exact: true })
    .fill(process.env.E2E_PASSWORD!);
  for (let n = 0; n < 2; n++) {
    const [r] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.url().endsWith("/api/auth/sign-in/email") &&
          r.request().method() === "POST",
      ),
      page.getByRole("button", { name: "登录", exact: true }).click(),
    ]);
    if (r.status() === 429 && !n) {
      const seconds = Number(r.headers()["retry-after"] || 11);
      expect(seconds).toBeLessThanOrEqual(60);
      await page.waitForTimeout((seconds + 0.2) * 1000);
      continue;
    }
    expect(r.status()).toBe(200);
    break;
  }
  await expect(page).toHaveURL(/\/(profile)?$/);
}
async function shot(page: Page, name: string, fullPage = true) {
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  await page.screenshot({
    path: `${report}/${name}.png`,
    fullPage,
    animations: "disabled",
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
}
async function profile(
  page: Page,
  topic: string,
  familiarity: "new" | "deeper" = "new",
) {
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
          topic,
          outcome: `系统学习${topic}并完成可解释的判断`,
          familiarity,
        },
      },
    },
  });
  expect(result.status()).toBe(200);
}
async function graph(page: Page) {
  const r = await page.request.get("/api/star-map?layer=public", {
    headers: { "X-Learning-User": owner },
  });
  expect(r.status()).toBe(200);
  return r.json();
}
test("17领域目录可选、量化与本体/AI独立；初学者从基础课进入", async ({
  page,
}) => {
  firstOnly();
  test.setTimeout(120000);
  await login(page);
  await profile(page, "知识建模");
  await page.goto("/");
  await page.setViewportSize({ width: 1440, height: 960 });
  // D71：首页已升级为个人学习工作台，空白账号仅呈现中性起步入口，完整目录在“课程”页（下方单独核对）。
  await expect(page.locator(".curriculum-course")).toHaveCount(0);
  await expect(page.getByTestId("home-workbench")).toBeVisible();
  await expect(page.getByTestId("home-starter-card")).toBeVisible();
  await expect(page.getByTestId("home-workbench")).toHaveCSS("opacity", "1");
  await shot(page, "01-首页", false);
  await page.setViewportSize({ width: 320, height: 800 });
  await shot(page, "01b-首页手机", false);
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto("/courses");
  await expect(page.locator(".course-domain-overview article")).toHaveCount(17);
  for (const d of contentDomains) {
    await page.getByRole("button", { name: d.title, exact: true }).click();
    await expect(page.locator(".curriculum-course")).toHaveCount(
      curriculum.courses.filter((c) => c.domainId === d.id).length,
    );
  }
  await page.getByRole("button", { name: "量化与预测", exact: true }).click();
  await shot(page, "02-量化目录");
  await page.getByRole("button", { name: "全部领域", exact: true }).click();
  await page.getByRole("searchbox", { name: "搜索课程" }).fill("本体");
  const ontologySearchCount = await page.locator(".curriculum-course").count();
  expect(ontologySearchCount).toBeGreaterThanOrEqual(2);
  expect(ontologySearchCount).toBeLessThan(curriculum.courses.length);
  await page.locator('a[href="/explore/ontology-engineering"]').click();
  await expect(page.locator(".course-bridges a")).toHaveAttribute(
    "href",
    "/explore/knowledge-modeling",
  );
  await expect(
    page.getByRole("radio", { name: "补齐基础", exact: true }),
  ).toBeChecked();
  await expect(page.getByText("本次安排 6 节", { exact: true })).toBeVisible();
  await page.locator(".course-bridges a").click();
  await expect(page.locator(".course-module-list > li").first()).toContainText(
    "记录",
  );
  await shot(page, "03-基础课程");
  await page.setViewportSize({ width: 390, height: 844 });
  await shot(page, "04-课程手机", false);
  await page
    .locator(".course-module-list > li")
    .last()
    .scrollIntoViewIfNeeded();
  await shot(page, "04b-课程手机末模块", false);
  await page.goto("/courses");
  await shot(page, "05-目录手机");
});
test("课程起点诊断保存、独立原答及首页接续，同主题之外不擅自跳课", async ({
  page,
}) => {
  firstOnly();
  test.setTimeout(150000);
  await login(page);
  await profile(page, "量化验证", "deeper");
  await page.goto("/explore/knowledge-modeling");
  await expect(
    page.getByRole("radio", { name: "补齐基础", exact: true }),
  ).toBeChecked();
  await page.goto("/explore/quant-validation");
  await expect(
    page.getByRole("radio", { name: "深入强化", exact: true }),
  ).toBeChecked();
  await expect(page.locator(".course-diagnostic fieldset")).toHaveCount(6);
  await expect(page.getByText("本次安排 7 节", { exact: true })).toBeVisible();
  await page.goto("/explore/knowledge-modeling");
  await page.getByRole("radio", { name: "进入应用", exact: true }).check();
  const pack = JSON.parse(
    await readFile(
      "content/curriculum/v1/lessons/public-course-knowledge-modeling-1.json",
      "utf8",
    ),
  );
  const check = page.locator(".course-diagnostic fieldset").first();
  await check
    .getByRole("radio")
    .nth((pack.entryCheck.correctIndex + 1) % 3)
    .check();
  await expect(page.getByText("建议补学这一节", { exact: true })).toBeVisible();
  await expect(page.getByText("本次安排 3 节", { exact: true })).toBeVisible();
  await check.getByRole("radio").nth(pack.entryCheck.correctIndex).check();
  await expect(page.getByText("本次安排 2 节", { exact: true })).toBeVisible();
  await shot(page, "06-诊断与暂时跳过");
  await page
    .getByRole("button", { name: "保存起点，开始学习", exact: true })
    .click();
  await expect(page).toHaveURL(/\/learn\/session\/[^/]+$/);
  const id = page.url().split("/").pop()!;
  await page
    .getByLabel("现在的想法（不确定也可以）")
    .fill("课程验收原答：关系需要明确方向、对象和来源，单独同名不够。");
  await page.getByRole("button", { name: "记录这个起点", exact: true }).click();
  await expect(
    page.getByText("这次原答已保存；后续修改不会覆盖它。", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "进入讲解", exact: true }).click();
  await expect(page.locator(".learn-lesson")).toBeVisible();
  await page.getByRole("button", { name: "继续：练习", exact: true }).click();
  await expect(page.locator(".learn-task pre code")).toBeVisible();
  await expect(page.locator(".knowledge-math-error")).toHaveCount(0);
  await page.locator(".learn-task").scrollIntoViewIfNeeded();
  await shot(page, "06b-练习代码排版", false);
  await page
    .getByLabel("你的练习答案与判断依据")
    .fill(
      "课程验收练习：先写来源记录与对象的区分，再检查谓词方向和事实的出处。",
    );
  await page.getByRole("button", { name: "记录这次练习", exact: true }).click();
  await expect(
    page.getByText("这次原答已保存；后续修改不会覆盖它。", { exact: true }),
  ).toBeVisible();
  await page.goto("/");
  await expect(page.getByTestId("home-continue-card")).toBeVisible();
  await expect(
    page.getByTestId("home-continue-card").getByRole("link", {
      name: /继续学习/,
    }),
  ).toHaveAttribute("href", `/learn/session/${id}`);
  await shot(page, "07-首页当前课程", false);
  await page.goto("/explore/knowledge-modeling");
  await expect(
    page.getByRole("radio", { name: "进入应用", exact: true }),
  ).toBeChecked();
  await expect(
    page.getByRole("link", { name: "继续这门课", exact: true }),
  ).toBeVisible();
  await writeFile(
    `${report}/saved-journey.json`,
    JSON.stringify({ recordId: id }),
  );
});
test("全量课程与站内教材动态打开、公式/目录/手机布局核查", async ({
  page,
}) => {
  firstOnly();
  test.setTimeout(900000);
  await login(page);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const rows: any[] = [];
  const totalExpectedLessons = curriculum.courses.reduce(
    (n, c) => n + c.lessons.length,
    0,
  );
  for (const [index, c] of curriculum.courses.entries()) {
    await page.setViewportSize({ width: 1440, height: 960 });
    const r = await page.goto(`/explore/${c.id}`);
    expect(r!.status()).toBe(200);
    await expect(page.locator(".course-module-list > li")).toHaveCount(
      c.lessons.length,
    );
    if (index < 24 || index % 4 === 0) {
      await shot(page, `course-${c.id}`, false);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(
      page.locator(".course-module-list > li").first(),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    for (const [lIdx, l] of c.lessons.entries()) {
      const pack = JSON.parse(
        await readFile(`content/curriculum/v1/lessons/${l.id}.json`, "utf8"),
      );
      const shouldFullBrowserVerify = index < 44 || lIdx === 0;
      if (!shouldFullBrowserVerify) {
        const res = await page.request.get(`/learn/topics/${l.id}`);
        expect(res.status()).toBe(200);
        rows.push({
          course: c.id,
          lesson: l.id,
          status: res.status(),
          chapters: pack.concepts.length,
          math: 0,
        });
        continue;
      }
      const response = await page.goto(`/learn/topics/${l.id}`);
      expect(response!.status()).toBe(200);
      await expect(page.locator("h1")).toHaveText(pack.snapshot.unit.title);
      await expect(page.locator(".knowledge-math-error")).toHaveCount(0);
      expect(await page.locator(".study-reading").innerText()).not.toContain(
        "待生成",
      );
      await expect(
        page.getByRole("navigation", { name: "课程位置" }),
      ).toContainText(c.title);
      const links = await page
        .locator(".lesson-mobile-contents a")
        .evaluateAll((as) => as.map((a) => a.getAttribute("href")));
      for (const a of links) {
        if (a?.startsWith("#"))
          expect(await page.locator(`[id="${a.slice(1)}"]`).count()).toBe(1);
      }
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      if (index < 18) {
        await shot(page, `mobile-${l.id}`, false);
      }
      await page.setViewportSize({ width: 1440, height: 960 });
      await expect(page.locator("header.site-header")).toHaveCount(1);
      if (index < 18) {
        await shot(page, `lesson-${l.id}`, false);
      }
      if (index % 8 === 0 && lIdx === 0) {
        await page.locator(".study-reading h2").nth(2).scrollIntoViewIfNeeded();
        await shot(page, `body-${l.id}`, false);
      }
      rows.push({
        course: c.id,
        lesson: l.id,
        status: response!.status(),
        chapters: links.length,
        math: await page.locator(".knowledge-math-output").count(),
      });
      await page.setViewportSize({ width: 390, height: 844 });
    }
  }
  expect(rows).toHaveLength(totalExpectedLessons);
  expect(errors).toEqual([]);
  await writeFile(
    `${report}/page-coverage.json`,
    JSON.stringify(
      {
        source: JSON.parse(
          await readFile(".next-test/learning-source.json", "utf8"),
        ).fingerprint,
        rows,
        errors,
      },
      null,
      2,
    ),
  );
});
test("真实星图包含课程/模块/概念与先修，概念进入准确章节并返回", async ({
  page,
}) => {
  firstOnly();
  test.setTimeout(120000);
  await login(page);
  await page.goto("/star-map");
  await expect(page.locator(".sgm-universe canvas")).toHaveAttribute(
    "data-renderer",
    "webgl",
    { timeout: 20000 },
  );
  await expect(page.locator(".sgm-loading")).toHaveCount(0);
  const g = await graph(page);
  expect(g.domains).toHaveLength(17);
  expect(g.nodes.filter((n: any) => n.kind === "course")).toHaveLength(
    curriculum.courses.length,
  );
  expect(
    g.nodes.filter((n: any) => n.kind === "concept").length,
  ).toBeGreaterThanOrEqual(204);
  expect(
    g.relations.some(
      (r: any) =>
        r.fromId === "course:knowledge-modeling" &&
        r.toId === "course:ontology-engineering" &&
        r.kind === "prerequisite",
    ),
  ).toBe(true);
  await page.getByRole("button", { name: "暂停漂移", exact: true }).click();
  await shot(page, "08-星图总览", false);
  await page
    .getByLabel("聚焦课程", { exact: true })
    .selectOption("knowledge-modeling");
  await expect(
    page.getByRole("button", { name: "概念", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.waitForTimeout(900);
  await expect
    .poll(() => page.locator(".sgm-label:not([hidden])").count())
    .toBeGreaterThan(2);
  await shot(page, "09-星图课程聚焦", false);
  const node = g.nodes.find(
    (n: any) => n.courseId === "knowledge-modeling" && n.kind === "concept",
  );
  await page.getByRole("button", { name: "知识列表", exact: true }).click();
  const link = page.locator(
    `.sgm-list a[href*="node=${encodeURIComponent(node.id)}"]`,
  );
  await expect(link).toHaveAttribute("href", new RegExp(`#${node.anchor}$`));
  await link.click();
  await expect(page).toHaveURL(
    new RegExp(`/learn/topics/${node.publicLesson.id}.*#${node.anchor}$`),
  );
  await expect(page.locator(`[id="${node.anchor}"]`)).toBeInViewport();
  await shot(page, "10-概念对应正文", false);
  await page.getByRole("link", { name: "返回知识星图", exact: true }).click();
  await expect(page.getByLabel("聚焦课程", { exact: true })).toHaveValue(
    "knowledge-modeling",
  );
  await page.getByRole("button", { name: "定位我正在学的内容 ↗" }).click();
  await expect(page.locator(".sgm-loading")).toHaveCount(0);
  await expect(page.locator(".sgm-universe canvas")).toHaveAttribute(
    "data-renderer",
    "webgl",
  );
  await page.waitForTimeout(900);
  await expect
    .poll(() => page.locator(".sgm-label:not([hidden])").count())
    .toBeGreaterThan(2);
  await expect(page.locator(".sgm-detail .sgm-read")).toHaveCount(2);
  const readGapAndAlign = await page
    .locator(".sgm-detail")
    .evaluate((detail) => {
      const reads = Array.from(detail.querySelectorAll<HTMLElement>(".sgm-read"));
      const r0 = reads[0]!.getBoundingClientRect();
      const r1 = reads[1]!.getBoundingClientRect();
      const cs0 = getComputedStyle(reads[0]!);
      const badge = detail.querySelector<HTMLElement>(".sgm-tier-badge")!;
      const bcs = getComputedStyle(badge);
      return {
        gap: r1.top - r0.bottom,
        readDisplay: cs0.display,
        readAlign: cs0.alignItems,
        badgeDisplay: bcs.display,
        badgeAlign: bcs.alignItems,
        badgePadTop: bcs.paddingTop,
        badgePadBottom: bcs.paddingBottom,
        text: (detail as HTMLElement).innerText,
      };
    });
  expect(readGapAndAlign.gap).toBeGreaterThanOrEqual(8);
  expect(readGapAndAlign.readDisplay).toBe("flex");
  expect(readGapAndAlign.readAlign).toBe("center");
  expect(["flex", "inline-flex"]).toContain(readGapAndAlign.badgeDisplay);
  expect(readGapAndAlign.badgeAlign).toBe("center");
  expect(readGapAndAlign.badgePadTop).toBe("0px");
  expect(readGapAndAlign.badgePadBottom).toBe("0px");
  expect(readGapAndAlign.text).not.toContain("kp:course-");
  await shot(page, "11-正在学习的位置", false);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "课程", exact: true }).click();
  await shot(page, "12-星图手机", false);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.reload();
  await expect(page.locator(".sgm-loading")).toHaveCount(0);
  await expect(page.locator(".sgm-universe canvas")).toHaveAttribute(
    "data-renderer",
    "webgl",
  );
  await page.keyboard.press("Tab");
  await shot(page, "13-减少动画与键盘", false);
  await writeFile(
    `${report}/graph-coverage.json`,
    JSON.stringify(
      {
        source: JSON.parse(
          await readFile(".next-test/learning-source.json", "utf8"),
        ).fingerprint,
        domains: g.domains.length,
        nodes: g.nodes.length,
        courses: curriculum.courses.length,
        relations: g.relations.length,
        concepts: g.nodes.filter((n: any) => n.kind === "concept").length,
      },
      null,
      2,
    ),
  );
});
test("实际关闭重开应用后，课程起点和原答保持同一版本", async ({ page }) => {
  test.skip(process.env.E2E_PHASE !== "reopen", "首次执行先生成待重开记录");
  await login(page);
  const { recordId } = JSON.parse(
    await readFile(`${report}/saved-journey.json`, "utf8"),
  );
  await page.goto("/explore/knowledge-modeling");
  await expect(
    page.getByRole("radio", { name: "进入应用", exact: true }),
  ).toBeChecked();
  await expect(
    page.getByRole("link", { name: "继续这门课", exact: true }),
  ).toBeVisible();
  await page.goto(`/learn/session/${recordId}`);
  await page.getByRole("button", { name: "起点", exact: true }).click();
  await expect(
    page.getByText(
      "课程验收原答：关系需要明确方向、对象和来源，单独同名不够。",
      { exact: true },
    ),
  ).toBeVisible();
  await shot(page, "14-实际重开原答");
});

test("软件八方向可筛选，真实模块与多层补学贯通，星图方向计数不混算", async ({
  page,
}) => {
  firstOnly();
  test.setTimeout(180000);
  await login(page);
  await profile(page, "前端应用", "new");
  await page.setViewportSize({ width: 1440, height: 960 });
  const expectedSwCourses = curriculum.courses.filter(
    (c) => c.domainId === "software-databases",
  ).length;
  expect(expectedSwCourses).toBeGreaterThanOrEqual(14);
  await page.goto("/courses?domain=software-databases");
  await expect(page.locator(".curriculum-course")).toHaveCount(
    expectedSwCourses,
  );
  await expect(
    page
      .getByRole("navigation", { name: "按学习方向浏览" })
      .getByRole("button"),
  ).toHaveCount(9);
  await shot(page, "15-软件八方向", false);
  await page.getByRole("button", { name: /^前端开发/ }).click();
  await expect(page.locator(".curriculum-course")).toHaveCount(2);
  await page.locator('a[href="/explore/frontend-applications"]').click();
  await expect(page.locator(".course-bridges a")).toHaveCount(2);
  await expect(page.getByText("本次安排 14 节", { exact: true })).toBeVisible();
  await expect(page.locator(".course-module-group")).toHaveCount(2);
  await expect(page.locator(".course-module-list > li")).toHaveCount(4);
  await shot(page, "16-前端先修与模块", false);
  await page
    .getByRole("button", { name: "保存起点，开始学习", exact: true })
    .click();
  await expect(page).toHaveURL(/\/learn\/session\/[^/]+$/);
  const id = page.url().split("/").pop()!;
  await page
    .getByLabel("现在的想法（不确定也可以）")
    .fill(
      "软件课程合成原答：先确认输入值与类型，再判断加法结果，字符串与数字不能混算。",
    );
  await page.getByRole("button", { name: "记录这个起点", exact: true }).click();
  await expect(
    page.getByText("这次原答已保存；后续修改不会覆盖它。", { exact: true }),
  ).toBeVisible();
  await writeFile(
    `${report}/software-journey.json`,
    JSON.stringify({ recordId: id }),
  );
  await page.goto("/star-map");
  await expect(page.locator(".sgm-loading")).toHaveCount(0);
  await page.getByRole("button", { name: "暂停漂移", exact: true }).click();
  await page
    .locator(".sgm-domains button")
    .filter({ hasText: "软件与数据库" })
    .click();
  await expect(
    page.locator('.sgm-domains button[aria-pressed="true"]'),
  ).toContainText(`${expectedSwCourses} 门课`);
  await page.getByLabel("学习方向", { exact: true }).selectOption("frontend");
  await page.getByRole("button", { name: "知识列表", exact: true }).click();
  await expect(page.locator(".sgm-list a")).toHaveCount(2);
  await shot(page, "17-星图前端方向", false);
  await page.getByRole("button", { name: "关闭知识列表", exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await shot(page, "18-星图方向手机", false);
  await page.goto("/courses?domain=software-databases&track=frontend");
  await expect(page.locator(".curriculum-course")).toHaveCount(2);
  await expect(page.locator(".course-domain-list")).toBeHidden();
  await expect(page.locator(".curriculum-course").first()).toBeInViewport();
  await shot(page, "19-前端目录手机", false);
  await page.locator(".course-mobile-domain").click();
  await expect(page.locator(".course-domain-list")).toBeVisible();
  await page
    .locator(".course-domain-list")
    .getByRole("button", { name: "软件与数据库", exact: true })
    .click();
  await expect(page.locator(".course-domain-list")).toBeHidden();
  await page
    .getByLabel("筛选学习方向", { exact: true })
    .selectOption("frontend");
  await expect(page.locator(".curriculum-course")).toHaveCount(2);
  await page.goto("/courses?domain=quantitative");
  const expectedQuantCourses = curriculum.courses.filter(
    (c) => c.domainId === "quantitative",
  ).length;
  await expect(page.locator(".curriculum-course")).toHaveCount(
    expectedQuantCourses,
  );
  expect(expectedQuantCourses).toBeGreaterThanOrEqual(6);
  await shot(page, "20-量化领域多课矩阵", false);
});
test("软件与数据库全部52篇教材的代码、来源、速通卡与手机视图逐页核查", async ({
  page,
}) => {
  firstOnly();
  test.setTimeout(240000);
  await login(page);
  const rows: any[] = [];
  const swCourses = curriculum.courses.filter(
    (c) => c.domainId === "software-databases",
  );
  for (const c of swCourses)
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
      expect(sourceLinks, `${l.id} 必须含权威来源外链`).toBeGreaterThanOrEqual(
        1,
      );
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
        sourceLinks,
      });
    }
  expect(rows).toHaveLength(
    swCourses.reduce((n, c) => n + c.lessons.length, 0),
  );
  expect(rows.length).toBeGreaterThanOrEqual(55);
  await writeFile(
    `${report}/software-db-52-coverage.json`,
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
test("新软件课程真实重开后保留起点与原答", async ({ page }) => {
  test.skip(process.env.E2E_PHASE !== "reopen", "首次执行生成软件学习记录");
  await login(page);
  const { recordId } = JSON.parse(
    await readFile(`${report}/software-journey.json`, "utf8"),
  );
  await page.goto("/explore/frontend-applications");
  await expect(
    page.getByRole("link", { name: "继续这门课", exact: true }),
  ).toBeVisible();
  await page.goto(`/learn/session/${recordId}`);
  await page.getByRole("button", { name: "起点", exact: true }).click();
  await expect(
    page.getByText(
      "软件课程合成原答：先确认输入值与类型，再判断加法结果，字符串与数字不能混算。",
      { exact: true },
    ),
  ).toBeVisible();
  await shot(page, "21-软件学习实际重开", false);
});
