// Real Chrome acceptance for the independent onboarding design preview.
// Run from the project root while the preview is served on 127.0.0.1:3212.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { chromium } from "@playwright/test";

const url = process.env.ONBOARDING_PREVIEW_URL || "http://127.0.0.1:3212";
const output = "docs/验收报告/2026-11-06-引导页布局修复";
const viewports = [
  [1440, 900],
  [1280, 800],
  [1366, 768],
  [1100, 760],
  [1001, 800],
  [1000, 800],
  [960, 600],
  [900, 720],
  [820, 1180],
  [768, 1024],
  [760, 800],
  [720, 450],
  [390, 844],
  [375, 667],
  [320, 568],
  [844, 390],
];
const industry = "行业工作内容".repeat(9).slice(0, 50);
const purpose = "希望整理资料探索兴趣并系统学习".repeat(6).slice(0, 80);
const report = {
  startedAt: new Date().toISOString(),
  url,
  sourceHashes: {},
  layouts: [],
  interactions: [],
  motion: [],
  errors: [],
  failures: [],
};
await mkdir(output, { recursive: true });
for (const file of ["index.html", "welcome.css", "welcome.js"]) {
  report.sourceHashes[file] = createHash("sha256")
    .update(await readFile(`work/onboarding-review/${file}`))
    .digest("hex");
}
const browser = await chromium.launch({
  channel: "chrome",
  headless: true,
  args: ["--window-size=1600,1200"],
});
report.browser = await browser.version();
report.platform = `${process.platform}/${process.arch}`;

// Read actual rendered descendants, not just scrollHeight/clientHeight.
function geometry() {
  const content = document.querySelector("#content");
  const footer = document
    .querySelector(".panel-bottom")
    .getBoundingClientRect();
  const panel = document.querySelector(".panel").getBoundingClientRect();
  const visible = [...content.querySelectorAll("*")].filter(
    (el) =>
      el.checkVisibility({ checkVisibilityCSS: true }) &&
      el.getClientRects().length,
  );
  const last = Math.max(
    ...visible.map((el) => el.getBoundingClientRect().bottom),
  );
  const answer = document.querySelector("#answer").getBoundingClientRect();
  const nav = document.querySelector(".navigation").getBoundingClientRect();
  const overlaps =
    answer.left < nav.right &&
    answer.right > nav.left &&
    answer.top < nav.bottom &&
    answer.bottom > nav.top;
  const question = document.querySelector("#question").getBoundingClientRect();
  return {
    gap: footer.top - last,
    horizontalOverflow: document.documentElement.scrollWidth > innerWidth,
    answerOverlapsNavigation: overlaps,
    navigationInsidePanel:
      nav.left >= panel.left &&
      nav.right <= panel.right &&
      nav.bottom <= panel.bottom,
    questionVisible: question.top >= 0 && question.bottom <= innerHeight,
    pageHeight: document.documentElement.scrollHeight,
    viewportHeight: innerHeight,
    footerTop: footer.top,
    contentBottom: last,
  };
}
async function checkLayout(page, state, size) {
  const measured = await page.evaluate(geometry);
  report.layouts.push({ size, state, ...measured });
  assert(
    measured.gap >= 23,
    `${size} ${state}: content/footer gap ${measured.gap}`,
  );
  assert(!measured.horizontalOverflow, `${size} ${state}: horizontal overflow`);
  assert(
    !measured.answerOverlapsNavigation,
    `${size} ${state}: answer overlaps buttons`,
  );
  assert(
    measured.navigationInsidePanel,
    `${size} ${state}: buttons outside panel`,
  );
}
async function screenshot(page, name) {
  await page.screenshot({ path: `${output}/${name}.png`, fullPage: true });
}
function listen(page) {
  page.on("pageerror", (error) => report.errors.push(error.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") report.errors.push(msg.text());
  });
}

