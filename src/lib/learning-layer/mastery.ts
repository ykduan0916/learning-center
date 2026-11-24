import {
  KNOWLEDGE_POINTS,
  type KnowledgePoint,
  findKnowledgePointByIdOrAlias,
} from "./knowledge-points";

export type MasteryBand =
  | "unseen"
  | "exposed"
  | "assisted"
  | "independent"
  | "transferable";

export const MASTERY_BAND_LABELS: Record<MasteryBand, string> = {
  unseen: "未接触",
  exposed: "接触过",
  assisted: "能在提示下完成",
  independent: "能独立完成",
  transferable: "能迁移到新情境",
};

export const MASTERY_BAND_ORDER: Record<MasteryBand, number> = {
  unseen: 0,
  exposed: 1,
  assisted: 2,
  independent: 3,
  transferable: 4,
};

export type SessionFactInput = {
  id: string;
  unitId: string;
  stage: "start" | "understand" | "practice" | "transfer" | "outcome";
  submittedStages: ("start" | "practice" | "transfer")[];
  externalHelp?: boolean;
  helpCount?: number;
  hasSuccessfulCodeRun?: boolean;
  highestRubricLevel?: number | null;
  updatedAt: string;
  archived?: boolean;
};

export type MemoryFactInput = {
  id: string;
  category: string;
  topic: string;
  content?: string;
  body?: string;
  status?: string;
  effective?: boolean;
  updatedAt: string;
};

export type NoteFactInput = {
  id: string;
  title: string;
  originLessonId?: string | null;
  hasBody: boolean;
  updatedAt?: string;
};

export type ActiveBlockerSignal = {
  id: string;
  topic: string;
  body: string;
  category: string;
  updatedAt: string;
};

export type MasteryProjection = {
  kpId: string;
  title: string;
  domain: string;
  band: MasteryBand;
  bandLabel: string;
  computedBand: MasteryBand;
  computedBandLabel: string;
  basisSummary: string;
  evidenceType:
    | "none"
    | "reading_or_note"
    | "assisted_practice"
    | "independent_practice"
    | "objective_or_transfer"
    | "user_override";
  lastEvidenceAt: string | null;
  halfLifeDays: number;
  nextReviewAt: string | null;
  daysUntilReview: number | null;
  decayed: boolean;
  decayReason: string | null;
  hasActiveBlocker: boolean;
  blockerSummary: string | null;
  activeBlockers: ActiveBlockerSignal[];
  resolvableBlockerIds: string[];
  isUserCorrected: boolean;
  userOverrideMemoryId: string | null;
  disclaimer: string;
};

export const MASTERY_OVERRIDE_TOPIC_PREFIX = "掌握估计纠正：";
export const DECAY_DAYS = 14;
export const TIERED_HALF_LIFE_DAYS = {
  initial: 14,
  consolidated: 30,
  transferable: 60,
} as const;

export function parseMasteryOverrideTopic(
  topic: string,
): { kpId: string } | null {
  const trimmed = topic.trim();
  if (!trimmed.startsWith(MASTERY_OVERRIDE_TOPIC_PREFIX)) return null;
  const raw = trimmed.slice(MASTERY_OVERRIDE_TOPIC_PREFIX.length).trim();
  const kp = findKnowledgePointByIdOrAlias(raw);
  return kp ? { kpId: kp.id } : null;
}

export function parseOverrideBandFromContent(
  content: string,
): MasteryBand | null {
  if (content.includes("能迁移到新情境") || content.includes("transferable")) {
    return "transferable";
  }
  if (
    content.includes("能独立完成") ||
    content.includes("我其实会") ||
    content.includes("independent")
  ) {
    return "independent";
  }
  if (content.includes("能在提示下完成") || content.includes("assisted")) {
    return "assisted";
  }
  if (
    content.includes("接触过") ||
    content.includes("我其实不会") ||
    content.includes("exposed")
  ) {
    return "exposed";
  }
  if (content.includes("未接触") || content.includes("unseen")) {
    return "unseen";
  }
  return null;
}

