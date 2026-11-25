import {
  KNOWLEDGE_POINTS,
  findKnowledgePointByIdOrAlias,
  findKnowledgePointsForUnit,
  type KnowledgePoint,
} from "../learning-layer/knowledge-points";
import {
  MASTERY_OVERRIDE_TOPIC_PREFIX,
  type MasteryProjection,
  type MemoryFactInput,
  type NoteFactInput,
  type SessionFactInput,
} from "../learning-layer/mastery";
import { AUTO_RECOMMEND_SETTING_TOPIC } from "../learning-layer/in-process-recommend";
import { CUSTOM_SLICE_TOPIC_PREFIX } from "../learning-layer/course-engine";
import {
  compileMultiModalCognitiveDiffChain,
  normalizeSubject,
  type WorkingFactNode,
} from "./cognitive-diff-canvas";

export type HyMemoryLayer =
  | "l0_basic_info"
  | "l1_raw"
  | "l2_fact"
  | "l3_summary"
  | "l4_identity"
  | "l5_knowledge"
  | "l6_schema"
  | "l7_intention"
  | "working_experience";

/**
 * 创新点 2：教学脚手架感知的五态消解状态机（Scaffolding-Aware Epistemic Status）
 * - shadow: 待确认假设候选（hypothesis + pending），不直接作外部推荐依据
 * - active: 当前生效的卡点或已确认掌握事实
 * - assisted_progress: 【原创中间态】借力提示/示范通过练习（helpCount > 0 || externalHelp），不抹除原卡点，防止“虚假掌握”
 * - superseded: 已被无提示独立攻克的新版本事实取代（保留在 EVOLVE 演化链上供历史溯源）
 * - negated: 被用户显式否定或要求遗忘（触发级联遗忘重算）
 */
export type HyMemoryStatus =
  | "active"
  | "assisted_progress"
  | "superseded"
  | "negated"
  | "shadow";

export const HY_STATUS_LABELS: Record<HyMemoryStatus, string> = {
  active: "ACTIVE · 当前有效",
  assisted_progress: "ASSISTED_PROGRESS · 借力突破（待无提示复现）",
  superseded: "SUPERSEDED · 已被新版本攻克取代",
  negated: "NEGATED · 已显式否定/遗忘",
  shadow: "SHADOW · 待确认假设候选",
};

export type HyUpdateType =
  | "override"
  | "supplement"
  | "temporal"
  | "negate"
  | "conflict";

export type EvidenceReference = {
  kind:
    | "l1_submission"
    | "l1_code_run"
    | "l1_note"
    | "l1_tutor"
    | "user_memory";
  id: string;
  summary: string;
  href: string;
};

export type VersionedLearningFact = {
  nodeId: string;
  layer: HyMemoryLayer;
  subject: string;
  kpId: string;
  kpTitle: string;
  domain: string;
  category: string;
  content: string;
  speculate: string | null;
  status: HyMemoryStatus;
  statusLabel: string;
  updateType: HyUpdateType | null;
  supersedes: string[];
  supersededBy: string | null;
  isLatest: boolean;
  scaffoldingUsed: boolean;
  accessCount: number;
  lastAccessedAt: string;
  createdAt: string;
  updatedAt: string;
  evidenceRefs: EvidenceReference[];
};

export type ReusableExperienceCard = {
  experienceId: string;
  kpId: string;
  kpTitle: string;
  domain: string;
  task: string;
  searchKeys: string[];
  solution: string;
  boundaryEnvs: string;
  sourceFactIds: string[];
  confidence: number;
  accessCount: number;
  lastAccessedAt: string;
  updatedAt: string;
};

export type FactEvolutionChain = {
  kpId: string;
  kpTitle: string;
  domain: string;
  subject: string;
  currentStatus: HyMemoryStatus;
  currentStatusLabel: string;
  nodes: VersionedLearningFact[];
  derivedExperience: ReusableExperienceCard | null;
};

export const HY_ACCESS_BUMP_TOPIC_PREFIX = "记忆提取强化：";
export const HY_NEGATED_TOPIC_PREFIX = "认知画像遗忘：";

