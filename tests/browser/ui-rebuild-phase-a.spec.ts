import { test, expect, type Page } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { assertTestDatabase } from "../database-cleanup";

// M2-11 / D56 Phase A 真实验收套件：
// 1. 浅色默认工作台＋可切换深色模式（含刷新持久化与跨页一致，无黑白跳变）
// 2. 字体分工（UI 无衬线 / 课程阅读正文与主标题宋体）
// 3. 系统元件（FilterRail 领域横向滚动箭头、同页领域筛选不整页刷新）
// 4. 正文阅读页（小节编号与目录一致、消除重复“使用时注意”、手机端目录在前练习在后）
// 5. 学习工作区 P1-2 确定性验证（写后读回在途时切换步骤并输入答案，文字不丢失且可正常提交）

const email = "ui-rebuild-phase-a@example.test";
const report = `${process.env.LEARNING_ACCEPTANCE_DIR}/ui-phase-a`;
const lessonId = "public-course-sql-foundations-1";
let db: typeof import("../../src/lib/db").pool;
let userId = "";

const LIGHT_BG = "rgb(242, 242, 247)"; // Lenso --lenso-background-grouped-primary
const DARK_BG = "rgb(11, 15, 23)"; // Lenso dark grouped primary

const firstOnly = () =>
  test.skip(process.env.E2E_PHASE === "reopen", "UI 专项在首轮完整执行");

test.beforeAll(async () => {
  db = (await import("../../src/lib/db")).pool;
  await assertTestDatabase(
    db,
    new URL(process.env.DATABASE_URL!).pathname.slice(1),
  );
  await mkdir(report, { recursive: true });
  let row = (await db.query('SELECT id FROM "user" WHERE email=$1', [email]))
    .rows[0];
  if (!row && process.env.E2E_PHASE !== "reopen") {
    row = (
      await (
        await import("../../src/lib/auth")
      )
        .createAuth(true)
        .api.signUpEmail({
          body: {
            name: "M2-11验收合成用户",
            email,
            password: process.env.E2E_PASSWORD!,
          },
        })
    ).user;
  }
  userId = row.id;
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
        background: "软件与数据分析",
        workExperience: "3-5",
        goal: {
          ...current.profile.goal,
          topic: "SQL 与量化研究",
          outcome: "能写出粒度正确、可复查的数据查询与成本分析",
          familiarity: "read",
        },
      },
    },
  });
  expect(result.status()).toBe(200);
}

async function settle(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
        .map((a) => a.finished.catch(() => {})),
    );
  });
}

