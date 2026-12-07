import type { KnowledgeGraph, GraphNode } from "./model";
import { matchKnowledgePointByConceptTitle } from "../learning-layer/knowledge-points";
import {
  MASTERY_BAND_LABELS,
  type MasteryBand,
} from "../learning-layer/mastery";
import { projectToCognitiveInvariantSpace } from "../memory/hy-system2-evolver";

export type CloudLens = "structure" | "cognitive";
export type CloudTier = 1 | 2 | 3 | 4;
export type CloudStatus = "blocker" | "active" | "noted" | "idle";

export type SharedLessonRef = {
  nodeId: string;
  lessonId?: string;
  courseId?: string;
  anchor?: string;
  title: string;
};

export type CloudNodeSignal = {
  id: string;
  canonicalId: string;
  isCanonicalPrimary: boolean;
  crossCourseCount: number;
  sharedLessons: SharedLessonRef[];
  prerequisiteIn: number;
  prerequisiteOut: number;
  relatedCount: number;
  blockerCount: number;
  activeLearning: boolean;
  noted: boolean;
  structureScore: number;
  cognitiveScore: number;
  structureTier: CloudTier;
  cognitiveTier: CloudTier;
  status: CloudStatus;
  structureReason: string;
  cognitiveReason: string;
  reusableKpId?: string;
  reusableKpTitle?: string;
  masteryBand?: MasteryBand;
  masteryBandLabel?: string;
  auditBadge?: string;
  primaryExternalMaterial?: {
    title: string;
    url: string;
    locator: string;
  };
  cognitiveInvariantId?: string;
  cognitiveInvariantTitle?: string;
  causalSupportHint?: string;
};

function normTitle(title: string) {
  return title.trim().toLowerCase().replace(/\s+/g, " ");
}

const STAGE_LABELS: Record<string, string> = {
  entry: "起点思考",
  explanation: "阅读讲解",
  reading: "阅读讲解",
  example: "示范推演",
  practice: "动手练习",
  transfer: "迁移应用",
  reflection: "自评复盘",
  review: "自评与复盘",
  outcome: "成果总结",
  completed: "已完成本节",
};

const CLOUD_SIGNAL_CACHE = new WeakMap<
  KnowledgeGraph,
  { stamp: string; map: Map<string, CloudNodeSignal> }
>();

function graphCloudStamp(graph: KnowledgeGraph): string {
  let memHash = 0;
  let learnHash = 0;
  let noteHash = 0;
  for (let i = 0; i < graph.nodes.length; i++) {
    const n = graph.nodes[i]!;
    if (n.memory) {
      memHash =
        (memHash * 31 +
          n.memory.activeCount * 7 +
          n.memory.blockerCount * 13 +
          n.memory.questionCount) |
        0;
    }
    if (n.learning) {
      learnHash = (learnHash * 31 + n.learning.stage.length) | 0;
    }
    if (n.linkedNotes?.length) {
      noteHash = (noteHash * 31 + n.linkedNotes.length) | 0;
    }
  }
  return `${graph.nodes.length}:${graph.relations.length}:${memHash}:${learnHash}:${noteHash}`;
}

/**
 * M4-03 / D57: Deterministic dual-lens Word Cloud signal calculator.
 * - Structure lens: highlights cross-course reusable concepts, prerequisite bottlenecks, and course hubs.
 * - Cognitive lens: highlights learner blockers/questions from memory, active learning sessions, and noted concepts.
 */
