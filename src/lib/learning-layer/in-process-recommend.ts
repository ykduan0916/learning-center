import {
  KNOWLEDGE_POINTS,
  findKnowledgePointByIdOrAlias,
  findKnowledgePointsForUnit,
  type KnowledgePoint,
} from "./knowledge-points";
import type { MasteryBand, MasteryProjection } from "./mastery";

export type RecommendTriggerMoment =
  | "step_completed"
  | "blocker_detected"
  | "prerequisite_gap"
  | "review_due"
  | "outcome_completed";

export const TRIGGER_MOMENT_LABELS: Record<RecommendTriggerMoment, string> = {
  step_completed: "完成当前步骤 · 推进下一步",
  blocker_detected: "检测到卡点 · 换一种讲法",
  prerequisite_gap: "先修缺口 · 15分钟补课短讲",
  review_due: "遗忘周期提醒 · 抽题复习",
  outcome_completed: "成果达成 · 下一个进阶方向",
};

export type SanitizedProfileSummary = {
  schemaVersion: "learning-layer/derived-summary-v1";
  generatedAt: string;
  triggerMoment: RecommendTriggerMoment;
  goalTopic: string;
  goalOutcome: string;
  currentUnitId: string | null;
  masterySnapshot: {
    kpId: string;
    title: string;
    band: MasteryBand;
    bandLabel: string;
    evidenceType: string;
    decayed: boolean;
  }[];
  activeBlockerTopics: string[];
  completedMaterialForms: string[];
  candidateMaterials: {
    id: string;
    kpId: string;
    title: string;
    role: string;
    sourceType: string;
  }[];
  excludedPrivateFields: readonly string[];
};

export type InProcessRecommendationItem = {
  id: string;
  moment: RecommendTriggerMoment;
  momentLabel: string;
  kpId: string;
  kpTitle: string;
  title: string;
  actionType:
    | "external_course"
    | "tech_blog"
    | "bridge_lesson"
    | "review_session"
    | "next_outcome";
  actionTypeLabel: string;
  href: string;
  isExternal: boolean;
  locator: string;
  whyNow: string;
};

export const AUTO_RECOMMEND_SETTING_TOPIC = "学习层设置：自动过程推荐";

export const EXCLUDED_PRIVATE_FIELDS = [
  "笔记正文（knowledge_notes.body）",
  "练习与迁移作答原文（learning_sessions.draft.answers）",
  "代码实验源码与输出（learning_sessions.draft.code）",
  "学习记忆详细自述正文（learning_memories.content）",
  "辅导对话原文（tutor_requests / tutor_answers）",
  "账号邮箱与个人身份标识（user.email / user.id）",
] as const;