function stepDownBand(band: MasteryBand): MasteryBand {
  if (band === "transferable") return "independent";
  if (band === "independent") return "assisted";
  return band;
}

/**
 * D58 §7.4.1：五档掌握估计投影器（纯函数，可确定性重放）。
 * - 严格区分“使用提示/示范完成（assisted）”与“独立完成（independent）”；
 * - 超过 14 天未复习的高阶掌握度自动下调 1 档并提示复习（时间衰减）；
 * - 支持用户通过有效记忆记录手动纠正（“我其实会 / 我其实不会”），停用或删除该记忆后立即恢复原证据推算。
 */
export function projectKnowledgePointMastery(
  kp: KnowledgePoint,
  facts: {
    sessions: SessionFactInput[];
    memories: MemoryFactInput[];
    notes: NoteFactInput[];
    now?: Date;
  },
): MasteryProjection {
  const now = facts.now ?? new Date();
  const unitSet = new Set([
    ...kp.unitIds,
    ...kp.bridgeLessons.map((b) => b.lessonId),
  ]);

  const relatedSessions = facts.sessions.filter(
    (s) => !s.archived && unitSet.has(s.unitId),
  );
  const relatedNotes = facts.notes.filter(
    (n) =>
      n.hasBody &&
      ((n.originLessonId && unitSet.has(n.originLessonId)) ||
        n.title.includes(kp.title) ||
        kp.aliases.some((a) => n.title.includes(a))),
  );

  // 仅读取 effective 有效记忆（已停用或已删除的记忆自动失效）
  const effectiveMemories = facts.memories.filter(
    (m) => m.effective === true || m.status === "effective",
  );

  const blockers = effectiveMemories.filter((m) => {
    if (m.category !== "blocker" && m.category !== "question") return false;
    const text = `${m.topic} ${m.content ?? m.body ?? ""}`.toLowerCase();
    return (
      text.includes(kp.title.toLowerCase()) ||
      kp.aliases.some((a) => a.length >= 4 && text.includes(a.toLowerCase()))
    );
  });

  const overrideMemory = effectiveMemories.find((m) => {
    const parsed = parseMasteryOverrideTopic(m.topic);
    return parsed?.kpId === kp.id;
  });

  let computedBand: MasteryBand = "unseen";
  let evidenceType: MasteryProjection["evidenceType"] = "none";
  let basisSummary = "尚未进入相关公开课步骤或站内练习。";
  let lastEvidenceAt: string | null = null;

  for (const s of relatedSessions) {
    if (!lastEvidenceAt || s.updatedAt > lastEvidenceAt) {
      lastEvidenceAt = s.updatedAt;
    }
  }
  for (const n of relatedNotes) {
    if (n.updatedAt && (!lastEvidenceAt || n.updatedAt > lastEvidenceAt)) {
      lastEvidenceAt = n.updatedAt;
    }
  }

  if (relatedSessions.length > 0 || relatedNotes.length > 0) {
    computedBand = "exposed";
    evidenceType = "reading_or_note";
    basisSummary =
      relatedNotes.length > 0
        ? `已阅读相关单元并沉淀 ${relatedNotes.length} 篇非空笔记，尚未提交练习检验。`
        : "已打开学习记录接触该概念，尚未完成动手练习。";
  }

  for (const s of relatedSessions) {
    const hasPractice = s.submittedStages.includes("practice");
    const hasTransfer = s.submittedStages.includes("transfer");
    const usedHelp = Boolean(s.externalHelp) || (s.helpCount ?? 0) > 0;
    const rubricStrong = (s.highestRubricLevel ?? 0) >= 2;
    const codeVerified = Boolean(s.hasSuccessfulCodeRun);

    if (hasPractice || hasTransfer || codeVerified) {
      if (usedHelp) {
        if (MASTERY_BAND_ORDER.assisted > MASTERY_BAND_ORDER[computedBand]) {
          computedBand = "assisted";
          evidenceType = "assisted_practice";
          basisSummary =
            "已完成练习提交，但过程中使用了提示/示范或标注了借助外部帮助，按规则计为「能在提示下完成」（不计入独立完成）。";
        }
      } else if (
        hasPractice &&
        hasTransfer &&
        (codeVerified || rubricStrong || s.highestRubricLevel === undefined)
      ) {
        computedBand = "transferable";
        evidenceType = "objective_or_transfer";
        basisSummary = codeVerified
          ? "已独立完成动手练习、通过代码可复算检验并完成迁移情境任务。"
          : "已在无提示下独立完成练习与换情境迁移任务。";
      } else {
        if (MASTERY_BAND_ORDER.independent > MASTERY_BAND_ORDER[computedBand]) {
          computedBand = "independent";
          evidenceType = "independent_practice";
          basisSummary = codeVerified
            ? "已在无提示下独立完成练习并通过代码运行验证。"
            : "已在无提示下独立提交练习作答。";
        }
      }
    }
  }

  // D66 / M3-07 阶梯半衰期（Tiered HLR：14天 -> 30天 -> 60天）：
  // - 首次独立完成练习：14 天
  // - 二次练习巩固（>= 2 个独立练习会话，或独立完成 + 沉淀 >= 1 篇实证私人笔记）：30 天
  // - 迁移情境完成（transferable）：60 天
  const independentSessionCount = relatedSessions.filter((s) => {
    const hasPractice =
      s.submittedStages.includes("practice") ||
      s.submittedStages.includes("transfer") ||
      Boolean(s.hasSuccessfulCodeRun);
    const usedHelp = Boolean(s.externalHelp) || (s.helpCount ?? 0) > 0;
    return hasPractice && !usedHelp;
  }).length;

  let halfLifeDays: number = TIERED_HALF_LIFE_DAYS.initial;
  if (computedBand === "transferable") {
    halfLifeDays = TIERED_HALF_LIFE_DAYS.transferable;
  } else if (
    computedBand === "independent" &&
    (independentSessionCount >= 2 || relatedNotes.length >= 1)
  ) {
    halfLifeDays = TIERED_HALF_LIFE_DAYS.consolidated;
  }

  // 时间衰减检查：距离上次证据超过当前有效半衰期（halfLifeDays）且处于 independent / transferable 时下调 1 档
  let decayed = false;
  let decayReason: string | null = null;
  let bandAfterDecay: MasteryBand = computedBand;
  let nextReviewAt: string | null = null;
  let daysUntilReview: number | null = null;

  if (
    lastEvidenceAt &&
    (computedBand === "independent" || computedBand === "transferable")
  ) {
    const lastMs = new Date(lastEvidenceAt).getTime();
    const elapsedMs = now.getTime() - lastMs;
    const elapsedDays = elapsedMs / (1000 * 60 * 60 * 24);
    nextReviewAt = new Date(
      lastMs + halfLifeDays * 24 * 60 * 60 * 1000,
    ).toISOString();
    daysUntilReview = Math.ceil(halfLifeDays - elapsedDays);
    if (elapsedDays >= halfLifeDays) {
      decayed = true;
      bandAfterDecay = stepDownBand(computedBand);
      decayReason = `距离上次练习已满 ${Math.floor(elapsedDays)} 天（超过当前阶梯半衰期 ${halfLifeDays} 天复习周期），掌握估计由「${MASTERY_BAND_LABELS[computedBand]}」下调为「${MASTERY_BAND_LABELS[bandAfterDecay]}」，完成 3 分钟复习后可恢复并延长半衰期。`;
      basisSummary = `${basisSummary}（${decayReason}）`;
    }
  }

  // 用户手动纠正优先展示，同时保留原推算档位供对照与撤回
  let finalBand = bandAfterDecay;
  let isUserCorrected = false;
  let userOverrideMemoryId: string | null = null;

  if (overrideMemory) {
    const parsedBand = parseOverrideBandFromContent(
      overrideMemory.content ?? overrideMemory.body ?? "",
    );
    if (parsedBand) {
      finalBand = parsedBand;
      isUserCorrected = true;
      userOverrideMemoryId = overrideMemory.id;
      evidenceType = "user_override";
      basisSummary = `你已手动纠正为「${MASTERY_BAND_LABELS[parsedBand]}」（系统按学习记录原推算为「${MASTERY_BAND_LABELS[bandAfterDecay]}」；可在学习记忆或本面板随时恢复系统推算）。`;
    }
  }

  const activeBlockers: ActiveBlockerSignal[] = blockers.map((b) => ({
    id: b.id,
    topic: b.topic,
    body: (b.content ?? b.body ?? "").trim(),
    category: b.category,
    updatedAt: b.updatedAt,
  }));

  const isIndependentOrHigher =
    finalBand === "independent" || finalBand === "transferable";
  const resolvableBlockerIds =
    isIndependentOrHigher && activeBlockers.length > 0
      ? activeBlockers.map((b) => b.id)
      : [];

  return {
    kpId: kp.id,
    title: kp.title,
    domain: kp.domain,
    band: finalBand,
    bandLabel: MASTERY_BAND_LABELS[finalBand],
    computedBand: bandAfterDecay,
    computedBandLabel: MASTERY_BAND_LABELS[bandAfterDecay],
    basisSummary,
    evidenceType,
    lastEvidenceAt,
    halfLifeDays,
    nextReviewAt,
    daysUntilReview,
    decayed,
    decayReason,
    hasActiveBlocker: activeBlockers.length > 0,
    blockerSummary:
      activeBlockers.length > 0
        ? `你在学习记忆中登记了 ${activeBlockers.length} 条相关卡点/问题（${activeBlockers[0]!.topic}）${resolvableBlockerIds.length > 0 ? " · 已达独立完成，可一键消解" : ""}`
        : null,
    activeBlockers,
    resolvableBlockerIds,
    isUserCorrected,
    userOverrideMemoryId,
    disclaimer:
      "掌握估计仅用于学习路径与复习调度参考，附依据且随阶梯半衰期（14/30/60天）动态变化，不等于专业能力认证或专家评价。",
  };
}