export function computeGraphCloud(
  graph: KnowledgeGraph,
): Map<string, CloudNodeSignal> {
  const stamp = graphCloudStamp(graph);
  const cached = CLOUD_SIGNAL_CACHE.get(graph);
  if (cached && cached.stamp === stamp) {
    return cached.map;
  }

  const conceptGroups = new Map<string, GraphNode[]>();
  for (const node of graph.nodes) {
    if (node.kind === "concept") {
      const key = normTitle(node.title);
      const list = conceptGroups.get(key);
      if (list) list.push(node);
      else conceptGroups.set(key, [node]);
    }
  }
  for (const list of conceptGroups.values()) {
    list.sort(
      (a, b) =>
        (a.courseId ?? "").localeCompare(b.courseId ?? "") ||
        (a.publicLesson?.id ?? "").localeCompare(b.publicLesson?.id ?? "") ||
        a.id.localeCompare(b.id),
    );
  }

  const prereqOutByNode = new Map<string, number>();
  const prereqInByNode = new Map<string, number>();
  const relatedByNode = new Map<string, number>();
  const containsOutByNode = new Map<string, number>();

  for (const r of graph.relations) {
    if (r.kind === "prerequisite") {
      prereqOutByNode.set(r.fromId, (prereqOutByNode.get(r.fromId) ?? 0) + 1);
      prereqInByNode.set(r.toId, (prereqInByNode.get(r.toId) ?? 0) + 1);
    } else if (r.kind === "application" || r.kind === "related") {
      relatedByNode.set(r.fromId, (relatedByNode.get(r.fromId) ?? 0) + 1);
      relatedByNode.set(r.toId, (relatedByNode.get(r.toId) ?? 0) + 1);
    } else if (r.kind === "contains") {
      containsOutByNode.set(r.fromId, (containsOutByNode.get(r.fromId) ?? 0) + 1);
    }
  }

  const result = new Map<string, CloudNodeSignal>();

  for (const node of graph.nodes) {
    const group =
      node.kind === "concept"
        ? (conceptGroups.get(normTitle(node.title)) ?? [node])
        : [node];
    const primary = group[0]!;
    const canonicalId = primary.id;
    const isCanonicalPrimary = node.id === canonicalId;

    const distinctScopes = new Set(
      group.map((m) => m.courseId ?? m.publicLesson?.id ?? m.id),
    );
    const crossCourseCount = Math.max(1, distinctScopes.size);
    const sharedLessons: SharedLessonRef[] = group.map((m) => ({
      nodeId: m.id,
      lessonId: m.publicLesson?.id,
      courseId: m.courseId,
      anchor: m.anchor,
      title: m.summary || m.title,
    }));

    const prerequisiteOut = group.reduce(
      (sum, m) => sum + (prereqOutByNode.get(m.id) ?? 0),
      0,
    );
    const prerequisiteIn = group.reduce(
      (sum, m) => sum + (prereqInByNode.get(m.id) ?? 0),
      0,
    );
    const relatedCount = group.reduce(
      (sum, m) => sum + (relatedByNode.get(m.id) ?? 0),
      0,
    );
    const childCount = containsOutByNode.get(node.id) ?? 0;

    const blockerCount = group.reduce(
      (sum, m) =>
        sum +
        (m.memory?.blockerCount ?? 0) +
        (m.memory?.questionCount ?? 0),
      0,
    );
    const activeLearning = group.some((m) => Boolean(m.learning));
    const linkedNoteCount = group.reduce(
      (sum, m) => sum + (m.linkedNotes?.length ?? 0),
      0,
    );
    const noted = group.some(
      (m) =>
        m.noteLength > 0 ||
        (m.memory?.activeCount ?? 0) > 0 ||
        (m.linkedNotes?.length ?? 0) > 0,
    );

    const baseKind =
      node.kind === "course" ? 4 : node.kind === "lesson" ? 2 : 1;
    const sourceBonus = !node.kind ? Math.min(3, node.sourceCount) : 0;

    const structureScore =
      3 * crossCourseCount +
      2 * prerequisiteOut +
      relatedCount +
      prerequisiteIn +
      baseKind +
      sourceBonus;

    let structureTier: CloudTier = 4;
    if (
      structureScore >= 10 ||
      (node.kind === "course" && prerequisiteOut >= 1) ||
      crossCourseCount >= 3 ||
      (!node.kind && prerequisiteOut >= 2 && node.sourceCount >= 2)
    ) {
      structureTier = 1;
    } else if (
      structureScore >= 7 ||
      node.kind === "course" ||
      crossCourseCount >= 2 ||
      prerequisiteOut >= 2 ||
      (!node.kind && (prerequisiteOut >= 1 || relatedCount >= 2))
    ) {
      structureTier = 2;
    } else if (
      structureScore >= 5 ||
      node.kind === "lesson" ||
      prerequisiteOut >= 1 ||
      relatedCount >= 1 ||
      node.noteLength > 0
    ) {
      structureTier = 3;
    }

    const cognitiveScore =
      5 * blockerCount +
      3 * (activeLearning ? 1 : 0) +
      2 * (noted ? 1 : 0) +
      1 * prerequisiteOut;

    let status: CloudStatus = "idle";
    if (blockerCount > 0) status = "blocker";
    else if (activeLearning) status = "active";
    else if (noted) status = "noted";

    let cognitiveTier: CloudTier = 4;
    if (
      blockerCount > 0 ||
      (activeLearning && prerequisiteOut >= 1) ||
      cognitiveScore >= 6
    ) {
      cognitiveTier = 1;
    } else if (
      activeLearning ||
      (noted && prerequisiteOut >= 1) ||
      cognitiveScore >= 4
    ) {
      cognitiveTier = 2;
    } else if (noted || prerequisiteOut >= 1 || node.kind === "course") {
      cognitiveTier = 3;
    }

    const structParts: string[] = [];
    if (crossCourseCount > 1) {
      structParts.push(`跨 ${crossCourseCount} 门课程复用的公共概念`);
    } else if (node.kind === "course") {
      structParts.push(
        childCount > 0 ? `课程主干（含 ${childCount} 个单元）` : "课程主干节点",
      );
    } else if (node.kind === "lesson") {
      structParts.push(
        childCount > 0 ? `学习单元（含 ${childCount} 个概念）` : "课程学习单元",
      );
    } else {
      structParts.push("领域知识节点");
    }
    if (prerequisiteOut > 0) {
      structParts.push(`作为 ${prerequisiteOut} 项后续内容的必要先修`);
    }
    if (relatedCount > 0) {
      structParts.push(`关联 ${relatedCount} 处应用/相关联系`);
    }
    if (!node.kind && node.sourceCount > 0) {
      structParts.push(`引用 ${node.sourceCount} 份来源依据`);
    }
    const structureReason = structParts.join(" · ");

    let cognitiveReason = "尚未留下学习记录或卡点记忆";
    if (blockerCount > 0) {
      cognitiveReason = `存在 ${blockerCount} 条未解决卡点/问题记忆${linkedNoteCount > 0 ? ` · 已关联 ${linkedNoteCount} 篇个人笔记` : ""}${prerequisiteOut > 0 ? ` · 阻塞 ${prerequisiteOut} 项后续学习` : ""}`;
    } else if (activeLearning) {
      const stageRaw =
        node.learning?.stage ??
        group.find((m) => m.learning)?.learning?.stage ??
        "";
      const stageText = STAGE_LABELS[stageRaw] ?? (stageRaw || "进行中");
      cognitiveReason = `当前正在学习（${stageText}）${linkedNoteCount > 0 ? ` · 已关联 ${linkedNoteCount} 篇个人笔记` : ""}${prerequisiteOut > 0 ? ` · 支撑 ${prerequisiteOut} 项后续内容` : ""}`;
    } else if (noted) {
      cognitiveReason =
        node.noteLength > 0
          ? `已沉淀个人主笔记${node.sourceCount > 0 ? `（${node.sourceCount} 份来源）` : ""}`
          : linkedNoteCount > 0
            ? `已关联 ${linkedNoteCount} 篇个人知识笔记`
            : "已关联有效学习记忆";
    } else if (prerequisiteOut > 0) {
      cognitiveReason = `尚未留下学习记录 · 作为 ${prerequisiteOut} 项后续内容的先修基础`;
    }

    const matchedKp = matchKnowledgePointByConceptTitle(
      node.title,
      node.publicLesson?.id,
    );
    let masteryBand: MasteryBand = "unseen";
    const stageRawForBand =
      node.learning?.stage ??
      group.find((m) => m.learning)?.learning?.stage ??
      "";
    if (
      stageRawForBand === "completed" ||
      stageRawForBand === "outcome" ||
      stageRawForBand === "transfer"
    ) {
      masteryBand = "independent";
    } else if (
      stageRawForBand === "review" ||
      stageRawForBand === "reflection" ||
      stageRawForBand === "practice"
    ) {
      masteryBand = "assisted";
    } else if (activeLearning || noted) {
      masteryBand = "exposed";
    }
    const primaryExt = matchedKp?.externalMaterials[0];
    const invProj = projectToCognitiveInvariantSpace(
      `${node.title} ${node.summary} ${matchedKp?.title ?? ""}`,
    );
    const causalSupportHint =
      blockerCount > 0
        ? `先修与排错提示：当前节点有 ${blockerCount} 处待解决卡点，建议结合「${invProj.primaryInvariant.title}」回看关键改动对比`
        : prerequisiteOut > 0
          ? `先修支撑关系：作为后续 ${prerequisiteOut} 项课程内容的先修基础`
          : undefined;

    const isCuratedCrossCourseKp =
      !!matchedKp && !matchedKp.id.startsWith("kp:course-");

    result.set(node.id, {
      id: node.id,
      canonicalId,
      isCanonicalPrimary,
      crossCourseCount: isCuratedCrossCourseKp
        ? Math.max(crossCourseCount, matchedKp.unitIds.length)
        : crossCourseCount,
      sharedLessons,
      prerequisiteIn,
      prerequisiteOut,
      relatedCount,
      blockerCount,
      activeLearning,
      noted,
      structureScore,
      cognitiveScore,
      structureTier,
      cognitiveTier,
      status,
      structureReason,
      cognitiveReason,
      reusableKpId: isCuratedCrossCourseKp ? matchedKp?.id : undefined,
      reusableKpTitle: isCuratedCrossCourseKp ? matchedKp?.title : undefined,
      masteryBand,
      masteryBandLabel: MASTERY_BAND_LABELS[masteryBand],
      auditBadge:
        isCuratedCrossCourseKp && matchedKp?.audit.status === "approved"
          ? "已人工审核跨课归并"
          : undefined,
      primaryExternalMaterial: primaryExt
        ? {
            title: primaryExt.title,
            url: primaryExt.url,
            locator: primaryExt.locator,
          }
        : undefined,
      cognitiveInvariantId: invProj.primaryInvariant.id,
      cognitiveInvariantTitle: invProj.primaryInvariant.title,
      causalSupportHint,
    });
  }

  CLOUD_SIGNAL_CACHE.set(graph, { stamp, map: result });
  return result;
}

export function activeNodeTier(
  signal: CloudNodeSignal | undefined,
  lens: CloudLens = "structure",
): CloudTier {
  if (!signal) return 3;
  return lens === "cognitive" ? signal.cognitiveTier : signal.structureTier;
}

export function activeNodeScore(
  signal: CloudNodeSignal | undefined,
  lens: CloudLens = "structure",
): number {
  if (!signal) return 1;
  return lens === "cognitive" ? signal.cognitiveScore : signal.structureScore;
}
