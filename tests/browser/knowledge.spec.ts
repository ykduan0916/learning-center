import { test, expect, type Page } from "@playwright/test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { Pool } from "pg";
import { assertTestDatabase } from "../database-cleanup";
import { randomUUID } from "node:crypto";
const email = "knowledge@example.test";
const password = process.env.E2E_PASSWORD!;
const evidence =
  process.env.LEARNING_ACCEPTANCE_DIR || "work/knowledge-acceptance";
let owner = "";
const sample = String.raw`## 先看清这个简化例子的假设

这一条是合成验收笔记，用来检查公式和来源保存。金额 $100 与 $250 应保留原样。

行内公式 $$a^2+b^2=c^2$$ 可以保留 TeX 源码。

$$
R_{\mathrm{net}}=R_{\mathrm{gross}}-C
$$

| 项目 | 说明 |
| --- | --- |
| 假设 | 在同一简化口径下比较 |
| 待核对 | 成本计算的边界 |

> 先写明假设，再解释结果。

\`\`\`sql
select '这里只展示，不执行代码';
\`\`\`

$$
\frac{1}{
$$

错误公式之后的这段文字仍然可读。

<script>window.noteExecuted = true</script>

[不安全链接](javascript:alert(1))

![不自动加载的图片](https://example.invalid/track.png)
`.replaceAll("\\`", "`");
async function shot(page: Page, name: string) {
  await mkdir(evidence, { recursive: true });
  await page.screenshot({ path: `${evidence}/${name}.png`, fullPage: true });
}
async function login(page: Page) {
  await page.goto("/login");
  await page.getByLabel("邮箱", { exact: true }).fill(email);
  await page.getByLabel("密码", { exact: true }).fill(password);
  async function submitLogin() {
    const [response] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.url().endsWith("/api/auth/sign-in/email") &&
          r.request().method() === "POST",
      ),
      page.getByRole("button", { name: "登录", exact: true }).click(),
    ]);
    return response;
  }
  let response = await submitLogin();
  if (response.status() === 429) {
    const seconds = Number(response.headers()["retry-after"] || 11);
    expect(Number.isFinite(seconds) && seconds >= 0 && seconds <= 60).toBe(
      true,
    );
    console.log(
      `合成登录触发 HTTP 429，遵守 Retry-After 等待 ${seconds} 秒后重试一次。`,
    );
    await page.waitForTimeout((seconds + 0.25) * 1000);
    response = await submitLogin();
  }
  expect(response.status()).toBe(200);
  await expect(page).toHaveURL(/\/(?:profile)?$/);
  await page.goto("/knowledge");
}
async function saved(page: Page) {
  await expect(page.locator(".knowledge-save")).toHaveText("已保存");
}
async function createDomain(page: Page, title: string) {
  await page.getByRole("button", { name: "＋ 新建领域", exact: true }).click();
  await page.getByLabel("领域名称", { exact: true }).fill(title);
  await page.getByRole("button", { name: "保存领域", exact: true }).click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await expect(
    page
      .getByRole("navigation", { name: "领域目录" })
      .getByRole("link", { name: title, exact: false }),
  ).toBeVisible();
}
async function createNode(page: Page, title: string) {
  await page.getByRole("button", { name: "＋ 添加知识", exact: true }).click();
  await page.getByLabel("知识标题", { exact: true }).fill(title);
  await page.getByRole("button", { name: "创建并打开" }).click();
  await expect(page).toHaveURL(/\/knowledge\/[\w-]+/);
  return page.url().split("/knowledge/")[1].split("?")[0];
}
async function editBody(page: Page, text: string) {
  await page.getByRole("button", { name: "编辑笔记", exact: true }).click();
  await page.getByLabel("我的笔记", { exact: false }).fill(text);
}

test.beforeAll(async () => {
  const { createAuth } = await import("../../src/lib/auth");
  const { pool } = await import("../../src/lib/db");
  try {
    await assertTestDatabase(
      pool,
      new URL(process.env.DATABASE_URL!).pathname.slice(1),
    );
    const existing = (
      await pool.query('SELECT id FROM "user" WHERE email=$1', [email])
    ).rows[0];
    if (!existing && process.env.E2E_PHASE !== "reopen") {
      owner = (
        await createAuth(true).api.signUpEmail({
          body: { name: "知识验收者", email, password },
        })
      ).user.id;
    } else owner = existing.id;
  } finally {
    await pool.end();
  }
});

