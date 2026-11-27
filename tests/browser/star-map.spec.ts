import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { assertTestDatabase } from "../database-cleanup";
import { starFixture, fixtureId } from "../fixtures/star-map";
import type { Operation } from "../../src/lib/knowledge/schema";

const email = "star-map@example.test",
  otherEmail = "star-map-other@example.test",
  emptyEmail = "star-map-empty@example.test";
const password = process.env.E2E_PASSWORD!,
  report = process.env.LEARNING_ACCEPTANCE_DIR!;
const fixture = starFixture();
let owner = "",
  other = "",
  db: typeof import("../../src/lib/db").pool,
  store: typeof import("../../src/lib/knowledge/store");
test.beforeAll(async () => {
  db = (await import("../../src/lib/db")).pool;
  await assertTestDatabase(
    db,
    new URL(process.env.DATABASE_URL!).pathname.slice(1),
  );
  const { createAuth } = await import("../../src/lib/auth");
  store = await import("../../src/lib/knowledge/store");
  for (const [address, name] of [
    [email, "星图合成验收"],
    [otherEmail, "第二个合成账号"],
    [emptyEmail, "空目录合成账号"],
  ]) {
    let user = (
      await db.query('SELECT id FROM "user" WHERE email=$1', [address])
    ).rows[0];
    if (!user && process.env.E2E_PHASE !== "reopen")
      user = (
        await createAuth(true).api.signUpEmail({
          body: { name, email: address, password },
        })
      ).user;
    if (!user) throw Error("独立重开丢失合成账号。");
    if (address === email) owner = user.id;
    if (address === otherEmail) other = user.id;
  }
  if (process.env.E2E_PHASE !== "reopen") {
    if (!(await store.readCatalog(owner)).nodes.length)
      await store.mutateKnowledge(owner, {
        requestId: randomUUID(),
        operation: { type: "import", data: fixture },
      });
    if (!(await store.readCatalog(other)).nodes.length) {
      const foreign = starFixture(1000);
      foreign.nodes = [{ ...foreign.nodes[0], title: "另一个账号的私人知识" }];
      foreign.relations = [];
      await store.mutateKnowledge(other, {
        requestId: randomUUID(),
        operation: { type: "import", data: foreign },
      });
    }
  }
  await mkdir(report, { recursive: true });
});
test.afterAll(async () => {
  await db.end();
});
async function login(page: Page, address = email, expectWebGL = true) {
  await page.goto("/login");
  await page.getByLabel("邮箱", { exact: true }).fill(address);
  await page.getByLabel("密码", { exact: true }).fill(password);
  for (let i = 0; i < 2; i++) {
    const [response] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.url().endsWith("/api/auth/sign-in/email") &&
          r.request().method() === "POST",
      ),
      page.getByRole("button", { name: "登录", exact: true }).click(),
    ]);
    if (response.status() === 429 && i === 0) {
      const delay = Number(response.headers()["retry-after"] || 11);
      expect(delay).toBeLessThanOrEqual(60);
      await page.waitForTimeout((delay + 0.2) * 1000);
      continue;
    }
    expect(response.status()).toBe(200);
    break;
  }
  await expect(page).toHaveURL(/\/(?:profile)?$/);
  await page.goto("/star-map?layer=personal");
  if (address !== emptyEmail && expectWebGL) await ready(page);
}
async function ready(page: Page) {
  await expect(page.locator(".sgm-universe canvas")).toHaveAttribute(
    "data-renderer",
    "webgl",
    { timeout: 20000 },
  );
  await expect(page.locator(".sgm-loading")).toHaveCount(0);
  await page.waitForTimeout(750);
}
async function shot(page: Page, name: string) {
  await page.screenshot({
    path: `${report}/${process.env.E2E_PHASE === "reopen" ? "reopen-" : ""}${name}.png`,
    fullPage: true,
  });
}
async function write(operation: Operation) {
  return store.mutateKnowledge(owner, { requestId: randomUUID(), operation });
}
async function openList(page: Page) {
  await page.getByRole("button", { name: "知识列表", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
}
async function chooseRelation(page: Page, title = fixture.nodes[0].title) {
  await page.getByRole("button", { name: "查看关系", exact: true }).click();
  await openList(page);
  await page
    .getByRole("dialog")
    .getByRole("link", { name: new RegExp(title) })
    .click();
  await expect(page.locator(".sgm-detail h2")).toHaveText(title);
  await page.waitForTimeout(750);
}
async function pose(page: Page) {
  return page.evaluate(
    (id) =>
      JSON.parse(sessionStorage.getItem(`learning-star-view:${id}`) || "null"),
    owner,
  );
}

test("真实知识标签与星核打开对应正文，返回及后退恢复原镜头", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);
  await expect(page.locator(".sgm-caption")).toContainText(
    "48 个知识点 · 56 条关系",
  );
  await expect(page.getByText("外圈：已留笔记，不代表掌握")).toBeVisible();
  if (process.env.E2E_PHASE === "reopen") {
    await openList(page);
    await page
      .getByRole("dialog")
      .getByRole("link", { name: /实体与本体/ })
      .click();
    await expect(page.locator(".knowledge-reader h1")).toHaveText("实体与本体");
    await expect(
      page.getByText("这是知识 1 的独立合成笔记。", { exact: false }),
    ).toBeVisible();
    await shot(page, "实际重开正文");
    return;
  }
  await page.getByRole("button", { name: /量化研究/ }).click();
  await page.waitForTimeout(750);
  await page.getByRole("button", { name: "放大图谱" }).click();
  await page.waitForTimeout(700);
  const label = page.locator(".sgm-label:visible").first();
  await expect(label).toBeVisible();
  const title = (await label.locator("span").textContent())!,
    href = (await label.getAttribute("href"))!;
  const before = await pose(page);
  await shot(page, "量化聚焦");
  await label.locator("i").click();
  await expect(page).toHaveURL(new RegExp(href.replaceAll("?", "\\?")));
  await expect(page.locator(".knowledge-reader h1")).toHaveText(title);
  await shot(page, "节点进入真实正文");
  await page.goBack();
  await ready(page);
  await expect(page.getByRole("button", { name: /量化研究/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  const after = await pose(page);
  expect(after.pose.zoom).toBeCloseTo(before.pose.zoom, 2);
  expect(after.pose.target).toEqual(before.pose.target);
  await page.locator(`.sgm-label[href="${href}"]`).click();
  await page.getByRole("link", { name: "返回知识星图", exact: true }).click();
  await ready(page);
  expect((await pose(page)).pose.zoom).toBeCloseTo(before.pose.zoom, 2);
  await shot(page, "返回原来的星图");
  expect(errors).toEqual([]);
});

test("关系详情保持类型方向与理由，来源入口和键盘列表能进入真实知识", async ({
  page,
}) => {
  test.skip(process.env.E2E_PHASE === "reopen", "初始流程已覆盖");
  await login(page);
  await chooseRelation(page);
  await expect(page.locator(".sgm-relation").first()).toContainText("先修 →");
  await expect(page.locator(".sgm-relation").first()).toContainText(
    "合成依据：实体与本体与Agent 的上下文的先修联系。",
  );
  await expect(page.locator(".sgm-facts")).toContainText("1 份来源");
  await expect(page.locator(".sgm-cloud-evidence")).toContainText(
    "关联说明：",
  );
  // D68 回归防线：详情抽屉打开时 WebGL2 画布必须永远铺满视口宽度（绝不允许右侧出现黑墙）
  const canvasVsViewport = await page.evaluate(() => {
    const canvasRect = document
      .querySelector(".sgm-universe canvas")!
      .getBoundingClientRect();
    const detailRect = document
      .querySelector(".sgm-detail")!
      .getBoundingClientRect();
    return {
      canvasWidth: canvasRect.width,
      viewportWidth: window.innerWidth,
      detailOverlapCanvas: detailRect.left < canvasRect.right,
    };
  });
  expect(canvasVsViewport.canvasWidth).toBeGreaterThanOrEqual(
    canvasVsViewport.viewportWidth - 2,
  );
  expect(canvasVsViewport.detailOverlapCanvas).toBe(true);
  const lensGroup = page.getByRole("group", { name: "词云权重" });
  await expect(
    lensGroup.getByRole("button", { name: "知识骨干", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await lensGroup.getByRole("button", { name: "我的状态", exact: true }).click();
  await expect(
    lensGroup.getByRole("button", { name: "我的状态", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".sgm-cloud-evidence")).toContainText("学习状态：");
  await expect(page.locator(".sgm-label:visible").first()).toHaveAttribute(
    "data-cloud-tier",
    /^[1-4]$/,
  );
  await lensGroup.getByRole("button", { name: "知识骨干", exact: true }).click();
  await shot(page, "关系理由与正文入口");
  await page.getByRole("link", { name: "编辑来源与关系" }).click();
  await expect(
    page.getByRole("button", { name: "来源与关系", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.getByRole("link", { name: /实体与本体参考材料/ }),
  ).toBeVisible();
  await page.getByRole("link", { name: "返回知识星图", exact: true }).click();
  await ready(page);
  const closeDetailBtn = page.getByRole("button", { name: "关闭知识联系" });
  const detailCenterOffset = await closeDetailBtn.evaluate((btn) => {
    const b = btn.getBoundingClientRect();
    const s = btn.querySelector("svg")!.getBoundingClientRect();
    return {
      dx: Math.abs(b.left + b.width / 2 - (s.left + s.width / 2)),
      dy: Math.abs(b.top + b.height / 2 - (s.top + s.height / 2)),
    };
  });
  expect(detailCenterOffset.dx).toBeLessThan(1);
  expect(detailCenterOffset.dy).toBeLessThan(1);
  await closeDetailBtn.click();
  await page.getByRole("button", { name: "点击阅读", exact: true }).click();
  const button = page.getByRole("button", { name: "知识列表", exact: true });
  await button.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  const closeListBtn = page.getByRole("button", { name: "关闭知识列表" });
  const listCenterOffset = await closeListBtn.evaluate((btn) => {
    const b = btn.getBoundingClientRect();
    const s = btn.querySelector("svg")!.getBoundingClientRect();
    return {
      dx: Math.abs(b.left + b.width / 2 - (s.left + s.width / 2)),
      dy: Math.abs(b.top + b.height / 2 - (s.top + s.height / 2)),
    };
  });
  expect(listCenterOffset.dx).toBeLessThan(1);
  expect(listCenterOffset.dy).toBeLessThan(1);
  await page.keyboard.press("Escape");
  await expect(button).toBeFocused();
  await openList(page);
  const item = page
    .getByRole("dialog")
    .getByRole("link", { name: /SQL 的分析粒度/ });
  await item.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".knowledge-reader h1")).toHaveText(
    "SQL 的分析粒度",
  );
});

test("连续缩放有中间帧，旋转拖动不会误跳转，减少动画立即到位", async ({
  page,
}) => {
  test.skip(process.env.E2E_PHASE === "reopen", "初始流程已覆盖");
  await login(page);
  await page.getByRole("button", { name: "暂停漂移", exact: true }).click();
  const samples = await page.evaluate(async () => {
    const output: { time: number; zoom: number }[] = [],
      start = performance.now(),
      zoom = () =>
        Number(
          document
            .querySelector(".sgm-zoom span")!
            .textContent!.replace("%", ""),
        );
    output.push({ time: 0, zoom: zoom() });
    (
      document.querySelector('[aria-label="放大图谱"]') as HTMLButtonElement
    ).click();
    await new Promise<void>((resolve) => {
      function tick() {
        output.push({ time: performance.now() - start, zoom: zoom() });
        if (performance.now() - start < 750) requestAnimationFrame(tick);
        else resolve();
      }
      requestAnimationFrame(tick);
    });
    return output;
  });
  expect(samples.at(-1)!.zoom).toBe(120);
  expect(new Set(samples.map((s) => s.zoom)).size).toBeGreaterThan(4);
  expect(samples[1].zoom).toBeLessThan(119);
  await writeFile(
    `${report}/zoom-frames.json`,
    JSON.stringify(samples, null, 2),
  );
  const rect = (await page.locator(".sgm-universe").boundingBox())!;
  await page.mouse.move(rect.x + rect.width * 0.48, rect.y + rect.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(
    rect.x + rect.width * 0.66,
    rect.y + rect.height * 0.62,
    { steps: 16 },
  );
  await page.mouse.up();
  await page.waitForTimeout(800);
  await expect(page).toHaveURL(/\/star-map\?layer=personal$/);
  await expect
    .poll(async () => Math.abs((await pose(page)).pose.direction[0] - 0.165))
    .toBeGreaterThan(0.05);
  await page.mouse.wheel(0, -140);
  await page.waitForTimeout(600);
  await expect
    .poll(async () => (await pose(page)).pose.zoom)
    .toBeGreaterThan(1.2);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(page.getByRole("button", { name: "已减少动画" })).toBeDisabled();
  await page.getByRole("button", { name: "回到全景" }).click();
  await expect(page.locator(".sgm-zoom span")).toHaveText("100%");
  await page.getByRole("button", { name: "放大图谱" }).click();
  await expect(page.locator(".sgm-zoom span")).toHaveText("120%");
  await shot(page, "减少动画");
});

test("正文定位会清理冲突筛选，修饰键打开独立标签，键盘关系详情正确接收焦点", async ({
  page,
  context,
}) => {
  test.skip(process.env.E2E_PHASE === "reopen", "初始流程已覆盖");
  await login(page);
  await page.getByRole("button", { name: /量化研究/ }).click();
  await page.getByLabel("搜索图谱知识").fill("成本");
  await page.goto(`/knowledge/${fixtureId(101)}?view=read`);
  await page.getByRole("link", { name: "在星图中定位" }).click();
  await ready(page);
  await expect(page.getByLabel("搜索图谱知识")).toHaveValue("");
  await expect(page.getByRole("button", { name: /全部领域/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  const label = page.locator(`.sgm-label[data-graph-node="${fixtureId(101)}"]`);
  await expect(label).toBeVisible();
  const [opened] = await Promise.all([
    context.waitForEvent("page"),
    label.click({ modifiers: ["Meta"] }),
  ]);
  try {
    await opened.waitForLoadState();
    await expect(opened.locator(".knowledge-reader h1")).toHaveText(
      "实体与本体",
    );
    await expect(page).toHaveURL(/\/star-map\?focus=/);
  } finally {
    await opened.close();
  }
  await page.getByRole("button", { name: "查看关系", exact: true }).click();
  await page.getByRole("button", { name: "关闭知识联系" }).click();
  await openList(page);
  const item = page
    .getByRole("dialog")
    .getByRole("link", { name: /SQL 的分析粒度/ });
  await item.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#sgm-detail-title")).toHaveText("SQL 的分析粒度");
  await expect(page.locator("#sgm-detail-title")).toBeFocused();
  await page.getByRole("button", { name: "关闭知识联系" }).click();
  await expect(
    page.getByRole("button", { name: "知识列表", exact: true }),
  ).toBeFocused();
});

test("另一标签切换账号后旧星图清空，重新打开只读当前账号", async ({
  page,
  context,
}) => {
  test.skip(process.env.E2E_PHASE === "reopen", "初始流程已覆盖");
  await login(page);
  const second = await context.newPage();
  try {
    await context.clearCookies();
    await login(second, otherEmail);
    await expect(second.locator(".sgm-caption")).toContainText("1 个知识点");
    await page.bringToFront();
    if (
      await page
        .getByRole("button", { name: "刷新知识", exact: true })
        .isEnabled()
    )
      await page.getByRole("button", { name: "刷新知识", exact: true }).click();
    await expect(page.locator(".sgm-alert")).toContainText("当前账号已切换");
    await expect(page.locator(".sgm-label")).toHaveCount(0);
    await expect(page.locator(".sgm-universe canvas")).toBeHidden();
    await page.getByRole("link", { name: "重新打开星图", exact: true }).click();
    await ready(page);
    await openList(page);
    await expect(
      page
        .getByRole("dialog")
        .getByRole("link", { name: /另一个账号的私人知识/ }),
    ).toBeVisible();
    await expect(
      page.getByRole("dialog").getByRole("link", { name: /实体与本体/ }),
    ).toHaveCount(0);
  } finally {
    await second.close();
  }
});

test("服务端读取故障有可重试界面，恢复后读回原目录", async ({ page }) => {
  test.skip(process.env.E2E_PHASE === "reopen", "初始流程已覆盖");
  await login(page);
  await assertTestDatabase(
    db,
    new URL(process.env.DATABASE_URL!).pathname.slice(1),
  );
  await db.query("ALTER TABLE knowledge_nodes RENAME TO star_fault_nodes");
  try {
    await page.reload();
    await expect(
      page.getByRole("heading", { name: "知识星图暂时无法读取" }),
    ).toBeVisible();
    await shot(page, "服务端读取故障");
  } finally {
    await db.query("ALTER TABLE star_fault_nodes RENAME TO knowledge_nodes");
  }
  await page.getByRole("button", { name: "重新读取星图", exact: true }).click();
  await ready(page);
  await expect(page.locator(".sgm-caption")).toContainText("48 个知识点");
});

test("目录更新、删除和旧链接缺口，刷新失败保留可读目录", async ({ page }) => {
  test.skip(process.env.E2E_PHASE === "reopen", "初始流程已覆盖");
  await login(page);
  const data = {
    ...structuredClone(fixture.nodes[0]),
    id: randomUUID(),
    title: "临时合成知识",
    note: { ...fixture.nodes[0].note, id: randomUUID(), body: "" },
    sources: [],
  };
  await write({ type: "node.create", data });
  try {
    await page.getByRole("button", { name: "刷新知识", exact: true }).click();
    await expect(page.locator(".sgm-caption")).toContainText("49 个知识点");
    await page.getByLabel("搜索图谱知识").fill("临时合成");
    await openList(page);
    await expect(
      page.getByRole("dialog").getByRole("link", { name: /临时合成/ }),
    ).toContainText("尚无笔记");
    await page.keyboard.press("Escape");
    await write({
      type: "node.update",
      revision: 1,
      data: {
        ...data,
        title: "临时合成知识已修订",
        note: { ...data.note, body: "这是本次合成修订后的正文。" },
      },
    });
    await page.getByRole("button", { name: "刷新知识", exact: true }).click();
    await openList(page);
    await expect(
      page
        .getByRole("dialog")
        .getByRole("link", { name: /临时合成知识已修订/ }),
    ).toContainText("有笔记");
    await page.keyboard.press("Escape");
    await page.route("**/api/star-map?layer=personal", (route) =>
      route.fulfill({
        status: 503,
        json: { message: "合成网络失败，请重试。" },
      }),
    );
    await page.getByRole("button", { name: "刷新知识", exact: true }).click();
    await expect(page.locator(".sgm-alert")).toContainText("合成网络失败");
    await openList(page);
    await expect(
      page.getByRole("dialog").getByRole("link", { name: /已修订/ }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await page.unroute("**/api/star-map?layer=personal");
    await write({ type: "node.delete", id: data.id, revision: 2 });
    await page.getByRole("button", { name: "刷新知识", exact: true }).click();
    await expect(
      page.getByText("这个范围还没有知识点", { exact: true }),
    ).toBeVisible();
    await page.goto(`/knowledge/${data.id}?view=read&from=star-map`);
    await expect(
      page.getByRole("heading", { name: "这条知识暂时找不到" }),
    ).toBeVisible();
    await page.getByRole("link", { name: "返回知识星图" }).click();
    await ready(page);
    await shot(page, "删除后无旧缓存节点");
  } finally {
    const remaining = (await store.readCatalog(owner)).nodes.find(
      (n) => n.id === data.id,
    );
    if (remaining)
      await write({
        type: "node.delete",
        id: data.id,
        revision: remaining.revision,
      });
  }
});

test("账号隔离与会话失效清除旧图谱，空账号保留真实入口", async ({
  page,
  context,
}) => {
  test.skip(process.env.E2E_PHASE === "reopen", "初始流程已覆盖");
  await login(page);
  const response = await context.request.get("/api/star-map?layer=personal", {
    headers: { "X-Learning-User": owner },
  });
  expect(response.status()).toBe(200);
  expect(response.headers()["cache-control"]).toContain("no-store");
  const data = await response.json();
  expect(data.nodes).toHaveLength(48);
  expect(JSON.stringify(data)).not.toContain("独立合成笔记");
  expect(
    (
      await context.request.get("/api/star-map?layer=personal", {
        headers: { "X-Learning-User": other },
      })
    ).status(),
  ).toBe(403);
  await page.goto(`/knowledge/${fixtureId(1101)}?view=read`);
  await expect(
    page.getByRole("heading", { name: "这条知识暂时找不到" }),
  ).toBeVisible();
  await page.goto("/star-map?layer=personal");
  await ready(page);
  await context.clearCookies();
  await page.getByRole("button", { name: "刷新知识", exact: true }).click();
  await expect(page.locator(".sgm-alert")).toContainText("登录已失效");
  await expect(page.locator(".sgm-label")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "知识列表", exact: true }),
  ).toBeDisabled();
  expect(
    await page.evaluate(
      (id) => sessionStorage.getItem(`learning-star-view:${id}`),
      owner,
    ),
  ).toBeNull();
  expect(
    (await context.request.get("/api/star-map?layer=personal")).status(),
  ).toBe(401);
  await login(page, emptyEmail);
  await expect(
    page.getByRole("heading", { name: "从你的第一个知识点开始" }),
  ).toBeVisible();
  await shot(page, "空账号");
  await page.getByRole("link", { name: "去整理知识", exact: true }).click();
  await expect(page).toHaveURL(/\/knowledge$/);
});

test("WebGL不可用及上下文丢失后仍能用列表阅读", async ({ page, context }) => {
  test.skip(process.env.E2E_PHASE === "reopen", "初始流程已覆盖");
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      kind: string,
      ...args: unknown[]
    ) {
      return kind.includes("webgl")
        ? null
        : Reflect.apply(original, this, [kind, ...args]);
    } as typeof original;
  });
  await login(page, email, false);
  await expect(
    page.getByRole("heading", { name: "空间画面暂时不可用" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "打开知识列表" }).click();
  await page
    .getByRole("dialog")
    .getByRole("link", { name: /实体与本体/ })
    .click();
  await expect(page.locator(".knowledge-reader h1")).toHaveText("实体与本体");
  const restored = await context.newPage();
  try {
    await restored.goto("/star-map?layer=personal");
    await ready(restored);
    const supported = await restored.evaluate(() => {
      const canvas = document.querySelector(
        ".sgm-universe canvas",
      ) as HTMLCanvasElement;
      const extension = canvas
        .getContext("webgl2")
        ?.getExtension("WEBGL_lose_context");
      extension?.loseContext();
      return !!extension;
    });
    expect(supported).toBe(true);
    await expect(
      restored.getByRole("heading", { name: "空间画面暂时不可用" }),
    ).toBeVisible();
    await restored.getByRole("button", { name: "打开知识列表" }).click();
    await restored
      .getByRole("dialog")
      .getByRole("link", { name: /SQL 的分析粒度/ })
      .click();
    await expect(restored.locator(".knowledge-reader h1")).toHaveText(
      "SQL 的分析粒度",
    );
  } finally {
    await restored.close();
  }
});

test("多视口真实图谱、长标题、无标签遮挡与手机详情入口", async ({
  page,
  context,
}) => {
  test.skip(process.env.E2E_PHASE === "reopen", "初始流程已覆盖");
  test.setTimeout(120000);
  await login(page);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const sizes = [
    [1440, 900],
    [1280, 600],
    [1024, 768],
    [761, 700],
    [760, 700],
    [390, 844],
    [320, 740],
  ];
  const metrics = [];
  for (const [width, height] of sizes) {
    const fresh = await context.newPage();
    await fresh.setViewportSize({ width, height });
    await fresh.goto("/star-map?layer=personal");
    await ready(fresh);
    const result = await fresh.evaluate(() => {
      const bounds = (el: Element) => {
        const r = el.getBoundingClientRect();
        return { x: r.left, y: r.top, w: r.width, h: r.height };
      };
      const labels = [...document.querySelectorAll(".sgm-label")]
        .filter((el) => (el as HTMLElement).offsetWidth > 0)
        .map(bounds);
      const controls = [...document.querySelectorAll("[data-scene-ui]")].map(
        bounds,
      );
      const overlaps = labels.filter((a) =>
        controls.some(
          (b) =>
            a.x < b.x + b.w &&
            a.x + a.w > b.x &&
            a.y < b.y + b.h &&
            a.y + a.h > b.y,
        ),
      );
      return {
        width: innerWidth,
        height: innerHeight,
        overflow: document.documentElement.scrollWidth > innerWidth + 1,
        labels: labels.length,
        overlaps: overlaps.length,
      };
    });
    expect(result.overflow).toBe(false);
    expect(result.overlaps).toBe(0);
    expect(result.labels).toBeGreaterThan(0);
    metrics.push(result);
    await shot(fresh, `全景-${width}x${height}`);
    if (width === 390) {
      await chooseRelation(fresh);
      await shot(fresh, "手机关系详情");
      await fresh.getByRole("link", { name: "阅读正文与笔记" }).click();
      await expect(fresh.locator(".knowledge-reader h1")).toHaveText(
        "实体与本体",
      );
      await shot(fresh, "手机知识正文");
    }
    await fresh.close();
  }
  await writeFile(
    `${report}/responsive-metrics.json`,
    JSON.stringify(metrics, null, 2),
  );
  const original = await store.readNode(owner, fixture.nodes[0].id);
  const longTitle = "关于跨领域知识如何形成可回查的理解与应用边界：".repeat(5);
  try {
    await write({
      type: "node.update",
      revision: original.revision,
      data: {
        id: original.id,
        domainId: original.domainId,
        title: longTitle,
        summary: "合成长摘要。".repeat(100),
        note: original.note,
        sources: original.sources,
      },
    });
    await page.goto("/star-map?layer=personal");
    await ready(page);
    await chooseRelation(page, longTitle);
    await shot(page, "长标题与摘要");
    await page.getByRole("link", { name: "阅读正文与笔记" }).click();
    await expect(page.locator(".knowledge-reader h1")).toHaveText(longTitle);
  } finally {
    const current = await store.readNode(owner, original.id);
    await write({
      type: "node.update",
      revision: current.revision,
      data: {
        id: original.id,
        domainId: original.domainId,
        title: original.title,
        summary: original.summary,
        note: original.note,
        sources: original.sources,
      },
    });
  }
  expect(errors).toEqual([]);
});