function isInternalSystemTopic(topic: string): boolean {
  const t = topic.trim();
  return (
    t.startsWith(MASTERY_OVERRIDE_TOPIC_PREFIX) ||
    t.startsWith(CUSTOM_SLICE_TOPIC_PREFIX) ||
    t.startsWith(HY_ACCESS_BUMP_TOPIC_PREFIX) ||
    t.startsWith(HY_NEGATED_TOPIC_PREFIX) ||
    t === AUTO_RECOMMEND_SETTING_TOPIC
  );
}

/**
 * 解析存储在 learning_memories 中的提取强化计数（accessCount, lastAccessedAt）
 */
export function parseAccessBumpRegistry(
  memories: readonly MemoryFactInput[],
): Map<string, { accessCount: number; lastAccessedAt: string }> {
  const map = new Map<string, { accessCount: number; lastAccessedAt: string }>();
  for (const m of memories) {
    if (!m.topic.startsWith(HY_ACCESS_BUMP_TOPIC_PREFIX)) continue;
    const targetKey = m.topic.slice(HY_ACCESS_BUMP_TOPIC_PREFIX.length).trim();
    const raw = (m.body ?? m.content ?? "").trim();
    try {
      const parsed = JSON.parse(raw) as {
        accessCount?: number;
        lastAccessedAt?: string;
      };
      if (targetKey && typeof parsed.accessCount === "number") {
        map.set(targetKey, {
          accessCount: Math.max(1, Math.floor(parsed.accessCount)),
          lastAccessedAt: parsed.lastAccessedAt ?? m.updatedAt,
        });
      }
    } catch {
      const match = raw.match(/accessCount=(\d+)/);
      if (targetKey && match) {
        map.set(targetKey, {
          accessCount: Math.max(1, Number(match[1])),
          lastAccessedAt: m.updatedAt,
        });
      }
    }
  }
  return map;
}

/**
 * 解析被用户显式标记为 NEGATED / 要求遗忘的目标 ID 或主题集合
 */
export function parseNegatedTargets(
  memories: readonly (MemoryFactInput & { lifecycle?: string })[],
): Set<string> {
  const negated = new Set<string>();
  for (const m of memories) {
    const body = (m.body ?? m.content ?? "").trim();
    if (
      m.topic.startsWith(HY_NEGATED_TOPIC_PREFIX) &&
      m.lifecycle !== "inactive"
    ) {
      const target = m.topic.slice(HY_NEGATED_TOPIC_PREFIX.length).trim();
      if (target) negated.add(target.toLowerCase());
      if (body) negated.add(body.toLowerCase());
    }
    if (body.includes("【已否定/遗忘】")) {
      negated.add(m.id.toLowerCase());
      negated.add(m.topic.trim().toLowerCase());
    }
  }
  return negated;
}

function matchKnowledgePointForMemory(
  mem: MemoryFactInput,
): KnowledgePoint {
  const text = `${mem.topic} ${mem.body ?? mem.content ?? ""}`.toLowerCase();
  const exact = findKnowledgePointByIdOrAlias(mem.topic.trim());
  if (exact) return exact;
  const matched = KNOWLEDGE_POINTS.find(
    (kp) =>
      text.includes(kp.title.toLowerCase()) ||
      kp.aliases.some((a) => a.length >= 2 && text.includes(a.toLowerCase())),
  );
  return (
    matched ??
    findKnowledgePointByIdOrAlias("kp:agent-task-boundary") ??
    KNOWLEDGE_POINTS[0]!
  );
}

/**
 * 为已独立攻克的知识点自动提炼带 `searchKeys`（多键索引）与 `boundaryEnvs`（适用边界条件）的 ReusableExperienceCard。
 */
