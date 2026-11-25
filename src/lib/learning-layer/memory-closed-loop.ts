import {
  KNOWLEDGE_POINTS,
  findKnowledgePointsForUnit,
  type KnowledgePoint,
} from "./knowledge-points";
import {
  MASTERY_BAND_LABELS,
  MASTERY_BAND_ORDER,
  MASTERY_OVERRIDE_TOPIC_PREFIX,
  type MasteryBand,
  type MasteryProjection,
  type MemoryFactInput,
} from "./mastery";
import { AUTO_RECOMMEND_SETTING_TOPIC } from "./in-process-recommend";
import { CUSTOM_SLICE_TOPIC_PREFIX } from "./course-engine";

export type InFlowCandidateCategory =
  | "blocker"
  | "explanation"
  | "question"
  | "next_step";

export const IN_FLOW_CATEGORY_LABELS: Record<InFlowCandidateCategory, string> =
  {
    blocker: "卡点记录（情景记忆）",
    explanation: "有效讲法（程序性记忆）",
    question: "待追问疑问（情景记忆）",
    next_step: "下一步恢复线索（工作记忆）",
  };

export type InFlowMemoryCandidate = {
  candidateId: string;
  kpId: string;
  kpTitle: string;
  unitId: string;
  category: InFlowCandidateCategory;
  categoryLabel: string;
  coalaLayerLabel: string;
  topic: string;
  body: string;
  rationale: string;
  alreadySavedMemoryId: string | null;
  alreadyConfirmed: boolean;
};

const FAMILIARITY_LABELS: Record<string, string> = {
  none: "未接触",
  new: "未接触",
  read: "看过但不熟",
  seen: "看过但不熟",
  used: "用过一点",
  proficient: "比较熟，想深入",
  confident: "比较熟，想深入",
};

function isSystemInternalMemoryTopic(topic: string): boolean {
  const t = topic.trim();
  return (
    t.startsWith(MASTERY_OVERRIDE_TOPIC_PREFIX) ||
    t.startsWith(CUSTOM_SLICE_TOPIC_PREFIX) ||
    t.startsWith("记忆提取强化：") ||
    t.startsWith("认知画像遗忘：") ||
    t === AUTO_RECOMMEND_SETTING_TOPIC
  );
}

/**
 * D66 / M3-07：在学习流（阅读页 / 练习工作区）中自动提取 CoALA 分层的「待确认记忆候选卡（hypothesis）」。
 * 候选默认不静默当成既定事实，由用户一键确认入库（confirmed）或存为待确认假设（pending）。
 */
