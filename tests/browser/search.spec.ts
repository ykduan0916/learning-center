import { test, expect, type Page, type BrowserContext } from "@playwright/test";
import { mkdir, writeFile, readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { assertTestDatabase } from "../database-cleanup";
import { emptyRoute } from "../../src/lib/routes/schema";
import type { SearchState, Preview } from "../../src/lib/search/schema";
const evidence = process.env.LEARNING_ACCEPTANCE_DIR!,
  email = "search@example.test",
  password = process.env.E2E_PASSWORD!;
let db: Pool,
  owner = "",
  domain = "",
  node = "",
  route = "",
  cookies: Awaited<ReturnType<BrowserContext["cookies"]>> = [];
test.beforeAll(async () => {
  db = (await import("../../src/lib/db")).pool;
  await assertTestDatabase(
    db,
    new URL(process.env.DATABASE_URL!).pathname.slice(1),
  );
  const { createAuth } = await import("../../src/lib/auth");
  let u = (await db.query('SELECT id FROM "user" WHERE email=$1', [email]))
    .rows[0];
  if (!u)
    u = (
      await createAuth(true).api.signUpEmail({
        body: { name: "搜索合成验收", email, password },
      })
    ).user;
  owner = u.id;
  if (
    process.env.E2E_PHASE === "reopen" ||
    (
      await db.query("SELECT 1 FROM knowledge_domains WHERE user_id=$1", [
        owner,
      ])
    ).rowCount
  ) {
    ({ domain, node, route } = JSON.parse(
      await readFile(".runtime/search-e2e.json", "utf8"),
    ));
  } else {
    domain = randomUUID();
    node = randomUUID();
    route = randomUUID();
    await db.query(
      "INSERT INTO knowledge_domains(user_id,id,title) VALUES($1,$2,'金融与量化学习')",
      [owner, domain],
    );
    await db.query(
      "INSERT INTO knowledge_nodes(user_id,id,domain_id,title,summary) VALUES($1,$2,$3,'交易成本与策略收益','比较相同口径下的净收益')",
      [owner, node, domain],
    );
    await db.query(
      "INSERT INTO knowledge_notes(user_id,id,node_id,content_format,format_version,body_source) VALUES($1,$2,$3,'markdown-math',1,$4)",
      [
        owner,
        randomUUID(),
        node,
        "手续费与滑点会影响净结果。\n\n" +
          "同一组数据，先预测，再运行，最后解释差异。\n".repeat(90),
      ],
    );
    await db.query(
      "INSERT INTO knowledge_sources(user_id,id,node_id,title,url,purpose,position) VALUES($1,$2,$3,'收藏的视频说明','https://example.test/?private_token=NEVER_SEND','介绍交易成本口径',0)",
      [owner, randomUUID(), node],
    );
    const p = {
      ...emptyRoute(route),
      title: "理解交易成本的学习路线",
      topic: "量化成本",
      outcome: "能解释净收益的变化",
    };
    await db.query(
      "INSERT INTO learning_routes(user_id,id,revision) VALUES($1,$2,1)",
      [owner, route],
    );
    await db.query(
      "INSERT INTO route_plans(user_id,route_id,version,definition) VALUES($1,$2,0,$3)",
      [owner, route, JSON.stringify(p)],
    );
    await writeFile(
      ".runtime/search-e2e.json",
      JSON.stringify({ domain, node, route }),
      { mode: 0o600 },
    );
  }
  await mkdir(evidence, { recursive: true });
});
test.afterAll(async () => {
  await db.end();
});
async function login(page: Page, context: BrowserContext) {
  if (cookies.length) {
    await context.addCookies(cookies);
    await page.goto("/search");
    return;
  }
  await page.goto("/login");
  await page.getByLabel("邮箱", { exact: true }).fill(email);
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
  cookies = await context.cookies();
  await page.goto("/search");
}
const post = (c: BrowserContext, data: unknown) =>
  c.request.post("/api/search", {
    headers: { Origin: "http://127.0.0.1:3211", "X-Learning-User": owner },
    data,
  });
async function state(c: BrowserContext): Promise<SearchState> {
  const r = await c.request.get("/api/search", {
    headers: { "X-Learning-User": owner },
  });
  expect(r.status()).toBe(200);
  return r.json();
}
test("真实登录、输入不发送、关键词找回与原文回链", async ({
  page,
  context,
}) => {
  await login(page, context);
  await expect(
    page.getByRole("heading", { name: "找回资料", exact: true }),
  ).toBeVisible();
  const submitted: string[] = [];
  page.on("request", (r) => {
    if (r.url().endsWith("/api/search") && r.method() === "POST")
      submitted.push(r.postData() || "");
  });
  await page.getByLabel("搜索自己的资料与教学单元").fill("交易成本");
  expect(submitted).toHaveLength(0);
  await page.getByRole("button", { name: "查找", exact: true }).click();
  await expect(
    page.getByRole("link", { name: "交易成本与策略收益", exact: true }),
  ).toBeVisible();
  expect(submitted).toHaveLength(1);
  await page.screenshot({
    path: `${evidence}/search-results-${process.env.E2E_PHASE || "initial"}.png`,
    fullPage: true,
  });
  await page
    .getByRole("link", { name: "交易成本与策略收益", exact: true })
    .click();
  await expect(page).toHaveURL(new RegExp(`/knowledge/${node}`));
  await expect(
    page.getByRole("heading", { name: "交易成本与策略收益", exact: true }),
  ).toBeVisible();
});
test("选择领域、完整片段预览、确认保存、刷新后读回", async ({
  page,
  context,
}) => {
  await login(page, context);
  if (process.env.E2E_PHASE === "reopen") {
    const s = await state(context);
    expect(s.selection.domains).toContain(domain);
    expect(s.selection.routes).toContain(route);
    return;
  }
  await page.getByRole("button", { name: /管理云端范围/ }).click();
  const d = page.getByRole("dialog");
  await d.getByLabel("金融与量化学习", { exact: true }).check();
  await d.getByText("学习路线（1）", { exact: true }).click();
  await d.getByLabel(/理解交易成本的学习路线/).check();
  await d.getByLabel(/允许在云端模式发送搜索词/).check();
  await d.getByRole("button", { name: "预览发送内容" }).click();
  await expect(d.getByText(/3 条资料/)).toBeVisible();
  await d.getByRole("button", { name: /交易成本与策略收益/ }).click();
  await expect(d.getByText("片段 2", { exact: true })).toBeVisible();
  await expect(d.locator(".search-preview-text")).not.toContainText(
    "NEVER_SEND",
  );
  await page.screenshot({
    path: `${evidence}/scope-preview-desktop.png`,
    fullPage: true,
  });
  await d.getByRole("button", { name: "确认范围", exact: true }).click();
  await expect(d).not.toBeVisible();
  await page.reload();
  expect((await state(context)).selection.domains).toContain(domain);
  await expect(page.getByLabel("按意思一起找")).toBeEnabled();
});
test("权限、过期预览、关闭授权和旧请求重放", async ({
  page,
  context,
  browser,
}) => {
  await login(page, context);
  if (process.env.E2E_PHASE === "reopen") return;
  const s = await state(context),
    p = (await (
      await post(context, { action: "preview", selection: s.selection })
    ).json()) as Preview;
  const anonymous = await browser.newContext();
  expect(
    (await anonymous.request.get("http://127.0.0.1:3211/api/search")).status(),
  ).toBe(401);
  await anonymous.close();
  expect(
    (
      await context.request.post("/api/search", {
        headers: { Origin: "https://invalid.example" },
        data: {
          action: "query",
          query: "交易成本",
          mode: "local",
          revision: s.revision,
        },
      })
    ).status(),
  ).toBe(403);
  await page.getByRole("button", { name: /管理云端范围/ }).click();
  await page.getByRole("button", { name: "全部改为仅本地" }).click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  expect((await state(context)).selection.queries).toBe(false);
  expect(
    (
      await post(context, {
        action: "authorize",
        selection: s.selection,
        revision: p.revision,
        fingerprint: p.fingerprint,
      })
    ).status(),
  ).toBe(409);
  const fresh = (await (
    await post(context, { action: "preview", selection: s.selection })
  ).json()) as Preview;
  expect(
    (
      await post(context, {
        action: "authorize",
        selection: s.selection,
        revision: fresh.revision,
        fingerprint: fresh.fingerprint,
      })
    ).status(),
  ).toBe(200);
});
test("分批更新、模型不可用明确提示、本地结果保留", async ({
  page,
  context,
}) => {
  await login(page, context);
  if (process.env.E2E_PHASE === "reopen") return;
  const store = await import("../../src/lib/search/store");
  let s = await state(context);
  await store.refreshSearch(
    owner,
    s.revision,
    s.indexFingerprint,
    undefined,
    async (texts) =>
      texts.map(() =>
        Array.from({ length: 1024 }, (_, i) => (i === 0 ? 1 : 0)),
      ),
  );
  await page.reload();
  await expect(page.getByText("3 / 3 条资料已更新")).toBeVisible();
  await page.getByLabel("按意思一起找").check();
  await page.getByLabel("搜索自己的资料与教学单元").fill("交易成本");
  await page.getByRole("button", { name: "查找", exact: true }).click();
  await expect(
    page.getByRole("link", { name: "交易成本与策略收益", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText(/云端调用尚未启用|隔离测试禁止调用真实凭证/),
  ).toBeVisible();
  await page.screenshot({
    path: `${evidence}/cloud-unavailable.png`,
    fullPage: true,
  });
  s = await state(context);
  expect(s.documents.filter((d) => d.indexed).length).toBe(3);
});
test("路线搜索结果打开指定路线；笔记自动保存不发起索引", async ({
  page,
  context,
}) => {
  await login(page, context);
  await page.getByLabel("搜索自己的资料与教学单元").fill("学习路线");
  await page.getByRole("button", { name: "查找", exact: true }).click();
  await page
    .getByRole("link", { name: "理解交易成本的学习路线", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "理解交易成本的学习路线", exact: true }),
  ).toBeVisible();
  if (process.env.E2E_PHASE === "reopen") return;
  await page
    .getByRole("button", { name: "完成编辑，更新检索", exact: true })
    .click();
  await expect(page.getByText("当前已保存版本已更新到检索。")).toBeVisible();
  await page.screenshot({
    path: `${evidence}/route-explicit-update.png`,
    fullPage: true,
  });
  await page.goto(`/knowledge/${node}?view=edit`);
  const calls: string[] = [];
  page.on("request", (r) => {
    if (r.url().endsWith("/api/search") && r.method() === "POST")
      calls.push(r.postData() || "");
  });
  await page.getByLabel("一句自己的概述").fill("保存后的成本判断");
  await expect(
    page.getByRole("status").filter({ hasText: "已保存" }),
  ).toBeVisible();
  expect(calls).toHaveLength(0);
  await page
    .getByRole("button", { name: "完成编辑，更新检索", exact: true })
    .click();
  await expect(page.getByText(/原资料保存不受影响/)).toBeVisible();
  expect(calls).toHaveLength(1);
  await page.screenshot({
    path: `${evidence}/note-explicit-update.png`,
    fullPage: true,
  });
});

test("浏览器停止后续批次（合成响应），不会在停止后继续发起更新", async ({
  page,
  context,
}) => {
  await login(page, context);
  if (process.env.E2E_PHASE === "reopen") return;
  let count = 0,
    release!: () => void;
  const waiting = new Promise<void>((r) => {
    release = r;
  });
  await page.route("**/api/search", async (route) => {
    const request = route.request();
    if (
      request.method() !== "POST" ||
      request.postDataJSON().action !== "refresh"
    )
      return route.continue();
    count++;
    await waiting;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ processed: 10, remaining: 20 }),
    });
  });
  await page.getByRole("button", { name: "更新授权资料", exact: true }).click();
  await expect.poll(() => count).toBe(1);
  await page.getByRole("button", { name: "停止后续更新", exact: true }).click();
  release();
  await expect(
    page.getByText("已停止后续批次，已完成的片段保留。"),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "更新授权资料", exact: true }),
  ).toBeEnabled();
  expect(count).toBe(1);
});
test("另一标签页切换账号后，旧页查询拒绝发送，回到原账号后可继续", async ({
  page,
  context,
}) => {
  await login(page, context);
  if (process.env.E2E_PHASE === "reopen") return;
  const { createAuth } = await import("../../src/lib/auth");
  const otherEmail = `${randomUUID()}@example.test`;
  const other = await createAuth(true).api.signUpEmail({
    body: { name: "隔离搜索账号", email: otherEmail, password },
  });
  await page.getByLabel("搜索自己的资料与教学单元").fill("交易成本");
  const signInOther = () =>
    context.request.post("/api/auth/sign-in/email", {
      headers: { Origin: "http://127.0.0.1:3211" },
      data: { email: otherEmail, password },
    });
  let switched = await signInOther();
  if (switched.status() === 429) {
    const seconds = Number(switched.headers()["retry-after"] ?? 11);
    expect(Number.isFinite(seconds) && seconds >= 0 && seconds <= 60).toBe(
      true,
    );
    await page.waitForTimeout((seconds + 0.2) * 1000);
    switched = await signInOther();
  }
  expect(switched.status()).toBe(200);
  const [denied] = await Promise.all([
    page.waitForResponse(
      (r) => r.url().endsWith("/api/search") && r.request().method() === "POST",
    ),
    page.getByRole("button", { name: "查找", exact: true }).click(),
  ]);
  expect(denied.status()).toBe(401);
  expect((await denied.json()).code).toBe("ACCOUNT_CHANGED");
  await expect(
    page.getByRole("alert").filter({ hasText: "账号已变化" }),
  ).toContainText("本次未发送搜索词或资料");
  expect(
    (
      await db.query("SELECT 1 FROM search_preferences WHERE user_id=$1", [
        other.user.id,
      ])
    ).rowCount,
  ).toBe(0);
  await page.screenshot({
    path: `${evidence}/search-account-changed.png`,
    fullPage: true,
  });
  await context.clearCookies();
  await context.addCookies(cookies);
  await page.getByRole("button", { name: "重新读取状态", exact: true }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "账号已变化" }),
  ).not.toBeVisible();
  await page.getByRole("button", { name: "查找", exact: true }).click();
  await expect(
    page.getByRole("link", { name: "交易成本与策略收益", exact: true }),
  ).toBeVisible();
});

