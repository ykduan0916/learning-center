import { randomUUID } from "node:crypto";
import { z } from "zod";
import { pool } from "../db";
import { readProfile, ProfileError } from "../profiles";
import { readCatalog } from "../knowledge/store";
import { extractPublicLinksFromNode } from "../knowledge/public-links";
import { readMemories, mutateMemory } from "../memory/store";
import {
  KNOWLEDGE_POINTS,
  KNOWLEDGE_AUDIT_CANDIDATES,
  findKnowledgePointByIdOrAlias,
  type KnowledgePoint,
  type KnowledgeAuditCandidate,
} from "./knowledge-points";
import {
  MASTERY_BAND_LABELS,
  MASTERY_OVERRIDE_TOPIC_PREFIX,
  projectAllKnowledgePointMastery,
  type MasteryBand,
  type MasteryProjection,
  type SessionFactInput,
} from "./mastery";
import {
  AI_AGENT_OUTCOME_SLICE,
  evaluateOutcomeSliceProgress,
  getOutcomeSliceForUnit,
  type OutcomeSliceSpec,
} from "./agent-slice";
import {
  AUTO_RECOMMEND_SETTING_TOPIC,
  assertNoPrivateLeak,
  buildSanitizedProfileSummary,
  generateInProcessRecommendations,
  type InProcessRecommendationItem,
  type SanitizedProfileSummary,
} from "./in-process-recommend";
import {
  CUSTOM_SLICE_TOPIC_PREFIX,
  listAllOutcomeSlicesForUser,
  parseCustomOutcomeSlicesFromMemories,
  synthesizeCustomOutcomeSlice,
} from "./course-engine";
import {
  buildOpenLearnerProfileBoard,
  synthesizeInFlowMemoryCandidates,
  type InFlowMemoryCandidate,
  type OpenLearnerProfileBoard,
} from "./memory-closed-loop";
import {
  HY_ACCESS_BUMP_TOPIC_PREFIX,
  HY_NEGATED_TOPIC_PREFIX,
  buildHyCognitiveMemorySystemView,
  parseAccessBumpRegistry,
  type HyCognitiveMemorySystemView,
} from "../memory/hy-architecture";

export const learningLayerMutationSchema = z.discriminatedUnion("type", [
  z
    .object({
      type: z.literal("override_mastery"),
      kpId: z.string().min(1).max(120),
      band: z.enum([
        "unseen",
        "exposed",
        "assisted",
        "independent",
        "transferable",
        "reset",
      ]),
      reason: z.string().max(400).optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal("set_auto_recommend"),
      enabled: z.boolean(),
    })
    .strict(),
  z
    .object({
      type: z.literal("generate_custom_slice"),
      topic: z.string().min(2).max(160),
      outcome: z.string().max(300).optional(),
      externalUrl: z.string().max(400).optional(),
      domainId: z.string().max(80).optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal("remove_custom_slice"),
      sliceId: z.string().min(1).max(160),
    })
    .strict(),
  z
    .object({
      type: z.literal("capture_memory_candidate"),
      category: z.enum([
        "blocker",
        "explanation",
        "question",
        "next_step",
        "preference",
      ]),
      topic: z.string().min(1).max(120),
      body: z.string().min(1).max(4000),
      confirmation: z.enum(["confirmed", "pending"]).optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal("resolve_blocker"),
      memoryId: z.string().uuid(),
      resolutionNote: z.string().max(400).optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal("confirm_pending_memory"),
      memoryId: z.string().uuid(),
    })
    .strict(),
  z
    .object({
      type: z.literal("evolve_cognitive_profile"),
    })
    .strict(),
  z
    .object({
      type: z.literal("bump_memory_access"),
      targetId: z.string().min(1).max(160),
    })
    .strict(),
  z
    .object({
      type: z.literal("negate_cognitive_node"),
      targetId: z.string().min(1).max(160),
      reason: z.string().max(400).optional(),
    })
    .strict(),
]);

export type LearningLayerMutation = z.infer<typeof learningLayerMutationSchema>;

