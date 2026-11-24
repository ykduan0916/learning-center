import test from "node:test";
import assert from "node:assert/strict";
import {
  knowledgeGraph,
  knowledgeHref,
  visibleKnowledge,
  domainColor,
  computeGraphCloud,
  activeNodeTier,
  activeNodeScore,
  type GraphNode,
  type KnowledgeGraph,
} from "../src/lib/star-map/model";
import {
  initialGraphView,
  restoreGraphView,
  restoreCloudLens,
} from "../src/lib/star-map/view-state";
import { attachMemorySignals } from "../src/lib/star-map/store";
import { layoutGraph } from "../src/components/star-map/layout";
import { fixtureCatalog, fixtureId, starFixture } from "./fixtures/star-map";
import { packageSchema } from "../src/lib/knowledge/schema";

test("星图只投影已有知识身份、关系与笔记事实，不携带正文或推断掌握", () => {
  const catalog = fixtureCatalog();
  assert.ok(packageSchema.safeParse(starFixture()).success);
  const graph = knowledgeGraph(catalog);
  assert.deepEqual(
    graph.nodes.map((n) => n.id),
    catalog.nodes.map((n) => n.id),
  );
  assert.deepEqual(graph.relations, catalog.relations);
  assert.deepEqual(
    Object.keys(graph.nodes[0]).sort(),
    [
      "id",
      "domainId",
      "title",
      "summary",
      "noteLength",
      "sourceCount",
      "revision",
    ].sort(),
  );
  assert.equal(graph.nodes.filter((n) => n.noteLength > 0).length, 16);
  assert.equal(JSON.stringify(graph).includes("独立合成笔记"), false);
  assert.equal(
    domainColor(catalog.domains[0].id),
    knowledgeGraph({
      ...catalog,
      domains: [...catalog.domains].reverse(),
    }).domains.at(-1)!.color,
  );
});
test("星图拒绝悬空关系、缺失领域与重复身份", () => {
  const catalog = fixtureCatalog();
  assert.throws(() =>
    knowledgeGraph({ ...catalog, nodes: catalog.nodes.slice(1) }),
  );
  assert.throws(() =>
    knowledgeGraph({ ...catalog, domains: catalog.domains.slice(1) }),
  );
  assert.throws(() =>
    knowledgeGraph({ ...catalog, nodes: [...catalog.nodes, catalog.nodes[0]] }),
  );
});
test("筛选保留原知识ID，并区分有笔记与学会", () => {
  const graph = knowledgeGraph(fixtureCatalog());
  assert.equal(
    visibleKnowledge(graph, graph.domains[0].id, "", false).length,
    6,
  );
  assert.equal(
    visibleKnowledge(graph, "", "sql", false)[0].title,
    "SQL 的分析粒度",
  );
  assert.equal(visibleKnowledge(graph, "", "  数据分析  ", false).length, 6);
  assert.equal(visibleKnowledge(graph, "", "", true).length, 16);
  assert.equal(visibleKnowledge(graph, "", "不存在的内容", false).length, 0);
});
test("节点链接定位真实阅读与来源页，不接受任意跳转协议", () => {
  assert.equal(
    knowledgeHref(fixtureId(101)),
    `/knowledge/${fixtureId(101)}?view=read&from=star-map`,
  );
  assert.equal(
    knowledgeHref(fixtureId(101), "connections"),
    `/knowledge/${fixtureId(101)}?view=connections&from=star-map`,
  );
  assert.ok(
    knowledgeHref("https://evil.test/a").startsWith(
      "/knowledge/https%3A%2F%2F",
    ),
  );
});
test("图谱缓存只接受当前账号目录仍存在的界面状态", () => {
  const saved = {
    ...initialGraphView,
    domain: fixtureId(1),
    focus: fixtureId(101),
    query: "实体",
    pose: { direction: [0, 0, 1], target: [2, 3, 4], zoom: 1.5 },
  };
  const raw = JSON.stringify(saved),
    domains = new Set([fixtureId(1)]),
    nodes = new Set([fixtureId(101)]);
  assert.deepEqual(restoreGraphView(raw, domains, nodes), saved);
  const missing = restoreGraphView(raw, new Set(), new Set());
  assert.equal(missing.focus, null);
  assert.equal(missing.domain, "");
  assert.equal(missing.pose, null);
  for (const broken of [
    "bad json",
    JSON.stringify({ ...saved, body: "不应进入缓存的正文" }),
    JSON.stringify({ ...saved, pose: { ...saved.pose, zoom: 0 } }),
    JSON.stringify({ ...saved, pose: { ...saved.pose, direction: [0, 0, 0] } }),
    JSON.stringify({ ...saved, version: 99 }),
  ])
    assert.deepEqual(
      restoreGraphView(broken, domains, nodes),
      initialGraphView,
    );
});
test("三维布局保留输入，不把节点排成链，能取消未完成布局", async () => {
  const graph = knowledgeGraph(fixtureCatalog()),
    before = JSON.stringify(graph);
  const result = await layoutGraph(graph, new AbortController().signal);
  assert.equal(JSON.stringify(graph), before);
  assert.equal(result.nodes.length, 48);
  assert.equal(result.centers.size, 8);
  assert.ok(result.nodes.every((n) => [n.x, n.y, n.z].every(Number.isFinite)));
  for (const axis of ["x", "y", "z"] as const)
    assert.ok(
      Math.max(...result.nodes.map((n) => n[axis])) -
        Math.min(...result.nodes.map((n) => n[axis])) >
        40,
    );
  // 同一张图再次打开时复用布局：坐标一致，且返回的是副本，修改不会污染缓存。
  const again = await layoutGraph(graph, new AbortController().signal);
  assert.deepEqual(again.nodes, result.nodes);
  again.nodes[0]!.x += 999;
  const third = await layoutGraph(graph, new AbortController().signal);
  assert.deepEqual(third.nodes, result.nodes);
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(layoutGraph(graph, controller.signal), {
    name: "AbortError",
  });
});

