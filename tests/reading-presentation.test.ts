import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseBridgeChapter,
  readingSections,
  readingNote,
  materialPresentation,
} from "../src/lib/learning/reading-presentation";
import {
  CURATED_LESSON_REWRITES,
  getCuratedLessonRewrite,
} from "../src/lib/learning/curated-rewrites";
import reviewedNotes from "../content/lesson-display-notes.json";
test("已发布说明只做精确匹配的阅读呈现，原文与未知限制保留", () => {
  const original = reviewedNotes.find((n) =>
    n.original.includes("单窗口回测"),
  )!.original;
  assert.ok(readingNote(original).text.includes("时间窗口"));
  const unknown = "这个时点数据仅有合并口径，无法比较分部。";
  assert.equal(readingNote(unknown).text, unknown);
  const altered = original + "新增限制";
  assert.equal(readingNote(altered).text, altered);
});
test("历史教材锚点和引用URL保留，学习记录源文不改", () => {
  const source =
    "# 标题\n\n简介\n\n## 方法\n\n方法正文\n\n依据：[文档 / 结构块 3](https://example.test/a#part)\n\n## 适用范围与仍需核查\n\n- 单窗口回测不足以证明方法普遍优劣。\n\n本站根据实际取得的公开段落组织讲解。教学例子为合成，已经编辑核对，尚未领域专家审核。";
  const a = readingSections(source, "public-test");
  assert.equal(a.chapters[1].id, "chapter-2");
  assert.equal(a.chapters[0].body, "方法正文");
  assert.ok(a.chapters[0].citation!.includes("https://example.test/a#part"));
  assert.equal(a.chapters[1].title, "使用时注意");
  assert.equal(a.chapters[1].scopeNotes?.length, 1);
  assert.ok(source.includes("结构块"));
  assert.ok(source.includes("本站根据"));
});
test("非模板正文与非自动教材不因相似标题被移除", () => {
  const source =
    "# 标题\n\n## 适用范围与仍需核查\n\n- 不能用于这一情形。\n\n这段特殊解释必须保留。";
  assert.equal(
    readingSections(source, "public-test").chapters[0].scopeNotes,
    null,
  );
  assert.ok(
    readingSections(source, "public-test").chapters[0].body.includes(
      "特殊解释",
    ),
  );
  assert.equal(
    readingSections(source, "quant-cost").chapters[0].title,
    "适用范围与仍需核查",
  );
});
test("只替换已知采集模板，真实定位和访问条件不被抹掉", () => {
  const m = {
    locator: "第3章表2",
    teachingUse: "比较股票与企业现金流",
    access: "需要登录",
  };
  assert.deepEqual(materialPresentation(m), {
    locator: m.locator,
    use: m.teachingUse,
    access: m.access,
  });
  assert.equal(
    materialPresentation({
      ...m,
      locator: "实际获取正文的结构块，段落定位见讲解",
    }).locator,
    "",
  );
});

test("D60 六篇核心补课短讲去模板化精编与全量 public-course-* 呈现层净化", () => {
  const targetIds = [
    "public-course-sql-foundations-2",
    "public-course-sales-foundations-1",
    "public-course-critical-reading-1",
    "public-course-agent-engineering-1",
    "public-course-quant-validation-1",
    "public-course-valuation-research-1",
  ];
  assert.ok(Object.keys(CURATED_LESSON_REWRITES).length >= targetIds.length);
  for (const id of targetIds) {
    const rewrite = getCuratedLessonRewrite(id);
    assert.ok(rewrite, `${id} 缺少精编改写`);
    assert.equal(rewrite.chapters.length, 8);
    assert.deepEqual(
      rewrite.chapters.map((c) => c.id),
      [
        "chapter-1",
        "chapter-2",
        "chapter-3",
        "chapter-4",
        "chapter-5",
        "chapter-6",
        "chapter-7",
        "chapter-8",
      ],
    );
    assert.ok(
      rewrite.chapters.some(
        (c) => Boolean(c.visualWidget) || (c.guesses && c.guesses.length > 0),
      ),
    );
    for (const ch of rewrite.chapters) {
      assert.ok(!ch.bodyMarkdown.includes("结构块"));
      assert.ok(!ch.bodyMarkdown.includes("题设规定："));
    }
  }

  const courseSource =
    "# 标题\n\n以下合成记录。题设规定：先看数据。\n\n## 合成案例：订单核对\n\n在这套合成数据中观察行数。\n\n## 反例：忽略空行\n\n本合成案例说明边界。";
  const humanized = readingSections(courseSource, "public-course-demo-1");
  assert.ok(humanized.intro.includes("来看一个具体场景："));
  assert.equal(humanized.chapters[0].title, "合成案例：订单核对");
  assert.equal(humanized.chapters[1].title, "反例：忽略空行");
  assert.ok(humanized.chapters[0].body.includes("在这组数据中"));
  assert.ok(humanized.chapters[1].body.includes("本案例说明边界"));
});

test("D75 可折叠速通卡与可选深读章节标题解析", () => {
  const fast = parseBridgeChapter("【10 分钟速通卡】从 Excel 行到三元组与 Turtle 语法");
  assert.deepEqual(fast, {
    kind: "fast",
    badge: "10 分钟速通卡",
    hint: "熟悉可跳过 · 点击展开",
    cleanTitle: "从 Excel 行到三元组与 Turtle 语法",
  });
  const prereq = parseBridgeChapter("【前置速通卡】偏导、概率分布与矩阵乘法直觉");
  assert.equal(prereq?.kind, "prereq");
  const optional = parseBridgeChapter("【可选深读】图谱嵌入与链接预测（TransE / RotatE）");
  assert.equal(optional?.kind, "optional");
  assert.equal(parseBridgeChapter("常规章节标题"), null);
});
