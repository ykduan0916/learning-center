import { test, expect, type Page, type BrowserContext } from "@playwright/test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { Pool } from "pg";
import { assertTestDatabase } from "../database-cleanup";
import { randomUUID } from "node:crypto";
const email = "memory@example.test",
  secondEmail = "memory-other@example.test",
  password = process.env.E2E_PASSWORD!;
const evidence =
  process.env.LEARNING_ACCEPTANCE_DIR || "work/memory-acceptance";
let owner = "",
  other = "";
async function login(page: Page, mail = email) {
  await page.goto("/login");
  await page.getByLabel("邮箱", { exact: true }).fill(mail);
  await page.getByLabel("密码", { exact: true }).fill(password);
  async function submit() {
    const [r] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.url().endsWith("/api/auth/sign-in/email") &&
          r.request().method() === "POST",
      ),
      page.getByRole("button", { name: "登录", exact: true }).click(),
    ]);
    return r;
  }
  let r = await submit();
  if (r.status() === 429) {
    const wait = Number(r.headers()["retry-after"] || 11);
    expect(wait).toBeLessThanOrEqual(60);
    await page.waitForTimeout((wait + 0.2) * 1000);
    r = await submit();
  }
  expect(r.status()).toBe(200);
  await expect(page).toHaveURL(/\/(?:profile)?$/);
  await page.goto("/memory");
}
async function shot(page: Page, name: string) {
  await mkdir(evidence, { recursive: true });
  await page.screenshot({ path: `${evidence}/${name}.png`, fullPage: true });
}
async function catalog(context: BrowserContext) {
  const r = await context.request.get("/api/memory");
  expect(r.status()).toBe(200);
  return r.json();
}
async function api(context: BrowserContext, op: unknown, id = owner) {
  return context.request.post("/api/memory", {
    headers: { Origin: "http://127.0.0.1:3211", "X-Learning-User": id },
    data: { requestId: randomUUID(), operation: op },
  });
}
function edit(r: any) {
  return {
    id: r.id,
    category: r.category,
    body: r.body,
    topic: r.topic,
    nature: r.nature,
    confirmation: r.confirmation,
    lifecycle: r.lifecycle,
    source: { type: "keep" },
    goal: { type: "keep" },
  };
}
async function save(page: Page) {
  await page.getByRole("button", { name: "保存记忆", exact: true }).click();
  await expect(
    page.getByRole("form", { name: "编辑学习记忆" }),
  ).not.toBeVisible();
  await expect(page.locator(".memory-feedback")).toContainText("服务端已保存");
}

test.beforeAll(async () => {
  const { createAuth } = await import("../../src/lib/auth"),
    { pool } = await import("../../src/lib/db");
  try {
    await assertTestDatabase(
      pool,
      new URL(process.env.DATABASE_URL!).pathname.slice(1),
    );
    for (const mail of [email, secondEmail]) {
      let u = (await pool.query('SELECT id FROM "user" WHERE email=$1', [mail]))
        .rows[0];
      if (!u && process.env.E2E_PHASE !== "reopen")
        u = (
          await createAuth(true).api.signUpEmail({
            body: { name: "记忆合成验收", email: mail, password },
          })
        ).user;
      if (mail === email) owner = u.id;
      else other = u.id;
    }
  } finally {
    await pool.end();
  }
});

