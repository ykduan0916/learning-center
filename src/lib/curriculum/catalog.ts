import { z } from "zod";
import raw from "../../../content/curriculum/v1/catalog.json" with { type: "json" };
import { contentDomains } from "../content-pipeline/domains";
const slug = z.string().regex(/^[a-z][a-z0-9-]+$/);
export const levels = ["foundation", "application", "advanced"] as const;
export type EntryLevel = (typeof levels)[number];
export const levelLabels = {
  foundation: "补齐基础",
  application: "进入应用",
  advanced: "深入强化",
};
const lesson = z.object({
  id: z.string().regex(/^public-course-[a-z0-9-]+$/),
  title: z.string().min(1),
  level: z.enum(levels),
  concepts: z.array(z.string()),
  sourceIds: z.array(slug),
  searchTerms: z.array(z.string()).optional(),
  expectedGoals: z.array(z.string()).length(2).optional(),
  prerequisiteLessonIds: z.array(z.string()).optional(),
});
const schema = z.object({
  version: z.string(),
  courses: z.array(
    z.object({
      id: slug,
      version: z.string(),
      domainId: slug,
      trackId: slug.optional(),
      title: z.string(),
      topic: z.string(),
      question: z.string(),
      outcome: z.string(),
      scopeLimit: z.string().optional(),
      keywords: z.array(z.string()),
      prerequisiteCourseIds: z.array(slug),
      modules: z
        .array(
          z.object({
            id: slug,
            title: z.string(),
            level: z.enum(levels),
            lessonIds: z.array(z.string()).min(1),
          }),
        )
        .min(1),
      lessons: z.array(lesson).min(1),
      sourceIds: z.array(slug),
      tier: z.number().int().min(0).max(1),
    }),
  ),
});
export const curriculum = schema.parse(raw);
export type Course = (typeof curriculum.courses)[number];
export function courseById(id: string) {
  return curriculum.courses.find((c) => c.id === id);
}
export function lessonLocation(id: string) {
  for (const course of curriculum.courses) {
    const index = course.lessons.findIndex((l) => l.id === id);
    if (index >= 0) return { course, lesson: course.lessons[index], index };
  }
  return null;
}
export function coursesForSource(sourceId: string) {
  return curriculum.courses.filter((c) => c.sourceIds.includes(sourceId));
}
export function courseDomain(c: Course) {
  return contentDomains.find((d) => d.id === c.domainId)!.title;
}
export function validateCurriculum() {
  const ids = new Set(curriculum.courses.map((c) => c.id)),
    lessonIds = new Set<string>();
  if (ids.size !== curriculum.courses.length) throw Error("DUPLICATE_COURSE");
  for (const c of curriculum.courses) {
    if (!contentDomains.some((d) => d.id === c.domainId))
      throw Error("UNKNOWN_COURSE_DOMAIN");
    for (const id of c.prerequisiteCourseIds)
      if (!ids.has(id)) throw Error("MISSING_PREREQUISITE_COURSE");
    const flattened = c.modules.flatMap((m) => m.lessonIds);
    if (
      flattened.length !== c.lessons.length ||
      new Set(flattened).size !== flattened.length ||
      c.lessons.some((l, i) => flattened[i] !== l.id)
    )
      throw Error("MODULE_COVERAGE_MISMATCH");
    for (const [index, l] of c.lessons.entries()) {
      if (lessonIds.has(l.id)) throw Error("DUPLICATE_CURRICULUM_LESSON");
      if (
        l.prerequisiteLessonIds?.some(
          (id) => !c.lessons.slice(0, index).some((before) => before.id === id),
        )
      )
        throw Error("INVALID_LESSON_PREREQUISITE");
      if (
        l.prerequisiteLessonIds &&
        new Set(l.prerequisiteLessonIds).size !== l.prerequisiteLessonIds.length
      )
        throw Error("DUPLICATE_LESSON_PREREQUISITE");
      lessonIds.add(l.id);
    }
  }
  const visit = (id: string, path: Set<string>) => {
    if (path.has(id)) throw Error("CYCLIC_PREREQUISITE");
    const next = new Set(path).add(id);
    for (const p of courseById(id)!.prerequisiteCourseIds) visit(p, next);
  };
  for (const c of curriculum.courses) visit(c.id, new Set());
  return {
    domains: new Set(curriculum.courses.map((c) => c.domainId)).size,
    courses: ids.size,
    modules: curriculum.courses.reduce((n, c) => n + c.modules.length, 0),
    lessons: lessonIds.size,
  };
}
export function lessonPrerequisites(course: Course, lessonId: string) {
  const i = course.lessons.findIndex((l) => l.id === lessonId),
    lesson = course.lessons[i];
  if (!lesson) return [];
  const ids =
    lesson.prerequisiteLessonIds ?? (i ? [course.lessons[i - 1].id] : []);
  return course.lessons.filter((l) => ids.includes(l.id));
}
/** Topological prerequisite order, shared by preview, diagnostics and route saving. */
export function prerequisiteCourses(course: Course): Course[] {
  const result: Course[] = [],
    seen = new Set<string>([course.id]);
  const visit = (c: Course) => {
    for (const id of c.prerequisiteCourseIds) {
      if (seen.has(id)) continue;
      seen.add(id);
      const before = courseById(id);
      if (!before) throw Error("MISSING_PREREQUISITE_COURSE");
      visit(before);
      result.push(before);
    }
  };
  visit(course);
  return result;
}
validateCurriculum();