function sanitizeShortLabel(value: string, maxLen: number): string {
  const cleaned = value
    .replace(/[\r\n]+/g, " ")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[REDACTED_EMAIL]")
    .trim();
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen)}…` : cleaned;
}

/**
 * D58 §7.4.2（方案 B）：构造可自动外发给模型的派生画像摘要。
 * 严格白名单机制：只读取知识点掌握度粗档、卡点所属知识点名称与候选公开材料元数据，
 * 绝不读取或拼接用户的笔记正文、作答原文、代码、记忆正文或邮箱。
 */
export function buildSanitizedProfileSummary(input: {
  goalTopic: string;
  goalOutcome: string;
  currentUnitId?: string | null;
  masteryList: MasteryProjection[];
  completedForms?: string[];
  now?: Date;
}): SanitizedProfileSummary {
  const now = input.now ?? new Date();
  const hasBlocker = input.masteryList.some((m) => m.hasActiveBlocker);
  const hasDecayed = input.masteryList.some((m) => m.decayed);
  const allIndependent =
    input.masteryList.length > 0 &&
    input.masteryList.every(
      (m) => m.band === "independent" || m.band === "transferable",
    );

  const triggerMoment: RecommendTriggerMoment = hasBlocker
    ? "blocker_detected"
    : hasDecayed
      ? "review_due"
      : allIndependent
        ? "outcome_completed"
        : "step_completed";

  // 仅保留存在卡点的标准知识点名称，不附带用户自由输入的记忆正文
  const activeBlockerTopics = input.masteryList
    .filter((m) => m.hasActiveBlocker)
    .map((m) => m.title);

  const candidateMaterials = KNOWLEDGE_POINTS.flatMap((kp) => [
    ...kp.externalMaterials.map((ext) => ({
      id: ext.id,
      kpId: kp.id,
      title: ext.title,
      role: ext.roleLabel,
      sourceType: ext.sourceTypeLabel,
    })),
    ...kp.bridgeLessons.map((b) => ({
      id: `bridge:${b.lessonId}`,
      kpId: kp.id,
      title: b.title,
      role: "平台补课短讲",
      sourceType: "站内补课库",
    })),
  ]);

  return {
    schemaVersion: "learning-layer/derived-summary-v1",
    generatedAt: now.toISOString(),
    triggerMoment,
    goalTopic: sanitizeShortLabel(
      input.goalTopic || "AI Agent 与上下文工程实战",
      80,
    ),
    goalOutcome: sanitizeShortLabel(
      input.goalOutcome ||
        "能独立设计并验证带边界约束、结构化输出与证据溯源的 Agent 工作流",
      140,
    ),
    currentUnitId: input.currentUnitId ?? null,
    masterySnapshot: input.masteryList.map((m) => ({
      kpId: m.kpId,
      title: m.title,
      band: m.band,
      bandLabel: m.bandLabel,
      evidenceType: m.evidenceType,
      decayed: m.decayed,
    })),
    activeBlockerTopics,
    completedMaterialForms: input.completedForms?.length
      ? input.completedForms.map((f) => sanitizeShortLabel(f, 40))
      : ["公开课章节定位带学", "站内动手检验"],
    candidateMaterials,
    excludedPrivateFields: EXCLUDED_PRIVATE_FIELDS,
  };
}

/**
 * 安全守卫：断言序列化后的派生画像摘要中不包含任何私密字符串片段（笔记正文、原答、代码、邮箱等）。
 */
export function assertNoPrivateLeak(
  summary: SanitizedProfileSummary,
  forbiddenSecrets: string[],
): boolean {
  const serialized = JSON.stringify(summary);
  for (const secret of forbiddenSecrets) {
    const trimmed = secret.trim();
    if (trimmed.length >= 4 && serialized.includes(trimmed)) {
      throw new Error(
        `检测到派生画像摘要包含禁止外发的私密字段片段：${trimmed.slice(0, 8)}...`,
      );
    }
  }
  return true;
}

/**
 * D58 §7.3：嵌入学习过程的推荐生成器（兼作模型不可用或用户关闭外发时的确定性本地规则推荐）。
 */
export function generateInProcessRecommendations(input: {
  currentUnitId?: string | null;
  masteryList: MasteryProjection[];
}): InProcessRecommendationItem[] {
  const items: InProcessRecommendationItem[] = [];
  const byKp = new Map(input.masteryList.map((m) => [m.kpId, m]));

  const focusKps: KnowledgePoint[] = input.currentUnitId
    ? findKnowledgePointsForUnit(input.currentUnitId)
    : [];
  const orderedKps = [
    ...focusKps,
    ...KNOWLEDGE_POINTS.filter(
      (kp) => !focusKps.some((f) => f.id === kp.id),
    ),
  ];

  // 1. 卡点触发：换一种讲法（优先推荐图解技术博客 + 平台补课短讲）
  for (const kp of orderedKps) {
    const m = byKp.get(kp.id);
    if (!m?.hasActiveBlocker) continue;
    const alt =
      kp.externalMaterials.find(
        (e) => e.role === "alternative_explanation",
      ) ?? kp.externalMaterials[0];
    if (alt) {
      items.push({
        id: `rec:blocker-alt:${kp.id}`,
        moment: "blocker_detected",
        momentLabel: TRIGGER_MOMENT_LABELS.blocker_detected,
        kpId: kp.id,
        kpTitle: kp.title,
        title: alt.title,
        actionType:
          alt.sourceType === "tech_blog" ? "tech_blog" : "external_course",
        actionTypeLabel: alt.roleLabel,
        href: alt.url,
        isExternal: true,
        locator: alt.locator,
        whyNow: `你在「${kp.title}」登记了未解决卡点；建议先看这份${alt.sourceTypeLabel}（${alt.locator}）换一种讲法突破卡点。`,
      });
    }
    const bridge = kp.bridgeLessons[0];
    if (bridge) {
      items.push({
        id: `rec:blocker-bridge:${kp.id}`,
        moment: "blocker_detected",
        momentLabel: "卡点补缺 · 站内补课短讲",
        kpId: kp.id,
        kpTitle: kp.title,
        title: bridge.title,
        actionType: "bridge_lesson",
        actionTypeLabel: `站内补课库（约 ${bridge.estimatedMinutes} 分钟）`,
        href: `/learn/topics/${bridge.lessonId}`,
        isExternal: false,
        locator: bridge.whenToUse,
        whyNow: `针对「${kp.title}」的卡点，可用站内补课短讲快速过一遍合成正反例，再回到主任务。`,
      });
    }
  }

  // 2. 先修缺口检查：若当前知识点的必要先修尚处于 unseen，优先提示补先修
  for (const kp of focusKps) {
    for (const preId of kp.prerequisiteIds) {
      const preKp = findKnowledgePointByIdOrAlias(preId);
      const preMastery = byKp.get(preId);
      if (preKp && (!preMastery || preMastery.band === "unseen")) {
        const bridge = preKp.bridgeLessons[0];
        items.push({
          id: `rec:prereq:${kp.id}:${preKp.id}`,
          moment: "prerequisite_gap",
          momentLabel: TRIGGER_MOMENT_LABELS.prerequisite_gap,
          kpId: preKp.id,
          kpTitle: preKp.title,
          title: bridge ? bridge.title : preKp.title,
          actionType: "bridge_lesson",
          actionTypeLabel: "先修补课短讲",
          href: bridge
            ? `/learn/topics/${bridge.lessonId}`
            : `/learn/topics/${preKp.unitIds[0] ?? "entity-identity"}`,
          isExternal: false,
          locator: bridge?.whenToUse ?? preKp.summary,
          whyNow: `「${kp.title}」依赖必要先修「${preKp.title}」（当前为未接触）；建议先用 20 分钟补齐该先修边界。`,
        });
      }
    }
  }

  // 3. 遗忘周期到期复习：若存在 decayed === true 的知识点
  for (const kp of orderedKps) {
    const m = byKp.get(kp.id);
    if (!m?.decayed) continue;
    const unitId = kp.unitIds[0] ?? kp.bridgeLessons[0]?.lessonId;
    if (unitId) {
      items.push({
        id: `rec:review:${kp.id}`,
        moment: "review_due",
        momentLabel: TRIGGER_MOMENT_LABELS.review_due,
        kpId: kp.id,
        kpTitle: kp.title,
        title: `3 分钟抽题复习：${kp.title}`,
        actionType: "review_session",
        actionTypeLabel: "到期复习巩固",
        href: `/learn/topics/${unitId}`,
        isExternal: false,
        locator: "直接检验迁移题以恢复独立掌握档位",
        whyNow:
          m.decayReason ??
          `「${kp.title}」距离上次练习已超过 14 天，抽查 1 道变式题即可恢复掌握估计。`,
      });
    }
  }

  // 4. 下一步公开好课定位带学：找到第一个尚未达到 independent 的核心知识点
  const nextTargetKp =
    orderedKps.find((kp) => {
      const m = byKp.get(kp.id);
      return (
        !m ||
        m.band === "unseen" ||
        m.band === "exposed" ||
        m.band === "assisted"
      );
    }) ?? orderedKps[0];

  if (nextTargetKp) {
    const primary = nextTargetKp.externalMaterials[0];
    const m = byKp.get(nextTargetKp.id);
    if (primary) {
      items.push({
        id: `rec:next-step:${nextTargetKp.id}`,
        moment: "step_completed",
        momentLabel: TRIGGER_MOMENT_LABELS.step_completed,
        kpId: nextTargetKp.id,
        kpTitle: nextTargetKp.title,
        title: `${primary.title}（${primary.locator}）`,
        actionType: "external_course",
        actionTypeLabel: primary.roleLabel,
        href: primary.url,
        isExternal: true,
        locator: primary.locator,
        whyNow:
          m?.band === "assisted"
            ? `「${nextTargetKp.title}」当前为「能在提示下完成」；精读原课程 ${primary.locator} 后无提示独立完成一次迁移检验即可晋升。`
            : `按成果路线推进「${nextTargetKp.title}」：先带着问题“${primary.guidedQuestion}”阅读指定章节，再回站内完成动手验证。`,
      });
    }
  }

  return items.slice(0, 4);
}
