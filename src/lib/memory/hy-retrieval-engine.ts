import {
  KNOWLEDGE_POINTS,
  findKnowledgePointByIdOrAlias,
  findKnowledgePointsForUnit,
  type KnowledgePoint,
} from "../learning-layer/knowledge-points";
import {
  TIERED_HALF_LIFE_DAYS,
  type MasteryProjection,
} from "../learning-layer/mastery";
import {
  type HyMemoryLayer,
  type ReusableExperienceCard,
  type VersionedLearningFact,
} from "./hy-system1-reconciler";
import {
  cosineSimilarity8D,
  projectToCognitiveInvariantSpace,
  type L6SchemaNode,
} from "./hy-system2-evolver";

/**
 * 创新点 3：巩固深度阶梯半衰期 × 主动提取强化的联合记忆动力学模型
 * （Tiered-HLR × Retrieval-Reinforced Strength Dynamics, 融合 Duolingo HLR 与 Hy-Memory `strength.py`）
 *
 * 公式：
 *   idle_days = max(0, (t_now - t_last_accessed) / 86400)
 *   tau_eff   = tau_base * (1 + 0.25 * ln(max(1, access_count)))
 *   strength  = (1 + ln(max(1, access_count))) * exp(-idle_days / tau_eff)
 *
 * 分层豁免原则：
 *   L0 (基础画像/平衡目录)、L6 (心智模型 Schema)、L7 (未过期前瞻意图) 恒有 strength = 1.0，不随时间衰减！
 */
export type MemoryDynamicsScore = {
  targetId: string;
  title?: string;
  domainLabel?: string;
  layer: HyMemoryLayer;
  baseHalfLifeDays: number;
  effectiveHalfLifeDays: number;
  accessCount: number;
  idleDays: number;
  retrievalBoostFactor: number;
  decayFactor: number;
  strength: number;
  retentionPercent: number;
  exemptFromDecay: boolean;
};

export function computeTieredRetrievalStrength(params: {
  targetId: string;
  title?: string;
  domainLabel?: string;
  layer: HyMemoryLayer;
  baseHalfLifeDays?: number;
  accessCount: number;
  lastAccessedAt: string | Date | null | undefined;
  now?: Date;
}): MemoryDynamicsScore {
  const now = params.now ?? new Date();
  const cAccess = Math.max(1, Math.floor(params.accessCount || 1));
  const baseTau =
    params.baseHalfLifeDays ?? TIERED_HALF_LIFE_DAYS.initial;

  const exemptFromDecay =
    params.layer === "l0_basic_info" ||
    params.layer === "l6_schema" ||
    params.layer === "l7_intention" ||
    params.layer === "l4_identity";

  if (exemptFromDecay) {
    return {
      targetId: params.targetId,
      title: params.title,
      domainLabel: params.domainLabel,
      layer: params.layer,
      baseHalfLifeDays: baseTau,
      effectiveHalfLifeDays: baseTau,
      accessCount: cAccess,
      idleDays: 0,
      retrievalBoostFactor: 1 + Math.log(cAccess),
      decayFactor: 1.0,
      strength: 1.0,
      retentionPercent: 100,
      exemptFromDecay: true,
    };
  }

  let idleDays = 0;
  if (params.lastAccessedAt) {
    const lastMs =
      params.lastAccessedAt instanceof Date
        ? params.lastAccessedAt.getTime()
        : new Date(params.lastAccessedAt).getTime();
    if (!Number.isNaN(lastMs)) {
      idleDays = Math.max(0, (now.getTime() - lastMs) / (1000 * 60 * 60 * 24));
    }
  }

  // 提取强化拉伸有效半衰期 tau_eff
  const effectiveHalfLifeDays = Number(
    (baseTau * (1 + 0.25 * Math.log(cAccess))).toFixed(1),
  );
  const retrievalBoostFactor = Number((1 + Math.log(cAccess)).toFixed(4));
  const decayFactor = Number(
    Math.exp(-idleDays / Math.max(1, effectiveHalfLifeDays)).toFixed(4),
  );
  const rawStrength = retrievalBoostFactor * decayFactor;
  const retentionPercent = Math.max(
    5,
    Math.min(100, Math.round(decayFactor * 100)),
  );

  return {
    targetId: params.targetId,
    title: params.title,
    domainLabel: params.domainLabel,
    layer: params.layer,
    baseHalfLifeDays: baseTau,
    effectiveHalfLifeDays,
    accessCount: cAccess,
    idleDays: Number(idleDays.toFixed(1)),
    retrievalBoostFactor,
    decayFactor,
    strength: Number(rawStrength.toFixed(4)),
    retentionPercent,
    exemptFromDecay: false,
  };
}