async function shot(page: Page, name: string, fullPage = true) {
  await settle(page);
  await page.screenshot({
    path: `${report}/${name}.png`,
    fullPage,
    animations: "disabled",
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
    `${name} 横向溢出`,
  ).toBe(true);
}

test("浅色默认＋深色切换持久化＋跨页一致无反转＋字体分工", async ({ page }) => {
  firstOnly();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await login(page);
  await completeProfile(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await settle(page);

  // 1. 默认浅色主题，无模糊椭圆插画残影，UI 标题为无衬线
  const lightHome = await page.evaluate(() => {
    const h1 = document.querySelector(".hero-editorial h1") as HTMLElement;
    const focusH2 = document.querySelector(".selling-item h2") as HTMLElement;
    return {
      theme: document.documentElement.dataset.theme,
      bodyBg: getComputedStyle(document.body).backgroundColor,
      h1Font: getComputedStyle(h1).fontFamily,
      focusFont: getComputedStyle(focusH2).fontFamily,
      hasBlurryArt: !!document.querySelector(".home-topic-art"),
    };
  });
  expect(lightHome.theme).toBe("light");
  expect(lightHome.bodyBg).toBe(LIGHT_BG);
  expect(lightHome.h1Font).toMatch(/Inter|PingFang|sans-serif/);
  expect(lightHome.focusFont).toMatch(/Inter|PingFang|sans-serif/);
  expect(lightHome.hasBlurryArt).toBe(false);
  await shot(page, "01-home-light-desktop");

  // 2. 切换到深色模式并验证刷新后保持
  await page.getByRole("button", { name: "切换到深色模式" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await settle(page);
  expect(
    await page.evaluate(() => getComputedStyle(document.body).backgroundColor),
  ).toBe(DARK_BG);
  await shot(page, "02-home-dark-desktop");

  await page.reload();
  await settle(page);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");

  // 3. 切回浅色模式，验证从首页 -> 课程 -> 正文 -> 我的知识 全程保持浅色，不发生黑白闪变
  await page.getByRole("button", { name: "切换到浅色模式" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");

  for (const path of [
    "/courses",
    `/learn/topics/${lessonId}`,
    "/knowledge",
    "/routes",
  ]) {
    await page.goto(path);
    await settle(page);
    expect(
      await page.evaluate(
        () => getComputedStyle(document.body).backgroundColor,
      ),
      `${path} 主题背景一致`,
    ).toBe(LIGHT_BG);
  }
  expect(errors).toEqual([]);
});

test("课程目录：FilterRail 横向翻页箭头与点击领域卡片无刷新切换", async ({
  page,
}) => {
  firstOnly();
  await login(page);
  await completeProfile(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/courses");
  await settle(page);
  await shot(page, "03-courses-overview-light");

  // FilterRail 右侧滚动箭头可见且可滚动
  const rightArrow = page.getByRole("button", { name: "向右滚动领域筛选" });
  await expect(rightArrow).toBeVisible();
  await rightArrow.click();
  await expect
    .poll(() =>
      page
        .locator(".course-domain-list")
        .evaluate((el) => Math.round(el.scrollLeft)),
    )
    .toBeGreaterThan(50);

  // 点击领域卡片（“软件与数据库”）走页内无刷新筛选，文档不重载
  await page.evaluate(() => {
    (window as unknown as { __sameDoc?: string }).__sameDoc = "alive";
  });
  await page
    .locator('.course-domain-overview a.course-domain-entry[href*="software-databases"]')
    .click();
  await expect(page).toHaveURL(/domain=software-databases/);
  await expect(page.locator(".curriculum-course")).toHaveCount(12);
  expect(
    await page.evaluate(
      () => (window as unknown as { __sameDoc?: string }).__sameDoc,
    ),
  ).toBe("alive");
  await shot(page, "04-courses-software-light");

  // 手机视口下检查课程目录
  await page.setViewportSize({ width: 390, height: 844 });
  await shot(page, "05-courses-software-mobile", false);
});

test("课程正文阅读页：宋体正文、章节编号一致、去重使用时注意、手机端目录优先", async ({
  page,
}) => {
  firstOnly();
  await login(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/learn/topics/${lessonId}`);
  await settle(page);

  const info = await page.evaluate(() => {
    const article = document.querySelector(".lesson-article") as HTMLElement;
    const h1 = document.querySelector(".study-path-heading h1") as HTMLElement;
    const chapters = Array.from(
      document.querySelectorAll(".lesson-chapter > h2"),
    );
    const tocItems = document.querySelectorAll(
      ".lesson-desktop-contents .lesson-toc li",
    ).length;
    const beforeContent = getComputedStyle(chapters[0], "::before").content;
    const scopeLabels = Array.from(
      document.querySelectorAll(".lesson-scope strong"),
    ).map((el) => el.textContent?.trim());
    return {
      articleFont: getComputedStyle(article).fontFamily,
      h1Font: getComputedStyle(h1).fontFamily,
      chapterNums: chapters.map((c) => c.getAttribute("data-num")),
      tocItems,
      beforeContent,
      scopeLabels,
    };
  });
  expect(info.articleFont).toMatch(/Songti|Source Han Serif|Noto Serif|STSong/);
  expect(info.h1Font).toMatch(/Songti|Source Han Serif|Noto Serif|STSong/);
  expect(info.chapterNums.length).toBe(info.tocItems);
  expect(info.chapterNums[0]).toBe("1");
  expect(info.beforeContent).toContain("1.");
  // “使用时注意”小节内不再重复打印“使用时注意”小标题
  expect(info.scopeLabels).not.toContain("使用时注意");
  await shot(page, "06-lesson-desktop-light", false);

  // 手机端：顶部重复的“开始练习”卡片隐藏，先显示“本节目录”与正文，文末保留“开始练习”
  await page.setViewportSize({ width: 390, height: 844 });
  await settle(page);
  await expect(page.locator(".lesson-mobile-contents")).toBeVisible();
  await expect(
    page.locator(".study-reader-aside > .study-reader-action"),
  ).toBeHidden();
  await expect(
    page.locator(".lesson-reading-end").getByRole("button", { name: "开始练习" }),
  ).toBeVisible();
  await shot(page, "07-lesson-mobile-light", false);
});

test("学习工作区：重构布局与 P1-2 写后读回在途时不吞输入确定性验证", async ({
  page,
  context,
}) => {
  firstOnly();
  await login(page);
  await completeProfile(page);
  await page.setViewportSize({ width: 1440, height: 900 });

  // 启动一次量化学习记录
  const startRes = await context.request.post("/api/learning", {
    headers: { Origin: "http://127.0.0.1:3211", "X-Learning-User": userId },
    data: {
      requestId: randomUUID(),
      operation: {
        type: "start",
        id: randomUUID(),
        unitId: "quant-cost",
        goalId: null,
        acknowledgeInternal: true,
      },
    },
  });
  expect(startRes.status()).toBe(200);
  const { id } = await startRes.json();

  await page.goto(`/learn/session/${id}`);
  await expect(page.locator(".learn-save [role=status]")).toHaveText(
    "已保存到账号",
  );
  await shot(page, "08-workspace-start-light", false);

  // 拦截写后读回 GET /api/learning/[id]，模拟提交起点后读回仍在途的慢网络窗口
  let releaseRead!: () => void;
  const readHeld = new Promise<void>((resolve) => {
    releaseRead = resolve;
  });
  let markFulfilled!: () => void;
  const readFulfilled = new Promise<void>((resolve) => {
    markFulfilled = resolve;
  });
  let intercepted = false;
  await page.route(`**/api/learning/${id}`, async (route) => {
    if (!intercepted && route.request().method() === "GET") {
      intercepted = true;
      await readHeld;
      await route.continue();
      markFulfilled();
    } else {
      await route.continue();
    }
  });

  await page
    .getByLabel("现在的想法（不确定也可以）")
    .fill("起点原答：成本按成交额计，需换算回资金分母。");
  await page.getByRole("button", { name: "记录这个起点", exact: true }).click();
  await expect.poll(() => intercepted).toBe(true);

  // 此时写后读回仍在途（write.busy 为 true）：立即切到“进入讲解” -> “继续：练习”并输入答案
  await page.getByRole("button", { name: "进入讲解", exact: true }).click();
  await page.getByRole("button", { name: "继续：练习", exact: true }).click();
  const practiceInput = page.getByLabel("解释变化：什么条件会改变你的结论？");
  await expect(practiceInput).toBeEnabled();
  const answerText =
    "在写后读回尚未结束时输入的练习答案：高换手率在费率上升时净收益下降更快，绝对不能被静默丢弃。";
  await practiceInput.fill(answerText);
  await expect(practiceInput).toHaveValue(answerText);

  // 释放写后读回，验证输入框内容未被回滚清空，且可立即提交
  releaseRead();
  await readFulfilled;
  await page.unroute(`**/api/learning/${id}`);
  await expect(page.locator(".learn-save [role=status]")).not.toHaveText(
    "正在保存…",
  );
  await expect(practiceInput).toHaveValue(answerText);
  await page.getByRole("button", { name: "记录这次练习", exact: true }).click();
  await expect(
    page.getByText("这次原答已保存；后续修改不会覆盖它。", { exact: true }),
  ).toBeVisible();
  await shot(page, "09-workspace-practice-saved-light", false);

  // 深色模式下工作区同样清晰可读
  await page.getByRole("button", { name: "切换到深色模式" }).click();
  await shot(page, "10-workspace-practice-dark", false);
  await page.getByRole("button", { name: "切换到浅色模式" }).click();

  await writeFile(
    `${report}/p1-2-verified.json`,
    JSON.stringify({ sessionId: id, answerPreserved: true }, null, 2),
  );
});

test("D58 切片一：AI Agent 公开好课定位带学、五档掌握估计手动纠正、过程内推荐白名单与 P1-1 心跳可观测验证", async ({
  page,
}) => {
  firstOnly();
  const consoleErrors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });

  // 拦截一次 /api/local-presence 模拟 500，验证 P1-1 客户端检查 !r.ok 并输出可观测错误日志
  let simulatedPresence500 = false;
  await page.route("**/api/local-presence", async (route) => {
    if (!simulatedPresence500) {
      simulatedPresence500 = true;
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({ ok: false, error: "PRESENCE_WRITE_FAILED" }),
      });
    } else {
      await route.continue();
    }
  });

  await login(page);
  await completeProfile(page);
  await expect
    .poll(() =>
      consoleErrors.some((t) =>
        t.includes("在用报告失败，空闲停止可能提前触发。"),
      ),
    )
    .toBe(true);
  await page.unroute("**/api/local-presence");

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/learn/topics/agent-boundary");
  const panel = page.getByTestId("learning-layer-panel");
  await expect(panel).toBeVisible();
  await expect(panel).toContainText(
    "跨课可复用知识点：Agent 任务边界与确定性工作流分工",
  );
  await expect(panel).toContainText(
    "Anthropic Engineering: Building Effective Agents",
  );
  await expect(panel).toContainText("本节定位：站内补课库 / 桥梁短讲");

  // 验证五档掌握估计手动纠正（“我其实会”）及刷新后持久化读回
  await panel
    .getByRole("button", { name: "我其实会（设为能独立完成）" })
    .click();
  await expect(page.getByTestId("learning-layer-notice")).toContainText(
    "已将掌握估计手动纠正为「能独立完成」",
  );
  await expect(panel.locator(".ll-mastery-current")).toHaveAttribute(
    "data-mastery-band",
    "independent",
  );

  await page.reload();
  await expect(panel.locator(".ll-mastery-current")).toHaveAttribute(
    "data-mastery-band",
    "independent",
  );

  // 展开方案 B 派生画像外发摘要白名单与切片一诊断题
  await panel
    .getByText(/核对最近一次派生画像外发摘要/)
    .click();
  await expect(
    page.getByTestId("sanitized-profile-summary-json"),
  ).toContainText("learning-layer/derived-summary-v1");

  await panel.getByText(/实战专题：AI Agent 与上下文工程实战/).click();
  await panel
    .getByRole("button", {
      name: /用确定性代码工作流（Workflow）串联流程/,
    })
    .click();
  await expect(panel).toContainText("诊断通过：该先修已掌握");

  await panel.scrollIntoViewIfNeeded();
  await shot(page, "11-learning-layer-agent-desktop", false);

  await page.setViewportSize({ width: 390, height: 844 });
  await panel.scrollIntoViewIfNeeded();
  await shot(page, "12-learning-layer-agent-mobile", false);

  // D59 切片二（量化与投资研究实战）跨领域验证
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/learn/topics/quant-cost");
  const quantPanel = page.getByTestId("learning-layer-panel");
  await expect(quantPanel).toBeVisible();
  await expect(quantPanel).toContainText(
    "跨课可复用知识点：交易成本、换手放大与滑点敏感性",
  );
  await expect(quantPanel).toContainText(
    "Perold (1988) / Market Microstructure: Implementation Shortfall & Turnover Cost",
  );
  await quantPanel.getByText(/实战专题：量化与投资研究实战/).click();
  await expect(quantPanel).toContainText(
    "第 1 步：对齐表粒度（跨领域复用）——防止行情与财报 JOIN 放大分子",
  );
  await quantPanel
    .getByRole("button", {
      name: /16% - 120 × 0.15% = -2.0%/,
    })
    .click();
  await expect(quantPanel).toContainText("正确：总成本占本金比例 = 成交额倍数 × 单次费率");
  await quantPanel.scrollIntoViewIfNeeded();
  await shot(page, "13-learning-layer-quant-desktop", false);

  await page.setViewportSize({ width: 390, height: 844 });
  await quantPanel.scrollIntoViewIfNeeded();
  await shot(page, "14-learning-layer-quant-mobile", false);

  // D60 / M2-14 & D68 核心补课短讲去模板化升级（排错故事 / 会谈复盘 / 逐句拆解）
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/learn/topics/public-course-sql-foundations-2");
  await expect(page.getByTestId("narrative-lesson-view")).toBeVisible();
  await expect(page.locator(".nl-shape-badge")).toHaveText("排错故事");
  // 验证顶部 SegmentedControl 按钮文字垂直正中且无上下内边距错位
  const segMetrics = await page
    .locator(".nl-mode-bar .ui-segmented-item")
    .first()
    .evaluate((el) => {
      const cs = getComputedStyle(el);
      return {
        display: cs.display,
        alignItems: cs.alignItems,
        paddingTop: cs.paddingTop,
        paddingBottom: cs.paddingBottom,
        scrollHeight: el.scrollHeight,
        clientHeight: el.clientHeight,
      };
    });
  expect(["flex", "inline-flex"]).toContain(segMetrics.display);
  expect(segMetrics.alignItems).toBe("center");
  expect(segMetrics.paddingTop).toBe("0px");
  expect(segMetrics.paddingBottom).toBe("0px");
  expect(segMetrics.scrollHeight).toBeLessThanOrEqual(segMetrics.clientHeight);
  await page.getByTestId("lesson-guess-sql-guess-1").locator("summary").click();
  await expect(page.getByTestId("lesson-guess-sql-guess-1")).toContainText(
    "不是在 JOIN 那一步，而是在 WHERE 那一步",
  );
  // 验证可一键切换到提纲对照稿并切回案例精讲
  await page.getByRole("button", { name: "提纲对照稿" }).click();
  await expect(page.getByTestId("narrative-lesson-view")).toHaveCount(0);
  await page.getByRole("button", { name: "案例精讲" }).click();
  await expect(page.getByTestId("narrative-lesson-view")).toBeVisible();
  await shot(page, "15-narrative-sql-desktop", false);

  await page.goto("/learn/topics/public-course-critical-reading-1");
  await expect(page.locator(".nl-shape-badge")).toHaveText("逐句拆解");
  const paintBtn = page.getByTestId("reading-paint-btn");
  await expect(paintBtn).toHaveAttribute("aria-pressed", "false");
  await paintBtn.click();
  await expect(paintBtn).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".nl-notice-quote.is-painted")).toBeVisible();
  await expect(page.locator(".nl-argmap-svg")).toBeVisible();
  await expect(page.locator(".lesson-article")).toContainText(
    "进阶方法 1（联合支持 vs 独立支持）",
  );
  await shot(page, "16-narrative-reading-desktop", false);

  await page.setViewportSize({ width: 390, height: 844 });
  await shot(page, "17-narrative-reading-mobile", false);

  // D67 / M5-02 消费者视角首页（/）零内部黑话、实时星图视窗与推荐区预留，以及课程页（/courses）成果闭环工作台验证
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await expect(page.locator(".hero-editorial h1")).toContainText("把看过的课");
  await expect(page.locator(".selling-item")).toHaveCount(3);
  await expect(page.getByTestId("home-recommendation-slot")).toBeVisible();
  const consumerHomeText = await page.locator("main#main").innerText();
  for (const jargon of ["开放画像", "双轨记忆", "借力突破", "心智模型", "五档掌握"]) {
    expect(consumerHomeText).not.toContain(jargon);
  }
  await shot(page, "18-home-consumer-desktop", false);

  await page.setViewportSize({ width: 390, height: 844 });
  const homeMobileOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );
  expect(homeMobileOverflow).toBe(false);
  await shot(page, "20-home-consumer-mobile", false);

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/courses");
  const coursesHub = page.getByTestId("outcome-slice-hub");
  await expect(coursesHub).toBeVisible();
  await expect(page.getByTestId("outcome-hub-mastery-summary")).toBeVisible();
  await page
    .locator(".course-domain-list")
    .getByRole("button", { name: "销售与客户经营" })
    .click();
  await expect(page.getByTestId("hub-active-slice-title")).toHaveText(
    "商业沟通与复杂销售需求核验实战：从冲突访谈线索到可验证推进方案",
  );
  await expect(coursesHub).toContainText(
    "第 3 步：会谈复盘与角色地图——拆解发起人、使用方、守门人与审批人的否决条件",
  );
  await page.getByTestId("hub-diagnostic-summary").click();
  await coursesHub
    .getByRole("button", {
      name: /仅属零成本口头态度（非需求证据）/,
    })
    .click();
  await expect(
    page.getByTestId("hub-diag-feedback-diag:comm-demand-evidence"),
  ).toContainText("诊断通过：该先修边界已清楚");
  await coursesHub.evaluate((el) =>
    window.scrollTo({
      top: Math.max(0, el.getBoundingClientRect().top + window.scrollY - 76),
    }),
  );
  await shot(page, "19-courses-outcome-hub-desktop", false);

  // D62 / M2-16 learning-layer-course-engine 三大自动化引擎验证：
  // 1. 按需生成专属成果切片并按账号落库（含待人工复核标识、刷新持久化与一键移除）
  await page.getByTestId("hub-open-custom-slice-generator").click();
  await expect(page.getByTestId("hub-custom-slice-form")).toBeVisible();
  await page
    .getByTestId("hub-custom-slice-topic-input")
    .fill("Rust 异步并发与 Tokio 任务取消边界");
  await page
    .getByTestId("hub-custom-slice-outcome-input")
    .fill("产出一份带超时取消安全校验与反例压测的异步任务方案");
  await page
    .getByTestId("hub-custom-slice-url-input")
    .fill("https://tokio.rs/tokio/tutorial");
  await page.getByTestId("hub-custom-slice-submit").click();

  await expect(page.getByTestId("hub-engine-notice")).toContainText(
    "已按需生成",
  );
  await expect(page.getByTestId("hub-active-slice-title")).toContainText(
    "Rust 异步并发与 Tokio 任务取消边界",
  );
  await expect(page.getByTestId("hub-custom-slice-audit-badge")).toHaveText(
    "动态生成 · 待人工复核",
  );
  // D68 去黑话验证：课程目录精选专题区不露出内部工程黑话
  const coursesHubText = await coursesHub.innerText();
  for (const banned of [
    "三大旗舰成果闭环",
    "切片一：",
    "切片二：",
    "切片三：",
    "不重造公开课长文",
    "learning-layer-course-engine",
  ]) {
    expect(coursesHubText).not.toContain(banned);
  }
  await coursesHub.evaluate((el) =>
    window.scrollTo({
      top: Math.max(0, el.getBoundingClientRect().top + window.scrollY - 76),
    }),
  );
  await shot(page, "21-custom-slice-generated-desktop", false);

  // 刷新后验证按账号持久化读回，并可切换选中
  await page.reload();
  await settle(page);
  const customTab = page
    .locator('[data-testid^="hub-slice-tab-outcome:custom-"]')
    .first();
  await expect(customTab).toBeVisible();
  await customTab.click();
  await expect(page.getByTestId("hub-custom-slice-audit-badge")).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await coursesHub.evaluate((el) =>
    window.scrollTo({
      top: Math.max(0, el.getBoundingClientRect().top + window.scrollY - 70),
    }),
  );
  await shot(page, "22-custom-slice-generated-mobile", false);

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByTestId("hub-remove-custom-slice-btn").click();
  await expect(page.getByTestId("hub-engine-notice")).toContainText(
    "已从当前账号移除该定制专题",
  );
  await expect(
    page.locator('[data-testid^="hub-slice-tab-outcome:custom-"]'),
  ).toHaveCount(0);

  // 2. 验证未手写精编的其余 136 篇单元（例如后端服务课）自动挂载五课型导读横幅、「先猜一下」折叠卡与课程级跨课知识点
  await page.goto("/learn/topics/public-course-backend-services-1");
  await settle(page);
  const engineBanner = page.getByTestId("engine-archetype-banner");
  await expect(engineBanner).toBeVisible();
  await expect(engineBanner.locator(".nl-shape-badge")).toHaveText("排错故事");
  const engineGuess = page.getByTestId(
    "lesson-guess-engine-guess-public-course-backend-services-1",
  );
  await engineGuess.locator("summary").click();
  await expect(engineGuess).toContainText("核心判断基准");
  const backendLlPanel = page.getByTestId("learning-layer-panel");
  await expect(backendLlPanel).toBeVisible();
  await expect(backendLlPanel).toContainText("跨课可复用知识点：");
  await shot(page, "23-engine-archetype-lesson-desktop", false);

  // 3. D65 / M3-06：私人笔记与公共课程/跨课知识点智能候选绑定、URL 撞库去重、轻量来源元数据与星图三端联动
  const domainId = randomUUID();
  const nodeId = randomUUID();
  const noteId = randomUUID();
  await page.request.post("/api/knowledge", {
    headers: { Origin: "http://127.0.0.1:3211" },
    data: {
      requestId: randomUUID(),
      operation: {
        type: "domain.create",
        data: { id: domainId, title: "SQL 与数据工程笔记", description: "" },
      },
    },
  });
  await page.request.post("/api/knowledge", {
    headers: { Origin: "http://127.0.0.1:3211" },
    data: {
      requestId: randomUUID(),
      operation: {
        type: "node.create",
        data: {
          id: nodeId,
          domainId,
          title: "SQL JOIN 放大与 WHERE 过滤顺序排错笔记",
          summary: "记录左连接过滤条件位置导致的空行丢失与行数膨胀反例",
          note: {
            id: noteId,
            format: "markdown-math",
            formatVersion: 1,
            body: "当把右表筛选条件写在 WHERE 而不是 ON 子句时，LEFT JOIN 会退化为 INNER JOIN。",
          },
          sources: [],
        },
      },
    },
  });

  await page.goto(`/knowledge/${nodeId}?view=connections`);
  await settle(page);
  const publicBridge = page.locator(".knowledge-public-bridge");
  await expect(publicBridge).toBeVisible();
  await expect(
    publicBridge.getByText("智能推荐关联候选（需您确认后绑定）"),
  ).toBeVisible();

  await publicBridge.getByRole("button", { name: "边界反例", exact: true }).click();
  await publicBridge
    .getByRole("button", { name: "＋ 确认绑定", exact: true })
    .first()
    .click();
  await expect(page.locator(".knowledge-save")).toHaveText("已保存", {
    timeout: 10000,
  });
  await expect(publicBridge.locator(".knowledge-public-link-card")).toHaveCount(1);

  // 打开添加来源，验证 URL 撞库去重提示与轻量元数据胶囊
  await page.getByText("添加一份来源", { exact: true }).click();
  await page.getByLabel("来源标题", { exact: true }).fill("PostgreSQL EXPLAIN 执行计划官方文档");
  await page
    .getByLabel("原文链接", { exact: true })
    .fill("https://www.postgresql.org/docs/current/using-explain.html");
  await expect(page.locator(".knowledge-url-dup-hint")).toContainText(
    "该链接在公共课",
  );
  await page.getByRole("button", { name: "主材料", exact: true }).click();
  await page.getByRole("button", { name: "公开全文", exact: true }).click();
  await page
    .getByLabel("版本或年份标记（选填，如 PG 17、React 19、2026版）")
    .fill("PG 18");
  await page.getByLabel("页码、章节或时间位置（选填）").fill("第 14.1 节");
  await page.getByRole("button", { name: "加入来源", exact: true }).click();
  await expect(page.locator(".knowledge-save")).toHaveText("已保存", {
    timeout: 10000,
  });
  await expect(
    page.locator(".knowledge-source-list .knowledge-meta-pill", {
      hasText: "主材料",
    }),
  ).toBeVisible();
  await expect(
    page.locator(".knowledge-source-list .knowledge-meta-pill", {
      hasText: "版本：PG 18",
    }),
  ).toBeVisible();
  await shot(page, "24-knowledge-public-bridge-desktop", false);

  await page.setViewportSize({ width: 390, height: 844 });
  await settle(page);
  await shot(page, "25-knowledge-public-bridge-mobile", false);

  // 跳转到绑定的公共课程阅读页，验证侧栏显示“我关联的私人笔记（1）”
  await page.setViewportSize({ width: 1440, height: 900 });
  const lessonHref = await publicBridge
    .locator(".knowledge-public-link-card a.knowledge-pill-link")
    .first()
    .getAttribute("href");
  expect(lessonHref).toMatch(/^\/learn\/topics\//);
  await page.goto(lessonHref!);
  await settle(page);
  await expect(
    page.locator(".study-linked-private-notes").first(),
  ).toContainText("我关联的私人笔记（1）");
  await expect(
    page.locator(".study-linked-private-notes").first(),
  ).toContainText("SQL JOIN 放大与 WHERE 过滤顺序排错笔记");

  // D66 / M3-07：在课程阅读页验证阶梯半衰期条、过程内学习记录建议、学习步骤回放与关键改动对比，且严禁在面向消费者界面泄露技术参数或内部ID
  const hlrBar = page.getByTestId("learning-layer-hlr-bar").first();
  await expect(hlrBar).toBeVisible();
  await expect(hlrBar).toContainText("阶梯记忆半衰期");

  const dualCanvas = page.getByTestId("learning-layer-hy-dual-canvas").first();
  await expect(dualCanvas).toBeVisible();
  await expect(dualCanvas).not.toContainText("reverse_lookup_l6");
  await expect(dualCanvas).not.toContainText("RRF=");
  await expect(dualCanvas).not.toContainText("ASSISTED_PROGRESS");
  await expect(dualCanvas.getByTestId("hy-symbolic-canvas")).toBeVisible();
  await dualCanvas.getByTestId("hy-canvas-node-N4_ASSISTED_V2").click();
  await expect(dualCanvas.getByTestId("hy-canvas-drilldown")).toContainText(
    "借助提示完成",
  );
  await expect(
    dualCanvas.getByTestId("hy-multimodal-diff-chain"),
  ).toBeVisible();
  await expect(
    dualCanvas.getByTestId("hy-reverse-l6-and-causal"),
  ).toContainText("跨领域相通规律");

  const candBox = page.getByTestId("learning-layer-memory-candidates").first();
  await expect(candBox).toBeVisible();
  const blockerCand = candBox.getByTestId("memory-candidate-blocker");
  await expect(blockerCand).toBeVisible();
  await blockerCand
    .getByRole("button", { name: "一键确认记入记忆", exact: true })
    .click();
  await expect(page.getByTestId("learning-layer-notice").first()).toContainText(
    "已确认记入学习记忆",
  );
  await expect(
    page.getByTestId("learning-layer-blocker-resolve-box").first(),
  ).toBeVisible();
  await shot(page, "26-lesson-linked-private-note-desktop", false);

  // 跳转到公共星图对应单元焦点，切换至“知识联系”模式，验证右侧详情抽屉展示“我关联的私人笔记（1）”与核心思维方法
  const boundUnitId = lessonHref!.replace("/learn/topics/", "");
  await page.goto(
    `/star-map?layer=public&focus=${encodeURIComponent(`lesson:${boundUnitId}`)}`,
  );
  await page.getByRole("button", { name: "查看关系" }).click();
  await expect(page.locator(".sgm-detail")).toBeVisible({ timeout: 15000 });
  await expect(page.locator(".sgm-linked-notes")).toContainText(
    "我关联的私人笔记（1）",
  );
  await expect(page.locator(".sgm-linked-note-card")).toContainText(
    "SQL JOIN 放大与 WHERE 过滤顺序排错笔记",
  );
  await expect(page.locator(".sgm-cloud-evidence")).toContainText(
    "核心思维方法：",
  );
  await expect(page.locator(".sgm-cloud-evidence")).not.toContainText("INV-");
  await expect(page.locator(".sgm-cloud-evidence")).not.toContainText(
    "causes=",
  );
  await shot(page, "27-star-map-linked-private-note-desktop", false);

  // D66 / M3-07：跳转到 /profile 验证个人学习画像与成长看板、跨领域学习规律归纳、具体依据与一键消解卡点
  await page.goto("/profile");
  await settle(page);
  const olmBoard = page.getByTestId("open-learner-profile-board");
  await expect(olmBoard).toBeVisible();
  await olmBoard.scrollIntoViewIfNeeded();
  await expect(olmBoard.getByTestId("olm-alignment-card")).toBeVisible();
  await expect(olmBoard.getByTestId("olm-alignment-card")).not.toContainText(
    "read",
  );
  await expect(olmBoard).not.toContainText("INV-");
  await expect(olmBoard).not.toContainText("DERIVED_FROM");
  await expect(olmBoard).not.toContainText("Union-Find");
  await expect(olmBoard.getByTestId("olm-pacing-card")).toBeVisible();
  await expect(
    olmBoard.getByTestId("olm-system2-evolve-console"),
  ).toBeVisible();

  // 点击更新跨领域学习画像
  await olmBoard.getByTestId("olm-evolve-btn").click();
  await expect(olmBoard.getByTestId("olm-board-notice")).toContainText(
    "已更新跨领域学习画像",
  );

  // 展开规律具体依据与八维学习画像全景
  const firstTree = olmBoard.getByTestId("olm-derived-from-tree").first();
  await firstTree.locator("summary").click();
  await expect(firstTree).toContainText("【思维特点归纳】");
  await expect(firstTree).toContainText("【学习记录 ·");
  const balancedCat = olmBoard.getByTestId("olm-balanced-catalog");
  await balancedCat.locator("summary").click();
  await expect(balancedCat).toContainText("跨领域底层认知共鸣");

  await expect(olmBoard.getByTestId("olm-active-blockers")).toContainText(
    "活跃卡点与疑问（1）",
  );
  await shot(page, "28-profile-open-learner-board-desktop", false);

  await olmBoard
    .getByTestId("olm-active-blockers")
    .getByRole("button", { name: "卡点已解决 · 一键消解", exact: true })
    .first()
    .click();
  await expect(olmBoard.getByTestId("olm-board-notice")).toContainText(
    "已消解卡点",
  );
  await expect(olmBoard.getByTestId("olm-active-blockers")).toContainText(
    "活跃卡点与疑问（0）",
  );

  await page.setViewportSize({ width: 390, height: 844 });
  await olmBoard.scrollIntoViewIfNeeded();
  await settle(page);
  await shot(page, "29-profile-open-learner-board-mobile", false);

  // 跳转到 /memory 验证学习成长轨迹与解题方法库（且 D68 修正：/memory 不再误高亮主导航「我的知识」）
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/memory");
  await settle(page);
  await expect(
    page
      .getByRole("navigation", { name: "主导航" })
      .getByRole("link", { name: "我的知识", exact: true }),
  ).not.toHaveAttribute("aria-current", "page");
  await expect(page.locator(".memory-list")).not.toContainText(
    "动态成果切片：",
  );
  await expect(page.locator(".memory-list")).not.toContainText(
    "掌握估计纠正：",
  );
  const hyExplorer = page.getByTestId("hy-cognitive-explorer");
  await expect(hyExplorer).toBeVisible();
  await hyExplorer.scrollIntoViewIfNeeded();
  await expect(hyExplorer.getByTestId("hy-panel-evolution")).toContainText(
    "已攻克（历史记录）",
  );
  await expect(hyExplorer.getByTestId("hy-panel-evolution")).not.toContainText(
    "l2:",
  );
  await hyExplorer.getByTestId("hy-tab-experience").click();
  await expect(hyExplorer.getByTestId("hy-panel-experience")).toContainText(
    "适用前提与易错反例：",
  );
  await expect(hyExplorer.getByTestId("hy-panel-experience")).not.toContainText(
    "source_fact_ids",
  );
  await hyExplorer.getByTestId("hy-tab-dynamics").click();
  await expect(hyExplorer.getByTestId("hy-panel-dynamics")).toContainText(
    "当前巩固周期 ",
  );
  await expect(hyExplorer.getByTestId("hy-panel-dynamics")).toContainText(
    "长期有效",
  );
  await expect(hyExplorer.getByTestId("hy-panel-dynamics")).not.toContainText(
    "l2:mastery:",
  );
  await shot(page, "30-memory-hy-cognitive-explorer-desktop", false);
});
