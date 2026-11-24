// Local-file browser acceptance: no application account, database or test server.
import { chromium, expect } from "@playwright/test";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createPacket, inspectPacket } from "../tools/teaching-review/packet";
import { blankFeedback, parseFeedback } from "../tools/teaching-review/schema";

const out = resolve("docs/验收报告/2026-11-07-内容审核与试学工具");
await mkdir(out, { recursive: true });
const packet = await createPacket(),
  inspection = await inspectPacket(packet);
const url = pathToFileURL(resolve(packet, "index.html")).href;
const browser = await chromium.launch({ channel: "chrome", headless: true });
const context = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
  acceptDownloads: true,
});
const page = await context.newPage();
const errors: string[] = [],
  network: string[] = [],
  checks: string[] = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => {
  if (m.type() === "error") errors.push(m.text());
});
page.on("request", (r) => {
  if (/^https?:/.test(r.url())) network.push(r.url());
});
const screenshot = async (name: string) => {
  await page.screenshot({ path: resolve(out, name), fullPage: false });
};
const fixture = async (
  unitId: "quant-cost" | "sales-discovery",
  name: string,
) => {
  const ref = inspection.manifest.refs.find((r) => r.unitId === unitId)!;
  const value = blankFeedback(
    ref,
    inspection.manifest.appBuild,
    randomUUID(),
    new Date().toISOString(),
  );
  value.evidenceKind = "synthetic-test";
  value.reporter.role = "engineering";
  const path = resolve(out, name);
  await writeFile(path, JSON.stringify(value, null, 2));
  return { path, value };
};
const importFile = async (path: string) => {
  await page.locator("#import-file").setInputFiles(path);
  await expect(page.locator("#import-button")).toHaveAttribute(
    "aria-busy",
    "false",
  );
};
const download = async (button: string, name: string) => {
  const event = page.waitForEvent("download");
  await page.locator(button).click();
  const artifact = await event;
  const path = resolve(out, name);
  await artifact.saveAs(path);
  return {
    path,
    data: parseFeedback(
      JSON.parse(await readFile(path, "utf8")),
      inspection.manifest.refs,
    ),
  };
};
try {
  await page.goto(url);
  await expect(page.locator("#selected-title")).toHaveText(
    "收益领先，扣完成本以后呢？",
  );
  await expect(page.locator("#review-materials")).not.toHaveAttribute(
    "open",
    "",
  );
  await screenshot("01-试学入口-1440.png");
  await page.locator("#download-ready").click();
  await expect(page.locator("#error")).toContainText("请填写");
  await expect(page.locator("#alias")).toBeFocused();
  checks.push(
    "必填缺失留在当前页，显示具体问题并聚焦首个缺失字段；审核材料默认收起",
  );
  const quant = await fixture("quant-cost", "fixture-quant-draft.json");
  await importFile(quant.path);
  await expect(page.locator("#status")).toContainText("已在本页打开");
  const blank = await download("#download-draft", "synthetic-empty-draft.json");
  expect(blank.data.readiness).toBe("draft");
  expect(blank.data.evidenceKind).toBe("synthetic-test");
  await page.locator("#location").fill("练习中的费用和滑点");
  await page
    .locator("#expected")
    .fill("希望能解释两个参数为什么同样按成交额计算。");
  const original =
    "合成反馈：<img src=x onerror=alert(1)>\n参数变了，尚不清楚分母。保留首个判断。";
  await page.locator("#actual").fill(original);
  await page.locator("#alias").fill("合成工程记录A");
  await page.locator("#step").selectOption("practice");
  await page.locator("#context-details > summary").click();
  await page.locator("#assistance").selectOption("external");
  await page
    .locator("#assistanceNote")
    .fill("合成：查阅过单位说明，未用真实学习者数据。");
  const saved = await download("#download-ready", "synthetic-quant-ready.json");
  expect(saved.data.context.step).toBe("practice");
  expect(saved.data.finding.actual).toBe(original);
  expect(saved.data.context.openedReviewMaterial).toBe(false);
  expect(await page.locator("img").count()).toBe(0);
  await page.reload();
  await expect(page.locator("#actual")).toHaveValue("");
  await importFile(saved.path);
  await expect(page.locator("#actual")).toHaveValue(original);
  checks.push(
    "草稿/完整反馈实际下载为JSON；页面重开不冒充已持久化，导入下载文件恢复输入与帮助，脚本样文本仅作文字",
  );
  const wrong = structuredClone(saved.data);
  wrong.ref.snapshotHash = "f".repeat(64);
  const wrongPath = resolve(out, "fixture-wrong-version.json");
  await writeFile(wrongPath, JSON.stringify(wrong));
  await importFile(wrongPath);
  await expect(page.locator("#error")).toContainText("另一份内容");
  await expect(page.locator("#actual")).toHaveValue(original);
  const huge = resolve(out, "fixture-too-large.json");
  await writeFile(huge, "x".repeat(512 * 1024 + 1));
  await importFile(huge);
  await expect(page.locator("#error")).toContainText("超过512KB");
  await expect(page.locator("#actual")).toHaveValue(original);
  const invalid = resolve(out, "fixture-invalid.json");
  await writeFile(invalid, '{"notFeedback":true}');
  await importFile(invalid);
  await expect(page.locator("#error")).toBeVisible();
  await expect(page.locator("#actual")).toHaveValue(original);
  checks.push("错内容摘要、非法结构及超限文件均拒绝，原稿逐字保留");
  await page.locator("#actual").fill(original + "\n还未下载的补充。");
  page.once("dialog", (dialog) => dialog.dismiss());
  await importFile(saved.path);
  await expect(page.locator("#actual")).toHaveValue(/还未下载的补充/);
  page.once("dialog", (dialog) => dialog.accept());
  await importFile(saved.path);
  await expect(page.locator("#actual")).toHaveValue(original);
  await page.locator('[data-unit="sales-discovery"]').click();
  const sales = await fixture("sales-discovery", "fixture-sales-draft.json");
  await importFile(sales.path);
  await page.locator("#location").fill("换个情境的12个样本与40个报价");
  await page.locator("#expected").fill("判断线索能支持多大范围的结论。");
  await page
    .locator("#actual")
    .fill("合成：能区分已记录原因与全部报价，但仍想核对缺失项。");
  await page.locator("#alias").fill("合成工程记录B");
  await page.locator("#step").selectOption("transfer");
  await page.locator('[data-unit="quant-cost"]').click();
  await expect(page.locator("#actual")).toHaveValue(original);
  await page.locator('[data-unit="sales-discovery"]').click();
  await expect(page.locator("#actual")).toHaveValue(/已记录原因/);
  const saleSaved = await download(
    "#download-ready",
    "synthetic-sales-ready.json",
  );
  expect(saleSaved.data.ref.unitId).toBe("sales-discovery");
  checks.push(
    "替换未下载草稿需明确确认；两单元切换各自保留页内输入，不串版本或内容",
  );
  await page.locator("#review-materials > summary").click();
  await expect(page.locator("#exposure")).toContainText("已在本表打开");
  await page
    .locator('[data-material="sales-discovery"] summary')
    .filter({ hasText: "评议说明与参考思路" })
    .click();
  await expect(
    page.getByText("开放判断的评议说明", { exact: true }),
  ).toBeVisible();
  await screenshot("02-销售评议展开-1440.png");
  const withHelp = await download(
    "#download-ready",
    "synthetic-sales-reference.json",
  );
  expect(withHelp.data.context.openedReviewMaterial).toBe(true);
  await page.reload();
  await importFile(withHelp.path);
  await expect(page.locator("#exposure")).toContainText("已在本表打开");
  await importFile(saleSaved.path);
  await expect(page.locator("#exposure")).toContainText("已在本表打开");
  checks.push(
    "打开审核参考明确留痕；下载重开及再导入旧文件都不在当前表中抹去接触记录",
  );
  const processed = structuredClone(withHelp.data);
  processed.handling.status = "confirmed";
  processed.handling.owner = "合成处理人";
  const processedPath = resolve(out, "fixture-processed.json");
  await writeFile(processedPath, JSON.stringify(processed));
  await importFile(processedPath);
  await expect(page.locator("#error")).toContainText("已有处理记录");
  checks.push(
    "已有处理记录的文件禁止在反馈草稿表中改写，原处理记录仍供CLI核验",
  );
  await page.locator("#actual").fill("未下载的页面退出检查");
  let unloadSeen = false;
  page.once("dialog", async (dialog) => {
    unloadSeen = dialog.type() === "beforeunload";
    await dialog.dismiss();
  });
  await page.reload({ timeout: 1500 }).catch(() => {});
  expect(unloadSeen).toBe(true);
  await expect(page.locator("#actual")).toHaveValue("未下载的页面退出检查");
  await download("#download-draft", "synthetic-unload-draft.json");
  checks.push("有未下载修改时刷新出现真实beforeunload提示，取消刷新保留原稿");
  await page.locator('[data-unit="quant-cost"]').click();
  await importFile(saved.path);
  await expect(page.locator("#actual")).toHaveValue(original);
  await page
    .locator("#actual")
    .fill("合成长文本，用于检查阅读与编辑，不是真人学习意见。".repeat(250));
  await page.locator("#review-materials > summary").click();
  await page
    .locator('[data-material="quant-cost"] summary')
    .filter({ hasText: "目标、活动与评价的对应" })
    .click();
  await page
    .locator('[data-material="quant-cost"] summary')
    .filter({ hasText: "讲解原文" })
    .click();
  await expect(page.locator(".katex").first()).toBeAttached();
  const layouts = [];
  for (const width of [320, 390, 650, 651, 860, 861, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(80);
    const measurement = await page.evaluate(() => ({
      client: document.documentElement.clientWidth,
      scroll: document.documentElement.scrollWidth,
    }));
    expect(measurement.scroll).toBeLessThanOrEqual(measurement.client + 1);
    await screenshot(`布局-${width}.png`);
    layouts.push({ width, ...measurement });
  }
  await page.setViewportSize({ width: 390, height: 820 });
  await page.locator("#actual").scrollIntoViewIfNeeded();
  await screenshot("03-390长文本编辑.png");
  const table = page
    .locator('[data-material="quant-cost"] .table-scroll')
    .first();
  await table.scrollIntoViewIfNeeded();
  await table.focus();
  await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(100);
  expect(await table.evaluate((e) => e.scrollLeft)).toBeGreaterThan(0);
  await screenshot("04-390表格键盘滚动.png");
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.keyboard.press("Control+Home");
  await page.locator("body").click({ position: { x: 2, y: 2 } });
  await page.keyboard.press("Tab");
  await expect(page.locator(".skip")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("#main")).toBeFocused();
  await page.keyboard.press("Tab");
  expect(
    await page.evaluate(
      () => getComputedStyle(document.activeElement!).outlineStyle,
    ),
  ).not.toBe("none");
  await screenshot("05-键盘焦点-1440.png");
  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(
    await page
      .locator("#download-ready")
      .evaluate((e) => getComputedStyle(e).transitionDuration),
  ).toBe("0s");
  checks.push(
    "8种320—1440视口与650/860断点两侧无整页横溢；实际长文本、公式、展开、宽表键盘横滚、跳过链接、Tab焦点及减少动画已操作",
  );
  expect(errors).toEqual([]);
  expect(network).toEqual([]);
  await writeFile(
    resolve(out, "browser.json"),
    JSON.stringify(
      {
        status: "passed",
        at: new Date().toISOString(),
        browser: browser.version(),
        platform: process.platform,
        architecture: process.arch,
        node: process.version,
        packet,
        packetId: inspection.manifest.id,
        appBuild: inspection.manifest.appBuild,
        pageSha256: createHash("sha256")
          .update(await readFile(resolve(packet, "index.html")))
          .digest("hex"),
        checks,
        layouts,
        errors,
        network,
        limits: [
          "合成工程检查，不是真人试学或领域审核",
          "Chrome桌面模拟，不是真机或完整读屏评测",
          "未改变正式应用与账号",
        ],
      },
      null,
      2,
    ),
  );
  console.log(
    JSON.stringify(
      { status: "passed", checks: checks.length, packet },
      null,
      2,
    ),
  );
} catch (error) {
  await screenshot("失败截图.png").catch(() => {});
  await writeFile(
    resolve(out, "browser-failure.json"),
    JSON.stringify(
      {
        at: new Date().toISOString(),
        error: String(error),
        checks,
        errors,
        network,
      },
      null,
      2,
    ),
  );
  throw error;
} finally {
  await context.close();
  await browser.close();
}
