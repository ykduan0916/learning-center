import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { snapshotSchema } from "../src/lib/learning/schema";
import { publicUnitIds } from "../src/lib/learning/units";
import {
  builtinGraphDomains,
  publicKnowledgeGraph,
  publicNodeId,
} from "../src/lib/star-map/public-graph";
import {
  graphLayer,
  graphNodeHref,
  visibleKnowledge,
} from "../src/lib/star-map/model";
import {
  initialGraphView,
  restoreGraphView,
} from "../src/lib/star-map/view-state";
const lessons = await Promise.all(
  publicUnitIds.map(async (id) => ({
    content: snapshotSchema.parse(
      JSON.parse(await readFile(`content/library/v1/${id}.json`, "utf8")),
    ),
    domainIds: builtinGraphDomains[id],
  })),
);

test("公共图投影已登记教材与七条有依据关系，不复制答案或虚构掌握", () => {
  const graph = publicKnowledgeGraph(lessons);
  assert.equal(graph.nodes.length, 10);
  assert.equal(graph.relations.length, 7);
  assert.equal(
    graph.nodes.find((n) => n.id === publicNodeId("entity-identity"))!.domainId,
    "domain:ontology",
  );
  assert.equal(
    graph.nodes.find((n) => n.id === publicNodeId("agent-boundary"))!.domainId,
    "domain:ai-agents",
  );
  assert.ok(
    graph.relations.every(
      (r) =>
        r.basis &&
        r.teachingSuggestion &&
        graph.nodes.some((n) => n.id === r.fromId) &&
        graph.nodes.some((n) => n.id === r.toId),
    ),
  );
  assert.ok(graph.nodes.every((n) => !n.noteLength && n.publicLesson?.version));
  assert.equal(JSON.stringify(graph).includes('"assessment"'), false);
  assert.equal(JSON.stringify(graph).includes('"lesson"'), false);
  assert.equal(
    publicKnowledgeGraph(lessons.slice(1)).relations.some(
      (r) => r.fromId === publicNodeId(lessons[0].content.unit.id),
    ),
    false,
  );
});
test("跨领域同一教材只生成一个身份，分类和搜索均可找回", () => {
  const graph = publicKnowledgeGraph([
    { ...lessons[0], domainIds: ["ontology", "data-analysis"] },
  ]);
  assert.equal(graph.nodes.length, 1);
  for (const domain of graph.domains)
    assert.equal(visibleKnowledge(graph, domain.id, "", false).length, 1);
  assert.equal(visibleKnowledge(graph, "", "数据分析", false).length, 1);
  assert.deepEqual(
    publicKnowledgeGraph([...lessons].reverse()),
    publicKnowledgeGraph(lessons),
  );
  assert.throws(() => publicKnowledgeGraph([...lessons, lessons[0]]));
  assert.throws(() =>
    publicKnowledgeGraph([{ ...lessons[0], domainIds: ["unknown"] }]),
  );
});
test("公共阅读链接留在本站，缺省公共与旧私人定位兼容", () => {
  const node = publicKnowledgeGraph(lessons).nodes[0];
  assert.equal(graphLayer(), "public");
  assert.equal(graphLayer("personal"), "personal");
  assert.equal(
    graphLayer(undefined, "00112233-4455-4677-8899-aabbccddeeff"),
    "personal",
  );
  assert.equal(graphLayer(undefined, node.id), "public");
  assert.match(
    graphNodeHref(node),
    /^\/learn\/topics\/[a-z-]+\?from=star-map$/,
  );
  assert.ok(
    graphNodeHref({
      ...node,
      publicLesson: { id: "https://evil.test", version: "1" },
    }).startsWith("/learn/topics/https%3A%2F%2F"),
  );
});
test("公共镜头缓存仅恢复仍存在的教材与领域，版本更新身份不变", () => {
  const graph = publicKnowledgeGraph(lessons),
    node = graph.nodes[0];
  const view = {
    ...initialGraphView,
    domain: node.domainId,
    focus: node.id,
    pose: { direction: [0, 0, 1], target: [0, 0, 0], zoom: 1.8 },
  };
  assert.deepEqual(
    restoreGraphView(
      JSON.stringify(view),
      new Set(graph.domains.map((d) => d.id)),
      new Set(graph.nodes.map((n) => n.id)),
    ),
    view,
  );
  const removed = restoreGraphView(JSON.stringify(view), new Set(), new Set());
  assert.equal(removed.focus, null);
  assert.equal(removed.pose, null);
  const updated = structuredClone(lessons);
  updated[0].content.unit.version = "1.2.0";
  assert.equal(
    publicKnowledgeGraph(updated).nodes.find(
      (n) => n.publicLesson?.id === updated[0].content.unit.id,
    )?.id,
    publicNodeId(updated[0].content.unit.id),
  );
});