export function synthesizeInFlowMemoryCandidates(params: {
  unitId: string;
  masteryList: readonly MasteryProjection[];
  memories?: readonly MemoryFactInput[];
}): InFlowMemoryCandidate[] {
  const unitKps = findKnowledgePointsForUnit(params.unitId);
  const primaryKp: KnowledgePoint =
    unitKps[0] ??
    KNOWLEDGE_POINTS.find((k) => k.id === "kp:agent-task-boundary") ??
    KNOWLEDGE_POINTS[0]!;
  const mastery = params.masteryList.find((m) => m.kpId === primaryKp.id);
  const activeMemories = (params.memories ?? []).filter(
    (m) => !isSystemInternalMemoryTopic(m.topic),
  );

  const primaryExt = primaryKp.externalMaterials[0];
  const altExt = primaryKp.externalMaterials[1] ?? primaryExt;
  const bridge = primaryKp.bridgeLessons[0];

  const rawCandidates: Omit<
    InFlowMemoryCandidate,
    "alreadySavedMemoryId" | "alreadyConfirmed"
  >[] = [
    {
      candidateId: `cand:blocker:${primaryKp.id}`,
      kpId: primaryKp.id,
      kpTitle: primaryKp.title,
      unitId: params.unitId,
      category: "blocker",
      categoryLabel: IN_FLOW_CATEGORY_LABELS.blocker,
      coalaLayerLabel: "CoALA 情景记忆 · 卡点与易错边界",
      topic: primaryKp.title,
      body:
        mastery?.band === "assisted"
          ? `在「${primaryKp.title}」练习中仍需借助提示才能完成（检验标准：${primaryKp.verificationLabel}），需脱离提示独立复现一次边界反例。`
          : `学习「${primaryKp.title}」时的关键卡点边界：${primaryExt?.guidedQuestion ?? `需核查 ${primaryKp.verificationLabel} 的前提条件与反例`}。`,
      rationale:
        mastery?.band === "assisted"
          ? "检测到当前知识点处于「能在提示下完成」，建议记为卡点以便后续独立攻克后消解"
          : "基于本节核心检验边界提取的高频易错卡点候选",
    },
    {
      candidateId: `cand:explanation:${primaryKp.id}`,
      kpId: primaryKp.id,
      kpTitle: primaryKp.title,
      unitId: params.unitId,
      category: "explanation",
      categoryLabel: IN_FLOW_CATEGORY_LABELS.explanation,
      coalaLayerLabel: "CoALA 程序性记忆 · 对我有效的讲法偏好",
      topic: primaryKp.title,
      body: `理解「${primaryKp.title}」最有效的讲法：结合「${altExt?.title ?? primaryKp.title}（${altExt?.locator ?? "站内案例拆解"}）」的具体场景反例与对比算例，比单纯背诵定义更容易厘清边界。`,
      rationale:
        "记录对你有帮助的讲法与材料定位，后续 AI 辅导与过程推荐会优先沿用该解释风格",
    },
    {
      candidateId: `cand:next_step:${primaryKp.id}`,
      kpId: primaryKp.id,
      kpTitle: primaryKp.title,
      unitId: params.unitId,
      category: "next_step",
      categoryLabel: IN_FLOW_CATEGORY_LABELS.next_step,
      coalaLayerLabel: "CoALA 工作/情景记忆 · 中断恢复下一步线索",
      topic: primaryKp.title,
      body: `下一步接续行动：${primaryExt?.guidedAction ?? `完成「${bridge?.title ?? primaryKp.title}」的无提示动手检验`}（达标后半衰期将从 14 天阶梯延展至 30–60 天）。`,
      rationale:
        "保存为下一步线索后，下次回到首页、星图或画像看板可直接接续该动作",
    },
  ];

  return rawCandidates.map((c) => {
    const matched = activeMemories.find(
      (m) =>
        m.category === c.category &&
        (m.topic.trim().toLowerCase() === c.topic.trim().toLowerCase() ||
          (m.body ?? m.content ?? "").trim() === c.body.trim()),
    );
    return {
      ...c,
      alreadySavedMemoryId: matched?.id ?? null,
      alreadyConfirmed: Boolean(matched?.effective),
    };
  });
}

export type OpenLearnerBlockerItem = {
  id: string;
  topic: string;
  body: string;
  category: string;
  updatedAt: string;
  matchedKpId: string | null;
  matchedKpTitle: string | null;
  currentBand: MasteryBand | null;
  currentBandLabel: string | null;
  isResolvable: boolean;
  resolveReason: string | null;
  reviewHref: string;
};

export type OpenLearnerPendingMemoryItem = {
  id: string;
  topic: string;
  body: string;
  category: string;
  categoryLabel: string;
  updatedAt: string;
};

export type OpenLearnerDueReviewItem = {
  kpId: string;
  title: string;
  domain: string;
  band: MasteryBand;
  bandLabel: string;
  halfLifeDays: number;
  daysUntilReview: number | null;
  decayed: boolean;
  decayReason: string | null;
  reviewHref: string;
};

export type DomainMasteryOverviewItem = {
  domain: string;
  totalCount: number;
  exposedOrHigherCount: number;
  independentOrHigherCount: number;
  decayedCount: number;
  blockerCount: number;
  maxHalfLifeDays: number;
};

export type OpenLearnerProfileBoard = {
  selfReportVsEmpirical: {
    goalTopic: string;
    goalOutcome: string;
    selfFamiliarity: string | null;
    selfFamiliarityLabel: string;
    empiricalActiveCount: number;
    empiricalIndependentCount: number;
    maxHalfLifeDays: number;
    alignmentBadge:
      | "自报与实证一致"
      | "实证已超越自评起点"
      | "自评较熟但尚缺站内实证"
      | "待建立首条实证记录";
    alignmentDetail: string;
  };
  pacingSuggestion: {
    weeklyMinutes: number | null;
    headline: string;
    detail: string;
  };
  domainMastery: DomainMasteryOverviewItem[];
  activeBlockers: OpenLearnerBlockerItem[];
  pendingMemories: OpenLearnerPendingMemoryItem[];
  dueReviews: OpenLearnerDueReviewItem[];
  effectiveExplanations: {
    id: string;
    topic: string;
    body: string;
    updatedAt: string;
  }[];
};