test("真实窄屏、长预览、键盘与减少动画", async ({ page, context }) => {
  await login(page, context);
  if (process.env.E2E_PHASE === "reopen") return;
  for (const [w, h] of [
    [1440, 960],
    [1024, 768],
    [820, 800],
    [760, 700],
    [390, 844],
    [360, 640],
    [320, 568],
  ]) {
    await page.setViewportSize({ width: w, height: h });
    await page.goto("/search");
    await page.getByRole("button", { name: /管理云端范围/ }).click();
    const d = page.getByRole("dialog");
    await d.getByRole("button", { name: "预览发送内容" }).click();
    await d.getByRole("button", { name: /交易成本与策略收益/ }).click();
    await expect(
      d.getByRole("heading", { name: "交易成本与策略收益", exact: true }),
    ).toBeInViewport();
    await expect(
      d.getByRole("button", { name: "确认范围", exact: true }),
    ).toBeInViewport();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: `${evidence}/scope-${w}.png`,
      fullPage: false,
    });
    if (w === 320) {
      await d.locator(".search-preview-text").focus();
      const scrollPosition = () =>
        d.evaluate(
          (el) =>
            (el.querySelector(".search-dialog-body")?.scrollTop || 0) +
            (el.querySelector(".search-preview-text")?.scrollTop || 0),
        );
      const before = await scrollPosition();
      await page.keyboard.press("PageDown");
      await expect.poll(scrollPosition).toBeGreaterThan(before);
      await page.screenshot({
        path: `${evidence}/scope-keyboard-320.png`,
        fullPage: false,
      });
    }
    await page.keyboard.press("Escape");
    await expect(d).not.toBeVisible();
    await expect(
      page.getByRole("button", { name: /管理云端范围/ }),
    ).toBeFocused();
    await page.screenshot({
      path: `${evidence}/search-${w}.png`,
      fullPage: true,
    });
  }
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.getByLabel("搜索自己的资料与教学单元").focus();
  await page.keyboard.type("交易成本");
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("link", { name: "交易成本与策略收益", exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Tab");
  await page.screenshot({
    path: `${evidence}/keyboard-reduced-motion.png`,
    fullPage: true,
  });
});
