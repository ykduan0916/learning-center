import { curriculum } from "../curriculum/catalog";
import type { ProgressState } from "./expedition";

export const EAST_RIDGE_UNLOCK_TOKEN = "ai-agents:east";
export const EAST_UNLOCK_REQUIRED_LESSONS = 3;

export const EAST_AI_COURSE_IDS = new Set<string>([
  "machine-learning",
  "deep-learning",
  "llm-engineering",
  "mcp-and-llm-inference-systems",
]);

export type EastRidgeLockStatus = {
  /** True when the learner has genuinely met the study mastery condition to disperse East Cloud Sea */
  eligible: boolean;
  /** Number of mastered (stage outcome/transfer) West Ridge lessons */
  westMasteredCount: number;
  /** Number of started/in-progress West Ridge lessons */
  westStartedCount: number;
  /** Required mastered West Ridge lessons to unlock East Ridge */
  requiredLessons: number;
  /** Whether the root course `ai-foundations` (`AI 应用`) is fully mastered */
  rootCourseMastered: boolean;
  /** Whether the learner already has real study evidence in East Ridge */
  hasEastEvidence: boolean;
  /** Lesson statuses for the root course `ai-foundations` so the UI can show clear step-by-step progress */
  rootLessons: { id: string; index: number; title: string; state: ProgressState }[];
};

export function evaluateEastRidgeLock(
  lessonProgress: Record<string, ProgressState>,
  courseProgress: Record<string, ProgressState>,
): EastRidgeLockStatus {
  const aiCourses = curriculum.courses.filter((c) => c.domainId === "ai-agents");
  let westMasteredCount = 0;
  let westStartedCount = 0;
  let hasEastEvidence = false;

  for (const c of aiCourses) {
    const isEast = EAST_AI_COURSE_IDS.has(c.id);
    for (const l of c.lessons) {
      const st = lessonProgress[l.id] ?? 0;
      if (isEast) {
        if (st >= 1) hasEastEvidence = true;
      } else {
        if (st === 2) {
          westMasteredCount += 1;
          westStartedCount += 1;
        } else if (st === 1) {
          westStartedCount += 1;
        }
      }
    }
  }

  const rootCourse = aiCourses.find((c) => c.id === "ai-foundations");
  const rootLessons = (rootCourse?.lessons ?? []).map((l, idx) => ({
    id: l.id,
    index: idx + 1,
    title: l.title.split("：")[0]?.trim() ?? l.title,
    state: (lessonProgress[l.id] ?? 0) as ProgressState,
  }));
  const rootCourseMastered =
    (courseProgress["ai-foundations"] ?? 0) === 2 ||
    (rootLessons.length > 0 && rootLessons.every((rl) => rl.state === 2));

  const eligible =
    westMasteredCount >= EAST_UNLOCK_REQUIRED_LESSONS ||
    rootCourseMastered ||
    hasEastEvidence;

  return {
    eligible,
    westMasteredCount,
    westStartedCount,
    requiredLessons: EAST_UNLOCK_REQUIRED_LESSONS,
    rootCourseMastered,
    hasEastEvidence,
    rootLessons,
  };
}
