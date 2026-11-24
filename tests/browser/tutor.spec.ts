import { test, expect, type Page, type BrowserContext } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { assertTestDatabase } from "../database-cleanup";
import type { TutorProvider } from "../../src/lib/tutor/provider";
import type { TutorContext } from "../../src/lib/tutor/context";
import { MODEL } from "../../src/lib/tutor/transport";
const email = "tutor@example.test",
  otherEmail = "tutor-other@example.test",
  password = process.env.E2E_PASSWORD!,
  report = process.env.LEARNING_ACCEPTANCE_DIR!;
let user = "",
  other = "",
  db: typeof import("../../src/lib/db").pool,
  learn: typeof import("../../src/lib/learning/store"),
  tutor: typeof import("../../src/lib/tutor/store");
test.beforeAll(async () => {
  db = (await import("../../src/lib/db")).pool;
  await assertTestDatabase(
    db,
    new URL(process.env.DATABASE_URL!).pathname.slice(1),
  );
  const { createAuth } = await import("../../src/lib/auth");
  for (const mail of [email, otherEmail]) {
    let u = (await db.query('SELECT id FROM "user" WHERE email=$1', [mail]))
      .rows[0];
    if (!u && process.env.E2E_PHASE !== "reopen")
      u = (
        await createAuth(true).api.signUpEmail({
          body: { name: "上下文辅导合成验收", email: mail, password },
        })
      ).user;
    if (mail === email) user = u.id;
    else other = u.id;
  }
  learn = await import("../../src/lib/learning/store");
  tutor = await import("../../src/lib/tutor/store");
  await mkdir(report, { recursive: true });
});
test.afterAll(async () => {
  await db.end();
});
async function login(page: Page, mail = email) {
  await page.goto("/login");
  await page.getByLabel("邮箱", { exact: true }).fill(mail);
  await page.getByLabel("密码", { exact: true }).fill(password);
  for (let i = 0; i < 2; i++) {
    const [r] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.url().endsWith("/api/auth/sign-in/email") &&
          r.request().method() === "POST",
      ),
      page.getByRole("button", { name: "登录", exact: true }).click(),
    ]);
    if (r.status() === 429 && i === 0) {
      await page.waitForTimeout(
        (Number(r.headers()["retry-after"] ?? 11) + 0.2) * 1000,
      );
      continue;
    }
    expect(r.status()).toBe(200);
    break;
  }
  await expect(page).toHaveURL(/\/(?:profile)?$/);
}
async function start(context: BrowserContext, unitId = "quant-cost") {
  const id = randomUUID();
  const r = await context.request.post("/api/learning", {
    headers: { Origin: "http://127.0.0.1:3211", "X-Learning-User": user },
    data: {
      requestId: randomUUID(),
      operation: {
        type: "start",
        id,
        unitId,
        goalId: null,
        acknowledgeInternal: true,
      },
    },
  });
  expect(r.status()).toBe(200);
  return id;
}
const sample = (c: TutorContext) => ({
  schemaVersion: 1,
  intent: c.intent,
  status: "grounded",
  summary: "先区分资金的分母和成交额的分母。",
  steps: [
    {
      text: "成本按成交额计算，再换成占资金的比例。\n\n$$\nP_{net}=P_{gross}-T(f+s)\n$$\n\n这里的 T 已包含买入与卖出，不需要再乘 2。",
      citations: [
        {
          sourceId: "task",
          quote: c.sources.find((s) => s.id === "task")!.text.slice(0, 30),
        },
      ],
    },
  ],
  limits: ["这是合成浏览器响应夹具；仅验证显示和保存，不评价真实模型。"],
  nextQuestion: "总成交额是资金的多少倍？",
});
const fake: TutorProvider = async (c) => ({
  content: JSON.stringify(sample(c)),
  finishReason: "stop",
  providerModel: MODEL,
  requestId: "synthetic-browser",
  usage: {
    inputTokens: 100,
    outputTokens: 200,
    totalTokens: 300,
    cachedTokens: null,
  },
  responseBytes: 1200,
});
async function intercept(
  page: Page,
  provider: TutorProvider = fake,
  drop: boolean | (() => boolean) = false,
) {
  let calls = 0;
  await page.route("**/api/learning/*/tutor", async (route) => {
    const request = route.request();
    if (request.method() !== "POST" || request.postDataJSON()?.type !== "send")
      return route.continue();
    calls++;
    const shouldDrop = typeof drop === "function" ? drop() : drop;
    const id = new URL(request.url()).pathname.split("/")[3];
    expect(request.headers()["x-learning-user"]).toBe(user);
    const status = await tutor.generateTutor(
      user,
      id,
      request.postDataJSON(),
      provider,
    );
    if (shouldDrop) await route.abort("failed");
    else await route.fulfill({ status: 200, json: status });
  });
  return () => calls;
}
async function open(page: Page, id: string, stage = "practice") {
  await page.goto(`/learn/session/${id}#${stage}`);
  await page.locator(".tutor-panel > summary").click();
  await expect(page.locator(".tutor-body")).toBeVisible();
}
async function prepare(page: Page, text = "为什么不用再乘 2？") {
  await page.getByLabel("这一步，哪里还没想明白？").fill(text);
  await page.getByRole("button", { name: "核对发送内容", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "发送并保存回答" }),
  ).toBeEnabled();
}
async function submit(page: Page) {
  await page.getByRole("button", { name: "发送并保存回答" }).click();
  await expect(
    page.getByRole("article", { name: "已保存辅导回答" }),
  ).toBeVisible();
}
test("真实页面：选择/预览不调用，成功保存、引用/公式、导出与重登", async ({
  page,
  context,
}) => {
  await login(page);
  if (process.env.E2E_PHASE === "reopen") {
    const saved = JSON.parse(
      await readFile(`${report}/tutor-browser-saved.json`, "utf8"),
    );
    for (const id of saved.ids) {
      await open(page, id);
      await page.locator(".tutor-history > summary").click();
      await page.locator(".tutor-history li button").first().click();
      await expect(
        page.getByRole("article", { name: "已保存辅导回答" }),
      ).toBeVisible();
    }
    return;
  }
  const id = await start(context),
    calls = await intercept(page);
  await open(page, id);
  await prepare(page);
  expect(calls()).toBe(0);
  await page
    .getByLabel("这一步，哪里还没想明白？")
    .fill("解释一下为什么 T 已包含买卖。");
  await expect(
    page.getByRole("button", { name: "发送并保存回答" }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "核对发送内容", exact: true }).click();
  await submit(page);
  expect(calls()).toBe(1);
  await expect(page.locator(".tutor-answer .katex")).toBeVisible();
  await page.getByText("查看这一段的依据（1处）", { exact: true }).click();
  await expect(page.locator(".tutor-citations blockquote")).toBeVisible();
  const exportR = await context.request.get(`/api/learning/${id}?export=1`, {
    headers: { "X-Learning-User": user },
  });
  const exported = await exportR.json();
  expect(exported.tutoring).toHaveLength(1);
  expect(exported.tutoring[0].input.attachedAttempt).toBeUndefined();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.locator(".tutor-answer").scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${report}/answer-1440.png` });
  await writeFile(
    `${report}/tutor-browser-saved.json`,
    JSON.stringify({ ids: [id] }),
  );
  await page.reload();
  await page.locator(".tutor-panel > summary").click();
  await page.locator(".tutor-history > summary").click();
  await page.locator(".tutor-history li button").click();
  await expect(page.locator(".tutor-answer")).toBeVisible();
  expect(calls()).toBe(1);
});
test("主动附思路、长输入、各尺寸/键盘、完整示范和归档回看", async ({
  page,
  context,
}) => {
  test.skip(
    process.env.E2E_PHASE === "reopen",
    "本组只在初次流程执行，重开由上一组实际回查",
  );
  await login(page);
  const id = await start(context, "sales-discovery"),
    calls = await intercept(page);
  await open(page, id);
  await page.getByRole("button", { name: "检查思路", exact: true }).click();
  await page
    .getByLabel("这一步，哪里还没想明白？")
    .fill("我的计划先核对采购流程，这样够不够？");
  await expect(
    page.getByRole("button", { name: "核对发送内容", exact: true }),
  ).toBeDisabled();
  await page.getByLabel("主动附上我的思路（不勾选就不发送）").check();
  await page
    .getByLabel("本次愿意发送的思路")
    .fill("先问报价用于哪项决策，核对预算审批与当前流程。".repeat(35));
  await page.getByRole("button", { name: "核对发送内容", exact: true }).click();
  expect(calls()).toBe(0);
  for (const [width, height] of [
    [1440, 1000],
    [820, 700],
    [600, 760],
    [390, 844],
    [320, 740],
  ]) {
    await page.setViewportSize({ width, height });
    await page
      .getByRole("button", { name: "发送并保存回答" })
      .scrollIntoViewIfNeeded();
    await expect(
      page.getByRole("button", { name: "发送并保存回答" }),
    ).toBeInViewport();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    ).toBe(true);
    await page.screenshot({ path: `${report}/preview-${width}.png` });
  }
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.getByRole("button", { name: "发送并保存回答" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".tutor-answer")).toBeVisible();
  await page.getByRole("button", { name: "完整示范", exact: true }).click();
  await prepare(page, "展示一个先核实预算审批的提问示范。");
  await submit(page);
  expect(calls()).toBe(2);
  await expect(
    page.getByText("本次使用了完整示范。同题复现不能据此认定独立掌握。", {
      exact: true,
    }),
  ).toBeVisible();
  const saved = JSON.parse(
    await readFile(`${report}/tutor-browser-saved.json`, "utf8"),
  );
  saved.ids.push(id);
  await writeFile(`${report}/tutor-browser-saved.json`, JSON.stringify(saved));
  const detail = await learn.readLearningSession(user, id);
  await learn.mutateLearning(user, {
    requestId: randomUUID(),
    operation: {
      type: "archive",
      id,
      revision: detail.revision,
      archived: true,
    },
  });
  await page.reload();
  await page.locator(".tutor-panel > summary").click();
  await expect(
    page.getByRole("button", { name: "发送并保存回答" }),
  ).toHaveCount(0);
  await page.locator(".tutor-history > summary").click();
  await page.locator(".tutor-history li button").first().click();
  await expect(page.locator(".tutor-answer")).toBeVisible();
  await page.screenshot({ path: `${report}/archived-320.png` });
});
test("等待可取消、响应丢失查回、刷新原请求、模型校验失败保留输入", async ({
  page,
  context,
}) => {
  test.skip(process.env.E2E_PHASE === "reopen");
  await login(page);
  const id = await start(context);
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  let mode = "cancel";
  const calls = await intercept(
    page,
    async (c) => {
      if (mode === "cancel") await gate;
      return mode === "invalid"
        ? { ...(await fake(c)), content: "{}" }
        : fake(c);
    },
    () => mode === "lost",
  );
  await open(page, id);
  await prepare(page);
  await page.getByRole("button", { name: "发送并保存回答" }).click();
  await expect(
    page.getByRole("button", { name: "取消这次请求" }),
  ).toBeVisible();
  await expect(page.locator(".learn-steps button").nth(1)).toBeDisabled();
  await page.getByRole("button", { name: "取消这次请求" }).click();
  await expect(page.getByText(/已取消这次请求，回答不会再保存/)).toBeVisible();
  await expect(
    page.getByRole("button", { name: "核对发送内容", exact: true }),
  ).toBeEnabled();
  release();
  expect(calls()).toBe(1);
  mode = "lost";
  await prepare(page, "响应丢失时是否仍能找回？");
  await page.getByRole("button", { name: "发送并保存回答" }).click();
  await expect(page.locator(".tutor-answer")).toBeVisible({ timeout: 15000 });
  expect(calls()).toBe(2);
  mode = "invalid";
  await prepare(page, "这次合成校验失败应保留问题");
  await page.getByRole("button", { name: "发送并保存回答" }).click();
  await expect(page.getByText(/回答的格式或引用没有通过核对/)).toBeVisible();
  await expect(page.getByLabel("这一步，哪里还没想明白？")).toHaveValue(
    "这次合成校验失败应保留问题",
  );
  await page.screenshot({ path: `${report}/invalid-response.png` });
});
test("真实Next接口：归属/来源/过期/默认测试适配器保护", async ({
  page,
  context,
}) => {
  test.skip(process.env.E2E_PHASE === "reopen");
  await login(page);
  const id = await start(context);
  const headers = { Origin: "http://127.0.0.1:3211", "X-Learning-User": user };
  const catalog = await context.request.get(
    `/api/learning/${id}/tutor?mode=catalog&stage=practice`,
    { headers },
  );
  expect(catalog.status()).toBe(200);
  const c = await catalog.json();
  const input = {
    snapshotHash: c.snapshotHash,
    stage: "practice",
    intent: "explain",
    question: "合成测试，不应调用云端。",
    sourceIds: c.defaultSourceIds,
  };
  const pre = await context.request.post(`/api/learning/${id}/tutor`, {
    headers,
    data: { type: "preview", revision: c.revision, input },
  });
  expect(pre.status()).toBe(200);
  const p = await pre.json();
  const send = await context.request.post(`/api/learning/${id}/tutor`, {
    headers,
    data: {
      type: "send",
      requestId: randomUUID(),
      revision: c.revision,
      input,
      packetHash: p.context.packetHash,
    },
  });
  expect(send.status()).toBe(200);
  expect((await send.json()).code).toBe("TEST_CLOUD_DISABLED");
  const badOrigin = await context.request.post(`/api/learning/${id}/tutor`, {
    headers: { ...headers, Origin: "https://untrusted.example" },
    data: { type: "cancel", requestId: randomUUID() },
  });
  expect(badOrigin.status()).toBe(403);
  expect(
    (
      await context.request.get(`/api/learning/${id}/tutor?mode=history`, {
        headers: { "X-Learning-User": other },
      })
    ).status(),
  ).toBe(401);
  await db.query('DELETE FROM "session" WHERE "userId"=$1', [user]);
  expect(
    (
      await context.request.get(`/api/learning/${id}/tutor?mode=history`, {
        headers,
      })
    ).status(),
  ).toBe(401);
  await login(page, otherEmail);
  expect(
    (
      await context.request.get(`/api/learning/${id}/tutor?mode=history`, {
        headers: { "X-Learning-User": other },
      })
    ).status(),
  ).toBe(404);
});
test("生成期间跨窗口改稿：拒绝旧回答并提供重新读取，不覆盖新草稿", async ({
  page,
  context,
}) => {
  test.skip(process.env.E2E_PHASE === "reopen");
  await login(page);
  const id = await start(context);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  await intercept(page, async (c) => {
    await gate;
    return fake(c);
  });
  await open(page, id);
  await prepare(page);
  await page.getByRole("button", { name: "发送并保存回答" }).click();
  await expect(
    page.getByRole("button", { name: "取消这次请求" }),
  ).toBeVisible();
  const prior = await learn.readLearningSession(user, id);
  prior.draft.answers.interpretation = "另一窗口保存的判断，必须保留。";
  await learn.mutateLearning(user, {
    requestId: randomUUID(),
    operation: {
      type: "save",
      id,
      revision: prior.revision,
      draft: prior.draft,
    },
  });
  release();
  await expect(page.getByText(/等待期间学习记录发生变化/)).toBeVisible();
  await expect(
    page.getByRole("button", { name: "重新读取账号记录", exact: true }),
  ).toBeEnabled();
  await page
    .getByRole("button", { name: "重新读取账号记录", exact: true })
    .click();
  expect(
    (await learn.readLearningSession(user, id)).draft.answers.interpretation,
  ).toBe("另一窗口保存的判断，必须保留。");
  expect((await tutor.tutorHistory(user, id)).records).toHaveLength(0);
  await expect(page.getByLabel("这一步，哪里还没想明白？")).toHaveValue(
    "为什么不用再乘 2？",
  );
});
test("发送前选区/原文核对；键盘焦点；待处理请求刷新后不重复调用", async ({
  page,
  context,
}) => {
  test.skip(process.env.E2E_PHASE === "reopen");
  await login(page);
  const id = await start(context);
  await open(page, id);
  await page.getByLabel("这一步，哪里还没想明白？").fill("解释选中文字。");
  await page.keyboard.press("Tab");
  await expect(
    page.getByLabel("主动附上我的思路（不勾选就不发送）"),
  ).toBeFocused();
  await page.getByText(/^本次材料与选区/).click();
  await page.getByText("指定一段原文（可选）", { exact: true }).click();
  const area = page.getByLabel("在下面选中文字");
  await area.focus();
  await page.keyboard.press("ControlOrMeta+A");
  expect(
    await area.evaluate(
      (e) =>
        (e as HTMLTextAreaElement).selectionEnd -
        (e as HTMLTextAreaElement).selectionStart,
    ),
  ).toBeGreaterThan(0);
  await page.getByRole("button", { name: "采用选中文字", exact: true }).click();
  await expect(page.locator(".tutor-selection blockquote")).toBeVisible();
  await page.getByRole("button", { name: "核对发送内容", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "发送并保存回答" }),
  ).toBeEnabled();
  const c = await tutor.tutorCatalog(user, id, "practice"),
    input = {
      snapshotHash: c.snapshotHash,
      stage: "practice",
      intent: "hint",
      question: "合成刷新恢复请求",
      sourceIds: c.defaultSourceIds,
    };
  const p = await tutor.previewTutor(user, id, {
    type: "preview",
    revision: c.revision,
    input,
  });
  const requestId = randomUUID();
  let release!: () => void, entered!: () => void;
  const gate = new Promise<void>((r) => (release = r)),
    started = new Promise<void>((r) => (entered = r));
  let calls = 0;
  const running = tutor.generateTutor(
    user,
    id,
    {
      type: "send",
      requestId,
      revision: c.revision,
      packetHash: p.context.packetHash,
      input,
    },
    async (ctx) => {
      calls++;
      entered();
      await gate;
      return fake(ctx);
    },
  );
  await started;
  await page.reload();
  await page.locator(".tutor-panel > summary").click();
  await expect(
    page.getByRole("button", { name: "取消这次请求" }),
  ).toBeVisible();
  release();
  await running;
  await expect(page.locator(".tutor-answer")).toBeVisible({ timeout: 15000 });
  expect(calls).toBe(1);
});