export function projectAllKnowledgePointMastery(facts: {
  sessions: SessionFactInput[];
  memories: MemoryFactInput[];
  notes: NoteFactInput[];
  now?: Date;
}): MasteryProjection[] {
  return KNOWLEDGE_POINTS.map((kp) => projectKnowledgePointMastery(kp, facts));
}

export type MasteryDistributionSummary = {
  totalCount: number;
  bandCounts: Record<MasteryBand, number>;
  independentOrHigherCount: number;
  decayedCount: number;
  activeBlockerCount: number;
  resolvableBlockerCount: number;
  userCorrectedCount: number;
};

/**
 * D61 / M2-15 读模型汇总投影（Projection Pattern）：
 * 将全站跨课可复用知识点的五档掌握估计汇总为首页与课程页可直接渲染的统计快照。
 */
export function summarizeMasteryDistribution(
  masteryList: readonly MasteryProjection[],
): MasteryDistributionSummary {
  const bandCounts: Record<MasteryBand, number> = {
    unseen: 0,
    exposed: 0,
    assisted: 0,
    independent: 0,
    transferable: 0,
  };
  let independentOrHigherCount = 0;
  let decayedCount = 0;
  let activeBlockerCount = 0;
  let resolvableBlockerCount = 0;
  let userCorrectedCount = 0;

  for (const m of masteryList) {
    bandCounts[m.band] = (bandCounts[m.band] ?? 0) + 1;
    if (m.band === "independent" || m.band === "transferable") {
      independentOrHigherCount++;
    }
    if (m.decayed) decayedCount++;
    if (m.hasActiveBlocker) activeBlockerCount++;
    if (m.resolvableBlockerIds && m.resolvableBlockerIds.length > 0) {
      resolvableBlockerCount += m.resolvableBlockerIds.length;
    }
    if (m.isUserCorrected) userCorrectedCount++;
  }

  return {
    totalCount: masteryList.length,
    bandCounts,
    independentOrHigherCount,
    decayedCount,
    activeBlockerCount,
    resolvableBlockerCount,
    userCorrectedCount,
  };
}