export function synthesizeReusableExperience(params: {
  kp: KnowledgePoint;
  sourceFactIds: string[];
  accessCount: number;
  lastAccessedAt: string;
  updatedAt: string;
  sessions?: readonly SessionFactInput[];
}): ReusableExperienceCard {
  const { kp } = params;
  const unitId =
    kp.unitIds[0] ?? kp.bridgeLessons[0]?.lessonId ?? "agent-boundary";
  const diff = compileMultiModalCognitiveDiffChain({
    unitId,
    kp,
    sessions: params.sessions,
  });
  const finalDelta =
    diff.steps[2]?.slotDeltas[0] ?? diff.steps[1]?.slotDeltas[0];

  const searchKeys = Array.from(
    new Set([
      kp.title,
      kp.id,
      kp.domain,
      ...kp.aliases.slice(0, 4),
      kp.verificationLabel,
    ]),
  ).filter((k) => k.trim().length >= 2);

  return {
    experienceId: `exp:${kp.id}`,
    kpId: kp.id,
    kpTitle: kp.title,
    domain: kp.domain,
    task: `在「${kp.domain}」及相关跨领域任务中核验并执行「${kp.title}」`,
    searchKeys,
    solution: finalDelta
      ? `${finalDelta.deltaSummary}（标准做法：${finalDelta.afterValue}）`
      : `${diff.breakthroughSummary}`,
    boundaryEnvs: `【适用前提】当涉及 ${kp.aliases.slice(0, 3).join(" / ") || kp.title} 的跨源对齐、归因或决策时适用；【反例边界】${
      finalDelta
        ? `严禁退回「${finalDelta.beforeValue}」的未隔离形态`
        : `需通过「${kp.verificationLabel}」检验，不可仅凭单方局部样本下结论`
    }。`,
    sourceFactIds: params.sourceFactIds,
    confidence: 0.92,
    accessCount: Math.max(1, params.accessCount),
    lastAccessedAt: params.lastAccessedAt,
    updatedAt: params.updatedAt,
  };
}

/**
 * 创新点 2 核心实现：System 1 教学脚手架感知消解器（Scaffolding-Aware Epistemic Reconciler）。
 *
 * 将用户的学习记忆（learning_memories）、学习会话（sessions）、私人笔记（notes）与掌握度投影（masteryList）
 * 消解为带 5 态生命周期（SHADOW / ACTIVE / ASSISTED_PROGRESS / SUPERSEDED / NEGATED）、
 * 双向版本演化指针（supersedes <-> supersededBy）与双向互链（WorkingFact <-> ReusableExperience）的完整认知结构。
 */