/**
 * D66 / M3-07：构建开放学习者模型（Open Learner Model, Bull & Kay）双层对照看板。
 * 将用户自报六维起点（P1-P6）与系统从真实会话/笔记/记忆派生的实证掌握度、阶梯半衰期及卡点闭环并置。
 */
export function buildOpenLearnerProfileBoard(params: {
  profile: {
    background?: string | null;
    weeklyMinutes?: number | null;
    goal: {
      topic: string;
      outcome: string;
      familiarity: string | null;
    };
  };
  masteryList: readonly MasteryProjection[];
  memories: readonly (MemoryFactInput & {
    confirmation?: string;
    lifecycle?: string;
  })[];
}): OpenLearnerProfileBoard {
  const { profile, masteryList, memories } = params;
  const goalTopic = profile.goal.topic.trim();
  const selfFamiliarity = profile.goal.familiarity;
  const selfFamiliarityLabel = selfFamiliarity
    ? (FAMILIARITY_LABELS[selfFamiliarity] ?? selfFamiliarity)
    : "未自评（保持未知）";

  // 统计与当前目标相关或全局的实证掌握情况
  const goalLower = goalTopic.toLowerCase();
  const goalMatchedMastery =
    goalLower.length >= 2
      ? masteryList.filter(
          (m) =>
            m.title.toLowerCase().includes(goalLower) ||
            m.domain.toLowerCase().includes(goalLower) ||
            goalLower.includes(m.domain.toLowerCase()),
        )
      : [];
  const targetPool =
    goalMatchedMastery.length > 0 ? goalMatchedMastery : masteryList;

  const empiricalActiveCount = masteryList.filter(
    (m) => MASTERY_BAND_ORDER[m.band] >= MASTERY_BAND_ORDER.exposed,
  ).length;
  const empiricalIndependentCount = masteryList.filter(
    (m) => MASTERY_BAND_ORDER[m.band] >= MASTERY_BAND_ORDER.independent,
  ).length;
  const targetIndependentCount = targetPool.filter(
    (m) => MASTERY_BAND_ORDER[m.band] >= MASTERY_BAND_ORDER.independent,
  ).length;
  const maxHalfLifeDays = masteryList.reduce(
    (max, m) =>
      MASTERY_BAND_ORDER[m.band] >= MASTERY_BAND_ORDER.independent
        ? Math.max(max, m.halfLifeDays)
        : max,
    14,
  );

  let alignmentBadge: OpenLearnerProfileBoard["selfReportVsEmpirical"]["alignmentBadge"] =
    "待建立首条实证记录";
  let alignmentDetail =
    "你尚未在站内留下练习或笔记实证；系统不会把未知自评推断为零基础，你可以直接从起点诊断题或任一成果切片开始。";

  if (
    (selfFamiliarity === "proficient" ||
      selfFamiliarity === "confident" ||
      selfFamiliarity === "used") &&
    targetIndependentCount === 0
  ) {
    alignmentBadge = "自评较熟但尚缺站内实证";
    alignmentDetail = `你在自报画像中将当前主题标为「${selfFamiliarityLabel}」，但目前站内尚无无提示独立完成的练习/代码实验证据（当前全站已接触 ${empiricalActiveCount} 项、独立完成 ${empiricalIndependentCount} 项）。建议直接做 3 道起点诊断题或动手检验以跳过基础讲解。`;
  } else if (
    (selfFamiliarity === "none" ||
      selfFamiliarity === "new" ||
      selfFamiliarity === "read" ||
      selfFamiliarity === "seen" ||
      !selfFamiliarity) &&
    empiricalIndependentCount > 0
  ) {
    alignmentBadge = "实证已超越自评起点";
    alignmentDetail = `你最初自评为「${selfFamiliarityLabel}」，但通过站内练习与笔记积累，你已在 ${empiricalIndependentCount} 个跨课知识点达到「能独立完成」或更高档位（最高记忆半衰期已延展至 ${maxHalfLifeDays} 天）。`;
  } else if (empiricalActiveCount > 0) {
    alignmentBadge = "自报与实证一致";
    alignmentDetail = `你自评为「${selfFamiliarityLabel}」，当前站内已接触 ${empiricalActiveCount} 个跨课知识点、其中 ${empiricalIndependentCount} 项达到独立完成以上（当前最高记忆半衰期 ${maxHalfLifeDays} 天），自报起点与实证学习轨迹一致。`;
  }

  // 按领域聚合五档掌握度
  const domainMap = new Map<string, DomainMasteryOverviewItem>();
  for (const m of masteryList) {
    const cur = domainMap.get(m.domain) ?? {
      domain: m.domain,
      totalCount: 0,
      exposedOrHigherCount: 0,
      independentOrHigherCount: 0,
      decayedCount: 0,
      blockerCount: 0,
      maxHalfLifeDays: 14,
    };
    cur.totalCount++;
    if (MASTERY_BAND_ORDER[m.band] >= MASTERY_BAND_ORDER.exposed) {
      cur.exposedOrHigherCount++;
    }
    if (MASTERY_BAND_ORDER[m.band] >= MASTERY_BAND_ORDER.independent) {
      cur.independentOrHigherCount++;
      cur.maxHalfLifeDays = Math.max(cur.maxHalfLifeDays, m.halfLifeDays);
    }
    if (m.decayed) cur.decayedCount++;
    if (m.hasActiveBlocker) cur.blockerCount++;
    domainMap.set(m.domain, cur);
  }
  const domainMastery = Array.from(domainMap.values()).sort(
    (a, b) =>
      b.independentOrHigherCount - a.independentOrHigherCount ||
      b.exposedOrHigherCount - a.exposedOrHigherCount ||
      b.blockerCount - a.blockerCount ||
      a.domain.localeCompare(b.domain),
  );

  // 汇总活跃卡点与是否可一键消解
  const userVisibleMemories = memories.filter(
    (m) => !isSystemInternalMemoryTopic(m.topic),
  );
  const activeBlockers: OpenLearnerBlockerItem[] = [];
  for (const mem of userVisibleMemories) {
    const isEffective =
      mem.effective === true ||
      (mem.lifecycle !== "inactive" && mem.confirmation !== "pending");
    if (!isEffective) continue;
    if (mem.category !== "blocker" && mem.category !== "question") continue;

    const textLower =
      `${mem.topic} ${mem.body ?? mem.content ?? ""}`.toLowerCase();
    const matchedKp = KNOWLEDGE_POINTS.find(
      (kp) =>
        textLower.includes(kp.title.toLowerCase()) ||
        kp.aliases.some((a) => a.length >= 4 && textLower.includes(a.toLowerCase())),
    );
    const matchedMastery = matchedKp
      ? masteryList.find((m) => m.kpId === matchedKp.id)
      : undefined;
    const isResolvable = Boolean(
      matchedMastery &&
        (matchedMastery.band === "independent" ||
          matchedMastery.band === "transferable"),
    );
    const firstUnitId =
      matchedKp?.unitIds[0] ??
      matchedKp?.bridgeLessons[0]?.lessonId ??
      "agent-boundary";

    activeBlockers.push({
      id: mem.id,
      topic: mem.topic,
      body: (mem.body ?? mem.content ?? "").trim(),
      category: mem.category,
      updatedAt: mem.updatedAt,
      matchedKpId: matchedKp?.id ?? null,
      matchedKpTitle: matchedKp?.title ?? null,
      currentBand: matchedMastery?.band ?? null,
      currentBandLabel: matchedMastery?.bandLabel ?? null,
      isResolvable,
      resolveReason: isResolvable
        ? `你在「${matchedKp?.title}」已达到「${matchedMastery?.bandLabel}」，可一键消解该历史卡点并更新星图状态`
        : null,
      reviewHref: `/learn/topics/${firstUnitId}`,
    });
  }

  // 待确认记忆（confirmation === 'pending' 且 lifecycle === 'active'）
  const pendingMemories: OpenLearnerPendingMemoryItem[] = userVisibleMemories
    .filter(
      (m) => m.confirmation === "pending" && m.lifecycle !== "inactive",
    )
    .map((m) => ({
      id: m.id,
      topic: m.topic,
      body: (m.body ?? m.content ?? "").trim(),
      category: m.category,
      categoryLabel:
        IN_FLOW_CATEGORY_LABELS[m.category as InFlowCandidateCategory] ??
        "待确认学习记忆",
      updatedAt: m.updatedAt,
    }));

  // 到期或即将到期复习的知识点（基于阶梯半衰期 14/30/60 天）
  const dueReviews: OpenLearnerDueReviewItem[] = masteryList
    .filter(
      (m) =>
        m.decayed ||
        (m.daysUntilReview !== null &&
          m.daysUntilReview <= 3 &&
          MASTERY_BAND_ORDER[m.band] >= MASTERY_BAND_ORDER.independent),
    )
    .map((m) => {
      const kp = KNOWLEDGE_POINTS.find((k) => k.id === m.kpId);
      const unitId =
        kp?.unitIds[0] ?? kp?.bridgeLessons[0]?.lessonId ?? "agent-boundary";
      return {
        kpId: m.kpId,
        title: m.title,
        domain: m.domain,
        band: m.band,
        bandLabel: m.bandLabel,
        halfLifeDays: m.halfLifeDays,
        daysUntilReview: m.daysUntilReview,
        decayed: m.decayed,
        decayReason: m.decayReason,
        reviewHref: `/learn/topics/${unitId}`,
      };
    });

  // 已确认的有效讲法偏好（Procedural Memory）
  const effectiveExplanations = userVisibleMemories
    .filter(
      (m) =>
        (m.effective === true ||
          (m.lifecycle !== "inactive" && m.confirmation === "confirmed")) &&
        (m.category === "explanation" || m.category === "preference"),
    )
    .map((m) => ({
      id: m.id,
      topic: m.topic,
      body: (m.body ?? m.content ?? "").trim(),
      updatedAt: m.updatedAt,
    }));

  // 结合 P5 每周可投入时间与当前卡点/复习生成节奏建议
  const weeklyMinutes = profile.weeklyMinutes ?? null;
  let pacingHeadline = "按需灵活推进（尚未在画像中设定每周固定时长）";
  let pacingDetail =
    "每个成果切片步骤均控制在 30–50 分钟内；你可以随时在下方「时间与材料」补充每周可投入时长，系统会为你折算每周建议步数。";
  if (weeklyMinutes !== null && weeklyMinutes > 0) {
    const reviewMinutes = dueReviews.length * 5;
    const blockerMinutes = activeBlockers.length * 15;
    const remainingForNewSteps = Math.max(
      20,
      weeklyMinutes - reviewMinutes - blockerMinutes,
    );
    const recommendedSteps = Math.max(1, Math.round(remainingForNewSteps / 40));
    pacingHeadline = `按你设定的每周 ${weeklyMinutes} 分钟节奏：建议本周推进 ${recommendedSteps} 个成果步骤`;
    const parts: string[] = [];
    if (dueReviews.length > 0) {
      parts.push(`先花 ${reviewMinutes} 分钟完成 ${dueReviews.length} 项半衰期到期复习（恢复高阶掌握度并延长半衰期至 30/60 天）`);
    }
    if (activeBlockers.length > 0) {
      parts.push(`预留 ${blockerMinutes} 分钟针对 ${activeBlockers.length} 处活跃卡点做补课短讲或消解核验`);
    }
    parts.push(
      `其余约 ${remainingForNewSteps} 分钟可稳步完成 ${recommendedSteps} 个 30–45 分钟的公开好课定位带学步骤`,
    );
    pacingDetail = parts.join("；") + "。";
  }

  return {
    selfReportVsEmpirical: {
      goalTopic: goalTopic || "尚未设定具体学习目标",
      goalOutcome: profile.goal.outcome.trim(),
      selfFamiliarity,
      selfFamiliarityLabel,
      empiricalActiveCount,
      empiricalIndependentCount,
      maxHalfLifeDays,
      alignmentBadge,
      alignmentDetail,
    },
    pacingSuggestion: {
      weeklyMinutes,
      headline: pacingHeadline,
      detail: pacingDetail,
    },
    domainMastery,
    activeBlockers,
    pendingMemories,
    dueReviews,
    effectiveExplanations,
  };
}