test("记忆保存、来源复核、幂等失败恢复、重登、删除和界面验收", async ({
  page,
  context,
  browser,
}) => {
  test.setTimeout(240000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.name + ": " + e.message));
  const db = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    await assertTestDatabase(
      db,
      new URL(process.env.DATABASE_URL!).pathname.slice(1),
    );
    await login(page);
    if (process.env.E2E_PHASE === "reopen") {
      await page
        .getByRole("button", { name: /销售需求核验/ })
        .first()
        .click();
      await expect(page.locator(".memory-body")).toContainText(
        "重新登录后保留的判断",
      );
      const c = await catalog(context);
      expect(
        c.records.some((r: any) => r.body.includes("重新登录后保留的判断")),
      ).toBe(true);
      expect(
        (
          await db.query(
            "SELECT count(*)::int AS n FROM memory_deletions WHERE user_id=$1",
            [owner],
          )
        ).rows[0].n,
      ).toBeGreaterThan(0);
      await shot(page, "memory-reopen");
      return;
    }
    await page.setViewportSize({ width: 1440, height: 960 });
    await shot(page, "memory-empty-desktop");
    await page.getByRole("button", { name: "记一条", exact: true }).click();
    await page.getByLabel("主题", { exact: true }).fill("销售需求核验");
    await page
      .getByRole("textbox", { name: "记忆内容", exact: true })
      .fill(
        "先区分客户提出的解决方案，与已经有证据支持的业务问题。\n尚需核验：预算是谁确认的，需求会在什么条件下变化？",
      );
    await save(page);
    let r = (await catalog(context)).records[0],
      id = r.id;
    await expect(page.locator(".memory-body")).toContainText("预算是谁确认");
    await page.reload();
    await page
      .getByRole("button", { name: /销售需求核验/ })
      .first()
      .click();
    await expect(page.locator(".memory-body")).toContainText("预算是谁确认");
    await page.getByRole("button", { name: "编辑与复核" }).click();
    await page
      .getByRole("textbox", { name: "记忆内容", exact: true })
      .fill("离线修改后不丢的草稿");
    await context.setOffline(true);
    await page.getByRole("button", { name: "保存记忆", exact: true }).click();
    await expect(page.locator(".memory-error")).toContainText("连接中断");
    await expect(
      page.getByRole("textbox", { name: "记忆内容", exact: true }),
    ).toHaveValue("离线修改后不丢的草稿");
    await context.setOffline(false);
    await shot(page, "memory-offline-retry");
    await page.getByRole("button", { name: "重试保存", exact: true }).click();
    await expect(page.locator(".memory-body")).toHaveText(
      "离线修改后不丢的草稿",
    );
    await page.getByRole("button", { name: "编辑与复核" }).click();
    await page
      .getByRole("textbox", { name: "记忆内容", exact: true })
      .fill("响应丢失后仍只保存一次");
    let intercepted = false;
    await page.route("**/api/memory", async (route) => {
      if (route.request().method() === "POST" && !intercepted) {
        intercepted = true;
        await route.fetch();
        await route.abort("failed");
      } else await route.continue();
    });
    await page.getByRole("button", { name: "保存记忆", exact: true }).click();
    await expect(page.locator(".memory-error")).toContainText("连接中断");
    const revAfterLost = (await catalog(context)).records.find(
      (x: any) => x.id === id,
    ).revision;
    await page.unroute("**/api/memory");
    await page.getByRole("button", { name: "重试保存", exact: true }).click();
    await expect(page.locator(".memory-body")).toHaveText(
      "响应丢失后仍只保存一次",
    );
    expect(
      (await catalog(context)).records.find((x: any) => x.id === id).revision,
    ).toBe(revAfterLost);
    await page.getByRole("button", { name: "编辑与复核" }).click();
    await page
      .getByRole("textbox", { name: "记忆内容", exact: true })
      .fill("本页旧修订的草稿");
    r = (await catalog(context)).records.find((x: any) => x.id === id);
    expect(
      (
        await api(context, {
          type: "save",
          revision: r.revision,
          data: { ...edit(r), body: "另一页已经保存" },
        })
      ).status(),
    ).toBe(200);
    await page.getByRole("button", { name: "保存记忆", exact: true }).click();
    await expect(page.locator(".memory-error")).toContainText("另一处已更新");
    await expect(
      page.getByRole("textbox", { name: "记忆内容", exact: true }),
    ).toHaveValue("本页旧修订的草稿");
    await shot(page, "memory-revision-conflict");
    page.once("dialog", (d) => d.accept());
    await page
      .getByRole("button", { name: "读取已保存版本", exact: true })
      .click();
    await expect(
      page.getByRole("textbox", { name: "记忆内容", exact: true }),
    ).toHaveValue("另一页已经保存");
    await page
      .getByRole("textbox", { name: "记忆内容", exact: true })
      .fill("重新登录后保留的判断");
    await db.query('DELETE FROM "session" WHERE "userId"=$1', [owner]);
    await page.getByRole("button", { name: "保存记忆", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "登录原账号后继续" }),
    ).toBeVisible();
    await shot(page, "memory-session-expired");
    await page.getByLabel("邮箱", { exact: true }).fill(email);
    await page.getByLabel("密码", { exact: true }).fill(password);
    async function reauth() {
      const [res] = await Promise.all([
        page.waitForResponse(
          (r) =>
            r.url().endsWith("/api/auth/sign-in/email") &&
            r.request().method() === "POST",
        ),
        page.getByRole("button", { name: "登录", exact: true }).click(),
      ]);
      return res;
    }
    let reauthResponse = await reauth();
    if (reauthResponse.status() === 429) {
      const wait = Number(reauthResponse.headers()["retry-after"] || 11);
      expect(wait).toBeLessThanOrEqual(60);
      console.log(`原页重新登录收到 HTTP 429，遵守 Retry-After ${wait} 秒。`);
      await page.waitForTimeout((wait + 0.2) * 1000);
      reauthResponse = await reauth();
    }
    expect(reauthResponse.status()).toBe(200);
    await expect(page.locator(".memory-body")).toHaveText(
      "重新登录后保留的判断",
    );
    await page.getByRole("button", { name: "停用记录", exact: true }).click();
    await expect(page.locator(".memory-detail")).toContainText("已停用");
    let ctx = await (
      await context.request.get(
        "/api/memory/context?topic=" + encodeURIComponent("销售需求核验"),
      )
    ).json();
    expect(ctx.records.length).toBe(0);
    await page.getByRole("button", { name: "重新启用", exact: true }).click();
    await expect(page.locator(".memory-detail")).toContainText("已确认背景");
    const otherContext = await browser.newContext({
        baseURL: "http://127.0.0.1:3211",
      }),
      otherPage = await otherContext.newPage();
    await login(otherPage, secondEmail);
    expect((await catalog(otherContext)).records.length).toBe(0);
    expect(
      (
        await api(
          otherContext,
          {
            type: "delete",
            id,
            revision: (await catalog(context)).records.find(
              (x: any) => x.id === id,
            ).revision,
          },
          other,
        )
      ).status(),
    ).toBe(404);
    expect(
      (
        await api(
          otherContext,
          { type: "save", revision: 0, data: { ...edit(r), id: randomUUID() } },
          owner,
        )
      ).status(),
    ).toBe(401);
    await otherContext.close();
    // Build a synthetic note and use the actual reader's contextual entry.
    const domain = { id: randomUUID(), title: "记忆来源核验", description: "" },
      node = {
        id: randomUUID(),
        domainId: domain.id,
        title: "成交额与成本的定义",
        summary: "",
        note: {
          id: randomUUID(),
          format: "markdown-math",
          formatVersion: 1,
          body: "用于来源核验的合成笔记",
        },
        sources: [],
      };
    const knowledge = async (operation: unknown) =>
      context.request.post("/api/knowledge", {
        headers: { Origin: "http://127.0.0.1:3211" },
        data: { requestId: randomUUID(), operation },
      });
    expect(
      (await knowledge({ type: "domain.create", data: domain })).status(),
    ).toBe(200);
    expect(
      (await knowledge({ type: "node.create", data: node })).status(),
    ).toBe(200);
    await page.goto(`/knowledge/${node.id}`);
    await page.getByRole("link", { name: "留下学习记忆" }).click();
    await expect(
      page.getByRole("form", { name: "编辑学习记忆" }),
    ).toBeVisible();
    await page
      .getByRole("textbox", { name: "记忆内容", exact: true })
      .fill("比较两个策略之前，应核对成交额计算的口径。".repeat(24));
    await page
      .getByLabel("笔记中的位置", { exact: true })
      .fill("第二段的计算示例");
    await save(page);
    let sourceMemory = (await catalog(context)).records.find(
      (x: any) => x.source.type === "note_reference",
    );
    expect(
      (
        await knowledge({
          type: "node.update",
          revision: 1,
          data: { ...node, summary: "现在补充买卖两侧" },
        })
      ).status(),
    ).toBe(200);
    await page.reload();
    await page
      .getByRole("button", { name: /成交额与成本的定义/ })
      .first()
      .click();
    await expect(page.locator(".memory-review")).toContainText("笔记已更新");
    await shot(page, "memory-source-review-desktop");
    await page.getByRole("button", { name: "编辑与复核" }).click();
    await page
      .getByRole("combobox", { name: "记录来源", exact: true })
      .selectOption("note_reference");
    await save(page);
    await expect(page.locator(".memory-review")).not.toBeVisible();
    // Responsive inspection includes long content, expanded fields and keyboard focus.
    const observations = [];
    for (const [width, height] of [
      [320, 720],
      [390, 844],
      [640, 800],
      [768, 700],
      [1024, 768],
      [1440, 960],
    ]) {
      await page.setViewportSize({ width, height });
      await page.getByRole("button", { name: "编辑与复核" }).click();
      await page.locator(".memory-source-edit summary").click();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth + 1,
      );
      expect(overflow).toBe(false);
      await shot(page, `memory-editor-${width}`);
      observations.push({ width, height, overflow });
      page.once("dialog", (d) => d.accept());
      await page.getByRole("button", { name: "关闭编辑", exact: true }).click();
    }
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.keyboard.press("Tab");
    await shot(page, "memory-reduced-keyboard");
    const motion = await page
      .locator(".memory-primary")
      .first()
      .evaluate((e) => getComputedStyle(e).transitionDuration);
    expect(motion).toBe("0s");
    await writeFile(
      `${evidence}/memory-layout.json`,
      JSON.stringify({ observations, reducedMotion: motion, errors }, null, 2),
    );
    // Delete, reject old import, and preserve a useful surviving record for reopen.
    const exportResponse = await context.request.get("/api/memory/export"),
      oldPackage = await exportResponse.json();
    const bytes = Buffer.from(JSON.stringify(oldPackage));
    await page
      .getByRole("button", { name: "删除记忆", exact: true })
      .click({ trial: true });
    page.once("dialog", (d) => d.accept());
    await page.getByRole("button", { name: "删除记忆", exact: true }).click();
    await expect(page.locator(".memory-feedback")).toContainText("记忆已删除");
    expect(
      (await catalog(context)).records.some(
        (x: any) => x.id === sourceMemory.id,
      ),
    ).toBe(false);
    await page.getByRole("button", { name: "导入与导出" }).click();
    await page.locator('input[type="file"]').setInputFiles({
      name: "old-memory.json",
      mimeType: "application/json",
      buffer: bytes,
    });
    await page.getByRole("button", { name: "确认导入记忆" }).click();
    await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
      "已删除",
    );
    await shot(page, "memory-deleted-import-rejected");
    await page.getByRole("button", { name: "关闭对话框" }).click();
    await page
      .getByRole("button", { name: /销售需求核验/ })
      .first()
      .click();
    await expect(page.locator(".memory-body")).toHaveText(
      "重新登录后保留的判断",
    );
    await shot(page, "memory-final-desktop");
    expect(errors).toEqual([]);
  } finally {
    await db.end();
  }
});

