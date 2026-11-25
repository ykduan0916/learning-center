import {
  KNOWLEDGE_POINTS,
  findKnowledgePointByIdOrAlias,
  findKnowledgePointsForUnit,
} from "../learning-layer/knowledge-points";
import type {
  MasteryProjection,
  MemoryFactInput,
  NoteFactInput,
  SessionFactInput,
} from "../learning-layer/mastery";
import {
  buildWorkingFactChain,
  compileMultiModalCognitiveDiffChain,
  compileSessionSymbolicCanvas,
  type MultiModalCognitiveDiffChain,
  type SessionSymbolicCanvas,
  type WorkingFactNode,
} from "./cognitive-diff-canvas";
import {
  reconcileSystem1MemoryTrack,
  type FactEvolutionChain,
  type ReusableExperienceCard,
  type VersionedLearningFact,
} from "./hy-system1-reconciler";
import {
  runSystem2CognitiveEvolution,
  type System2EvolutionReport,
} from "./hy-system2-evolver";
import {
  computeTieredRetrievalStrength,
  propagateGraphCausalSupport,
  retrieveActivatedL6SchemasBidirectional,
  type ActivatedL6SchemaHit,
  type GraphCausalPath,
  type MemoryDynamicsScore,
} from "./hy-retrieval-engine";

export * from "./cognitive-diff-canvas";
export * from "./hy-system1-reconciler";
export * from "./hy-system2-evolver";
export * from "./hy-retrieval-engine";

export type HyCognitiveMemorySystemView = {
  unitId: string;
  multiModalDiffChain: MultiModalCognitiveDiffChain;
  sessionSymbolicCanvas: SessionSymbolicCanvas;
  workingFacts: WorkingFactNode[];
  versionedFacts: VersionedLearningFact[];
  evolutionChains: FactEvolutionChain[];
  experiences: ReusableExperienceCard[];
  dynamicsScores: MemoryDynamicsScore[];
  system2Evolution: System2EvolutionReport;
  activatedL6ForCurrentUnit: ActivatedL6SchemaHit[];
  graphCausalPaths: GraphCausalPath[];
  matchedCrossCourseExperiences: ReusableExperienceCard[];
};

export function buildHyCognitiveMemorySystemView(params: {
  unitId?: string | null;
  sessions: readonly SessionFactInput[];
  memories: readonly (MemoryFactInput & {
    confirmation?: string;
    lifecycle?: string;
    nature?: string;
  })[];
  notes: readonly NoteFactInput[];
  masteryList: readonly MasteryProjection[];
  profileGoalTopic?: string;
  profileWeeklyMinutes?: number | null;
  selfFamiliarityLabel?: string;
  now?: Date;
}): HyCognitiveMemorySystemView {
  const unitId = params.unitId?.trim() || "agent-boundary";
  const unitKps = findKnowledgePointsForUnit(unitId);
  const primaryKp =
    unitKps[0] ??
    findKnowledgePointByIdOrAlias("kp:agent-task-boundary") ??
    KNOWLEDGE_POINTS[0]!;

  // 1. 实战解题轨（WorkingFact + 多模态 Cognitive Diff-Chain + 短期 Mermaid 符号画布）
  const multiModalDiffChain = compileMultiModalCognitiveDiffChain({
    unitId,
    kp: primaryKp,
    sessions: params.sessions,
  });

  const sessionSymbolicCanvas = compileSessionSymbolicCanvas({
    unitId,
    kp: primaryKp,
    diffChain: multiModalDiffChain,
    sessions: params.sessions,
  });

  const workingFacts = buildWorkingFactChain({
    sessions: params.sessions,
  });

  // 2. System 1 教学脚手架感知的五态消解与 Experience 提炼
  const s1 = reconcileSystem1MemoryTrack({
    memories: params.memories,
    sessions: params.sessions,
    notes: params.notes,
    masteryList: params.masteryList,
    workingFacts,
  });

  // 3. System 2 认知不变量投影 + Union-Find 跨领域碰撞 + 8维平衡画像目录
  const system2Evolution = runSystem2CognitiveEvolution({
    versionedFacts: s1.versionedFacts,
    evolutionChains: s1.evolutionChains,
    experiences: s1.experiences,
    masteryList: params.masteryList,
    profileGoalTopic: params.profileGoalTopic,
    profileWeeklyMinutes: params.profileWeeklyMinutes,
    selfFamiliarityLabel: params.selfFamiliarityLabel,
    rawMemories: params.memories,
    now: params.now,
  });

  // 4. 读侧四公式：Tiered-HLR × 提取强化强度、L6 正反双向证据反查 RRF、图谱因果先验支撑传播
  const masteryByKp = new Map(params.masteryList.map((m) => [m.kpId, m]));
  const dynamicsScores: MemoryDynamicsScore[] = s1.versionedFacts
    .filter((f) => f.isLatest && f.status !== "negated")
    .map((f) => {
      const m = masteryByKp.get(f.kpId);
      return computeTieredRetrievalStrength({
        targetId: f.nodeId,
        title: f.kpTitle,
        domainLabel: f.domain,
        layer: f.layer,
        baseHalfLifeDays: m?.halfLifeDays ?? 14,
        accessCount: f.accessCount,
        lastAccessedAt: f.lastAccessedAt,
        now: params.now,
      });
    });

  // 将 L6 Schema 也加入动力学对照列表（展示长期规律不随时间遗忘）
  for (const l6 of system2Evolution.l6CoreSchemas.slice(0, 2)) {
    dynamicsScores.unshift(
      computeTieredRetrievalStrength({
        targetId: l6.nodeId,
        title: `跨领域规律：${l6.invariantTitle}`,
        domainLabel: l6.domains.join(" · "),
        layer: "l6_schema",
        baseHalfLifeDays: 60,
        accessCount: l6.supportingEvidence.reduce(
          (sum, e) => sum + e.accessCount,
          0,
        ),
        lastAccessedAt: system2Evolution.evolvedAt,
        now: params.now,
      }),
    );
  }

  const unitL2Facts = s1.versionedFacts.filter(
    (f) => f.kpId === primaryKp.id || unitKps.some((k) => k.id === f.kpId),
  );
  const activatedL6ForCurrentUnit = retrieveActivatedL6SchemasBidirectional({
    unitId,
    hitL2Facts: unitL2Facts.length > 0 ? unitL2Facts : s1.versionedFacts,
    allL6Schemas: system2Evolution.allL6Schemas,
  });

  const graphSupport = propagateGraphCausalSupport({
    targetUnitId: unitId,
    masteryList: params.masteryList,
    experiences: s1.experiences,
  });

  return {
    unitId,
    multiModalDiffChain,
    sessionSymbolicCanvas,
    workingFacts,
    versionedFacts: s1.versionedFacts,
    evolutionChains: s1.evolutionChains,
    experiences: s1.experiences,
    dynamicsScores,
    system2Evolution,
    activatedL6ForCurrentUnit,
    graphCausalPaths: graphSupport.relatedPaths,
    matchedCrossCourseExperiences: graphSupport.matchedCrossCourseExperiences,
  };
}