test("自定义领域、知识笔记、来源关系、异常恢复与完整导入导出", async ({
  page,
  context,
}) => {
  test.setTimeout(180000);
  const db = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    await assertTestDatabase(
      db,
      new URL(process.env.DATABASE_URL!).pathname.slice(1),
    );
    await login(page);
    if (process.env.E2E_PHASE === "reopen") {
      await page
        .getByRole("link", { name: "交易成本怎样影响研究结果", exact: false })
        .click();
      await page.getByRole("button", { name: "阅读", exact: true }).click();
      await expect(
        page.getByText("重新登录后继续保留的理解", { exact: false }),
      ).toBeVisible();
      const data = await (
        await context.request.get("/api/knowledge/export")
      ).json();
      expect(data.nodes.length).toBe(2);
      expect(data.relations.length).toBe(1);
      expect(data.nodes.some((n: any) => n.sources.length === 1)).toBe(true);
      return;
    }
    const errors: string[] = [];
    const external: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("request", (r) => {
      if (r.url().includes("example.invalid")) external.push(r.url());
    });
    await shot(page, "知识库-空态");
    await createDomain(page, "量化研究");
    await createDomain(page, "客户与市场");
    await createDomain(page, "临时整理");
    await page
      .getByRole("navigation", { name: "领域目录" })
      .getByRole("link", { name: "临时整理", exact: false })
      .click();
    await page.getByRole("button", { name: "编辑领域", exact: false }).click();
    await page.getByLabel("领域名称", { exact: true }).fill("临时整理已改名");
    await page.getByRole("button", { name: "保存领域", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "临时整理已改名", exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "编辑领域", exact: false }).click();
    page.once("dialog", (d) => d.accept());
    await page.getByRole("button", { name: "删除空领域", exact: true }).click();
    await expect(page).toHaveURL(/\/knowledge$/);
    await expect(
      page.getByRole("navigation", { name: "领域目录" }).getByRole("link"),
    ).toHaveCount(3);
    const main = await createNode(page, "交易成本怎样影响研究结果");
    await editBody(page, sample);
    await saved(page);
    const domains = (await (await context.request.get("/api/knowledge")).json())
      .domains;
    const originalDomain = domains.find((d: any) => d.title === "量化研究").id;
    const otherDomain = domains.find((d: any) => d.title === "客户与市场").id;
    await page
      .getByRole("combobox", { name: "所在领域", exact: true })
      .selectOption(otherDomain);
    await saved(page);
    expect(
      (await (await context.request.get(`/api/knowledge/${main}`)).json())
        .domainId,
    ).toBe(otherDomain);
    await page
      .getByRole("combobox", { name: "所在领域", exact: true })
      .selectOption(originalDomain);
    await saved(page);
    await page.getByRole("button", { name: "阅读", exact: true }).click();
    await expect(page.locator("math")).toHaveCount(2);
    await expect(
      page.getByText("错误公式之后的这段文字仍然可读。"),
    ).toBeVisible();
    expect(
      await page.evaluate(() => (window as any).noteExecuted),
    ).toBeUndefined();
    expect(external).toHaveLength(0);
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.getByRole("button", { name: "复制公式源码" }).first().click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      "a^2+b^2=c^2",
    );
    await shot(page, "笔记-阅读与公式");
    await page.getByRole("button", { name: "来源与关系" }).click();
    await page.getByText("添加一份来源", { exact: true }).click();
    await page.getByLabel("来源标题", { exact: true }).fill("研究方法说明");
    await expect(page.locator(".knowledge-save")).toHaveText("内容待确认");
    await page.getByRole("button", { name: "阅读", exact: true }).click();
    await expect(
      page.getByText("来源或关系还在填写", { exact: false }),
    ).toBeVisible();
    await page.getByRole("button", { name: "来源与关系" }).click();
    await expect(page.getByLabel("来源标题", { exact: true })).toHaveValue(
      "研究方法说明",
    );
    const leave = page.waitForEvent("dialog");
    const navigation = page
      .getByRole("link", { name: "我的知识", exact: true })
      .last() // 页面内的位置链接；页头主导航也有同名入口
      .click();
    const warning = await leave;
    expect(warning.type()).toBe("beforeunload");
    await warning.dismiss();
    await navigation;
    await expect(page).toHaveURL(new RegExp(main));
    await expect(page.getByLabel("来源标题", { exact: true })).toHaveValue(
      "研究方法说明",
    );
    await page
      .getByLabel("原文链接", { exact: true })
      .fill("https://example.com/research");
    await page.getByLabel("页码、章节或时间位置（选填）").fill("第二节");
    await page
      .getByLabel("它帮助你理解什么（选填）")
      .fill("核对这个简化例子的边界");
    await page.getByRole("button", { name: "加入来源", exact: true }).click();
    await saved(page);
    await expect(
      page.getByRole("link", { name: "研究方法说明", exact: false }),
    ).toBeVisible();
    await page.getByRole("button", { name: "修改来源", exact: true }).click();
    await page
      .getByLabel("它帮助你理解什么（选填）")
      .fill("修改后保留的来源说明");
    await page.getByRole("button", { name: "更新来源", exact: true }).click();
    await saved(page);
    await expect(
      page.getByText("修改后保留的来源说明", { exact: true }),
    ).toBeVisible();
    await page.getByRole("link", { name: "我的知识", exact: true }).last().click();
    const second = await createNode(page, "成本假设");
    await editBody(
      page,
      "## 要先确认的条件\n\n记录计算口径，区分不同类型的成本。",
    );
    await saved(page);
    await page.getByRole("button", { name: "来源与关系" }).click();
    await page.getByText("建立一条关系", { exact: true }).click();
    await page.getByLabel("关联到哪条知识").selectOption(main);
    await page.getByLabel("关系类型").selectOption("prerequisite");
    await page
      .getByLabel("为什么存在这个关系（选填）")
      .fill("先理解成本假设，再解释研究结果");
    await page.route("**/api/knowledge", async (route) => {
      if (
        route.request().method() === "POST" &&
        route.request().postDataJSON().operation.type === "relation.create"
      ) {
        await route.fetch();
        await route.abort("failed");
      } else await route.continue();
    });
    await page.getByRole("button", { name: "保存关系", exact: true }).click();
    await expect(page.locator(".knowledge-notice.error")).toContainText(
      "连接中断",
    );
    await page.unroute("**/api/knowledge");
    await page.getByRole("button", { name: "重试保存", exact: true }).click();
    await expect(page.getByLabel("关联到哪条知识")).toHaveValue("");
    await expect(page.locator(".knowledge-relation-list li")).toHaveCount(1);
    await page.goto(`/knowledge/${main}?view=connections`);
    await page.getByText("建立一条关系", { exact: true }).click();
    await page.getByLabel("关联到哪条知识").selectOption(second);
    await page.getByLabel("关系类型").selectOption("prerequisite");
    await page.getByRole("button", { name: "保存关系", exact: true }).click();
    await expect(page.locator(".knowledge-notice.error")).toContainText("循环");
    expect(
      (await (await context.request.get("/api/knowledge")).json()).relations
        .length,
    ).toBe(1);
    await page.getByRole("button", { name: "阅读", exact: true }).click();
    await page.getByRole("button", { name: "来源与关系" }).click();
    await expect(page.getByLabel("关联到哪条知识")).toHaveValue(second);
    await page.getByRole("button", { name: "取消填写关系" }).click();
    await page.goto(`/knowledge/${main}?view=edit`);
    await context.setOffline(true);
    await page
      .getByLabel("我的笔记", { exact: false })
      .fill(sample + "\n离线时补充的理解");
    await expect(page.locator(".knowledge-notice.error")).toContainText(
      "连接中断",
    );
    await shot(page, "笔记-断网保留草稿");
    await context.setOffline(false);
    await page.getByRole("button", { name: "重试保存", exact: true }).click();
    await saved(page);
    const before = (
      await db.query(
        "SELECT revision FROM knowledge_nodes WHERE user_id=$1 AND id=$2",
        [owner, main],
      )
    ).rows[0].revision;
    await page.route("**/api/knowledge", async (route) => {
      if (
        route.request().method() === "POST" &&
        route.request().postDataJSON().operation.type === "node.update"
      ) {
        await route.fetch();
        await route.abort("failed");
      } else await route.continue();
    });
    await page
      .getByLabel("我的笔记", { exact: false })
      .fill(sample + "\n响应丢失时保留的理解");
    await expect(page.locator(".knowledge-notice.error")).toContainText(
      "连接中断",
    );
    await page.unroute("**/api/knowledge");
    await page.getByRole("button", { name: "重试保存", exact: true }).click();
    await saved(page);
    expect(
      (
        await db.query(
          "SELECT revision FROM knowledge_nodes WHERE user_id=$1 AND id=$2",
          [owner, main],
        )
      ).rows[0].revision,
    ).toBe(before + 1);
    const other = await context.newPage();
    await other.goto(`/knowledge/${main}?view=edit`);
    await page
      .getByLabel("我的笔记", { exact: false })
      .fill(sample + "\n窗口甲的理解");
    await saved(page);
    await other
      .getByLabel("我的笔记", { exact: false })
      .fill("窗口乙未提交的草稿");
    await expect(other.locator(".knowledge-notice.error")).toContainText(
      "另一处已经修改",
    );
    await expect(other.getByLabel("我的笔记", { exact: false })).toHaveValue(
      "窗口乙未提交的草稿",
    );
    await shot(other, "笔记-冲突保留草稿");
    await other.close();
    // Return to the editor being exercised: a background tab can throttle its
    // autosave timer after the competing window has been closed in Chromium.
    await page.bringToFront();
    await expect.poll(() => page.evaluate(() => document.visibilityState)).toBe("visible");
    await db.query('DELETE FROM "session" WHERE "userId"=$1', [owner]);
    await page
      .getByLabel("我的笔记", { exact: false })
      .fill(sample + "\n重新登录后继续保留的理解");
    await expect(page.getByLabel("邮箱", { exact: true })).toBeVisible();
    await page.getByLabel("邮箱", { exact: true }).fill(email);
    await page.getByLabel("密码", { exact: true }).fill(password);
    await page.getByRole("button", { name: "登录", exact: true }).click();
    await saved(page);
    await page.reload();
    await expect(page.getByLabel("我的笔记", { exact: false })).toHaveValue(
      sample + "\n重新登录后继续保留的理解",
    );
    const unauth = await context.request.get(
      "/api/knowledge/00000000-0000-4000-8000-000000000001",
    );
    expect(unauth.status()).toBe(404);
    const crossOrigin = await context.request.post("/api/knowledge", {
      headers: { Origin: "http://untrusted.invalid" },
      data: {
        requestId: randomUUID(),
        operation: {
          type: "domain.create",
          data: { id: randomUUID(), title: "不可写入", description: "" },
        },
      },
    });
    expect(crossOrigin.status()).toBe(403);
    await page.getByRole("link", { name: "我的知识", exact: true }).last().click();
    await shot(page, "知识库-桌面");
    await page.getByRole("button", { name: "导入与导出" }).click();
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "导出知识包", exact: true }).click();
    const savedFile = await download;
    const pkg = JSON.parse(await readFile((await savedFile.path())!, "utf8"));
    expect(pkg.nodes.find((n: any) => n.id === main).note.body).toContain(
      "重新登录后继续",
    );
    expect(pkg.relations).toHaveLength(1);
    const conflict = {
      ...pkg,
      domains: [
        ...pkg.domains,
        { id: randomUUID(), title: "不应部分导入", description: "" },
      ],
      nodes: pkg.nodes.map((n: any) =>
        n.id === main ? { ...n, title: "相同 ID 冲突" } : n,
      ),
    };
    await page.getByLabel("导入知识包", { exact: true }).setInputFiles({
      name: "conflict.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(conflict)),
    });
    await page.getByRole("button", { name: "确认追加导入" }).click();
    await expect(page.locator(".knowledge-notice.error")).toContainText(
      "整包未写入",
    );
    expect(
      (await (await context.request.get("/api/knowledge")).json()).domains,
    ).toHaveLength(2);
    await page.getByLabel("导入知识包", { exact: true }).setInputFiles({
      name: "knowledge.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(pkg)),
    });
    await page.getByRole("button", { name: "确认追加导入" }).click();
    await expect(page.getByRole("dialog")).toContainText("已加入 0 条记录");
    await shot(page, "知识包-导入结果");
    await page.getByRole("button", { name: "关闭对话框" }).click();
    const deletion = await createNode(page, "验收后删除的知识");
    await editBody(page, "需要随知识一起删除的笔记");
    await saved(page);
    await page.getByText("更多", { exact: true }).click();
    page.once("dialog", (d) => d.accept());
    await page.getByRole("button", { name: "删除知识", exact: true }).click();
    await expect(page).toHaveURL(/\/knowledge\?domain=/);
    expect(
      (await context.request.get(`/api/knowledge/${deletion}`)).status(),
    ).toBe(404);
    expect(
      (
        await db.query(
          "SELECT count(*)::int AS n FROM knowledge_notes WHERE user_id=$1 AND node_id=$2",
          [owner, deletion],
        )
      ).rows[0].n,
    ).toBe(0);
    expect(errors).toEqual([]);
  } finally {
    await db.end();
  }
});