test("固定小样路径、下载与账号草稿隔离", async ({ page, context, browser }) => {
  test.setTimeout(90000);
  if (process.env.E2E_PHASE === "reopen") {
    await login(page);
    await page.goto("/samples");
    await expect(page.getByRole("heading", { level: 1 })).toContainText(
      "带着一个问题",
    );
    return;
  }
  const anon = await browser.newContext({ baseURL: "http://127.0.0.1:3211" });
  const unauthorized = await anon.request.get("/samples/quant-cost.html", {
    maxRedirects: 0,
  });
  expect(unauthorized.status()).toBe(307);
  await anon.close();
  await login(page);
  await page.goto("/samples");
  await page.getByRole("link", { name: /毛结果领先/ }).count();
  await page.goto("/samples/quant-cost.html");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page
    .getByLabel("你的判断（不确定也可以）")
    .fill("账号甲的浏览器样本草稿");
  await page.reload();
  await expect(page.getByLabel("你的判断（不确定也可以）")).toHaveValue(
    "账号甲的浏览器样本草稿",
  );
  await page.getByRole("link", { name: "回到个人起点" }).click();
  await expect(page).toHaveURL(/\/(?:profile)?$/);
  await context.request.post("/api/auth/sign-out", {
    headers: { Origin: "http://127.0.0.1:3211" },
  });
  await login(page, secondEmail);
  await page.goto("/samples/quant-cost.html");
  await expect(page.getByLabel("你的判断（不确定也可以）")).toHaveValue("");
  await page.getByLabel("你的判断（不确定也可以）").fill("账号乙的草稿");
  await page.getByRole("link", { name: "换个情境", exact: false }).count();
  await page.getByRole("link", { name: /留下成果/ }).click();
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "下载本次成果" }).click();
  const download = await downloadPromise;
  const data = JSON.parse(await readFile((await download.path())!, "utf8"));
  expect(data.answers.baseline).toBe("账号乙的草稿");
  expect(JSON.stringify(data)).not.toContain(owner);
  await shot(page, "stable-sample-path");
  expect(
    (
      await context.request.get("/samples/packages/quant-cost/dataset.json")
    ).status(),
  ).toBe(200);
  expect((await context.request.get("/samples/.env")).status()).toBe(404);
  const health = await context.request.get("/api/local-status");
  expect(health.headers()["x-learning-center"]).toBe("local-v1");
});

