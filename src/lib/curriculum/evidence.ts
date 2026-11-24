import {
  digest,
  generationVersion,
  type SourceDocument,
  type ContentBlock,
  type GenerationContext,
} from "../content-pipeline/schema";
import { contentDomains } from "../content-pipeline/domains";
import { courseById, type Course } from "./catalog";
/** Select by the teaching goal and retain neighbouring explanations. No document-prefix truncation. */
export function selectEvidence(
  doc: SourceDocument,
  terms: string[],
  budget: number,
) {
  const needles = terms.map((t) => t.toLowerCase()).filter((t) => t.length > 1);
  const scores = doc.blocks.map((b, index) => ({
    index,
    score: needles.reduce(
      (n, t) =>
        n +
        ((b.heading || "").toLowerCase().includes(t) ? 8 : 0) +
        (b.text.toLowerCase().includes(t) ? 2 : 0),
      0,
    ),
  }));
  const chosen = new Set<number>();
  let used = 0;
  const add = (i: number) => {
    const b = doc.blocks[i];
    if (!b || chosen.has(i) || used + b.text.length > budget) return;
    chosen.add(i);
    used += b.text.length;
  };
  for (const { index } of [...scores].sort(
    (a, b) => b.score - a.score || a.index - b.index,
  )) {
    add(index);
    if (scores[index].score) {
      add(index - 1);
      add(index + 1);
    }
  }
  return [...chosen].sort((a, b) => a - b).map((i) => doc.blocks[i]);
}
export function courseEvidence(
  course: Course,
  lessonId: string,
  documents: SourceDocument[],
): GenerationContext {
  const index = course.lessons.findIndex((l) => l.id === lessonId),
    lesson = course.lessons[index];
  if (!lesson) throw Error("UNKNOWN_CURRICULUM_LESSON");
  const docs = lesson.sourceIds.flatMap((id) =>
    documents.filter((d) => d.sourceId === id && d.availability === "body"),
  );
  if (!docs.length) throw Error("COURSE_SOURCE_GAP");
  const blocks: ContentBlock[] = [],
    sources: NonNullable<GenerationContext["sources"]> = [];
  let remaining = 36000;
  for (const [position, doc] of docs.entries()) {
    let selected = selectEvidence(
      doc,
      lesson.searchTerms ?? course.id.split("-"),
      Math.min(15000, Math.floor(remaining / (docs.length - position))),
    );
    if (!selected.length && remaining > 0) {
      selected = selectEvidence(doc, lesson.searchTerms ?? course.id.split("-"), Math.min(15000, remaining));
    }
    if (!selected.length) continue;
    remaining -= selected.reduce((n, b) => n + b.text.length, 0);
    const mapped = selected.map((b) => ({
      ...b,
      id: `b-${digest([doc.sourceId, b.id]).slice(0, 16)}`,
    }));
    blocks.push(...mapped);
    sources.push({
      sourceId: doc.sourceId,
      title: doc.title,
      url: doc.url,
      bodyHash: doc.bodyHash,
      fetchedAt: doc.fetchedAt,
      blockIds: mapped.map((b) => b.id),
    });
  }
  if (blocks.reduce((n, b) => n + b.text.length, 0) < 500)
    throw Error("COURSE_SOURCE_GAP");
  const total = docs.reduce((n, d) => n + d.blocks.length, 0),
    primary = sources[0];
  return {
    version: generationVersion,
    sourceId: primary.sourceId,
    title: course.title,
    url: primary.url,
    documentHash: digest(sources.map((s) => [s.sourceId, s.url, s.bodyHash])),
    blocks,
    totalBlocks: total,
    omittedBlocks: total - blocks.length,
    warnings: [
      ...docs.flatMap((d) => d.warnings),
      ...lesson.sourceIds
        .filter((id) => !sources.some((d) => d.sourceId === id))
        .map((id) => `待补来源：${id}`),
    ],
    domains: contentDomains,
    suggestedDomains: [course.domainId],
    priorTopics: [],
    sources,
    assignment: {
      contractHash: digest([
        course.version,
        course.outcome,
        course.prerequisiteCourseIds,
        {id:lesson.id,title:lesson.title,level:lesson.level,sourceIds:lesson.sourceIds,searchTerms:lesson.searchTerms,expectedGoals:lesson.expectedGoals},
      ]),
      expectedGoals: lesson.expectedGoals,
      courseId: course.id,
      courseTitle: course.title,
      lessonId,
      title: lesson.title,
      level: lesson.level,
      prerequisiteTitles: course.prerequisiteCourseIds.map(
        (id) => courseById(id)!.title,
      ),
      previous: course.lessons.slice(0, index).map((l) => l.title),
      following: course.lessons.slice(index + 1).map((l) => l.title),
      outcome: course.outcome,
    },
  };
}
export function contextDocuments(context: GenerationContext): SourceDocument[] {
  return (
    context.sources ?? [
      {
        sourceId: context.sourceId,
        title: context.title,
        url: context.url,
        bodyHash: context.documentHash,
        fetchedAt: new Date().toISOString(),
        blockIds: context.blocks.map((b) => b.id),
      },
    ]
  ).map((s) => ({
    sourceId: s.sourceId,
    title: s.title,
    url: s.url,
    bodyHash: s.bodyHash,
    fetchedAt: s.fetchedAt,
    parserVersion: "course-evidence-v1",
    availability: "body" as const,
    blocks: context.blocks.filter((b) => s.blockIds.includes(b.id)),
    warnings: context.warnings,
  }));
}
