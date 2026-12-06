import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { curriculum, lessonLocation } from "../src/lib/curriculum/catalog";
import { contentDomains } from "../src/lib/content-pipeline/domains";
import { lessonSections } from "../src/lib/learning/lesson-sections";
import { getCuratedLessonRewrite } from "../src/lib/learning/curated-rewrites";
import { unitIds } from "../src/lib/learning/units";
import { FLAGSHIP_KNOWLEDGE_POINTS } from "../src/lib/learning-layer/knowledge-points";
import { OUTCOME_SLICES } from "../src/lib/learning-layer/agent-slice";
import {
  lessonLinks,
  validateLessonLinks,
  type LessonLink,
  type LinkCourse,
  type LinkLessonSection,
} from "../src/lib/curriculum/links";
import {
  buildLessonStatusMap,
  computeCourseAfterGuidance,
  computeReadingGuidance,
  type GuidanceCourse,
  type GuidanceTrack,
} from "../src/lib/curriculum/guidance";

function makeCourse(
  id: string,
  domainId: string,
  trackId: string,
  lessonCount: number,
  prerequisiteCourseIds: string[] = [],
  keywords: string[] = [],
): GuidanceCourse {
  return {
    id,
    domainId,
    trackId,
    title: `课程 ${id}`,
    topic: id,
    keywords,
    prerequisiteCourseIds,
    lessons: Array.from({ length: lessonCount }, (_, i) => ({
      id: `public-course-${id}-${i + 1}`,
      title: `${id} 第 ${i + 1} 节`,
      level: i === 0 ? "foundation" : "application",
      concepts: [],
      sourceIds: [],
    })),
  };
}

test("第 2 层先修进阶每次现算：课程增删、改先修、子方向变空均正确且不报错", () => {
  const baseCourses: GuidanceCourse[] = [
    makeCourse("a", "software-databases", "t1", 2, []),
    makeCourse("b", "software-databases", "t1", 2, ["a"]),
    makeCourse("c", "software-databases", "t1", 1, []),
  ];
  const baseTracks: GuidanceTrack[] = [
    { id: "t1", domainId: "software-databases", courseIds: ["a", "b", "c"] },
  ];
  const deps = (courses: GuidanceCourse[], tracks: GuidanceTrack[]) => ({
    courses,
    tracks,
    links: [] as LessonLink[],
    sections: () => [{ id: "chapter-1", title: "一、核心机制" }],
  });

  // 1) a 最后一节推 b；b 第 1 节承接 a
  const aLast = computeReadingGuidance("public-course-a-2", null, deps(baseCourses, baseTracks))!;
  assert.deepEqual(
    aLast.progression.nextCourses.map((x) => x.courseId),
    ["b"],
  );
  assert.equal(aLast.progression.sameTrackAlternatives.length, 0);

  const bFirst = computeReadingGuidance("public-course-b-1", null, deps(baseCourses, baseTracks))!;
  assert.deepEqual(
    bFirst.progression.prerequisites.map((x) => x.courseId),
    ["a"],
  );
  assert.equal(bFirst.progression.nextCourses.length, 0);

  // 2) b 最后一节无后续课，回退到同子方向其他课 c（排除先修祖先 a）
  const bLast = computeReadingGuidance("public-course-b-2", null, deps(baseCourses, baseTracks))!;
  assert.deepEqual(
    bLast.progression.sameTrackAlternatives.map((x) => x.courseId),
    ["c"],
  );

  // 3) 动态加课 d（以 b 为先修）：b 最后一节立刻推 d，不再走同方向回退
  const withD = [...baseCourses, makeCourse("d", "software-databases", "t1", 2, ["b"])];
  const tracksWithD: GuidanceTrack[] = [
    { id: "t1", domainId: "software-databases", courseIds: ["a", "b", "c", "d"] },
  ];
  const bLastAfterAdd = computeReadingGuidance("public-course-b-2", null, deps(withD, tracksWithD))!;
  assert.deepEqual(
    bLastAfterAdd.progression.nextCourses.map((x) => x.courseId),
    ["d"],
  );
  assert.equal(bLastAfterAdd.progression.sameTrackAlternatives.length, 0);

  // 4) 删课（删掉 a 与 c，只剩 b 引用已不存在的先修 a，且子方向变孤立）不崩溃且无空卡
  const onlyB = [makeCourse("b", "software-databases", "t1", 2, ["a"])];
  const soloTrack: GuidanceTrack[] = [
    { id: "t1", domainId: "software-databases", courseIds: ["b"] },
  ];
  const b1 = computeReadingGuidance("public-course-b-1", null, deps(onlyB, soloTrack))!;
  const b2 = computeReadingGuidance("public-course-b-2", null, deps(onlyB, soloTrack))!;
  assert.equal(b1.progression.prerequisites.length, 0);
  assert.equal(b2.progression.nextCourses.length, 0);
  assert.equal(b2.progression.sameTrackAlternatives.length, 0);

  // 5) 单节课既是第 1 节也是最后 1 节：同时具备课首承接与课末进阶
  const singleChain = [
    makeCourse("p", "ai-agents", "t2", 1, []),
    makeCourse("m", "ai-agents", "t2", 1, ["p"]),
    makeCourse("n", "ai-agents", "t2", 1, ["m"]),
  ];
  const t2: GuidanceTrack[] = [{ id: "t2", domainId: "ai-agents", courseIds: ["p", "m", "n"] }];
  const mOnly = computeReadingGuidance("public-course-m-1", null, deps(singleChain, t2))!;
  assert.equal(mOnly.sequence.isFirst, true);
  assert.equal(mOnly.sequence.isLast, true);
  assert.deepEqual(mOnly.progression.prerequisites.map((x) => x.courseId), ["p"]);
  assert.deepEqual(mOnly.progression.nextCourses.map((x) => x.courseId), ["n"]);
});