test("目标变更人工复核、部分草稿刷新恢复与跨页删除清理", async ({
  page,
  context,
}) => {
  test.setTimeout(120000);
  if (process.env.E2E_PHASE === "reopen") return;
  await login(page);
  let profile = await (await context.request.get("/api/profile")).json();
  const changeGoal = async (topic: string) => {
    const r = await context.request.put("/api/profile", {
      headers: { Origin: "http://127.0.0.1:3211" },
      data: {
        requestId: randomUUID(),
        revision: profile.revision,
        profile: {
          ...profile.profile,
          goal: { ...profile.profile.goal, topic, outcome: "写出有依据的分析" },
        },
      },
    });
    expect(r.status()).toBe(200);
    profile = await r.json();
  };
  await changeGoal("销售访谈");
  await page.reload();
  await page.getByRole("button", { name: "记一条", exact: true }).click();
  await page
    .getByRole("textbox", { name: "记忆内容", exact: true })
    .fill("主题还没填也应保存草稿");
  page.once("dialog", (d) => d.accept());
  await page.reload();
  await expect(
    page.getByRole("textbox", { name: "记忆内容", exact: true }),
  ).toHaveValue("主题还没填也应保存草稿");
  await expect(page.getByLabel("主题", { exact: true })).toHaveValue("");
  await page.getByLabel("主题", { exact: true }).fill("目标复核合成记录");
  await page.locator(".memory-source-edit summary").click();
  await page
    .getByRole("combobox", { name: "关联学习目标", exact: true })
    .selectOption("current");
  await save(page);
  let m = (await catalog(context)).records.find(
    (r: any) => r.topic === "目标复核合成记录",
  );
  expect(m.effective).toBe(true);
  await changeGoal("投资分析");
  await page.reload();
  await expect(page.locator(".memory-review")).toContainText("目标已变化");
  await page
    .getByRole("combobox", { name: "记录状态", exact: true })
    .selectOption("review");
  await expect(page.locator(".memory-list-summary")).toContainText("1 条");
  await shot(page, "memory-goal-review");
  await page.getByRole("button", { name: "编辑与复核" }).click();
  await page
    .getByRole("combobox", { name: "关联学习目标", exact: true })
    .selectOption("current");
  await save(page);
  await expect(page.locator(".memory-review")).not.toBeVisible();
  await page
    .getByRole("combobox", { name: "记录状态", exact: true })
    .selectOption("all");
  // Unsaved text in another tab must disappear when this saved memory is deleted.
  const tab = await context.newPage();
  await tab.goto(`/memory?record=${m.id}`);
  await tab.getByRole("button", { name: "编辑与复核" }).click();
  await tab
    .getByRole("textbox", { name: "记忆内容", exact: true })
    .fill("另一页尚未提交的敏感草稿");
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "删除记忆", exact: true }).click();
  await expect(
    tab.getByRole("form", { name: "编辑学习记忆" }),
  ).not.toBeVisible();
  await expect(tab.locator(".memory-feedback")).toContainText("另一页面删除");
  // A closed tab's old cache is also purged on mount, including an uncertain first-save command.
  await tab.evaluate(
    ({ owner, id }) => {
      const draft = {
        revision: 0,
        data: {
          id,
          category: "blocker",
          body: "模拟关闭旧页的残留草稿",
          topic: "旧稿",
          source: { type: "user_statement" },
          goal: { type: "none" },
          nature: "self_report",
          confirmation: "confirmed",
          lifecycle: "active",
        },
      };
      localStorage.setItem(
        `learning-memory:draft:${owner}:${id}`,
        JSON.stringify(draft),
      );
      localStorage.setItem(`learning-memory:editing:${owner}`, id);
      localStorage.setItem(
        `learning-memory:pending:${owner}`,
        JSON.stringify({
          requestId: crypto.randomUUID(),
          operation: { type: "save", ...draft },
        }),
      );
    },
    { owner, id: m.id },
  );
  await tab.reload();
  await expect(
    tab.getByRole("form", { name: "编辑学习记忆" }),
  ).not.toBeVisible();
  const caches = await tab.evaluate(
    ({ owner, id }) => ({
      draft: localStorage.getItem(`learning-memory:draft:${owner}:${id}`),
      pending: localStorage.getItem(`learning-memory:pending:${owner}`),
    }),
    { owner, id: m.id },
  );
  expect(caches).toEqual({ draft: null, pending: null });
  await tab.close();
});

