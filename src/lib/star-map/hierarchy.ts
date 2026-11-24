import { curriculum, lessonPrerequisites } from "../curriculum/catalog";
import type { CoursePackage } from "../curriculum/content";
import { readingSections } from "../learning/reading-presentation";
import { conceptNodeId, type KnowledgeGraph } from "./model";
import { publicDomainId, publicNodeId } from "./public-graph";
export function addCurriculumHierarchy(
  graph: KnowledgeGraph,
  packs: CoursePackage[],
): KnowledgeGraph {
  const nodes = graph.nodes.map((n) => ({ ...n, kind: "lesson" as const })),
    relations = [...graph.relations];
  const add = (
    fromId: string,
    toId: string,
    kind: KnowledgeGraph["relations"][number]["kind"],
    reason: string,
  ) =>
    relations.push({
      id: `curriculum:${fromId}:${kind}:${toId}`,
      fromId,
      toId,
      kind,
      reason,
      basis: "本站课程目标、模块与站内讲解的显式编排；可从课程页核查。",
      teachingSuggestion: kind !== "contains",
    });
  for (const course of curriculum.courses) {
    const available = course.lessons
      .map((l) => nodes.find((n) => n.id === publicNodeId(l.id)))
      .filter((n) => !!n);
    if (available.length !== course.lessons.length) continue;
    const courseNode = {
      id: `course:${course.id}`,
      domainId: publicDomainId(course.domainId),
      title: course.title,
      summary: course.outcome,
      noteLength: 0,
      sourceCount: course.sourceIds.length,
      revision: 1,
      kind: "course" as const,
      courseId: course.id,
      trackId: course.trackId,
    };
    // Widen the lesson-only inferred array for the different hierarchy node kinds.
    (nodes as KnowledgeGraph["nodes"]).push(courseNode);
    for (const [index, l] of course.lessons.entries()) {
      const n = available[index]!;
      Object.assign(n, {
        courseId: course.id,
        trackId: course.trackId,
        parentId: courseNode.id,
      });
      add(
        courseNode.id,
        n.id,
        "contains",
        `${course.title}的第${index + 1}个学习单元：${l.title}`,
      );
      for (const before of lessonPrerequisites(course, l.id))
        add(
          publicNodeId(before.id),
          n.id,
          "prerequisite",
          `本节使用“${before.title}”的概念与方法，可从课程页返回补学。`,
        );
      const pack = packs.find((p) => p.snapshot.unit.id === l.id);
      if (!pack) continue;
      const chapters = readingSections(pack.snapshot.lesson, l.id).chapters;
      for (const concept of pack.concepts) {
        const chapter = chapters.find((c) =>
          `${c.title} ${c.body}`.includes(concept),
        );
        if (!chapter) continue;
        const id = conceptNodeId(l.id, concept);
        (nodes as KnowledgeGraph["nodes"]).push({
          id,
          domainId: n.domainId,
          title: concept,
          summary: `${course.title} · ${l.title}`,
          noteLength: 0,
          sourceCount: n.sourceCount,
          revision: 1,
          kind: "concept",
          courseId: course.id,
          trackId: course.trackId,
          parentId: n.id,
          publicLesson: n.publicLesson,
          anchor: chapter.id,
        });
        add(n.id, id, "contains", `本节在“${chapter.title}”中解释${concept}。`);
      }
    }
  }
  for (const course of curriculum.courses)
    for (const before of course.prerequisiteCourseIds) {
      if (
        nodes.some((n) => n.id === `course:${course.id}`) &&
        nodes.some((n) => n.id === `course:${before}`)
      )
        add(
          `course:${before}`,
          `course:${course.id}`,
          "prerequisite",
          "进阶课程建立在前一门课的目标和实践基础上；可诊断后决定补学范围。",
        );
    }
  if (new Set(nodes.map((n) => n.id)).size !== nodes.length)
    throw Error("DUPLICATE_GRAPH_ID");
  return { ...graph, nodes, relations };
}