try {
  const page = await browser.newPage({ reducedMotion: "reduce" });
  listen(page);
  for (const [width, height] of viewports) {
    const size = `${width}x${height}`;
    await page.setViewportSize({ width, height });
    await page.goto(url);
    await checkLayout(page, "行业-空", size);
    if (width === 1440 || width === 390)
      await screenshot(page, `修复后-${size}-行业`);
    await page.locator('[name="industry"]').fill(industry);
    await page.locator('[name="industry"]').press("Enter");
    await checkLayout(page, "行业-50字", size);
    await page.locator("#next").click();
    assert(
      (await page.evaluate(geometry)).questionVisible,
      `${size}: next question off screen`,
    );
    await page.locator('[data-year="2"]').click();
    await checkLayout(page, "工作年限", size);
    if (width === 1440) await screenshot(page, `修复后-${size}-工作年限`);
    await page.locator("#next").click();
    await page.locator('[data-mode="1"]').click();
    await checkLayout(page, "使用方式-收起", size);
    if ([1440, 768, 375].includes(width))
      await screenshot(page, `修复后-${size}-收起`);
    // A real click must succeed without force; the original bug intercepted it.
    await page.locator("summary").click();
    assert((await page.locator("details").getAttribute("open")) !== null);
    await checkLayout(page, "使用方式-展开", size);
    if ([1440, 1280, 768, 375, 320].includes(width))
      await screenshot(page, `修复后-${size}-展开`);
    await page.locator('[name="purpose"]').fill(purpose);
    await checkLayout(page, "使用方式-80字", size);
    await page.locator("#next").click();
    assert(
      (await page.evaluate(geometry)).questionVisible,
      `${size}: summary heading off screen`,
    );
    assert.deepEqual(await page.locator("dd").allTextContents(), [
      industry,
      "3–5 年",
      purpose,
    ]);
    await checkLayout(page, "摘要-长文本", size);
    if (width === 320) await screenshot(page, `修复后-${size}-长文本摘要`);
    await page.locator("#back").click();
    assert.equal(await page.locator('[name="purpose"]').inputValue(), purpose);
    await checkLayout(page, "返回-保留自定义", size);
    // Repeated expansion must not squeeze the choice cards or lose input.
    const beforeHeight = await page
      .locator(".mode")
      .first()
      .evaluate((el) => el.getBoundingClientRect().height);
    await page.locator("summary").click();
    await checkLayout(page, "再次收起", size);
    await page.locator("summary").click();
    assert.equal(
      await page
        .locator(".mode")
        .first()
        .evaluate((el) => el.getBoundingClientRect().height),
      beforeHeight,
    );
    assert.equal(await page.locator('[name="purpose"]').inputValue(), purpose);
    report.interactions.push({
      size,
      realClick: "pass",
      inputPreserved: "pass",
      optionalCardHeightStable: "pass",
    });
  }

  // Keyboard-only optional input and skip-all behavior.
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.goto(url);
  await page.locator("#skip").click();
  await page.locator("#skip").click();
  await page.locator('[data-mode="2"]').focus();
  await page.keyboard.press("Tab");
  assert.equal(
    await page.evaluate(() => document.activeElement.tagName),
    "SUMMARY",
  );
  const focus = await page.locator("summary").evaluate((el) => ({
    outlineStyle: getComputedStyle(el).outlineStyle,
    outlineWidth: getComputedStyle(el).outlineWidth,
  }));
  assert.equal(focus.outlineStyle, "solid");
  assert(parseFloat(focus.outlineWidth) >= 2);
  await screenshot(page, "修复后-键盘焦点");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  assert.equal(
    await page.evaluate(() => document.activeElement.name),
    "purpose",
  );
  await page.keyboard.type("A personal learning plan");
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement.id), "back");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  assert.equal(
    await page.locator("dd").last().textContent(),
    "A personal learning plan",
  );
  report.interactions.push({
    case: "keyboard: Tab / Enter / input / next",
    result: "pass",
    focus,
  });
  await page.goto(url);
  for (let i = 0; i < 3; i++) await page.locator("#skip").click();
  assert.deepEqual(await page.locator("dd").allTextContents(), [
    "未填写",
    "未填写",
    "还没想好",
  ]);
  report.interactions.push({ case: "skip all keeps unknown", result: "pass" });
  assert.equal(await page.evaluate(() => document.getAnimations().length), 0);
  report.motion.push({
    case: "reduced motion",
    activeAnimations: 0,
    result: "pass",
  });
  await page.close();

  // Render normal motion, record the browser, and measure during every frame.
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    reducedMotion: "no-preference",
    recordVideo: { dir: `${output}/video`, size: { width: 1280, height: 800 } },
  });
  const animated = await context.newPage();
  listen(animated);
  await animated.goto(url);
  await animated.locator('[data-sector="金融 / 财会"]').click();
  for (const state of ["年限", "使用方式", "摘要"]) {
    await animated.locator("#next").click();
    const samples = await animated.evaluate(async (geometrySource) => {
      const read = (0, eval)(`(${geometrySource})`);
      const samples = [];
      const started = performance.now();
      do {
        await new Promise(requestAnimationFrame);
        samples.push({
          elapsed: performance.now() - started,
          activeAnimations: document.getAnimations().length,
          ...read(),
        });
      } while (performance.now() - started < 280);
      return samples;
    }, geometry.toString());
    assert(
      samples.every(
        (sample) => sample.gap >= 23 && !sample.answerOverlapsNavigation,
      ),
    );
    assert(
      samples.some((sample) => sample.activeAnimations > 0),
      "normal motion was not observed",
    );
    report.motion.push({ state, result: "pass", samples });
    if (state === "年限") await animated.locator('[data-year="2"]').click();
    if (state === "使用方式") {
      await animated.locator("summary").click();
      await animated
        .locator('[name="purpose"]')
        .fill("先了解新的可能，再决定下一步");
      await screenshot(animated, "修复后-普通动画流程展开");
    }
  }
  const video = animated.video();
  await context.close();
  await rename(await video.path(), `${output}/video/引导交互实录.webm`);
  assert.equal(report.errors.length, 0, report.errors.join("\n"));
} catch (error) {
  report.failures.push(error.stack);
  process.exitCode = 1;
} finally {
  await browser.close();
  report.finishedAt = new Date().toISOString();
  report.result = report.failures.length ? "failed" : "passed";
  await writeFile(`${output}/验收结果.json`, JSON.stringify(report, null, 2));
  console.log(
    JSON.stringify(
      {
        result: report.result,
        layouts: report.layouts.length,
        interactions: report.interactions.length,
        motion: report.motion.length,
        errors: report.errors,
        failures: report.failures,
      },
      null,
      2,
    ),
  );
}