/**
 * 公式 2：Hy-Memory `scoring.py` 非惩罚性加性混合打分（Additive Hybrid Scoring）
 *   sigma(bm25) = 1 / (1 + exp(-0.5 * (bm25 - 8.0)))
 *   final = sem + I[bm25 > 0] * w_bm25 * sigma(bm25) + I[tag_cos > 0] * w_tag * tag_cos
 */
export function sigmoidNormalizeBm25(
  rawBm25: number,
  midpoint = 8.0,
  steepness = 0.5,
): number {
  if (rawBm25 <= 0) return 0;
  return 1.0 / (1.0 + Math.exp(-steepness * (rawBm25 - midpoint)));
}

export function computeAdditiveHybridScore(params: {
  semanticScore: number;
  rawBm25Score: number;
  tagCosineScore: number;
  wBm25?: number;
  wTag?: number;
}): {
  semanticScore: number;
  normalizedBm25: number;
  tagCosineScore: number;
  finalHybridScore: number;
} {
  const wBm25 = params.wBm25 ?? 0.25;
  const wTag = params.wTag ?? 0.2;
  const normBm25 =
    params.rawBm25Score > 0 ? sigmoidNormalizeBm25(params.rawBm25Score) : 0;
  const tagBonus = params.tagCosineScore > 0 ? wTag * params.tagCosineScore : 0;
  const bm25Bonus = params.rawBm25Score > 0 ? wBm25 * normBm25 : 0;
  const finalHybridScore = Number(
    (params.semanticScore + bm25Bonus + tagBonus).toFixed(4),
  );
  return {
    semanticScore: params.semanticScore,
    normalizedBm25: Number(normBm25.toFixed(4)),
    tagCosineScore: params.tagCosineScore,
    finalHybridScore,
  };
}

/**
 * 公式 3：Hy-Memory `profile_evidence.py` 正反双向证据反查 + RRF 倒数秩融合（`reverse_lookup_l6`）
 *
 * - 反路（Reverse Evidence Lookup）：从当前单元或查询命中的 L2 节点 ID / 知识点出发，
 *   沿 `DERIVED_FROM` 边逆向反查引用了这些 L2 事实（或同认知不变量家族）的 L6 心智模型，按支撑度 support / max_support 降序；
 * - 正路（Forward Invariant Match）：按当前单元/查询的 8 维认知不变量向量直接与 L6 心智模型做余弦匹配；
 * - RRF 融合（Reciprocal Rank Fusion）：score_rrf(S) = 1 / (k + rank_forward) + 1 / (k + rank_reverse)。
 */
export type ActivatedL6SchemaHit = {
  schema: L6SchemaNode;
  retrievalChannel: "forward_only" | "reverse_evidence" | "bidirectional_rrf";
  supportCount: number;
  matchedEvidenceSummaries: string[];
  forwardCosine: number;
  reverseSupportScore: number;
  rrfScore: number;
};