export function reconcileSystem1MemoryTrack(params: {
  memories: readonly (MemoryFactInput & {
    confirmation?: string;
    lifecycle?: string;
    nature?: string;
  })[];
  sessions: readonly SessionFactInput[];
  notes: readonly NoteFactInput[];
  masteryList: readonly MasteryProjection[];
  workingFacts?: readonly WorkingFactNode[];
}): {
  versionedFacts: VersionedLearningFact[];
  evolutionChains: FactEvolutionChain[];
  experiences: ReusableExperienceCard[];
} {
  const accessRegistry = parseAccessBumpRegistry(params.memories);
  const negatedTargets = parseNegatedTargets(params.memories);

  const visibleMemories = params.memories.filter(
    (m) => !isInternalSystemTopic(m.topic),
  );

  // 按 kpId 聚合演化链
  const chainsByKp = new Map<string, FactEvolutionChain>();

  function ensureChain(kp: KnowledgePoint): FactEvolutionChain {
    const existing = chainsByKp.get(kp.id);
    if (existing) return existing;
    const created: FactEvolutionChain = {
      kpId: kp.id,
      kpTitle: kp.title,
      domain: kp.domain,
      subject: normalizeSubject(kp.id),
      currentStatus: "active",
      currentStatusLabel: HY_STATUS_LABELS.active,
      nodes: [],
      derivedExperience: null,
    };
    chainsByKp.set(kp.id, created);
    return created;
  }

  // 1. 先处理显式保存在 learning_memories 中的记录
  for (const mem of visibleMemories) {
    const kp = matchKnowledgePointForMemory(mem);
    const chain = ensureChain(kp);
    const body = (mem.body ?? mem.content ?? "").trim();
    const isResolvedInBody =
      body.includes("【已消解】") || mem.lifecycle === "inactive";
    const isNegated =
      body.includes("【已否定/遗忘】") ||
      negatedTargets.has(mem.id.toLowerCase()) ||
      negatedTargets.has(mem.topic.trim().toLowerCase()) ||
      negatedTargets.has(kp.id.toLowerCase());
    const isPending = mem.confirmation === "pending";

    const mastery = params.masteryList.find((m) => m.kpId === kp.id);
    const isAssistedNow = mastery?.band === "assisted";
    const isIndependentNow =
      mastery?.band === "independent" || mastery?.band === "transferable";

    const bump =
      accessRegistry.get(mem.id) ??
      accessRegistry.get(kp.id) ?? {
        accessCount: isIndependentNow ? 2 : 1,
        lastAccessedAt: mem.updatedAt,
      };

    const unitId =
      kp.unitIds[0] ?? kp.bridgeLessons[0]?.lessonId ?? "agent-boundary";

    let status: HyMemoryStatus = "active";
    if (isNegated) {
      status = "negated";
    } else if (isPending) {
      status = "shadow";
    } else if (
      (mem.category === "blocker" || mem.category === "question") &&
      (isResolvedInBody || isIndependentNow)
    ) {
      status = "superseded";
    }

    const baseFactId = `l2:${mem.id}`;
    const baseFact: VersionedLearningFact = {
      nodeId: baseFactId,
      layer:
        mem.category === "next_step"
          ? "l7_intention"
          : mem.category === "explanation" || mem.category === "preference"
            ? "l2_fact"
            : "l2_fact",
      subject: chain.subject,
      kpId: kp.id,
      kpTitle: kp.title,
      domain: kp.domain,
      category: mem.category,
      content: body.replace(/\n?【已消解】.*$/s, "").trim(),
      speculate:
        status === "shadow"
          ? "系统在学习流中捕获的待确认假设，未经用户确认前不直接用于外部推荐"
          : null,
      status,
      statusLabel: HY_STATUS_LABELS[status],
      updateType: null,
      supersedes: [],
      supersededBy: null,
      isLatest: status !== "superseded",
      scaffoldingUsed: false,
      accessCount: bump.accessCount,
      lastAccessedAt: bump.lastAccessedAt,
      createdAt: mem.updatedAt,
      updatedAt: mem.updatedAt,
      evidenceRefs: [
        {
          kind: "user_memory",
          id: mem.id,
          summary: `学习记忆记录（${mem.topic}）`,
          href: `/memory?record=${encodeURIComponent(mem.id)}`,
        },
        {
          kind: "l1_submission",
          id: unitId,
          summary: `关联课程单元：${unitId}`,
          href: `/learn/topics/${encodeURIComponent(unitId)}`,
        },
      ],
    };

    chain.nodes.push(baseFact);

    // 教学脚手架感知状态机分支 A：如果这是卡点且当前处于 assisted（使用了提示），生成 ASSISTED_PROGRESS 借力中间态节点（SUPPLEMENT），原卡点绝不被抹除！
    if (
      (mem.category === "blocker" || mem.category === "question") &&
      !isNegated &&
      !isPending &&
      isAssistedNow &&
      !isResolvedInBody
    ) {
      const assistedNodeId = `l2:assisted:${mem.id}`;
      chain.nodes.push({
        nodeId: assistedNodeId,
        layer: "l2_fact",
        subject: chain.subject,
        kpId: kp.id,
        kpTitle: kp.title,
        domain: kp.domain,
        category: "blocker",
        content: `【借力突破中间态】已在提示或示范辅助下跑通「${kp.title}」练习，但因使用了教学脚手架（helpCount > 0），原卡点尚未正式 SUPERSEDE，待无提示独立复现后消解。`,
        speculate: "脚手架辅助通过不等于独立掌握（防虚假掌握门控生效）",
        status: "assisted_progress",
        statusLabel: HY_STATUS_LABELS.assisted_progress,
        updateType: "supplement",
        supersedes: [],
        supersededBy: null,
        isLatest: true,
        scaffoldingUsed: true,
        accessCount: bump.accessCount,
        lastAccessedAt: bump.lastAccessedAt,
        createdAt: mem.updatedAt,
        updatedAt: mem.updatedAt,
        evidenceRefs: baseFact.evidenceRefs,
      });
    }

    // 教学脚手架感知状态机分支 B：如果卡点已被消解或该知识点已达无提示独立完成（independent/transferable），构建正式的 SUPERSEDE 演化后继节点！
    if (status === "superseded") {
      const masteryNodeId = `l2:mastery:${mem.id}`;
      baseFact.supersededBy = masteryNodeId;
      baseFact.isLatest = false;

      const masteryFact: VersionedLearningFact = {
        nodeId: masteryNodeId,
        layer: "l2_fact",
        subject: chain.subject,
        kpId: kp.id,
        kpTitle: kp.title,
        domain: kp.domain,
        category: "explanation",
        content: `【实证攻克 · SUPERSEDE】已脱离教学脚手架独立攻克「${kp.title}」历史卡点，通过「${kp.verificationLabel}」核验并沉淀可复用解题经验卡。`,
        speculate: null,
        status: "active",
        statusLabel: HY_STATUS_LABELS.active,
        updateType: "override",
        supersedes: [baseFactId],
        supersededBy: null,
        isLatest: true,
        scaffoldingUsed: false,
        accessCount: Math.max(2, bump.accessCount),
        lastAccessedAt: mastery?.lastEvidenceAt ?? bump.lastAccessedAt,
        createdAt: mem.updatedAt,
        updatedAt: mastery?.lastEvidenceAt ?? mem.updatedAt,
        evidenceRefs: [
          ...baseFact.evidenceRefs,
          {
            kind: "l1_code_run",
            id: `verify:${kp.id}`,
            summary: `实证核验通过：${kp.verificationLabel}`,
            href: `/learn/topics/${encodeURIComponent(unitId)}`,
          },
        ],
      };
      chain.nodes.push(masteryFact);
    }
  }

  // 2. 将会话与笔记中有实证学习足迹（exposed / assisted / independent / transferable）但尚未显式写 memory 的知识点也纳入认知轨迹
  for (const m of params.masteryList) {
    if (m.band === "unseen") continue;
    const kp = findKnowledgePointByIdOrAlias(m.kpId);
    if (!kp) continue;
    if (negatedTargets.has(kp.id.toLowerCase())) continue;

    const chain = ensureChain(kp);
    const unitId =
      kp.unitIds[0] ?? kp.bridgeLessons[0]?.lessonId ?? "agent-boundary";
    const bump = accessRegistry.get(kp.id) ?? {
      accessCount:
        m.band === "transferable" ? 3 : m.band === "independent" ? 2 : 1,
      lastAccessedAt: m.lastEvidenceAt ?? "2026-11-25T06:00:00.000Z",
    };

    if (chain.nodes.length === 0) {
      const initialId = `l2:session-init:${kp.id}`;
      const isAssisted = m.band === "assisted";
      const isIndependent =
        m.band === "independent" || m.band === "transferable";

      if (isAssisted) {
        chain.nodes.push({
          nodeId: initialId,
          layer: "l2_fact",
          subject: chain.subject,
          kpId: kp.id,
          kpTitle: kp.title,
          domain: kp.domain,
          category: "blocker",
          content: `在「${kp.title}」练习中借助提示完成了初步尝试（${m.basisSummary}），尚未脱离提示独立复现。`,
          speculate: "脚手架辅助完成，保持 ASSISTED_PROGRESS 中间态",
          status: "assisted_progress",
          statusLabel: HY_STATUS_LABELS.assisted_progress,
          updateType: "supplement",
          supersedes: [],
          supersededBy: null,
          isLatest: true,
          scaffoldingUsed: true,
          accessCount: bump.accessCount,
          lastAccessedAt: bump.lastAccessedAt,
          createdAt: bump.lastAccessedAt,
          updatedAt: bump.lastAccessedAt,
          evidenceRefs: [
            {
              kind: "l1_submission",
              id: `session:${unitId}`,
              summary: m.basisSummary,
              href: `/learn/topics/${encodeURIComponent(unitId)}`,
            },
          ],
        });
      } else if (isIndependent) {
        const v1Id = `l2:pre:${kp.id}`;
        const v2Id = `l2:mastered:${kp.id}`;
        chain.nodes.push(
          {
            nodeId: v1Id,
            layer: "l2_fact",
            subject: chain.subject,
            kpId: kp.id,
            kpTitle: kp.title,
            domain: kp.domain,
            category: "blocker",
            content: `初学「${kp.title}」时的边界核验点：需厘清 ${kp.verificationLabel} 的前提与反例。`,
            speculate: null,
            status: "superseded",
            statusLabel: HY_STATUS_LABELS.superseded,
            updateType: null,
            supersedes: [],
            supersededBy: v2Id,
            isLatest: false,
            scaffoldingUsed: false,
            accessCount: 1,
            lastAccessedAt: bump.lastAccessedAt,
            createdAt: bump.lastAccessedAt,
            updatedAt: bump.lastAccessedAt,
            evidenceRefs: [
              {
                kind: "l1_submission",
                id: `init:${unitId}`,
                summary: `初次接触单元 ${unitId}`,
                href: `/learn/topics/${encodeURIComponent(unitId)}`,
              },
            ],
          },
          {
            nodeId: v2Id,
            layer: "l2_fact",
            subject: chain.subject,
            kpId: kp.id,
            kpTitle: kp.title,
            domain: kp.domain,
            category: "explanation",
            content: `已在无提示下独立完成「${kp.title}」实证检验（${m.basisSummary}，当前阶梯半衰期 ${m.halfLifeDays} 天）。`,
            speculate: null,
            status: "active",
            statusLabel: HY_STATUS_LABELS.active,
            updateType: "override",
            supersedes: [v1Id],
            supersededBy: null,
            isLatest: true,
            scaffoldingUsed: false,
            accessCount: bump.accessCount,
            lastAccessedAt: bump.lastAccessedAt,
            createdAt: bump.lastAccessedAt,
            updatedAt: bump.lastAccessedAt,
            evidenceRefs: [
              {
                kind: "l1_submission",
                id: `mastery:${unitId}`,
                summary: m.basisSummary,
                href: `/learn/topics/${encodeURIComponent(unitId)}`,
              },
            ],
          },
        );
      } else {
        chain.nodes.push({
          nodeId: initialId,
          layer: "l2_fact",
          subject: chain.subject,
          kpId: kp.id,
          kpTitle: kp.title,
          domain: kp.domain,
          category: "question",
          content: `已阅读接触「${kp.title}」（${m.basisSummary}），待提交无提示练习升级为独立掌握。`,
          speculate: null,
          status: "active",
          statusLabel: HY_STATUS_LABELS.active,
          updateType: null,
          supersedes: [],
          supersededBy: null,
          isLatest: true,
          scaffoldingUsed: false,
          accessCount: bump.accessCount,
          lastAccessedAt: bump.lastAccessedAt,
          createdAt: bump.lastAccessedAt,
          updatedAt: bump.lastAccessedAt,
          evidenceRefs: [
            {
              kind: "l1_note",
              id: `read:${unitId}`,
              summary: m.basisSummary,
              href: `/learn/topics/${encodeURIComponent(unitId)}`,
            },
          ],
        });
      }
    }
  }

  // 3. 汇总演化链状态并提炼 ReusableExperienceCard（与 WorkingFact / L2 双向互链）
  const versionedFacts: VersionedLearningFact[] = [];
  const experiences: ReusableExperienceCard[] = [];
  const evolutionChains: FactEvolutionChain[] = [];

  for (const chain of chainsByKp.values()) {
    if (chain.nodes.length === 0) continue;
    const latestNode =
      [...chain.nodes].reverse().find((n) => n.isLatest) ??
      chain.nodes[chain.nodes.length - 1]!;
    chain.currentStatus = latestNode.status;
    chain.currentStatusLabel = HY_STATUS_LABELS[latestNode.status];

    const mastery = params.masteryList.find((m) => m.kpId === chain.kpId);
    const hasSupersededResolution = chain.nodes.some(
      (n) => n.status === "superseded",
    );
    const isIndependentOrResolved =
      mastery?.band === "independent" ||
      mastery?.band === "transferable" ||
      hasSupersededResolution;

    if (isIndependentOrResolved && latestNode.status !== "negated") {
      const kp =
        findKnowledgePointByIdOrAlias(chain.kpId) ?? KNOWLEDGE_POINTS[0]!;
      const relatedWfIds = (params.workingFacts ?? [])
        .filter((wf) => wf.kpId === chain.kpId)
        .map((wf) => wf.factId);
      const sourceFactIds = Array.from(
        new Set([
          ...chain.nodes.map((n) => n.nodeId),
          ...relatedWfIds,
        ]),
      );
      const exp = synthesizeReusableExperience({
        kp,
        sourceFactIds,
        accessCount: latestNode.accessCount,
        lastAccessedAt: latestNode.lastAccessedAt,
        updatedAt: latestNode.updatedAt,
        sessions: params.sessions,
      });
      chain.derivedExperience = exp;
      experiences.push(exp);
    }

    versionedFacts.push(...chain.nodes);
    evolutionChains.push(chain);
  }

  return {
    versionedFacts,
    evolutionChains,
    experiences,
  };
}