test("导入会话失效可关闭窗口并在原页恢复请求", async ({ page, context }) => {
  test.setTimeout(60000);
  if (process.env.E2E_PHASE === "reopen") return;
  await login(page);
  const pkg = await (await context.request.get("/api/memory/export")).json();
  pkg.records = [];
  await page.getByRole("button", { name: "导入与导出" }).click();
  await page.locator('input[type="file"]').setInputFiles({
    name: "memory.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(pkg)),
  });
  await page.route("**/api/memory/import", (route) =>
    route.fulfill({
      status: 401,
      contentType: "application/json",
      body: JSON.stringify({
        code: "UNAUTHORIZED",
        message: "登录已失效，待导入请求保留。",
      }),
    }),
  );
  await page.getByRole("button", { name: "确认导入记忆" }).click();
  await expect(page.getByRole("dialog")).toContainText("请关闭此窗口");
  await shot(page, "memory-import-expired-dialog");
  await page.getByRole("button", { name: "关闭对话框" }).click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await page.unroute("**/api/memory/import");
  await page.getByLabel("邮箱", { exact: true }).fill(email);
  await page.getByLabel("密码", { exact: true }).fill(password);
  async function submit() {
    const [r] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.url().endsWith("/api/auth/sign-in/email") &&
          r.request().method() === "POST",
      ),
      page.getByRole("button", { name: "登录", exact: true }).click(),
    ]);
    return r;
  }
  let r = await submit();
  if (r.status() === 429) {
    const seconds = Number(r.headers()["retry-after"] || 11);
    expect(seconds).toBeLessThanOrEqual(60);
    await page.waitForTimeout((seconds + 0.2) * 1000);
    r = await submit();
  }
  expect(r.status()).toBe(200);
  await expect(page.locator(".memory-feedback")).toContainText("已导入 0 条");
});
