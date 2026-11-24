import { z } from "zod";
import { pool } from "../db";
import { readCatalog } from "../knowledge/store";
import {
  buildPublicToPrivateNoteMap,
  type LinkedPrivateNoteRef,
} from "../knowledge/public-links";
import { matchKnowledgePointByConceptTitle } from "../learning-layer/knowledge-points";
import { loadLearningContent } from "../learning/content";
import {curriculum} from "../curriculum/catalog";
import {readCoursePackage} from "../curriculum/content";
import {addCurriculumHierarchy} from "./hierarchy";
import {readLearningCatalog} from "../learning/store";
import { readMemories } from "../memory/store";
import type { MemoryRecord } from "../memory/schema";
import { snapshotSchema } from "../learning/schema";
import { unitIds } from "../learning/units";
import { knowledgeGraph, type GraphLayer, type KnowledgeGraph } from "./model";
import { builtinGraphDomains, publicKnowledgeGraph } from "./public-graph";

function norm(s: string) {
  return s.trim().toLowerCase().replace(/\s+/g, " ");
}

export function attachMemorySignals(
  graph: KnowledgeGraph,
  records: MemoryRecord[],
) {
  const effective = records.filter((r) => r.effective);
  if (!effective.length) return graph;
  for (const node of graph.nodes) {
    const titleNorm = norm(node.title);
    const matched = effective.filter((m) => {
      if (m.source.type === "note_reference" && m.source.nodeId === node.id)
        return true;
      const topicNorm = norm(m.topic);
      if (topicNorm.length < 2 || titleNorm.length < 2) return false;
      return (
        titleNorm === topicNorm ||
        titleNorm.includes(topicNorm) ||
        topicNorm.includes(titleNorm)
      );
    });
    if (matched.length > 0) {
      node.memory = {
        blockerCount: matched.filter((m) => m.category === "blocker").length,
        questionCount: matched.filter((m) => m.category === "question").length,
        activeCount: matched.length,
      };
    }
  }
  return graph;
}

export async function readStarGraph(userId: string, layer: GraphLayer) {
  if (layer === "personal") {
    const graph = knowledgeGraph(await readCatalog(userId));
    const memories = await readMemories(userId).catch(() => null);
    if (memories) attachMemorySignals(graph, memories.records);
    return graph;
  }
  const [builtins, published] = await Promise.all([
    Promise.all(
      unitIds.map(async (id) => ({
        content: await loadLearningContent(id),
        domainIds: builtinGraphDomains[id],
      })),
    ),
    // Content and classification are read together from the same active version.
    pool.query(
      "SELECT p.content,p.domain_ids,d.draft->'topics' AS topics FROM content_publications p LEFT JOIN content_teaching_drafts d ON d.id=p.id WHERE p.active ORDER BY p.lesson_id",
    ),
  ]);
  const packs=(await Promise.all(curriculum.courses.flatMap(c=>c.lessons.map(l=>readCoursePackage(l.id))))).filter(p=>!!p);
  const lessonDomainById = new Map<string, string>();
  const courseById = new Map(curriculum.courses.map((c) => [c.id, c]));
  for (const c of curriculum.courses) {
    for (const l of c.lessons) lessonDomainById.set(l.id, c.domainId);
  }
  const publishedByUnitId = new Map(
    published.rows.map((r) => [r.content.unit.id as string, r]),
  );
  const graph=addCurriculumHierarchy(publicKnowledgeGraph([
    ...builtins,
    ...packs.filter(p=>!publishedByUnitId.has(p.snapshot.unit.id)).map(p=>({content:p.snapshot,domainIds:[lessonDomainById.get(p.snapshot.unit.id)!]})),
    ...published.rows.map((row) => ({
      content: snapshotSchema.parse(row.content),
      domainIds: z.array(z.string()).min(1).max(4).parse(row.domain_ids),
    })),
  ]),packs.map(p=>{const active=publishedByUnitId.get(p.snapshot.unit.id);return active?{...p,snapshot:snapshotSchema.parse(active.content),concepts:z.array(z.string()).parse(active.topics ?? p.concepts)}:p;}));
  const [learning, memories, personalCatalog] = await Promise.all([
    readLearningCatalog(userId),
    readMemories(userId).catch(() => null),
    readCatalog(userId).catch(() => null),
  ]);
  const activeEntries = learning.entries.filter((e) => !e.archived);
  if (activeEntries.length) {
    for (const node of graph.nodes) {
      const entry = activeEntries.find(
        (e) =>
          node.publicLesson?.id === e.unitId ||
          (node.kind === "course" &&
            courseById.get(node.courseId ?? "")?.lessons.some((l) => l.id === e.unitId)),
      );
      if (entry) node.learning = { recordId: entry.id, stage: entry.stage };
    }
  }
  if (personalCatalog && personalCatalog.nodes.length > 0) {
    const { byUnitId, byKpId } = buildPublicToPrivateNoteMap(
      personalCatalog.nodes,
    );
    if (byUnitId.size > 0 || byKpId.size > 0) {
      for (const node of graph.nodes) {
        const matchedMap = new Map<string, LinkedPrivateNoteRef>();
        if (node.publicLesson?.id) {
          for (const ref of byUnitId.get(node.publicLesson.id) ?? []) {
            matchedMap.set(ref.id, ref);
          }
          const kp = matchKnowledgePointByConceptTitle(
            node.title,
            node.publicLesson.id,
          );
          if (kp && !kp.id.startsWith("kp:course-")) {
            for (const ref of byKpId.get(kp.id) ?? []) {
              matchedMap.set(ref.id, ref);
            }
          }
        } else if (node.kind === "course" && node.courseId) {
          const course = courseById.get(node.courseId);
          for (const l of course?.lessons ?? []) {
            for (const ref of byUnitId.get(l.id) ?? []) {
              matchedMap.set(ref.id, ref);
            }
          }
        }
        if (matchedMap.size > 0) {
          node.linkedNotes = Array.from(matchedMap.values());
        }
      }
    }
  }
  if (memories) attachMemorySignals(graph, memories.records);
  return graph;
}