export type LearningLayerView = {
  slice: OutcomeSliceSpec;
  sliceProgress: ReturnType<typeof evaluateOutcomeSliceProgress>;
  currentSliceContext: ReturnType<typeof getOutcomeSliceForUnit>;
  customSlices: OutcomeSliceSpec[];
  allSlices: OutcomeSliceSpec[];
  knowledgePoints: readonly KnowledgePoint[];
  auditCandidates: readonly KnowledgeAuditCandidate[];
  masteryList: MasteryProjection[];
  inProcessRecommendations: InProcessRecommendationItem[];
  sanitizedSummary: SanitizedProfileSummary;
  autoRecommendEnabled: boolean;
  inFlowMemoryCandidates: InFlowMemoryCandidate[];
  openLearnerBoard: OpenLearnerProfileBoard;
  hyCognitiveSystem: HyCognitiveMemorySystemView;
};

async function readSessionFacts(userId: string): Promise<{
  sessions: SessionFactInput[];
  privateAnswerSecrets: string[];
}> {
  const rows = (
    await pool.query(
      `SELECT s.id, s.archived, s.stage, s.updated_at, s.draft,
        t.unit_id,
        (SELECT coalesce(jsonb_agg(DISTINCT x.stage),'[]'::jsonb)
         FROM learning_submissions x WHERE x.user_id=s.user_id AND x.session_id=s.id) AS submitted_stages,
        (SELECT count(*)::int
         FROM learning_help h WHERE h.user_id=s.user_id AND h.session_id=s.id) AS help_count,
        (SELECT EXISTS(
           SELECT 1 FROM learning_code_runs c
           WHERE c.user_id=s.user_id AND c.session_id=s.id AND (c.report->>'ok')='true'
         )) AS has_code_ok,
        (SELECT max(r.level)::int
         FROM learning_self_reviews r WHERE r.user_id=s.user_id AND r.session_id=s.id) AS max_rubric
       FROM learning_sessions s
       JOIN teaching_snapshots t ON t.id=s.snapshot_id
       WHERE s.user_id=$1
       ORDER BY s.updated_at DESC`,
      [userId],
    )
  ).rows;

  const privateAnswerSecrets: string[] = [];
  const sessions: SessionFactInput[] = rows.map((r) => {
    const draft = r.draft ?? {};
    if (draft.answers && typeof draft.answers === "object") {
      for (const val of Object.values(draft.answers)) {
        if (typeof val === "string" && val.trim().length >= 8) {
          privateAnswerSecrets.push(val.trim());
        }
      }
    }
    if (
      draft.code &&
      typeof draft.code === "object" &&
      typeof draft.code.source === "string" &&
      draft.code.source.trim().length >= 8
    ) {
      privateAnswerSecrets.push(draft.code.source.trim());
    }
    return {
      id: r.id,
      unitId: r.unit_id,
      stage: r.stage,
      submittedStages: Array.isArray(r.submitted_stages)
        ? r.submitted_stages
        : [],
      externalHelp: Boolean(draft.externalHelp),
      helpCount: Number(r.help_count ?? 0),
      hasSuccessfulCodeRun: Boolean(r.has_code_ok),
      highestRubricLevel:
        r.max_rubric === null || r.max_rubric === undefined
          ? null
          : Number(r.max_rubric),
      updatedAt:
        r.updated_at instanceof Date
          ? r.updated_at.toISOString()
          : String(r.updated_at),
      archived: Boolean(r.archived),
    };
  });

  return { sessions, privateAnswerSecrets };
}

