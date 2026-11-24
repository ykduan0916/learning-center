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
const email = "learning@example.test",
  otherEmail = "learning-other@example.test",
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
            body: { name: "学习工作区合成验收", email: mail, password },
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
test("量化：真实调参、服务器保存、提示与原答、自评更正和重开续学", async ({
  page,
  context,
}) => {
  test.setTimeout(150000);
  await login(page);
  if (process.env.E2E_PHASE === "reopen") {
    const data = JSON.parse(
      await readFile(".runtime/learning-e2e.json", "utf8"),
    );
    await page.goto(`/learn/session/${data.quant}`);
    await expect(
      page.getByLabel("下次从哪里继续？也可以写仍有疑问的地方"),
    ).toHaveValue("继续核对时间可得性");
    const d = await detail(context, data.quant);
    expect(d.runs).toHaveLength(1);
    expect(d.submissionsList).toHaveLength(3);
    expect(d.selfReviews).toHaveLength(2);
    expect(d.help).toHaveLength(1);
    return;
  }
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await expect(
    page.getByText("还没有学习记录。选一个单元开始，之后可以从这里接着学。"),
  ).toBeVisible();
  await shot(page, "学习入口-桌面");
  const id = await start(page, "quant-cost");
  await page
    .getByLabel("现在的想法（不确定也可以）")
    .fill("成本分母和时间口径会影响判断。");
  await saved(page);
  await page.getByRole("button", { name: "记录这个起点" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "这次原答已保存" }),
  ).toBeVisible();
  await stage(page, "理解");
  await page.getByText("成本不是从毛收益里减一个费率", { exact: true }).click();
  await expect(page.locator(".katex").first()).toBeVisible();
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.getByRole("button", { name: "复制公式源码" }).first().click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("T");
  await shot(page, "讲解与公式-桌面");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator(".katex").first()).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await shot(page, "讲解与公式-窄屏");
  await expect(
    page.getByRole("link", { name: "学习中心", exact: true }),
  ).toHaveCount(1);
  await page.locator(".knowledge-math-block").first().scrollIntoViewIfNeeded();
  const scrollableFormula = page
    .getByRole("region", { name: "公式，可横向滚动" })
    .first();
  await scrollableFormula.focus();
  await page.keyboard.press("ArrowRight");
  await expect
    .poll(() => scrollableFormula.evaluate((el) => el.scrollLeft))
    .toBeGreaterThan(0);
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  await page.screenshot({ path: `${evidence}/公式位置-窄屏实际视窗.png` });
  await page.reload();
  await saved(page);
  await page.getByText("成本不是从毛收益里减一个费率", { exact: true }).click();
  await shot(page, "讲解与公式-窄屏重开");
  await expect(
    page.getByRole("link", { name: "学习中心", exact: true }),
  ).toHaveCount(1);
  await page.setViewportSize({ width: 1280, height: 720 });
  await stage(page, "练习");
  await page.getByLabel("改变参数前，你预计谁领先？").selectOption("B");
  await page.getByLabel("费用（bps / 成交额）").focus();
  await page.keyboard.press("ArrowRight");
  await saved(page);
  await page.getByRole("button", { name: "保存这次计算" }).click();
  await expect(page.getByText("这次计算已由服务器复算并保存。")).toBeVisible();
  await shot(page, "量化练习-桌面");
  await page
    .getByLabel("解释变化：什么条件会改变你的结论？")
    .fill("成本增加会放大高成交额方案的劣势。");
  await saved(page);
  await page.getByRole("button", { name: "记录这次练习" }).click();
  await saved(page);
  await stage(page, "换个情境");
  await page.getByRole("button", { name: "查看提示 1", exact: true }).click();
  await expect(
    page.getByText("先把累计成交额写成“多少倍资金”，买和卖已经算进去了。"),
  ).toBeVisible();
  for (const [name, value] of [
    ["X 的净结果（bps）", "100"],
    ["Y 的净结果（bps）", "600"],
    ["两者相等时的合计成本（bps）", "2"],
    [
      "I1— I4 哪些可用、不可用或未知？为什么？",
      "I1可用；I2公开晚；I3取得晚；I4未知。",
    ],
    [
      "解释排序、分母和结论边界",
      "这只是当前输入的线性结果，不能据此推断未来收益。",
    ],
  ])
    await page.getByLabel(name, { exact: true }).fill(value);
  await saved(page);
  await page.getByRole("button", { name: "核对数值并保存原答" }).click();
  await expect(
    page.getByText("最近一次提交：3/3 项数值相符；解释未人工评议。"),
  ).toBeVisible();
  await shot(page, "变式与提示-桌面");
  await stage(page, "留下成果");
  await page.getByLabel("你的自评", { exact: true }).selectOption("1");
  await page
    .getByLabel("依据哪段作答？更正时说明原因")
    .fill("结果相符，但还需解释分母。");
  await page.getByRole("button", { name: "保存这项自评" }).click();
  await expect(page.getByText("自评已保存，原有评价仍保留。")).toBeVisible();
  await page.getByLabel("你的自评", { exact: true }).selectOption("2");
  await page
    .getByLabel("依据哪段作答？更正时说明原因")
    .fill("补充说明成交额已含买卖后，更正自评。");
  await page.getByRole("button", { name: "保存自评更正" }).click();
  await expect(page.getByText("这项自评的 2 条记录")).toBeVisible();
  await page
    .getByLabel("下次从哪里继续？也可以写仍有疑问的地方")
    .fill("继续核对时间可得性");
  await saved(page);
  await shot(page, "成果与评价-桌面");
  await page.reload();
  await saved(page);
  const d = await detail(context, id);
  expect(d.submissionsList.at(-1)?.assistance.helpIds).toContain("QH1");
  expect(d.selfReviews[1].supersedesId).toBe(d.selfReviews[0].id);
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "下载已保存成果" }).click(),
  ]);
  await download.saveAs(`${evidence}/合成量化成果.json`);
  await writeFile(".runtime/learning-e2e.json", JSON.stringify({ quant: id }));
  expect(errors).toEqual([]);
});
test("销售：证据选择、开放作答、归档与恢复保持成果", async ({
  page,
  context,
}) => {
  if (process.env.E2E_PHASE === "reopen") return;
  test.setTimeout(90000);
  await login(page);
  const id = await start(page, "sales-discovery");
  await stage(page, "练习");
  await page.getByLabel("E2 · 有限抽样记录").check();
  await page.locator("input[name=evidence]").nth(5).check();
  await page
    .getByLabel("它们支持什么、不能证明什么？下一步先问谁？")
    .fill("E2和E6需要核对，不证明全部原因或预算已批。");
  await saved(page);
  await page.getByRole("button", { name: "记录这次练习" }).click();
  await saved(page);
  await shot(page, "销售证据-桌面");
  await stage(page, "换个情境");
  for (const f of [
    { id: "evidence", v: "有限记录不能代表整体，缺失保留未知。" },
    { id: "questions", v: "向业务与采购核对缺失原因、比较样本、决策条件。" },
    { id: "plan", v: "先小范围比较并记录成本，证据不足则停止扩大。" },
    { id: "uncertainty", v: "新资料可能改变行动顺序。" },
  ])
    await page.locator(`#${f.id}`).fill(f.v);
  await saved(page);
  await page.getByRole("button", { name: "保存这次原答", exact: true }).click();
  await expect(
    page.getByText("最近一次原答已保存，开放判断未人工评议。"),
  ).toBeVisible();
  await saved(page);
  await page.getByRole("button", { name: "归档这次记录", exact: true }).click();
  await page.getByRole("button", { name: "确认归档", exact: true }).click();
  await expect(page.locator(".learn-save [role=status]")).toHaveText(
    "已归档，内容保留",
  );
  await shot(page, "归档记录-桌面");
  await page.goto("/learn");
  await page.getByRole("button", { name: "已归档", exact: true }).click();
  await page.locator(`a[href="/learn/session/${id}"]`).click();
  await page
    .getByRole("button", { name: "恢复到当前学习", exact: true })
    .click();
  await saved(page);
  const d = await detail(context, id);
  expect(d.archived).toBe(false);
  expect(d.submissionsList).toHaveLength(2);
  expect(d.submissionsList[1].numericChecks).toEqual([]);
});
test("响应丢失与连续输入、修订冲突、会话失效及归属拒绝", async ({
  page,
  context,
  browser,
}) => {
  if (process.env.E2E_PHASE === "reopen") return;
  test.setTimeout(150000);
  await login(page);
  const id = await start(page, "quant-cost");
  let lost = false;
  await page.route("**/api/learning", async (route) => {
    if (
      !lost &&
      route.request().method() === "POST" &&
      route.request().postDataJSON()?.operation?.type === "save"
    ) {
      lost = true;
      await route.fetch();
      await route.abort();
    } else await route.continue();
  });
  await page
    .getByLabel("现在的想法（不确定也可以）")
    .fill("响应丢失仍保留这份原文");
  await expect(page.getByText(/连接中断，结果尚未确认/)).toBeVisible();
  const before = (await detail(context, id)).revision;
  await page.getByRole("button", { name: "重试原请求", exact: true }).click();
  await saved(page);
  expect((await detail(context, id)).revision).toBe(before);
  await page.unroute("**/api/learning");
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
  await page.getByLabel("现在的想法（不确定也可以）").fill("第一段");
  await expect.poll(() => delayed).toBe(true);
  await page
    .getByLabel("现在的想法（不确定也可以）")
    .fill("第一段之后继续补充");
  release!();
  await saved(page);
  expect((await detail(context, id)).draft.answers.baseline).toBe(
    "第一段之后继续补充",
  );
  await page.unroute("**/api/learning");
  const d = await detail(context, id);
  expect(
    (
      await api(context, {
        type: "save",
        id,
        revision: d.revision,
        draft: { ...d.draft, nextStep: "另一个窗口的更新" },
      })
    ).status(),
  ).toBe(200);
  const [conflict] = await Promise.all([
    page.waitForResponse(
      (r) =>
        r.url().endsWith("/api/learning") &&
        r.request().method() === "POST" &&
        r.request().postDataJSON()?.operation?.draft?.answers?.baseline ===
          "冲突时要保留的草稿",
      { timeout: 15000 },
    ),
    page.getByLabel("现在的想法（不确定也可以）").fill("冲突时要保留的草稿"),
  ]);
  expect(conflict.status()).toBe(409);
  await expect(page.getByText(/其他页面已更新这条记录/)).toBeVisible();
  await expect(page.getByLabel("现在的想法（不确定也可以）")).toHaveValue(
    "冲突时要保留的草稿",
  );
  await shot(page, "冲突保留-桌面");
  page.once("dialog", (dialog) => dialog.accept());
  await page
    .getByRole("button", { name: "重新读取账号记录", exact: true })
    .click();
  await saved(page);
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
  await page
    .getByLabel("现在的想法（不确定也可以）")
    .fill("重新登录后接着保存");
  await expect(page.getByRole("heading", { name: "欢迎回来" })).toBeVisible();
  await page.getByLabel("邮箱", { exact: true }).fill(email);
  await page.getByLabel("密码", { exact: true }).fill(password);
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await saved(page);
  expect((await detail(context, id)).draft.answers.baseline).toBe(
    "重新登录后接着保存",
  );
  const ctx = await browser.newContext(),
    otherPage = await ctx.newPage();
  try {
    await login(otherPage, otherEmail);
    expect(
      (
        await ctx.request.get(`/api/learning/${id}`, {
          headers: { "X-Learning-User": other },
        })
      ).status(),
    ).toBe(404);
    expect(
      (
        await context.request.get(`/api/learning/${id}`, {
          headers: { "X-Learning-User": other },
        })
      ).status(),
    ).toBe(401);
  } finally {
    await ctx.close();
  }
});
test("跨窗口归档后丢弃迟到响应，原有学习内容仍可找回", async ({
  page,
  context,
}) => {
  if (process.env.E2E_PHASE === "reopen") return;
  test.setTimeout(90000);
  await login(page);
  const id = await start(page, "quant-cost");
  const second = await context.newPage();
  let release: (() => void) | undefined;
  const hold = new Promise<void>((r) => {
    release = r;
  });
  let committed = false;
  await page.route("**/api/learning", async (route) => {
    if (
      !committed &&
      route.request().method() === "POST" &&
      route.request().postDataJSON()?.operation?.type === "save"
    ) {
      const r = await route.fetch();
      committed = true;
      await hold;
      await route.fulfill({ response: r });
    } else await route.continue();
  });
  await page
    .getByLabel("现在的想法（不确定也可以）")
    .fill("已提交保存，等待响应时归档");
  await expect.poll(() => committed).toBe(true);
  await second.goto(`/learn/session/${id}`);
  await saved(second);
  await second
    .getByRole("button", { name: "归档这次记录", exact: true })
    .click();
  await second.getByRole("button", { name: "确认归档", exact: true }).click();
  await expect(page.getByText(/另一页面已归档此记录/)).toBeVisible();
  release!();
  await expect(page.locator(".learn-save [role=status]")).toHaveText(
    "已归档，内容保留",
  );
  expect((await detail(context, id)).archived).toBe(true);
  await shot(page, "跨窗口归档-桌面");
  await second.close();
});
test("长文本、材料展开、八种视口、键盘与减少动画", async ({
  page,
  context,
}) => {
  if (process.env.E2E_PHASE === "reopen") return;
  test.setTimeout(150000);
  await login(page);
  const id = await start(page, "sales-discovery");
  await page
    .getByLabel("现在的想法（不确定也可以）")
    .fill("先核对资料、条件和未知。".repeat(80));
  await saved(page);
  await stage(page, "练习");
  const sizes = [
      [1440, 1000],
      [1024, 900],
      [821, 900],
      [820, 900],
      [601, 850],
      [600, 850],
      [390, 844],
      [320, 740],
    ],
    results = [];
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    await page.getByText("材料与版本", { exact: true }).click();
    await shot(page, `学习布局-${width}`);
    const size = await page.evaluate(() => ({
      viewport: innerWidth,
      scroll: document.documentElement.scrollWidth,
    }));
    expect(size.scroll).toBeLessThanOrEqual(width + 1);
    results.push(size);
    await page.getByText("材料与版本", { exact: true }).click();
  }
  await page.emulateMedia({ reducedMotion: "reduce" });
  await stage(page, "起点");
  expect(
    await page
      .locator(".learn-stage")
      .evaluate((e) => getComputedStyle(e).animationName),
  ).toBe("none");
  await page.getByLabel("现在的想法（不确定也可以）").focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  expect(
    await page
      .getByLabel("现在的想法（不确定也可以）")
      .evaluate((e) => parseFloat(getComputedStyle(e).outlineWidth)),
  ).toBeGreaterThan(0);
  await shot(page, "窄屏长文与键盘");
  await writeFile(
    `${evidence}/learning-layout.json`,
    JSON.stringify(results, null, 2),
  );
  expect((await catalog(context)).entries.some((e) => e.id === id)).toBe(true);
});
test("中途接续线索：账号保存、列表摘录、展开、归档和重启读回", async ({
  page,
  context,
}) => {
  test.setTimeout(150000);
  const label = "下次从哪里继续？也可以写仍有疑问的地方";
  const note =
    "回到有限抽样：先分清客户说法与已有证据。🧭\n" +
    "https://example.test/" +
    "long-fragment-".repeat(24) +
    "\n继续核对未知条件。".repeat(200);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await login(page);
  if (process.env.E2E_PHASE === "reopen") {
    const { id } = JSON.parse(
      await readFile(".runtime/learning-resume-e2e.json", "utf8"),
    );
    const row = page.locator(`.learn-records a[href="/learn/session/${id}"]`);
    await expect(row).toContainText("回到有限抽样");
    await row.click();
    await expect(
      page
        .getByRole("navigation", { name: "学习步骤" })
        .getByRole("button", { name: /理解/ }),
    ).toHaveAttribute("aria-current", "step");
    await page.getByText("记下下次从哪里继续", { exact: true }).click();
    await expect(page.getByLabel(label)).toHaveValue(note);
    await shot(page, "中断恢复-应用重开");
    return;
  }
  for (let i = 0; i < 5; i++) {
    const r = await api(context, {
      type: "start",
      id: randomUUID(),
      unitId: "sales-discovery",
      goalId: null,
      acknowledgeInternal: true,
    });
    expect(r.status()).toBe(200);
  }
  await page.reload();
  const id = await start(page, "sales-discovery");
  await stage(page, "理解");
  const summary = page.getByText("记下下次从哪里继续", { exact: true });
  await summary.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByLabel(label)).toBeVisible();
  await page.getByLabel(label).fill(note);
  await expect
    .poll(async () => (await detail(context, id)).draft.nextStep)
    .toBe(note);
  await saved(page);
  await shot(page, "接续线索-阅读中展开");
  await page
    .getByRole("navigation", { name: "主导航" })
    .getByRole("link", { name: "学习记录", exact: true })
    .click();
  let row = page.locator(`.learn-records a[href="/learn/session/${id}"]`);
  await expect(row).toContainText("接着看：理解");
  await expect(row).toContainText("回到有限抽样");
  expect(
    (await catalog(context)).entries.find((e) => e.id === id)
      ?.resumeNoteTruncated,
  ).toBe(true);
  await expect(page.locator(".learn-records li")).toHaveCount(5);
  const listBox = await page.locator(".learn-records").boundingBox(),
    newBox = await page.locator(".learn-choices").boundingBox();
  expect(listBox!.y).toBeLessThan(newBox!.y);
  await page.getByRole("button", { name: /查看其余/ }).click();
  expect(await page.locator(".learn-records li").count()).toBeGreaterThan(5);
  await page.getByRole("button", { name: "收起为最近 5 条" }).click();
  const sizes = [
    [1440, 1000],
    [1024, 900],
    [821, 900],
    [820, 900],
    [601, 850],
    [600, 850],
    [390, 844],
    [320, 740],
  ];
  const layouts = [];
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => document.fonts.ready);
    await shot(page, `接续列表-${width}`);
    const dims = await page.evaluate(() => ({
      viewport: innerWidth,
      scroll: document.documentElement.scrollWidth,
    }));
    expect(dims.scroll).toBeLessThanOrEqual(width + 1);
    layouts.push(dims);
  }
  await row.focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  expect(
    await row.evaluate((e) => parseFloat(getComputedStyle(e).outlineWidth)),
  ).toBeGreaterThan(0);
  await page.screenshot({ path: `${evidence}/接续列表-键盘焦点.png` });
  await page.keyboard.press("Enter");
  await saved(page);
  await page.getByText("记下下次从哪里继续", { exact: true }).click();
  await expect(page.getByLabel(label)).toHaveValue(note);
  await page.getByText("记下下次从哪里继续", { exact: true }).click();
  await page.getByRole("button", { name: "记下下一步", exact: true }).click();
  await expect(page.getByLabel(label)).toBeFocused();
  await expect(page.getByLabel(label)).toBeInViewport();
  await page.screenshot({ path: `${evidence}/接续线索-手机快捷定位.png` });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await stage(page, "练习");
  expect(
    await page
      .locator(".learn-stage")
      .evaluate((e) => getComputedStyle(e).animationName),
  ).toBe("none");
  await stage(page, "理解");
  await page.getByLabel(label).fill("");
  await expect
    .poll(async () => (await detail(context, id)).draft.nextStep)
    .toBe("");
  const menu1 = page.getByRole("button", { name: "打开菜单" });
  if (await menu1.isVisible()) await menu1.click();
  await page
    .getByRole("navigation", { name: "主导航" })
    .getByRole("link", { name: "学习记录", exact: true })
    .click();
  row = page.locator(`.learn-records a[href="/learn/session/${id}"]`);
  await expect(row).toContainText("接着看：理解");
  await expect(row).toContainText("继续");
  await expect(row).not.toContainText("回到有限抽样");
  await row.click();
  await page.getByText("记下下次从哪里继续", { exact: true }).click();
  await page.getByLabel(label).fill(note);
  await expect
    .poll(async () => (await detail(context, id)).draft.nextStep)
    .toBe(note);
  await saved(page);
  await page.getByRole("button", { name: "归档这次记录", exact: true }).click();
  await page.getByRole("button", { name: "确认归档", exact: true }).click();
  await expect(page.locator(".learn-save [role=status]")).toHaveText(
    "已归档，内容保留",
  );
  await expect(page.getByLabel(label)).toBeDisabled();
  const menu2 = page.getByRole("button", { name: "打开菜单" });
  if (await menu2.isVisible()) await menu2.click();
  await page
    .getByRole("navigation", { name: "主导航" })
    .getByRole("link", { name: "学习记录", exact: true })
    .click();
  await page.getByRole("button", { name: "已归档", exact: true }).click();
  row = page.locator(`.learn-records a[href="/learn/session/${id}"]`);
  await expect(row).toContainText("回到有限抽样");
  await shot(page, "接续列表-归档窄屏");
  await row.click();
  await page
    .getByRole("button", { name: "恢复到当前学习", exact: true })
    .click();
  await saved(page);
  await page.getByText("记下下次从哪里继续", { exact: true }).click();
  await expect(page.getByLabel(label)).toHaveValue(note);
  await expect(page.getByLabel(label)).toBeEditable();
  await shot(page, "接续线索-窄屏恢复");
  await writeFile(".runtime/learning-resume-e2e.json", JSON.stringify({ id }));
  await writeFile(
    `${evidence}/resume-layout.json`,
    JSON.stringify(layouts, null, 2),
  );
  expect(errors).toEqual([]);
});