export function retrieveActivatedL6SchemasBidirectional(params: {
  unitId: string;
  queryText?: string;
  hitL2Facts: readonly VersionedLearningFact[];
  allL6Schemas: readonly L6SchemaNode[];
  rrfK?: number;
}): ActivatedL6SchemaHit[] {
  const rrfK = params.rrfK ?? 60;
  const unitKps = findKnowledgePointsForUnit(params.unitId);
  const primaryKp =
    unitKps[0] ??
    findKnowledgePointByIdOrAlias("kp:agent-task-boundary") ??
    KNOWLEDGE_POINTS[0]!;

  const queryContextText = `${params.queryText ?? ""} ${primaryKp.domain} ${
    primaryKp.title
  } ${primaryKp.aliases.join(" ")} ${primaryKp.verificationLabel}`;
  const { primaryInvariant, vector: queryVec } =
    projectToCognitiveInvariantSpace(queryContextText);

  const hitFactIdSet = new Set(params.hitL2Facts.map((f) => f.nodeId));
  const hitKpIdSet = new Set([
    primaryKp.id,
    ...unitKps.map((k) => k.id),
    ...params.hitL2Facts.map((f) => f.kpId),
  ]);

  // 1. 正路排序（Forward Vector & Invariant Match）
  const forwardScored = params.allL6Schemas
    .filter((s) => !s.negated)
    .map((s) => {
      const cos = cosineSimilarity8D(queryVec, s.invariantVector);
      const invariantBonus = s.invariantId === primaryInvariant.id ? 0.25 : 0;
      const coreBonus = s.schemaKind === "l6_core" ? 0.1 : 0;
      return {
        schema: s,
        forwardScore: Number((cos + invariantBonus + coreBonus).toFixed(4)),
      };
    })
    .sort((a, b) => b.forwardScore - a.forwardScore);

  const forwardRankMap = new Map<string, { rank: number; score: number }>();
  forwardScored.forEach((item, idx) => {
    forwardRankMap.set(item.schema.nodeId, {
      rank: idx + 1,
      score: item.forwardScore,
    });
  });

  // 2. 反路排序（Reverse Lookup L6 via DERIVED_FROM edges）
  const reverseGrouped: {
    schema: L6SchemaNode;
    supportCount: number;
    matchedSummaries: string[];
  }[] = [];

  for (const s of params.allL6Schemas) {
    if (s.negated) continue;
    const matchedEv = s.supportingEvidence.filter(
      (ev) =>
        hitFactIdSet.has(ev.factId) ||
        hitKpIdSet.has(ev.kpId) ||
        s.invariantId === primaryInvariant.id,
    );
    if (matchedEv.length > 0) {
      reverseGrouped.push({
        schema: s,
        supportCount: matchedEv.length,
        matchedSummaries: matchedEv.map(
          (e) => `[${e.domain} · ${e.kpTitle}] ${e.summary}`,
        ),
      });
    }
  }

  const maxSupport = Math.max(
    1,
    ...reverseGrouped.map((g) => g.supportCount),
  );
  reverseGrouped.sort((a, b) => b.supportCount - a.supportCount);

  const reverseRankMap = new Map<
    string,
    {
      rank: number;
      supportCount: number;
      reverseScore: number;
      matchedSummaries: string[];
    }
  >();
  reverseGrouped.forEach((item, idx) => {
    reverseRankMap.set(item.schema.nodeId, {
      rank: idx + 1,
      supportCount: item.supportCount,
      reverseScore: Number((item.supportCount / maxSupport).toFixed(4)),
      matchedSummaries: item.matchedSummaries,
    });
  });

  // 3. RRF 融合（一正一反）
  const fused: ActivatedL6SchemaHit[] = [];
  for (const s of params.allL6Schemas) {
    if (s.negated) continue;
    const fwd = forwardRankMap.get(s.nodeId);
    const rev = reverseRankMap.get(s.nodeId);
    if (!fwd && !rev) continue;

    const rrfForward = fwd ? 1.0 / (rrfK + fwd.rank) : 0;
    const rrfReverse = rev ? 1.0 / (rrfK + rev.rank) : 0;
    const rrfScore = Number((rrfForward + rrfReverse).toFixed(6));

    const channel: ActivatedL6SchemaHit["retrievalChannel"] =
      fwd && rev
        ? "bidirectional_rrf"
        : rev
          ? "reverse_evidence"
          : "forward_only";

    fused.push({
      schema: s,
      retrievalChannel: channel,
      supportCount: rev?.supportCount ?? s.supportingEvidence.length,
      matchedEvidenceSummaries:
        rev?.matchedSummaries ??
        s.supportingEvidence
          .slice(0, 2)
          .map((e) => `[${e.domain} · ${e.kpTitle}] ${e.summary}`),
      forwardCosine: fwd?.score ?? 0,
      reverseSupportScore: rev?.reverseScore ?? 0,
      rrfScore,
    });
  }

  return fused.sort(
    (a, b) =>
      b.rrfScore - a.rrfScore ||
      b.supportCount - a.supportCount ||
      b.forwardCosine - a.forwardCosine,
  );
}

/**
 * 公式 4：Hy-Memory `pro_graph_design.md` 图谱关系先验支撑度传播与根因寻根
 *   RELATION_PRIORS: causes=0.90, elaborates=0.90, same_series=0.85, contrasts=0.70, temporal_next=0.70, co_occurs=0.55
 *   support(v) = sum(prior(u, v) * score(u)) / sqrt(deg(v))
 *   score'(v)  = score(v) + beta * min(support(v), cap)
 */
export const HY_RELATION_PRIORS = {
  causes: 0.9,
  elaborates: 0.9,
  same_series: 0.85,
  contrasts: 0.7,
  temporal_next: 0.7,
  co_occurs: 0.55,
} as const;

export type GraphCausalPath = {
  fromKpId: string;
  fromKpTitle: string;
  relationType: keyof typeof HY_RELATION_PRIORS;
  relationLabel: string;
  priorWeight: number;
  toKpId: string;
  toKpTitle: string;
  propagatedSupportScore: number;
  diagnosisSummary: string;
  remedyHref: string;
};