test("知识页真实响应式、长内容、键盘与减少动画", async ({ page }) => {
  test.skip(process.env.E2E_PHASE === "reopen", "仅在首阶段执行布局检查");
  test.setTimeout(120000);
  await login(page);
  const catalog = await (await page.request.get("/api/knowledge")).json();
  const id = catalog.nodes.find(
    (n: any) => n.title === "交易成本怎样影响研究结果",
  ).id;
  const measurements: any[] = [];
  for (const [width, height] of [
    [1440, 900],
    [1280, 800],
    [1001, 800],
    [1000, 800],
    [960, 600],
    [768, 1024],
    [760, 800],
    [390, 844],
    [375, 667],
    [320, 568],
    [844, 390],
  ]) {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: "reduce" });
    for (const state of ["library", "read", "edit", "connections"]) {
      await page.goto(
        state === "library" ? "/knowledge" : `/knowledge/${id}?view=${state}`,
      );
      if (state === "connections") {
        await page.getByText("添加一份来源", { exact: true }).click();
        await page
          .getByLabel("原文链接", { exact: true })
          .fill("https://example.com/" + "long-url/".repeat(35));
      }
      const measure = await page.evaluate(() => ({
        overflow: document.documentElement.scrollWidth > innerWidth,
        animations: document.getAnimations().length,
        inputs: [...document.querySelectorAll("input,textarea,select,button")]
          .filter((e) => e.checkVisibility())
          .every((e) => {
            const r = e.getBoundingClientRect();
            return r.width > 0 && r.left >= -1 && r.right <= innerWidth + 1;
          }),
      }));
      measurements.push({ width, height, state, ...measure });
      expect(measure.overflow).toBe(false);
      expect(measure.inputs).toBe(true);
      expect(measure.animations).toBe(0);
      if ([1440, 768, 320].includes(width))
        await shot(page, `知识-${width}-${state}`);
      if (state === "connections") {
        await page.getByRole("button", { name: "取消填写来源" }).click();
        await saved(page);
      }
    }
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/knowledge");
  await page.getByRole("button", { name: "＋ 新建领域" }).click();
  await page.keyboard.press("Tab");
  expect(
    await page.evaluate(
      () => document.activeElement?.closest("dialog") !== null,
    ),
  ).toBe(true);
  await shot(page, "知识-键盘对话框");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await page.goto(`/knowledge/${id}?view=read`);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const animation = await page.evaluate(async () => {
    const result: any[] = [];
    const button = [...document.querySelectorAll("button")].find(
      (e) => e.textContent === "编辑笔记",
    )!;
    button.click();
    for (let i = 0; i < 15; i++) {
      await new Promise(requestAnimationFrame);
      const el = document.querySelector(".knowledge-page-content")!;
      result.push({
        animations: el.getAnimations().length,
        opacity: getComputedStyle(el).opacity,
      });
    }
    return result;
  });
  expect(animation.some((x: any) => x.animations > 0)).toBe(true);
  await writeFile(
    `${evidence}/知识布局与动画.json`,
    JSON.stringify(
      { browser: page.context().browser()?.version(), measurements, animation },
      null,
      2,
    ),
  );
});