test("第 3 层硬校验覆盖全部违规情形", () => {
  const courses: LinkCourse[] = [
    makeCourse("c1", "software-databases", "t1", 2, []),
    makeCourse("c2", "software-databases", "t1", 2, ["c1"]),
    makeCourse("c3", "software-databases", "t1", 2, ["c2"]),
    makeCourse("d1", "data-analysis", "t2", 3, []),
    makeCourse("d2", "ai-agents", "t3", 3, []),
    makeCourse("def", "sales", "t4", 1, []),
  ];
  const secMap: Record<string, LinkLessonSection[]> = {
    "public-course-c1-1": [
      { title: "学完能做什么", body: "这一节学完之后可以做基础查询与计数判断。" },
      { title: "一、粒度与空值计数", body: "当左连接引入空行时，COUNT(*) 与 COUNT(col) 的结果不同。" },
      { title: "二、窗口边界", body: "窗口函数不会改变原表行数，常用于分组内排序与同比。" },
    ],
    "public-course-c1-2": [{ title: "一、聚合核验", body: "先声明输出粒度再做汇总，防止一对多扇出放大。" }],
    "public-course-c3-1": [{ title: "一、隔离级别", body: "快照隔离防止不可重复读但仍可能出现写偏斜。" }],
    "public-course-d1-1": [{ title: "一、分母口径陷阱", body: "空值行若计入分母会直接扭曲转化率与留存指标。" }],
    "public-course-d1-2": [{ title: "一、实验样本量", body: "样本量不足会导致功效过低并放大假阴性概率。" }],
    "public-course-d1-3": [{ title: "一、归因与对照", body: "多触点归因与增量实验分别回答分配与因果问题。" }],
    "public-course-d2-1": [{ title: "一、上下文预算", body: "上下文窗口需要按来源分桶并显式声明证据边界。" }],
    "public-course-d2-2": [{ title: "一、工具契约", body: "每个工具调用都需要严格 Schema 校验与幂等键。" }],
    "public-course-d2-3": [{ title: "一、评测回归", body: "黄金集与失败分类让每次提示改动都可以复测对比。" }],
    "public-course-def-1": [{ title: "一、需求访谈", body: "用过去已发生行为替代客户口头意愿判断。" }],
  };
  const allowedDomains = new Set(["software-databases", "data-analysis", "ai-agents"]);
  const ctx = {
    courses,
    sections: (id: string) => secMap[id] ?? null,
    allowedDomains,
    isCurated: (id: string) => id === "public-course-d2-1",
  };

  // 合法链接通过
  const valid: LessonLink = {
    from: "public-course-c1-1",
    fromSection: "一、粒度与空值计数",
    to: "public-course-d1-1",
    toSection: "一、分母口径陷阱",
    kind: "application",
    evidence: {
      from: "当左连接引入空行时，COUNT(*) 与 COUNT(col) 的结果不同。",
      to: "空值行若计入分母会直接扭曲转化率与留存指标。",
    },
  };
  assert.deepEqual(validateLessonLinks([valid], ctx), []);

  // 同课、传递先修链、暂缓域、非知识点小节、错标题、精编终点带小节、坏摘句、正反重复
  const invalidCases: [string, LessonLink[]][] = [
    ["同课", [{ ...valid, to: "public-course-c1-2", toSection: "一、聚合核验", evidence: { from: valid.evidence.from, to: "先声明输出粒度再做汇总，防止一对多扇出放大。" } }]],
    ["传递先修链 c1->c3", [{ ...valid, to: "public-course-c3-1", toSection: "一、隔离级别", evidence: { from: valid.evidence.from, to: "快照隔离防止不可重复读但仍可能出现写偏斜。" } }]],
    ["暂缓域", [{ ...valid, to: "public-course-def-1", toSection: "一、需求访谈", evidence: { from: valid.evidence.from, to: "用过去已发生行为替代客户口头意愿判断。" } }]],
    ["非知识点小节", [{ ...valid, fromSection: "学完能做什么", evidence: { from: "这一节学完之后可以做基础查询与计数判断。", to: valid.evidence.to } }]],
    ["小节标题不一致", [{ ...valid, toSection: "一、不存在的标题" }]],
    ["精编终点带小节", [{ ...valid, to: "public-course-d2-1", toSection: "一、上下文预算", evidence: { from: valid.evidence.from, to: "上下文窗口需要按来源分桶并显式声明证据边界。" } }]],
    ["摘句不在原文", [{ ...valid, evidence: { from: "这句话根本不存在于原文里", to: valid.evidence.to } }]],
    ["正反重复", [valid, { from: valid.to, fromSection: valid.toSection, to: valid.from, toSection: valid.fromSection, kind: "contrast", evidence: { from: valid.evidence.to, to: valid.evidence.from } }]],
  ];
  for (const [label, list] of invalidCases) {
    const errs = validateLessonLinks(list, ctx);
    assert.ok(errs.length > 0, `应拦截：${label}`);
  }

  // 每小节最多 2 条、每节最多 4 条
  const threeSameSection: LessonLink[] = [
    valid,
    { ...valid, to: "public-course-d1-2", toSection: "一、实验样本量", evidence: { from: valid.evidence.from, to: "样本量不足会导致功效过低并放大假阴性概率。" } },
    { ...valid, to: "public-course-d1-3", toSection: "一、归因与对照", evidence: { from: valid.evidence.from, to: "多触点归因与增量实验分别回答分配与因果问题。" } },
  ];
  assert.ok(validateLessonLinks(threeSameSection, ctx).some((e) => e.includes("同一小节最多")));
});