export function propagateGraphCausalSupport(params: {
  targetUnitId: string;
  masteryList: readonly MasteryProjection[];
  experiences: readonly ReusableExperienceCard[];
}): {
  relatedPaths: GraphCausalPath[];
  matchedCrossCourseExperiences: ReusableExperienceCard[];
} {
  const unitKps = findKnowledgePointsForUnit(params.targetUnitId);
  const targetKp =
    unitKps[0] ??
    findKnowledgePointByIdOrAlias("kp:agent-task-boundary") ??
    KNOWLEDGE_POINTS[0]!;

  const { primaryInvariant } = projectToCognitiveInvariantSpace(
    `${targetKp.domain} ${targetKp.title} ${targetKp.aliases.join(" ")}`,
  );

  // 查找与当前知识点存在先修因果（causes: 0.90）、跨课桥梁（elaborates: 0.90）或同认知不变量系列（same_series: 0.85）的关联知识点
  const relatedPaths: GraphCausalPath[] = [];
  const masteryByKp = new Map(params.masteryList.map((m) => [m.kpId, m]));

  const candidates = KNOWLEDGE_POINTS.filter((kp) => kp.id !== targetKp.id);
  const degree = Math.max(1, Math.min(8, candidates.length));

  for (const cand of candidates) {
    const candMastery = masteryByKp.get(cand.id);
    const { primaryInvariant: candInv } = projectToCognitiveInvariantSpace(
      `${cand.domain} ${cand.title} ${cand.aliases.join(" ")}`,
    );

    const sameDomain = cand.domain === targetKp.domain;
    const sameInvariant = candInv.id === primaryInvariant.id;
    if (!sameDomain && !sameInvariant) continue;

    const relationType: keyof typeof HY_RELATION_PRIORS =
      sameDomain && sameInvariant
        ? "causes"
        : sameInvariant
          ? "same_series"
          : "elaborates";
    const prior = HY_RELATION_PRIORS[relationType];

    // 种子分数：如果上游知识点有活跃卡点或尚未独立掌握，作为高优先级因果寻根信号；如果已独立掌握，作为可迁移支撑信号
    const hasBlocker = Boolean(candMastery?.hasActiveBlocker);
    const isMastered =
      candMastery?.band === "independent" ||
      candMastery?.band === "transferable";
    const seedScore = hasBlocker ? 1.0 : isMastered ? 0.85 : 0.65;

    const support = Number(
      ((prior * seedScore) / Math.sqrt(degree)).toFixed(4),
    );
    const unitHref = `/learn/topics/${encodeURIComponent(
      cand.unitIds[0] ?? cand.bridgeLessons[0]?.lessonId ?? "agent-boundary",
    )}`;

    const relationLabel =
      relationType === "causes"
        ? "先修基础"
        : relationType === "same_series"
          ? "跨领域相通方法"
          : "同领域拓展";

    relatedPaths.push({
      fromKpId: cand.id,
      fromKpTitle: cand.title,
      relationType,
      relationLabel,
      priorWeight: prior,
      toKpId: targetKp.id,
      toKpTitle: targetKp.title,
      propagatedSupportScore: support,
      diagnosisSummary: hasBlocker
        ? `【先修提醒】关联知识点「${cand.title}」还有未解决的卡点，建议先花几分钟回看那节的关键改动对比`
        : isMastered
          ? `【方法迁移】你已经独立掌握了「${cand.title}」，其中的解题方法可以直接复用到本节`
          : `【关联线索】本节与「${cand.title}」在核心思路上相通（都涉及「${primaryInvariant.title}」）`,
      remedyHref: unitHref,
    });
  }

  relatedPaths.sort(
    (a, b) => b.propagatedSupportScore - a.propagatedSupportScore,
  );

  // 多键检索（task + searchKeys）匹配可复用的 Experience 解题经验卡
  const matchedCrossCourseExperiences = params.experiences.filter((exp) => {
    if (exp.kpId === targetKp.id) return true;
    const expInv = projectToCognitiveInvariantSpace(
      `${exp.domain} ${exp.kpTitle} ${exp.searchKeys.join(" ")}`,
    ).primaryInvariant;
    return expInv.id === primaryInvariant.id || exp.domain === targetKp.domain;
  });

  return {
    relatedPaths: relatedPaths.slice(0, 4),
    matchedCrossCourseExperiences: matchedCrossCourseExperiences.slice(0, 3),
  };
}