test("M4-03 词云双模式权重：跨课同名概念归并、卡点记忆驱动认知档位、失效记忆不残留", () => {
  const base = knowledgeGraph(fixtureCatalog());
  // Add synthetic cross-course concept duplicates and prerequisite links
  const c1: GraphNode = {
    id: "concept:lesson-a:sqlgrain",
    domainId: base.domains[0]!.id,
    title: "分析粒度与主键",
    summary: "课程 A · 第一节",
    noteLength: 0,
    sourceCount: 2,
    revision: 1,
    kind: "concept",
    courseId: "course-a",
    publicLesson: { id: "lesson-a", version: "1.0.0" },
  };
  const c2: GraphNode = {
    id: "concept:lesson-b:sqlgrain",
    domainId: base.domains[0]!.id,
    title: "分析粒度与主键",
    summary: "课程 B · 第二节",
    noteLength: 0,
    sourceCount: 2,
    revision: 1,
    kind: "concept",
    courseId: "course-b",
    publicLesson: { id: "lesson-b", version: "1.0.0" },
  };
  const c3: GraphNode = {
    id: "concept:lesson-c:sqlgrain",
    domainId: base.domains[0]!.id,
    title: "分析粒度与主键",
    summary: "课程 C · 第三节",
    noteLength: 0,
    sourceCount: 2,
    revision: 1,
    kind: "concept",
    courseId: "course-c",
    publicLesson: { id: "lesson-c", version: "1.0.0" },
  };
  const graph: KnowledgeGraph = {
    ...base,
    nodes: [...base.nodes, c1, c2, c3],
  };

  const cloudBefore = computeGraphCloud(graph);
  const sig1 = cloudBefore.get(c1.id)!;
  const sig2 = cloudBefore.get(c2.id)!;
  assert.equal(sig1.crossCourseCount, 3);
  assert.equal(sig1.canonicalId, c1.id);
  assert.equal(sig1.isCanonicalPrimary, true);
  assert.equal(sig2.canonicalId, c1.id);
  assert.equal(sig2.isCanonicalPrimary, false);
  assert.equal(sig1.structureTier, 1);
  assert.match(sig1.structureReason, /跨 3 门课程复用的公共概念/);
  assert.equal(sig1.status, "idle");

  // Attach effective blocker memory and verify cognitive tier upgrades to T1
  const targetNode = graph.nodes[0]!;
  attachMemorySignals(graph, [
    {
      id: fixtureId(901),
      category: "blocker",
      body: "不应进入星图对象的私密卡点正文",
      topic: targetNode.title,
      goalBinding: null,
      source: {
        id: fixtureId(902),
        recordedAt: "2026-11-16T00:00:00.000Z",
        type: "note_reference",
        nodeId: targetNode.id,
        noteId: fixtureId(903),
        revision: 1,
        locator: "p1",
      },
      nature: "self_report",
      confirmation: "confirmed",
      lifecycle: "active",
      revision: 1,
      createdAt: "2026-11-16T00:00:00.000Z",
      updatedAt: "2026-11-16T00:00:00.000Z",
      confirmedAt: "2026-11-16T00:00:00.000Z",
      reviewReasons: [],
      currentGoal: null,
      currentSource: null,
      effective: true,
    },
    {
      id: fixtureId(904),
      category: "blocker",
      body: "已停用或失效的记忆不应计入词云",
      topic: graph.nodes[1]!.title,
      goalBinding: null,
      source: {
        id: fixtureId(905),
        recordedAt: "2026-11-16T00:00:00.000Z",
        type: "user_statement",
      },
      nature: "self_report",
      confirmation: "confirmed",
      lifecycle: "inactive",
      revision: 1,
      createdAt: "2026-11-16T00:00:00.000Z",
      updatedAt: "2026-11-16T00:00:00.000Z",
      confirmedAt: null,
      reviewReasons: [],
      currentGoal: null,
      currentSource: null,
      effective: false,
    },
  ]);

  assert.equal(JSON.stringify(graph).includes("不应进入星图对象的私密卡点正文"), false);
  assert.equal(targetNode.memory?.blockerCount, 1);
  assert.equal(graph.nodes[1]!.memory, undefined);

  const cloudAfter = computeGraphCloud(graph);
  const targetSig = cloudAfter.get(targetNode.id)!;
  assert.equal(targetSig.status, "blocker");
  assert.equal(activeNodeTier(targetSig, "cognitive"), 1);
  assert.ok(activeNodeScore(targetSig, "cognitive") >= 5);
  assert.match(targetSig.cognitiveReason, /存在 1 条未解决卡点\/问题记忆/);

  assert.equal(restoreCloudLens("cognitive"), "cognitive");
  assert.equal(restoreCloudLens("structure"), "structure");
  assert.equal(restoreCloudLens("invalid"), "structure");
  assert.equal(restoreCloudLens(null), "structure");

  // 验证按 unitId 精确归属跨课知识点（防止 2 字短词跨领域误匹配）及学习阶段中文映射
  const pitNode: GraphNode = {
    id: "lesson:point-in-time",
    domainId: base.domains[0]!.id,
    title: "按当时可得信息验证预测",
    summary: "回测命中率很漂亮，模型是不是偷看了未来？",
    noteLength: 0,
    sourceCount: 1,
    revision: 1,
    kind: "lesson",
    publicLesson: { id: "point-in-time", version: "1.1.0" },
    learning: { recordId: "rec-pit-1", stage: "outcome" },
  };
  const pitGraph: KnowledgeGraph = {
    ...base,
    nodes: [...base.nodes, pitNode],
  };
  const pitSig = computeGraphCloud(pitGraph).get(pitNode.id)!;
  assert.equal(pitSig.reusableKpId, "kp:point-in-time-validity");
  assert.equal(pitSig.reusableKpTitle, "信息时点有效性（Point-in-Time）与前视偏差");
  assert.match(pitSig.cognitiveReason, /当前正在学习（成果总结）/);
  assert.equal(pitSig.masteryBand, "independent");
});