test("第 3 层运行时兜底、两侧显示、学习状态判定与排序、课程页按课去重", () => {
  const courses: GuidanceCourse[] = [
    makeCourse("sql", "software-databases", "t-db", 2, [], ["SQL"]),
    makeCourse("metrics", "data-analysis", "t-da", 2, [], ["指标", "转化率"]),
    makeCourse("agent", "ai-agents", "t-ai", 2, [], ["Agent"]),
    makeCourse("risk", "finance", "t-fin", 2, [], ["风控"]),
  ];
  const tracks: GuidanceTrack[] = [
    { id: "t-db", domainId: "software-databases", courseIds: ["sql"] },
    { id: "t-da", domainId: "data-analysis", courseIds: ["metrics"] },
    { id: "t-ai", domainId: "ai-agents", courseIds: ["agent"] },
    { id: "t-fin", domainId: "finance", courseIds: ["risk"] },
  ];
  const sec = (id: string) => [
    { id: "chapter-1", title: "一、核心概念" },
    { id: "chapter-2", title: "二、边界条件" },
  ];
  const links: LessonLink[] = [
    // application 应双向出现
    {
      from: "public-course-sql-1",
      fromSection: "一、核心概念",
      to: "public-course-metrics-1",
      toSection: "二、边界条件",
      kind: "application",
      evidence: { from: "a".repeat(12), to: "b".repeat(12) },
    },
    // contrast 指向 agent（设为精编课，目标锚点应自动去掉）
    {
      from: "public-course-sql-1",
      fromSection: "一、核心概念",
      to: "public-course-agent-1",
      toSection: "一、核心概念",
      kind: "contrast",
      evidence: { from: "a".repeat(12), to: "b".repeat(12) },
    },
    // 另一节指向 risk
    {
      from: "public-course-sql-1",
      fromSection: "二、边界条件",
      to: "public-course-risk-1",
      toSection: "一、核心概念",
      kind: "application",
      evidence: { from: "a".repeat(12), to: "b".repeat(12) },
    },
    // 失效目标课节：运行时应静默跳过
    {
      from: "public-course-sql-1",
      fromSection: "二、边界条件",
      to: "public-course-deleted-lesson-1",
      kind: "application",
      evidence: { from: "a".repeat(12), to: "b".repeat(12) },
    },
    // 失效目标小节标题：运行时应静默跳过
    {
      from: "public-course-sql-1",
      fromSection: "二、边界条件",
      to: "public-course-metrics-2",
      toSection: "九、已改名不存在的小节",
      kind: "contrast",
      evidence: { from: "a".repeat(12), to: "b".repeat(12) },
    },
  ];

  // 学习状态：metrics-1 已学完，agent-1 学过，risk-1 仅有归档记录（应视作未学）
  const entries = [
    { unitId: "public-course-metrics-1", stage: "outcome" as const, archived: false },
    { unitId: "public-course-agent-1", stage: "practice" as const, archived: false },
    { unitId: "public-course-risk-1", stage: "outcome" as const, archived: true },
  ];
  const statusMap = buildLessonStatusMap(entries);
  assert.equal(statusMap.get("public-course-metrics-1"), "completed");
  assert.equal(statusMap.get("public-course-agent-1"), "in_progress");
  assert.equal(statusMap.get("public-course-risk-1"), undefined);

  const g = computeReadingGuidance(
    "public-course-sql-1",
    { entries, currentGoal: { topic: "指标与转化率", outcome: "做好数据分析" } },
    {
      courses,
      tracks,
      links,
      sections: sec,
      isCurated: (id) => id === "public-course-agent-1",
    },
  )!;

  // 失效的两条都被静默跳过，只剩 3 条有效推荐
  assert.equal(g.bridges.totalCount, 3);
  // 排序：未学(risk-1) → 学过(agent-1) → 已学完(metrics-1)
  assert.deepEqual(
    g.bridges.summary.map((b) => [b.targetLessonId, b.status]),
    [
      ["public-course-risk-1", "unstarted"],
      ["public-course-agent-1", "in_progress"],
      ["public-course-metrics-1", "completed"],
    ],
  );
  // 精编目标 agent-1 不带 #chapter 锚点；非精编 metrics-1 带 #chapter-2
  const toAgent = g.bridges.summary.find((b) => b.targetLessonId === "public-course-agent-1")!;
  const toMetrics = g.bridges.summary.find((b) => b.targetLessonId === "public-course-metrics-1")!;
  assert.equal(toAgent.href, "/learn/topics/public-course-agent-1");
  assert.equal(toMetrics.href, "/learn/topics/public-course-metrics-1#chapter-2");

  // 反向：在 metrics-1 上也能看到指向 sql-1#chapter-1 的推荐，且挂载到 metrics-1 的 chapter-2
  const reverse = computeReadingGuidance(
    "public-course-metrics-1",
    { entries: null },
    { courses, tracks, links, sections: sec },
  )!;
  assert.equal(reverse.bridges.bySection["chapter-2"]?.length, 1);
  assert.equal(
    reverse.bridges.bySection["chapter-2"]![0].href,
    "/learn/topics/public-course-sql-1#chapter-1",
  );
  assert.equal(reverse.bridges.bySection["chapter-2"]![0].status, "unstarted");

  // 课程页按目标课去重：若 metrics 两节都学完，则排序为 未学(risk) → 学过(agent) → 已学完(metrics)
  const after = computeCourseAfterGuidance(
    "sql",
    {
      entries: [
        ...entries,
        { unitId: "public-course-metrics-2", stage: "outcome" as const, archived: false },
      ],
    },
    { courses, tracks, links },
  );
  assert.equal(after.nextCourses.length, 0);
  assert.deepEqual(
    after.relatedCourses.map((c) => [c.courseId, c.status]),
    [
      ["risk", "unstarted"],
      ["agent", "in_progress"],
      ["metrics", "completed"],
    ],
  );
});