export async function readLearningLayerView(
  userId: string,
  options?: { unitId?: string | null },
): Promise<LearningLayerView> {
  const [profileRecord, memoryCatalog, knowledgeCatalog, sessionData] =
    await Promise.all([
      readProfile(userId),
      readMemories(userId),
      readCatalog(userId),
      readSessionFacts(userId),
    ]);

  const memories = memoryCatalog.records.map((m) => ({
    id: m.id,
    category: m.category,
    topic: m.topic,
    body: m.body,
    effective: m.effective,
    confirmation: m.confirmation,
    lifecycle: m.lifecycle,
    updatedAt: m.updatedAt,
  }));

  const notes = knowledgeCatalog.nodes.flatMap((n) => {
    const links = extractPublicLinksFromNode({
      originLessonId: n.originLessonId,
      sources: n.sourceRefs ?? [],
    });
    if (!links.length) {
      return [
        {
          id: n.id,
          title: n.title,
          originLessonId: n.originLessonId ?? null,
          hasBody: n.noteLength > 0,
          updatedAt: n.updatedAt,
        },
      ];
    }
    return links.map((l) => ({
      id: n.id,
      title: n.title,
      originLessonId: l.unitId,
      hasBody: n.noteLength > 0 || Boolean(l.sourceId),
      updatedAt: n.updatedAt,
    }));
  });

  const masteryList = projectAllKnowledgePointMastery({
    sessions: sessionData.sessions,
    memories,
    notes,
  });

  const autoSettingMem = memoryCatalog.records.find(
    (m) => m.effective && m.topic === AUTO_RECOMMEND_SETTING_TOPIC,
  );
  const autoRecommendEnabled = autoSettingMem
    ? !autoSettingMem.body.includes("disabled")
    : true;

  const sanitizedSummary = buildSanitizedProfileSummary({
    goalTopic: profileRecord.profile.goal.topic,
    goalOutcome: profileRecord.profile.goal.outcome,
    currentUnitId: options?.unitId ?? null,
    masteryList,
  });

  // 执行白名单安全断言：确保没有任何记忆正文或作答原文进入派生摘要
  const privateMemories = memoryCatalog.records
    .map((m) => m.body.trim())
    .filter((b) => b.length >= 12);
  assertNoPrivateLeak(sanitizedSummary, [
    ...privateMemories,
    ...sessionData.privateAnswerSecrets,
  ]);

  const inProcessRecommendations = generateInProcessRecommendations({
    currentUnitId: options?.unitId ?? null,
    masteryList,
  });

  const customSlices = parseCustomOutcomeSlicesFromMemories(memories);
  const allSlices = listAllOutcomeSlicesForUser(memories);

  const currentSliceContext = options?.unitId
    ? getOutcomeSliceForUnit(options.unitId)
    : {
        slice: AI_AGENT_OUTCOME_SLICE,
        currentStep: evaluateOutcomeSliceProgress(masteryList, AI_AGENT_OUTCOME_SLICE).nextRecommendedStep,
        knowledgePoints: AI_AGENT_OUTCOME_SLICE.requiredKpIds
          .map((id) => findKnowledgePointByIdOrAlias(id))
          .filter((k): k is KnowledgePoint => k !== null),
      };
  const activeSlice = currentSliceContext?.slice ?? AI_AGENT_OUTCOME_SLICE;
  const sliceProgress = evaluateOutcomeSliceProgress(masteryList, activeSlice);

  const inFlowMemoryCandidates = synthesizeInFlowMemoryCandidates({
    unitId: options?.unitId ?? "agent-boundary",
    masteryList,
    memories,
  });

  const openLearnerBoard = buildOpenLearnerProfileBoard({
    profile: {
      background: profileRecord.profile.background,
      weeklyMinutes: profileRecord.profile.weeklyMinutes,
      goal: profileRecord.profile.goal,
    },
    masteryList,
    memories,
  });

  const hyCognitiveSystem = buildHyCognitiveMemorySystemView({
    unitId: options?.unitId ?? "agent-boundary",
    sessions: sessionData.sessions,
    memories,
    notes,
    masteryList,
    profileGoalTopic: profileRecord.profile.goal.topic,
    profileWeeklyMinutes: profileRecord.profile.weeklyMinutes,
    selfFamiliarityLabel:
      openLearnerBoard.selfReportVsEmpirical.selfFamiliarityLabel,
  });

  return {
    slice: activeSlice,
    sliceProgress,
    currentSliceContext,
    customSlices,
    allSlices,
    knowledgePoints: KNOWLEDGE_POINTS,
    auditCandidates: KNOWLEDGE_AUDIT_CANDIDATES,
    masteryList,
    inProcessRecommendations,
    sanitizedSummary,
    autoRecommendEnabled,
    inFlowMemoryCandidates,
    openLearnerBoard,
    hyCognitiveSystem,
  };
}

