import test from "node:test";
import assert from "node:assert/strict";
import {
  buildWorldMapData,
  CORE_WORLD_DOMAIN_IDS,
} from "../src/lib/star-map/world-layout";
import { computeWorldExpedition } from "../src/lib/star-map/expedition";
import { resolveSpawnProvince } from "../src/lib/star-map/exploration-store";

test("D88: 11 域群岛布局覆盖全部 117 课 414 节、13 座主塔且零断链/零重叠", () => {
  const world = buildWorldMapData();

  assert.equal(world.provinces.length, 11);
  assert.equal(world.continents.length, 4);
  assert.deepEqual(
    world.provinces.map((p) => p.id).sort(),
    [...CORE_WORLD_DOMAIN_IDS].sort(),
  );
  assert.equal(world.courses.length, 117);
  assert.equal(world.lessons.length, 414);

  const roots = world.courses.filter((c) => c.isRoot);
  assert.equal(roots.length, 13);

  // Every province must have at least 1 Main Tower root
  for (const p of world.provinces) {
    assert.ok(p.rootCourseIds.length >= 1, `${p.id} 必须有至少 1 座主塔`);
  }

  // Zero overlapping courses across the entire 11-province archipelago
  let minPairDist = Infinity;
  for (let i = 0; i < world.courses.length; i++) {
    for (let j = i + 1; j < world.courses.length; j++) {
      const a = world.courses[i]!;
      const b = world.courses[j]!;
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (d < minPairDist) minPairDist = d;
    }
  }
  assert.ok(
    minPairDist >= 0.045,
    `课程山峰最小间距应 >= 0.045，实际为 ${minPairDist.toFixed(4)}`,
  );

  // Separate continents must not forcibly merge unrelated domains (law is sovereign island, finance & software are on distinct continents)
  const provById = new Map(world.provinces.map((p) => [p.id, p]));
  assert.notEqual(
    provById.get("software-databases")!.continentId,
    provById.get("finance")!.continentId,
  );
  assert.notEqual(
    provById.get("software-databases")!.continentId,
    provById.get("quantitative")!.continentId,
  );
  assert.equal(provById.get("law")!.continentId, "governance");
  assert.equal(
    world.continents.find((c) => c.id === "governance")!.isIsland,
    true,
  );

  // All 6 Concept Ley-Lines must have >= 5 valid real courses
  assert.equal(world.veins.length, 6);
  const courseIds = new Set(world.courses.map((c) => c.id));
  for (const v of world.veins) {
    assert.ok(v.courseIds.length >= 5, `地脉 ${v.id} 站点数不足`);
    for (const cid of v.courseIds) {
      assert.ok(courseIds.has(cid), `地脉 ${v.id} 存在失效课程 ${cid}`);
    }
  }

  // Border bridges only connect provinces within the same continent
  for (const br of world.borderBridges) {
    assert.equal(provById.get(br.provinces[0])!.continentId, br.continentId);
    assert.equal(provById.get(br.provinces[1])!.continentId, br.continentId);
    assert.ok(courseIds.has(br.fromCourseId));
    assert.ok(courseIds.has(br.toCourseId));
  }

  // Deferred Tier-3 domains remain cleanly separated
  assert.equal(world.deferredDomains.length, 6);
});

test("D88: 插旗远征寻路生成无环先修主线与跨省共振捷径", () => {
  const world = buildWorldMapData();
  const progress = new Map<string, 0 | 1 | 2>([
    ["sql-foundations", 2],
    ["backend-services", 2],
  ]);

  const plan = computeWorldExpedition(
    world,
    "operational-ontology-and-graphrag",
    progress,
  );
  assert.ok(plan);
  assert.equal(plan.targetCourseId, "operational-ontology-and-graphrag");
  assert.equal(
    plan.orderedCourseIds[plan.orderedCourseIds.length - 1],
    "operational-ontology-and-graphrag",
  );
  assert.ok(plan.orderedCourseIds.includes("knowledge-modeling"));
  assert.ok(
    plan.orderedCourseIds.indexOf("knowledge-modeling") <
      plan.orderedCourseIds.indexOf("operational-ontology-and-graphrag"),
  );
  assert.equal(plan.nextStepCourseId, "knowledge-modeling");
  // Learned software courses should surface real cross-province shortcuts into Ontology expedition!
  assert.ok(plan.shortcuts.length >= 1, "应发现来自已学软件领地的跨省共振捷径");
  assert.ok(
    plan.shortcuts.every((s) => progress.has(s.fromCourseId)),
    "跨省捷径起点应来自已学领地",
  );
});

test("D88: 新用户出生点不硬编码默认软件域，仅遵循已选出生点或已有学习记录", () => {
  assert.equal(
    resolveSpawnProvince({ persistedSpawnDomainId: null, learnedDomainIds: [] }),
    null,
  );
  assert.equal(
    resolveSpawnProvince({
      persistedSpawnDomainId: "finance",
      learnedDomainIds: [],
    }),
    "finance",
  );
  assert.equal(
    resolveSpawnProvince({
      persistedSpawnDomainId: null,
      learnedDomainIds: ["ai-agents", "software-databases"],
    }),
    "ai-agents",
  );
});