test("正式 lesson-links.json 通过全部硬校验（零失效引用与错位标题）", () => {
  const allowedDomains = new Set(
    contentDomains.filter((d) => d.tier !== "deferred").map((d) => d.id),
  );
  const cache = new Map<string, LinkLessonSection[] | null>();
  const sections = (id: string) => {
    if (!cache.has(id)) {
      try {
        const pack = JSON.parse(readFileSync(`content/curriculum/v1/lessons/${id}.json`, "utf8"));
        cache.set(id, lessonSections(pack.snapshot.lesson).chapters);
      } catch {
        cache.set(id, null);
      }
    }
    return cache.get(id)!;
  };
  const errors = validateLessonLinks(lessonLinks, {
    courses: curriculum.courses,
    sections,
    allowedDomains,
    isCurated: (id) => !!getCuratedLessonRewrite(id),
  });
  assert.deepEqual(errors, [], `lesson-links.json 存在校验错误:\n${errors.join("\n")}`);
});

test("跨课旗舰知识点与诊断题引用的全部课节均真实存在（无 404 断链）", () => {
  const builtinSet = new Set<string>(unitIds);
  const broken: string[] = [];
  for (const kp of FLAGSHIP_KNOWLEDGE_POINTS) {
    for (const id of kp.unitIds) {
      if (!builtinSet.has(id) && !lessonLocation(id)) broken.push(`${kp.id}.unitIds: ${id}`);
    }
    for (const b of kp.bridgeLessons) {
      if (!builtinSet.has(b.lessonId) && !lessonLocation(b.lessonId))
        broken.push(`${kp.id}.bridgeLessons: ${b.lessonId}`);
    }
  }
  for (const slice of OUTCOME_SLICES) {
    for (const q of slice.diagnosticProbes) {
      if (!builtinSet.has(q.ifWrongBridgeLessonId) && !lessonLocation(q.ifWrongBridgeLessonId)) {
        broken.push(`${slice.id}.diagnosticProbes(${q.id}): ${q.ifWrongBridgeLessonId}`);
      }
    }
  }
  assert.deepEqual(broken, [], `存在失效课节引用:\n${broken.join("\n")}`);
});
