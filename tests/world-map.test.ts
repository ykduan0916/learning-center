import test from "node:test";
import assert from "node:assert/strict";
import {
  buildWorldMapData,
  CORE_WORLD_DOMAIN_IDS,
} from "../src/lib/star-map/world-layout";
import { computeWorldExpedition } from "../src/lib/star-map/expedition";
import { resolveSpawnProvince } from "../src/lib/star-map/exploration-store";
import { resolveSolarState } from "../src/lib/star-map/solar-clock";
import {
  buildAiIslandData,
  buildDomainIslandData,
  listIslandDomains,
} from "../src/lib/star-map/living-island-data";
import { FluidIslandSim } from "../src/components/star-map/living-island/fluid-sim";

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

test("D89: 本机时钟昼夜解析覆盖晨曦/白昼/暮色/星夜四阶段与手动覆盖", () => {
  const dawn = resolveSolarState(new Date(2026, 5, 1, 6, 30, 0), "auto");
  assert.equal(dawn.phase, "dawn");
  assert.equal(dawn.phaseLabel, "晨曦");
  assert.equal(dawn.clockText, "06:30");
  assert.ok(dawn.warmTwilight > 0.8);
  assert.ok(dawn.nightFactor > 0.2 && dawn.nightFactor < 0.8);

  const day = resolveSolarState(new Date(2026, 5, 1, 13, 15, 0), "auto");
  assert.equal(day.phase, "day");
  assert.equal(day.effectiveTheme, "day");
  assert.equal(day.nightFactor, 0);
  assert.equal(day.warmTwilight, 0);

  const dusk = resolveSolarState(new Date(2026, 5, 1, 18, 15, 0), "auto");
  assert.equal(dusk.phase, "dusk");
  assert.equal(dusk.phaseLabel, "暮色");
  assert.ok(dusk.warmTwilight > 0.8);

  const night = resolveSolarState(new Date(2026, 5, 1, 1, 26, 0), "auto");
  assert.equal(night.phase, "night");
  assert.equal(night.effectiveTheme, "night");
  assert.equal(night.nightFactor, 1);
  assert.equal(night.clockText, "01:26");

  // Manual overrides ignore clock phase while keeping clockText visible
  const forcedDay = resolveSolarState(new Date(2026, 5, 1, 2, 0, 0), "day");
  assert.equal(forcedDay.effectiveTheme, "day");
  assert.equal(forcedDay.nightFactor, 0);
  const forcedNight = resolveSolarState(new Date(2026, 5, 1, 12, 0, 0), "night");
  assert.equal(forcedNight.effectiveTheme, "night");
  assert.equal(forcedNight.nightFactor, 1);
});

test("D89: AI 活体岛真实数据加载覆盖 11 课 35 节、教材小节、原文双侧证据桥与 4 方港湾", async () => {
  const island = await buildAiIslandData();
  assert.equal(island.domainId, "ai-agents");
  assert.equal(island.courses.length, 11);

  const lessons = island.courses.flatMap((c) => c.lessons);
  assert.equal(lessons.length, 35);

  for (const c of island.courses) {
    assert.ok(c.u > 0.05 && c.u < 0.95, `${c.id} u 坐标越界`);
    assert.ok(c.v > 0.05 && c.v < 0.95, `${c.id} v 坐标越界`);
    assert.ok(c.lessons.length >= 2, `${c.id} 应包含真实课节`);
  }

  for (const l of lessons) {
    assert.ok(l.sections.length >= 2, `${l.id} 应解析出真实教材 ## 小节`);
    assert.ok(l.sections.every((s) => s.title.length > 0 && s.snippet.length > 0));
    assert.ok(l.conceptNodes.length >= 2, `${l.id} 应包含真实核心知识概念节点`);
    assert.ok(
      l.conceptNodes.every((cn) => cn.title.length > 0 && cn.snippet.length > 0),
    );
  }

  assert.ok(
    island.courseRelations.some((r) => r.kind === "prerequisite"),
    "应包含真实课程先修关系",
  );
  assert.ok(
    island.courseRelations.some((r) => r.kind === "application"),
    "应包含真实跨课应用关系",
  );
  assert.ok(
    island.courseRelations.some((r) => r.kind === "contrast"),
    "应包含真实跨课对照关系",
  );

  assert.ok(island.links.length >= 100, `AI 原文证据桥数量不足: ${island.links.length}`);
  assert.ok(
    island.links.every((k) => k.evidence.from.length > 0 && k.evidence.to.length > 0),
  );
  assert.equal(island.ports.length, 4);
  assert.ok(island.ports.every((p) => p.totalCount > 0 && p.samples.length > 0));

  const domains = listIslandDomains();
  assert.equal(domains.length, 17);
  const swIsland = await buildDomainIslandData("software-databases");
  assert.equal(swIsland.domainId, "software-databases");
  assert.equal(swIsland.courses.length, 15);
  assert.ok(swIsland.courseRelations.some((r) => r.kind === "prerequisite"));
  assert.ok(
    swIsland.courses.every((c) =>
      c.lessons.every((l) => l.conceptNodes.every((cn) => Boolean(cn.iconKind))),
    ),
  );
});

test("D89: Curl-Noise 引导之风与曲线河流流体模拟器数值稳定无 NaN", async () => {
  const island = await buildAiIslandData();
  const sim = new FluidIslandSim(2026);
  const chain = sim.setRoute(
    island.courses,
    "multi-agent-orchestration-safety",
    {},
  );
  assert.ok(chain.length >= 3);
  assert.equal(
    chain[chain.length - 1]!.id,
    "multi-agent-orchestration-safety",
  );
  assert.equal(sim.windWisps.length, 36);
  assert.equal(sim.windLeaves.length, 160);
  assert.equal(sim.riverStreamlines.length, 16);

  for (let i = 0; i < 30; i++) {
    sim.step(0.016, i * 0.016);
  }
  let activeRibbonCount = 0;
  for (const w of sim.windWisps) {
    assert.ok(Number.isFinite(w.u) && Number.isFinite(w.v));
    assert.ok(w.trail.length >= 1);
    if (w.trail.length >= 8) activeRibbonCount++;
    for (const [tu, tv] of w.trail) {
      assert.ok(Number.isFinite(tu) && Number.isFinite(tv));
    }
  }
  assert.ok(activeRibbonCount >= 24, `活跃风带数量偏少: ${activeRibbonCount}`);
  for (const s of sim.riverStreamlines) {
    assert.ok(Number.isFinite(s.s) && s.trail.length >= 1);
  }
});
