import { z } from "zod";
import type { LearnerProfile } from "../profile-schema";
import {
  prerequisiteCourses,
  levels,
  type Course,
  type EntryLevel,
} from "./catalog";
export const courseEntrySchema = z
  .object({
    level: z.enum(levels),
    answers: z
      .record(
        z.string().regex(/^public-course-[a-z0-9-]+$/),
        z.number().int().min(0).max(2),
      )
      .default({}),
  })
  .strict();
export type CourseEntry = z.infer<typeof courseEntrySchema>;
export function suggestEntry(
  course: Course,
  profile: LearnerProfile,
): EntryLevel {
  const topic = `${profile.goal.topic} ${profile.goal.outcome}`.toLowerCase();
  if (
    ![course.topic, ...course.keywords].some((k) =>
      topic.includes(k.toLowerCase()),
    )
  )
    return "foundation";
  return profile.goal.familiarity === "deeper"
    ? "advanced"
    : profile.goal.familiarity === "used"
      ? "application"
      : "foundation";
}
export function entryPlan(
  course: Course,
  entry: CourseEntry,
  checks: Record<string, { correctIndex: number }>,
) {
  const required = [...prerequisiteCourses(course), course];
  const all = required.flatMap((c) => c.lessons),
    start = levels.indexOf(entry.level),
    included: string[] = [],
    skipped: string[] = [],
    needsReview: string[] = [];
  for (const c of required) {
    for (const l of c.lessons) {
      const maySkip = c.id !== course.id || levels.indexOf(l.level) < start;
      // A correct single check only permits a provisional skip; never creates mastery.
      if (
        maySkip &&
        entry.level !== "foundation" &&
        checks[l.id] &&
        entry.answers[l.id] === checks[l.id].correctIndex
      )
        skipped.push(l.id);
      else {
        included.push(l.id);
        if (maySkip && entry.level !== "foundation") needsReview.push(l.id);
      }
    }
  }
  return { included, skipped, needsReview, all };
}