test("成果笔记：销售原答选择、预览、真实领域创建、响应丢失重开与独立编辑", async ({
  page,
  context,
}) => {
  test.setTimeout(180000);
  await login(page);
  if (process.env.E2E_PHASE === "reopen") {
    const { salesNote } = JSON.parse(
      await readFile(".runtime/learning-note-e2e.json", "utf8"),
    );
    await page.goto(`/knowledge/${salesNote}`);
    await expect(
      page.getByText("独立笔记补充：这个结论只适用于当前证据。"),
    ).toBeVisible();
    await expect(page.locator(".katex").first()).toBeVisible();
    return;
  }
  const id = await start(page, "sales-discovery");
  await stage(page, "留下成果");
  await page
    .getByRole("button", { name: "整理为独立笔记", exact: true })
    .click();
  await expect(page.getByText(/还没有可以整理的成果/)).toBeVisible();
  await page.getByRole("button", { name: "关闭对话框" }).click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await stage(page, "起点");
  const original =
    "先核对样本与时间范围。\n```\n<script>window.noteExecuted=true</script>\n```\n$$x^2$$\n" +
    "不能把一句客户说法当成充分证据。".repeat(50);
  await page.getByLabel("现在的想法（不确定也可以）").fill(original);
  await saved(page);
  await page.getByRole("button", { name: "记录这个起点" }).click();
  await saved(page);
  await stage(page, "留下成果");
  await page
    .getByRole("button", { name: "整理为独立笔记", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "整理为独立笔记" });
  await expect(dialog.getByText(/还没有自定义领域/)).toBeVisible();
  const [library] = await Promise.all([
    page.waitForEvent("popup"),
    dialog.getByRole("link", { name: /先创建领域/ }).click(),
  ]);
  await library
    .getByRole("button", { name: "＋ 新建领域", exact: true })
    .click();
  await library
    .getByLabel("领域名称", { exact: true })
    .fill("判断与证据（合成验收）");
  await library.getByRole("button", { name: "保存领域", exact: true }).click();
  await expect(library.getByRole("dialog")).not.toBeVisible();
  await library.close();
  await dialog.getByRole("button", { name: "刷新领域" }).click();
  await expect(
    dialog
      .getByLabel("放入哪个领域")
      .getByRole("option", { name: "判断与证据（合成验收）" }),
  ).toHaveCount(1);
  await dialog
    .getByLabel("放入哪个领域")
    .selectOption({ label: "判断与证据（合成验收）" });
  await dialog
    .getByLabel("笔记标题", { exact: true })
    .fill("销售判断：保留证据与适用边界");
  await dialog.getByRole("checkbox", { name: /起点原答/ }).check();
  await shot(page, "独立笔记-选择成果");
  await dialog.getByRole("button", { name: "预览笔记", exact: true }).click();
  await expect(
    dialog.getByRole("region", { name: "独立笔记预览" }),
  ).toContainText(original);
  expect(await page.evaluate(() => "noteExecuted" in window)).toBe(false);
  const sizes = [
      [1440, 1000],
      [1024, 900],
      [821, 900],
      [820, 900],
      [601, 850],
      [600, 850],
      [390, 844],
      [320, 740],
      [320, 568],
    ],
    layouts = [];
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
    await page.screenshot({
      path: `${evidence}/独立笔记-预览-${width}x${height}.png`,
    });
    const dim = await page.evaluate(() => ({
      viewport: innerWidth,
      scroll: document.documentElement.scrollWidth,
    }));
    expect(dim.scroll).toBeLessThanOrEqual(width + 1);
    layouts.push(dim);
    await expect(
      dialog.getByRole("button", { name: "确认创建独立笔记" }),
    ).toBeInViewport({ ratio: 1 });
  }
  await page.emulateMedia({ reducedMotion: "reduce" });
  await dialog.getByRole("button", { name: "确认创建独立笔记" }).focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  expect(
    await dialog
      .getByRole("button", { name: "确认创建独立笔记" })
      .evaluate((e) => parseFloat(getComputedStyle(e).outlineWidth)),
  ).toBeGreaterThan(0);
  await page.screenshot({ path: `${evidence}/独立笔记-键盘焦点.png` });
  let lost = false,
    command: Record<string, unknown> | null = null;
  await page.route(`**/api/learning/${id}/note`, async (route) => {
    if (
      !lost &&
      route.request().method() === "POST" &&
      route.request().postDataJSON().mode === "create"
    ) {
      lost = true;
      command = route.request().postDataJSON().command;
      await route.fetch();
      await route.abort();
    } else await route.continue();
  });
  await dialog.getByRole("button", { name: "确认创建独立笔记" }).click();
  await expect(dialog.getByText(/创建结果尚未确认/)).toBeVisible();
  expect(lost).toBe(true);
  await shot(page, "独立笔记-结果未确认");
  page.once("dialog", (d) => d.accept());
  await page.reload();
  await page.getByRole("button", { name: "继续确认笔记保存" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "重试原请求", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "笔记已保存到账号" }),
  ).toBeVisible();
  const knowledge = await (await context.request.get("/api/knowledge")).json();
  expect(
    knowledge.nodes.filter((n: { id: string }) => n.id === command?.nodeId),
  ).toHaveLength(1);
  const [notePage] = await Promise.all([
    page.waitForEvent("popup"),
    page.getByRole("link", { name: /打开笔记继续编辑/ }).click(),
  ]);
  await expect(notePage).toHaveURL(/\/knowledge\/[a-f0-9-]+/);
  const noteId = new URL(notePage.url()).pathname.split("/").at(-1)!;
  await expect(
    notePage.getByRole("heading", {
      name: "销售判断：保留证据与适用边界",
      level: 1,
      exact: true,
    }),
  ).toBeVisible();
  await notePage.getByRole("button", { name: "编辑笔记", exact: true }).click();
  const text = notePage.getByLabel("我的笔记", { exact: false }),
    old = await text.inputValue();
  await text.fill(
    old + "\n\n独立笔记补充：这个结论只适用于当前证据。\n\n$$a^2+b^2=c^2$$",
  );
  await expect(notePage.locator(".knowledge-save")).toHaveText("已保存");
  await notePage.reload();
  await expect(
    notePage.getByText("独立笔记补充：这个结论只适用于当前证据。"),
  ).toBeVisible();
  await notePage.getByRole("button", { name: "阅读", exact: true }).click();
  await expect(notePage.locator(".katex").first()).toBeVisible();
  await shot(notePage, "独立笔记-编辑后重开");
  expect(
    (await detail(context, id)).submissionsList[0].draft.answers.baseline,
  ).toBe(original);
  await notePage.close();
  await page.getByRole("button", { name: "关闭对话框" }).click();
  await page.getByRole("button", { name: "归档这次记录", exact: true }).click();
  await page.getByRole("button", { name: "确认归档", exact: true }).click();
  await expect(page.locator(".learn-save [role=status]")).toHaveText(
    "已归档，内容保留",
  );
  // The graph must expose the saved independent note, even when its learning
  // source is archived. Follow the real reading link before checking provenance.
  await page.goto(`/star-map?focus=${noteId}`);
  await expect(page.locator(".sgm-loading")).toHaveCount(0);
  await page.getByRole("button", { name: "知识列表", exact: true }).click();
  const graphNote = page.getByRole("dialog").getByRole("link", {
    name: /销售判断：保留证据与适用边界/,
  });
  await expect(graphNote).toHaveAttribute(
    "href",
    `/knowledge/${noteId}?view=read&from=star-map`,
  );
  await graphNote.click();
  await expect(
    page.getByRole("link", { name: "返回知识星图", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("独立笔记补充：这个结论只适用于当前证据。"),
  ).toBeVisible();
  await shot(page, "独立笔记-星图进入真实成果");
  await page.getByRole("button", { name: "来源与关系", exact: true }).click();
  const [sourcePage] = await Promise.all([
    page.waitForEvent("popup"),
    page
      .locator(".knowledge-source-list")
      .getByRole("link", { name: /起点原答/ })
      .click(),
  ]);
  const sourceId = (await detail(context, id)).submissionsList[0].id;
  const sourceRecord = sourcePage.locator(`#learning-submission-${sourceId}`);
  await expect(sourceRecord).toHaveAttribute("open", "");
  await expect(sourceRecord).toContainText(original);
  await expect(sourceRecord.locator("summary")).toBeFocused();
  await shot(sourcePage, "独立笔记-归档原答回查");
  await sourcePage.close();
  for (const [width, height] of [
    [390, 844],
    [600, 850],
    [320, 568],
  ]) {
    const fresh = await context.newPage();
    await fresh.setViewportSize({ width, height });
    await fresh.goto(`/learn/session/${id}#outcome`);
    await fresh
      .getByRole("button", { name: "整理为独立笔记", exact: true })
      .click();
    const previewDialog = fresh.getByRole("dialog");
    await expect(
      previewDialog
        .getByLabel("放入哪个领域")
        .getByRole("option", { name: "判断与证据（合成验收）" }),
    ).toHaveCount(1);
    await previewDialog
      .getByLabel("放入哪个领域")
      .selectOption({ label: "判断与证据（合成验收）" });
    await previewDialog
      .getByLabel("笔记标题", { exact: true })
      .fill("销售判断：保留证据与适用边界");
    await previewDialog.getByRole("checkbox", { name: /起点原答/ }).check();
    await previewDialog
      .getByRole("button", { name: "预览笔记", exact: true })
      .click();
    await expect(
      previewDialog.getByRole("button", { name: "确认创建独立笔记" }),
    ).toBeInViewport({ ratio: 1 });
    await expect(fresh.locator("dialog[open]")).toHaveCount(1);
    await fresh.evaluate(() => document.fonts.ready);
    await fresh.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
    await fresh.screenshot({
      path: `${evidence}/独立笔记-新窗口-${width}x${height}.png`,
    });
    if (width === 390) {
      const region = previewDialog.getByRole("region", {
        name: "独立笔记预览",
      });
      await region.focus();
      await fresh.keyboard.press("Tab");
      await fresh.keyboard.press("Shift+Tab");
      await expect(region).toBeFocused();
      expect(
        await region.evaluate((e) =>
          parseFloat(getComputedStyle(e).outlineWidth),
        ),
      ).toBeGreaterThan(0);
      await fresh.keyboard.press("PageDown");
      await expect
        .poll(() => region.evaluate((e) => e.scrollTop))
        .toBeGreaterThan(0);
      await fresh.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          ),
      );
      await fresh.screenshot({ path: `${evidence}/独立笔记-预览键盘阅读.png` });
    }
    await fresh.close();
  }
  await writeFile(
    ".runtime/learning-note-e2e.json",
    JSON.stringify({ sales: id, salesNote: noteId }),
  );
  await writeFile(
    `${evidence}/note-layout.json`,
    JSON.stringify(layouts, null, 2),
  );
});