export async function mutateLearningLayer(
  userId: string,
  input: unknown,
  options?: { unitId?: string | null },
): Promise<LearningLayerView> {
  const parsed = learningLayerMutationSchema.safeParse(input);
  if (!parsed.success) {
    throw new ProfileError(
      400,
      "INVALID_LEARNING_LAYER_INPUT",
      "学习层操作参数格式不正确。",
    );
  }
  const cmd = parsed.data;
  const memoryCatalog = await readMemories(userId);

  if (cmd.type === "override_mastery") {
    const kp = findKnowledgePointByIdOrAlias(cmd.kpId);
    if (!kp) {
      throw new ProfileError(
        404,
        "KP_NOT_FOUND",
        "未找到对应的跨课可复用知识点。",
      );
    }
    const topic = `${MASTERY_OVERRIDE_TOPIC_PREFIX}${kp.id}`;
    const existing = memoryCatalog.records.find((m) => m.topic === topic);

    if (cmd.band === "reset") {
      if (existing && existing.lifecycle === "active") {
        await mutateMemory(userId, {
          requestId: randomUUID(),
          operation: {
            type: "save",
            revision: existing.revision,
            data: {
              id: existing.id,
              category: existing.category,
              topic: existing.topic,
              body: existing.body,
              nature: existing.nature,
              confirmation: existing.confirmation,
              lifecycle: "inactive",
              source: { type: "keep" },
              goal: { type: "keep" },
            },
          },
        });
      }
    } else {
      const label = MASTERY_BAND_LABELS[cmd.band as MasteryBand];
      const body = `用户手动纠正「${kp.title}」掌握估计为「${label}」（${cmd.band}）${
        cmd.reason?.trim() ? `；说明：${cmd.reason.trim()}` : ""
      }`;
      await mutateMemory(userId, {
        requestId: randomUUID(),
        operation: {
          type: "save",
          revision: existing ? existing.revision : 0,
          data: {
            id: existing ? existing.id : randomUUID(),
            category: "preference",
            topic,
            body,
            nature: "self_report",
            confirmation: "confirmed",
            lifecycle: "active",
            source: existing ? { type: "keep" } : { type: "user_statement" },
            goal: { type: "none" },
          },
        },
      });
    }
  } else if (cmd.type === "set_auto_recommend") {
    const existing = memoryCatalog.records.find(
      (m) => m.topic === AUTO_RECOMMEND_SETTING_TOPIC,
    );
    const body = cmd.enabled
      ? "enabled：允许将不含笔记与原答的派生画像摘要用于学习过程内推荐。"
      : "disabled：已关闭自动过程推荐摘要外发，仅使用本地规则推荐。";
    await mutateMemory(userId, {
      requestId: randomUUID(),
      operation: {
        type: "save",
        revision: existing ? existing.revision : 0,
        data: {
          id: existing ? existing.id : randomUUID(),
          category: "preference",
          topic: AUTO_RECOMMEND_SETTING_TOPIC,
          body,
          nature: "self_report",
          confirmation: "confirmed",
          lifecycle: "active",
          source: existing ? { type: "keep" } : { type: "user_statement" },
          goal: { type: "none" },
        },
      },
    });
  } else if (cmd.type === "generate_custom_slice") {
    const slice = synthesizeCustomOutcomeSlice({
      topic: cmd.topic,
      outcome: cmd.outcome,
      externalUrl: cmd.externalUrl,
      domainId: cmd.domainId,
    });
    const topic = `${CUSTOM_SLICE_TOPIC_PREFIX}${slice.id}`;
    const existing = memoryCatalog.records.find((m) => m.topic === topic);
    const body = JSON.stringify({
      schemaVersion: "course-engine/custom-slice-v1",
      createdAt: slice.createdAt ?? new Date().toISOString(),
      auditStatus: "pending_human_review",
      sliceId: slice.id,
      topic: cmd.topic.trim(),
      outcome: cmd.outcome?.trim() || undefined,
      externalUrl: cmd.externalUrl?.trim() || undefined,
      domainId: cmd.domainId,
    });
    await mutateMemory(userId, {
      requestId: randomUUID(),
      operation: {
        type: "save",
        revision: existing ? existing.revision : 0,
        data: {
          id: existing ? existing.id : randomUUID(),
          category: "preference",
          topic,
          body,
          nature: "self_report",
          confirmation: "confirmed",
          lifecycle: "active",
          source: existing ? { type: "keep" } : { type: "user_statement" },
          goal: { type: "none" },
        },
      },
    });
  } else if (cmd.type === "remove_custom_slice") {
    const topic = cmd.sliceId.startsWith(CUSTOM_SLICE_TOPIC_PREFIX)
      ? cmd.sliceId
      : `${CUSTOM_SLICE_TOPIC_PREFIX}${cmd.sliceId}`;
    const existing = memoryCatalog.records.find((m) => m.topic === topic);
    if (existing && existing.lifecycle === "active") {
      await mutateMemory(userId, {
        requestId: randomUUID(),
        operation: {
          type: "save",
          revision: existing.revision,
          data: {
            id: existing.id,
            category: existing.category,
            topic: existing.topic,
            body: existing.body,
            nature: existing.nature,
            confirmation: existing.confirmation,
            lifecycle: "inactive",
            source: { type: "keep" },
            goal: { type: "keep" },
          },
        },
      });
    }
  } else if (cmd.type === "capture_memory_candidate") {
    const topic = cmd.topic.trim();
    const body = cmd.body.trim();
    const confirmation = cmd.confirmation ?? "confirmed";
    const existing = memoryCatalog.records.find(
      (m) =>
        m.category === cmd.category &&
        m.topic.trim().toLowerCase() === topic.toLowerCase(),
    );
    await mutateMemory(userId, {
      requestId: randomUUID(),
      operation: {
        type: "save",
        revision: existing ? existing.revision : 0,
        data: {
          id: existing ? existing.id : randomUUID(),
          category: cmd.category,
          topic,
          body,
          nature: confirmation === "confirmed" ? "self_report" : "hypothesis",
          confirmation,
          lifecycle: "active",
          source: existing ? { type: "keep" } : { type: "user_statement" },
          goal: { type: "none" },
        },
      },
    });
  } else if (cmd.type === "resolve_blocker") {
    const existing = memoryCatalog.records.find((m) => m.id === cmd.memoryId);
    if (!existing) {
      throw new ProfileError(404, "MEMORY_NOT_FOUND", "未找到该条卡点记忆。");
    }
    const suffix = cmd.resolutionNote?.trim()
      ? `\n【已消解】${cmd.resolutionNote.trim()}`
      : "\n【已消解】已通过独立练习或复盘确认掌握，归档消解该卡点。";
    const nextBody = existing.body.includes("【已消解】")
      ? existing.body
      : `${existing.body}${suffix}`.slice(0, 4000);
    await mutateMemory(userId, {
      requestId: randomUUID(),
      operation: {
        type: "save",
        revision: existing.revision,
        data: {
          id: existing.id,
          category: existing.category,
          topic: existing.topic,
          body: nextBody,
          nature: existing.nature,
          confirmation: existing.confirmation,
          lifecycle: "inactive",
          source: { type: "keep" },
          goal: { type: "keep" },
        },
      },
    });
  } else if (cmd.type === "confirm_pending_memory") {
    const existing = memoryCatalog.records.find((m) => m.id === cmd.memoryId);
    if (!existing) {
      throw new ProfileError(404, "MEMORY_NOT_FOUND", "未找到该条待确认记忆。");
    }
    await mutateMemory(userId, {
      requestId: randomUUID(),
      operation: {
        type: "save",
        revision: existing.revision,
        data: {
          id: existing.id,
          category: existing.category,
          topic: existing.topic,
          body: existing.body,
          nature: "self_report",
          confirmation: "confirmed",
          lifecycle: "active",
          source: { type: "keep" },
          goal: { type: "keep" },
        },
      },
    });
  } else if (cmd.type === "evolve_cognitive_profile") {
    // System 2 显式慢思考演化触发：记录最新一次显式演化时间戳并重新编译 L6 心智模型与 8 维平衡目录
    const topic = `${HY_ACCESS_BUMP_TOPIC_PREFIX}system2_evolve`;
    const existing = memoryCatalog.records.find((m) => m.topic === topic);
    const registry = parseAccessBumpRegistry(
      memoryCatalog.records.map((r) => ({
        id: r.id,
        category: r.category,
        topic: r.topic,
        body: r.body,
        updatedAt: r.updatedAt,
      })),
    );
    const prevCount = registry.get("system2_evolve")?.accessCount ?? 0;
    const nowIso = new Date().toISOString();
    await mutateMemory(userId, {
      requestId: randomUUID(),
      operation: {
        type: "save",
        revision: existing ? existing.revision : 0,
        data: {
          id: existing ? existing.id : randomUUID(),
          category: "preference",
          topic,
          body: JSON.stringify({
            accessCount: prevCount + 1,
            lastAccessedAt: nowIso,
            note: "用户显式触发 System 2 evolve() 跨领域认知画像演化",
          }),
          nature: "self_report",
          confirmation: "confirmed",
          lifecycle: "active",
          source: existing ? { type: "keep" } : { type: "user_statement" },
          goal: { type: "none" },
        },
      },
    });
  } else if (cmd.type === "bump_memory_access") {
    const cleanTarget = cmd.targetId.trim().slice(0, 80);
    const topic = `${HY_ACCESS_BUMP_TOPIC_PREFIX}${cleanTarget}`.slice(0, 120);
    const existing = memoryCatalog.records.find((m) => m.topic === topic);
    const registry = parseAccessBumpRegistry(
      memoryCatalog.records.map((r) => ({
        id: r.id,
        category: r.category,
        topic: r.topic,
        body: r.body,
        updatedAt: r.updatedAt,
      })),
    );
    const prevCount = registry.get(cleanTarget)?.accessCount ?? 1;
    const nowIso = new Date().toISOString();
    await mutateMemory(userId, {
      requestId: randomUUID(),
      operation: {
        type: "save",
        revision: existing ? existing.revision : 0,
        data: {
          id: existing ? existing.id : randomUUID(),
          category: "preference",
          topic,
          body: JSON.stringify({
            accessCount: prevCount + 1,
            lastAccessedAt: nowIso,
          }),
          nature: "self_report",
          confirmation: "confirmed",
          lifecycle: "active",
          source: existing ? { type: "keep" } : { type: "user_statement" },
          goal: { type: "none" },
        },
      },
    });
  } else if (cmd.type === "negate_cognitive_node") {
    const cleanTarget = cmd.targetId.trim().slice(0, 80);
    const topic = `${HY_NEGATED_TOPIC_PREFIX}${cleanTarget}`.slice(0, 120);
    const existing = memoryCatalog.records.find((m) => m.topic === topic);
    const body = `用户请忘记并否定认知节点「${cleanTarget}」【已否定/遗忘】${
      cmd.reason?.trim() ? `（原因：${cmd.reason.trim()}）` : ""
    }`;
    await mutateMemory(userId, {
      requestId: randomUUID(),
      operation: {
        type: "save",
        revision: existing ? existing.revision : 0,
        data: {
          id: existing ? existing.id : randomUUID(),
          category: "preference",
          topic,
          body,
          nature: "self_report",
          confirmation: "confirmed",
          lifecycle: "active",
          source: existing ? { type: "keep" } : { type: "user_statement" },
          goal: { type: "none" },
        },
      },
    });
  }

  return readLearningLayerView(userId, options);
}