test("成果笔记：量化计算与代码来源、账号切换拒绝并原账号恢复", async ({
  page,
  context,
}) => {
  test.setTimeout(150000);
  await login(page);
  if (process.env.E2E_PHASE === "reopen") {
    const { quantNote } = JSON.parse(
      await readFile(".runtime/learning-note-e2e.json", "utf8"),
    );
    await page.goto(`/knowledge/${quantNote}`);
    await expect(
      page.getByText(/来源为浏览器报告（client_reported）/),
    ).toBeVisible();
    return;
  }
  const id = await start(page, "quant-cost");
  await stage(page, "练习");
  await page.getByRole("button", { name: "保存这次计算", exact: true }).click();
  await saved(page);
  const d = await detail(context, id);
  expect(
    (
      await api(context, {
        type: "save-code-run",
        id,
        revision: d.revision,
        draft: d.draft,
        report: {
          executionId: randomUUID(),
          language: "sql",
          environmentId: "duckdb-wasm-1.32.0-eh-v1",
          code: "SELECT 'synthetic' AS source",
          datasetHash: d.content.experimentDataset!.sha256,
          status: "completed",
          output: {
            kind: "table",
            fields: ["source"],
            rows: [["synthetic"]],
            truncated: false,
          },
          message: "合成已保存运行，用于验证整理笔记；本测试未执行该代码。",
          elapsedMs: 1,
        },
      })
    ).status(),
  ).toBe(200);
  await page.reload();
  await stage(page, "留下成果");
  await page
    .getByRole("button", { name: "整理为独立笔记", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(
    dialog
      .getByLabel("放入哪个领域")
      .getByRole("option", { name: "判断与证据（合成验收）" }),
  ).toHaveCount(1);
  await dialog
    .getByLabel("放入哪个领域")
    .selectOption({ label: "判断与证据（合成验收）" });
  await dialog
    .getByLabel("笔记标题", { exact: true })
    .fill("量化计算与浏览器运行（合成）");
  await dialog.getByRole("checkbox", { name: /固定参数计算/ }).check();
  await dialog.getByRole("checkbox", { name: /SQL运行记录/ }).check();
  await dialog.getByRole("button", { name: "预览笔记", exact: true }).click();
  await expect(
    dialog.getByRole("region", { name: "独立笔记预览" }),
  ).toContainText("client_reported");
  await shot(page, "独立笔记-量化预览");
  const otherPage = await context.newPage();
  await login(otherPage, otherEmail);
  await dialog.getByRole("button", { name: "确认创建独立笔记" }).click();
  await expect(dialog.getByText(/请登录原账号后继续/)).toBeVisible();
  expect(
    (await (await context.request.get("/api/knowledge")).json()).nodes,
  ).toHaveLength(0);
  await shot(page, "独立笔记-账号变更拒绝");
  await dialog.getByLabel("邮箱", { exact: true }).fill(email);
  await dialog.getByLabel("密码", { exact: true }).fill(password);
  await dialog.getByRole("button", { name: "登录", exact: true }).click();
  await expect(
    dialog.getByRole("heading", { name: "笔记已保存到账号" }),
  ).toBeVisible();
  const href = await dialog
      .getByRole("link", { name: /打开笔记继续编辑/ })
      .getAttribute("href"),
    noteId = href!.split("/").at(-1)!;
  const n = await (
    await context.request.get(`/api/knowledge/${noteId}`)
  ).json();
  expect(n.sources).toHaveLength(2);
  expect(n.note.body).toContain("client_reported");
  expect(n.note.body).toContain(
    d.content.dataset.version.replaceAll(".", "\\."),
  );
  const [notePage] = await Promise.all([
    page.waitForEvent("popup"),
    dialog.getByRole("link", { name: /打开笔记继续编辑/ }).click(),
  ]);
  await notePage
    .getByRole("button", { name: "来源与关系", exact: true })
    .click();
  const records = await detail(context, id);
  for (const source of [
    { label: /固定参数计算/, kind: "calculation", id: records.runs[0].id },
    { label: /SQL运行记录/, kind: "code", id: records.codeRuns[0].id },
  ]) {
    const [sourcePage] = await Promise.all([
      notePage.waitForEvent("popup"),
      notePage
        .locator(".knowledge-source-list")
        .getByRole("link", { name: source.label })
        .click(),
    ]);
    const record = sourcePage.locator(`#learning-${source.kind}-${source.id}`);
    await expect(record).toHaveAttribute("open", "");
    await expect(record.locator("summary")).toBeFocused();
    await shot(sourcePage, `独立笔记-${source.kind}回查`);
    await sourcePage.close();
  }
  await notePage.close();
  await otherPage.close();
  const savedIds = JSON.parse(
    await readFile(".runtime/learning-note-e2e.json", "utf8"),
  );
  await writeFile(
    ".runtime/learning-note-e2e.json",
    JSON.stringify({ ...savedIds, quant: id, quantNote: noteId }),
  );
});
