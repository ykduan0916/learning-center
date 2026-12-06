import { contentDomains, domainTitle } from "../content-pipeline/domains";
import { getCuratedLessonRewrite } from "../learning/curated-rewrites";
import { lessonSections } from "../learning/lesson-sections";
import type { GoalReference, LearningEntry } from "../learning/schema";
import { domainColor } from "../star-map/model";
import { curriculum, type Course } from "./catalog";
import { readCoursePackage } from "./content";
import {
  coursePrerequisiteChain,
  lessonLinks,
  MAX_LINKS_PER_SECTION,
  NON_KNOWLEDGE_SECTIONS,
  type LessonLink,
} from "./links";
import { curriculumTracks, type CurriculumTrack } from "./tracks";

/** 前端呈现的 3 态学习状态（取自现有练习记录，不建新表）。 */
export type StudyStatus = "unstarted" | "in_progress" | "completed";

export const STUDY_STATUS_LABELS: Record<StudyStatus, string> = {
  unstarted: "未学",
  in_progress: "学过",
  completed: "已学完",
};

const STATUS_RANK: Record<StudyStatus, number> = {
  unstarted: 0,
  in_progress: 1,
  completed: 2,
};

export type GuidanceSectionRef = { id: string; title: string };

export type GuidanceCourse = Pick<
  Course,
  "id" | "domainId" | "trackId" | "title" | "topic" | "keywords" | "prerequisiteCourseIds" | "lessons"
>;

export type GuidanceTrack = Pick<CurriculumTrack, "id" | "domainId" | "courseIds">;

export type GuidanceLearnerEntry = Pick<LearningEntry, "unitId" | "stage" | "archived">;

export type GuidanceLearnerState = {
  entries?: readonly GuidanceLearnerEntry[] | null;
  currentGoal?: Pick<GoalReference, "topic" | "outcome"> | null;
};

export type GuidanceDeps = {
  courses: readonly GuidanceCourse[];
  tracks: readonly GuidanceTrack[];
  links: readonly LessonLink[];
  /** 返回课节的二级小节（id + 原文标题）；缺失或不可读返回 null。 */
  sections: (lessonId: string) => readonly GuidanceSectionRef[] | null;
  isCurated?: (lessonId: string) => boolean;
  domainLabel?: (domainId: string) => string;
  colorOfDomain?: (domainId: string) => string;
};

export type SequenceLessonRef = {
  lessonId: string;
  title: string;
  href: string;
  status: StudyStatus;
  statusLabel: string;
};

export type CourseGuidanceRef = {
  courseId: string;
  title: string;
  domainId: string;
  domainTitle: string;
  domainColor: string;
  href: string;
  firstLessonHref: string;
  status: StudyStatus;
  statusLabel: string;
  isCrossDomain: boolean;
};

export type RecommendedLessonRef = {
  id: string;
  targetLessonId: string;
  targetLessonTitle: string;
  targetCourseId: string;
  targetCourseTitle: string;
  targetSectionTitle?: string;
  sourceSectionTitle?: string;
  domainId: string;
  domainTitle: string;
  domainColor: string;
  href: string;
  status: StudyStatus;
  statusLabel: string;
  isCrossDomain: boolean;
};

export type ReadingGuidance = {
  sequence: {
    courseId: string;
    courseTitle: string;
    courseHref: string;
    index: number;
    total: number;
    isFirst: boolean;
    isLast: boolean;
    prev: SequenceLessonRef | null;
    next: SequenceLessonRef | null;
  };
  progression: {
    /** 仅在进阶课第 1 节有值，供课首轻量承接提示使用。 */
    prerequisites: CourseGuidanceRef[];
    /** 仅在本课最后一节有值：以当前课为先修的后续进阶课（动态现算）。 */
    nextCourses: CourseGuidanceRef[];
    /** 仅在本课最后一节且无后续进阶课时有值：同子方向的其他课（最多 2 门，排除先修祖先）。 */
    sameTrackAlternatives: CourseGuidanceRef[];
  };
  bridges: {
    /** 按当前课节 chapterId（如 chapter-2）分组的小节级延伸推荐，每小节最多 2 条。 */
    bySection: Record<string, RecommendedLessonRef[]>;
    /** 节末「继续学习 · 延伸」汇总卡片，最多 4 条（去重且按学习状态与目标领域排序）。 */
    summary: RecommendedLessonRef[];
    /** 当前课节所有有效延伸推荐的总去重条数（用于目录锚点计数）。 */
    totalCount: number;
  };
};

export type CourseAfterGuidance = {
  /** 以当前课为先修的后续进阶课（动态现算）。 */
  nextCourses: CourseGuidanceRef[];
  /** 本课各节向外/向内延伸到的其他课程（按课去重，最多 6 门，不含先修与后续进阶课）。 */
  relatedCourses: CourseGuidanceRef[];
};

const MAX_SAME_TRACK_ALTERNATIVES = 2;
const MAX_SUMMARY_BRIDGES = 4;
const MAX_COURSE_RELATED = 6;

/** 根据现有非归档练习记录计算单节学习状态。读取失败或未登录时安全回退为未学。 */
export function buildLessonStatusMap(
  entries: readonly GuidanceLearnerEntry[] | null | undefined,
): Map<string, StudyStatus> {
  const map = new Map<string, StudyStatus>();
  if (!entries) return map;
  for (const e of entries) {
    if (e.archived) continue;
    const prev = map.get(e.unitId);
    if (e.stage === "outcome") {
      map.set(e.unitId, "completed");
    } else if (prev !== "completed") {
      map.set(e.unitId, "in_progress");
    }
  }
  return map;
}

export function lessonStudyStatus(
  lessonId: string,
  statusMap: ReadonlyMap<string, StudyStatus>,
): StudyStatus {
  return statusMap.get(lessonId) ?? "unstarted";
}

export function courseStudyStatus(
  course: Pick<GuidanceCourse, "lessons">,
  statusMap: ReadonlyMap<string, StudyStatus>,
): StudyStatus {
  if (!course.lessons.length) return "unstarted";
  let completed = 0;
  let started = 0;
  for (const l of course.lessons) {
    const s = lessonStudyStatus(l.id, statusMap);
    if (s === "completed") {
      completed++;
      started++;
    } else if (s === "in_progress") {
      started++;
    }
  }
  if (completed === course.lessons.length) return "completed";
  return started > 0 ? "in_progress" : "unstarted";
}

/** 从当前学习目标推断优先领域（轻量匹配，不产生额外数据库查询）。 */
export function inferGoalDomainIds(
  currentGoal: Pick<GoalReference, "topic" | "outcome"> | null | undefined,
  courses: readonly GuidanceCourse[],
  domainLabel: (id: string) => string = domainTitle,
): Set<string> {
  const matched = new Set<string>();
  const text = `${currentGoal?.topic ?? ""} ${currentGoal?.outcome ?? ""}`.trim().toLowerCase();
  if (!text) return matched;
  for (const c of courses) {
    if (matched.has(c.domainId)) continue;
    const dTitle = domainLabel(c.domainId).toLowerCase();
    if (
      (dTitle.length >= 2 && text.includes(dTitle)) ||
      (c.topic.length >= 2 && text.includes(c.topic.toLowerCase())) ||
      c.keywords.some((k) => k.length >= 2 && text.includes(k.toLowerCase()))
    ) {
      matched.add(c.domainId);
    }
  }
  return matched;
}

function makeCourseRef(
  course: GuidanceCourse,
  currentDomainId: string,
  statusMap: ReadonlyMap<string, StudyStatus>,
  domainLabel: (id: string) => string,
  colorOfDomain: (id: string) => string,
): CourseGuidanceRef {
  const status = courseStudyStatus(course, statusMap);
  const firstId = course.lessons[0]?.id;
  return {
    courseId: course.id,
    title: course.title,
    domainId: course.domainId,
    domainTitle: domainLabel(course.domainId),
    domainColor: colorOfDomain(course.domainId),
    href: `/explore/${encodeURIComponent(course.id)}`,
    firstLessonHref: firstId
      ? `/learn/topics/${encodeURIComponent(firstId)}`
      : `/explore/${encodeURIComponent(course.id)}`,
    status,
    statusLabel: STUDY_STATUS_LABELS[status],
    isCrossDomain: course.domainId !== currentDomainId,
  };
}

function sortCourses(
  items: CourseGuidanceRef[],
  goalDomainIds: ReadonlySet<string>,
  preferredTrackCourseIds?: ReadonlySet<string>,
): CourseGuidanceRef[] {
  return [...items].sort((a, b) => {
    const statusDiff = STATUS_RANK[a.status] - STATUS_RANK[b.status];
    if (statusDiff !== 0) return statusDiff;
    if (preferredTrackCourseIds) {
      const trackDiff =
        Number(preferredTrackCourseIds.has(b.courseId)) -
        Number(preferredTrackCourseIds.has(a.courseId));
      if (trackDiff !== 0) return trackDiff;
    }
    const goalDiff =
      Number(goalDomainIds.has(b.domainId)) - Number(goalDomainIds.has(a.domainId));
    if (goalDiff !== 0) return goalDiff;
    const crossDiff = Number(b.isCrossDomain) - Number(a.isCrossDomain);
    if (crossDiff !== 0) return crossDiff;
    return 0;
  });
}

function sortRecommendations(
  items: RecommendedLessonRef[],
  goalDomainIds: ReadonlySet<string>,
): RecommendedLessonRef[] {
  return [...items].sort((a, b) => {
    const statusDiff = STATUS_RANK[a.status] - STATUS_RANK[b.status];
    if (statusDiff !== 0) return statusDiff;
    const goalDiff =
      Number(goalDomainIds.has(b.domainId)) - Number(goalDomainIds.has(a.domainId));
    if (goalDiff !== 0) return goalDiff;
    const crossDiff = Number(b.isCrossDomain) - Number(a.isCrossDomain);
    if (crossDiff !== 0) return crossDiff;
    return a.targetLessonId.localeCompare(b.targetLessonId);
  });
}

/**
 * 纯函数核心：计算任意课节的三层阅读引导。
 * - 第 2 层每次从 courses / tracks 现算，课程增删改不会出错；
 * - 第 3 层若遇到已失效目标或失效小节标题，运行时静默跳过，绝不报错或渲染空卡。
 */
export function computeReadingGuidance(
  lessonId: string,
  learner: GuidanceLearnerState | null | undefined,
  deps: GuidanceDeps,
): ReadingGuidance | null {
  const courseById = new Map(deps.courses.map((c) => [c.id, c]));
  const lessonIndex = new Map<
    string,
    { course: GuidanceCourse; lesson: GuidanceCourse["lessons"][number]; index: number }
  >();
  for (const c of deps.courses) {
    c.lessons.forEach((l, index) => lessonIndex.set(l.id, { course: c, lesson: l, index }));
  }
  const loc = lessonIndex.get(lessonId);
  if (!loc) return null;

  const { course, index } = loc;
  const domainLabel = deps.domainLabel ?? domainTitle;
  const colorOfDomain = deps.colorOfDomain ?? domainColor;
  const statusMap = buildLessonStatusMap(learner?.entries);
  const goalDomainIds = inferGoalDomainIds(learner?.currentGoal, deps.courses, domainLabel);
  const { ancestors, sameChain } = coursePrerequisiteChain(deps.courses);

  // 第 1 层：本课顺序
  const makeSeq = (i: number): SequenceLessonRef | null => {
    const l = course.lessons[i];
    if (!l) return null;
    const status = lessonStudyStatus(l.id, statusMap);
    return {
      lessonId: l.id,
      title: l.title,
      href: `/learn/topics/${encodeURIComponent(l.id)}`,
      status,
      statusLabel: STUDY_STATUS_LABELS[status],
    };
  };
  const isFirst = index === 0;
  const isLast = index === course.lessons.length - 1;

  // 第 2 层：先修进阶（每次现算，跳过不存在的课程 ID）
  const prerequisites: CourseGuidanceRef[] = isFirst
    ? course.prerequisiteCourseIds
        .map((id) => courseById.get(id))
        .filter((c): c is GuidanceCourse => !!c && c.lessons.length > 0)
        .map((c) => makeCourseRef(c, course.domainId, statusMap, domainLabel, colorOfDomain))
    : [];

  const track = course.trackId ? deps.tracks.find((t) => t.id === course.trackId) : undefined;
  const sameTrackCourseIds = new Set(track?.courseIds ?? []);

  const nextCourses: CourseGuidanceRef[] = isLast
    ? sortCourses(
        deps.courses
          .filter(
            (c) =>
              c.id !== course.id &&
              c.lessons.length > 0 &&
              c.prerequisiteCourseIds.includes(course.id),
          )
          .map((c) => makeCourseRef(c, course.domainId, statusMap, domainLabel, colorOfDomain)),
        goalDomainIds,
        sameTrackCourseIds,
      )
    : [];

  const ancestorIds = ancestors(course.id);
  const sameTrackAlternatives: CourseGuidanceRef[] =
    isLast && nextCourses.length === 0 && track
      ? sortCourses(
          track.courseIds
            .filter((id) => id !== course.id && !ancestorIds.has(id))
            .map((id) => courseById.get(id))
            .filter((c): c is GuidanceCourse => !!c && c.lessons.length > 0)
            .map((c) => makeCourseRef(c, course.domainId, statusMap, domainLabel, colorOfDomain)),
          goalDomainIds,
        ).slice(0, MAX_SAME_TRACK_ALTERNATIVES)
      : [];

  // 第 3 层：跨单元延伸推荐（小节级为主 + 整节级补充；失效项运行时静默跳过）
  const currentSections = deps.sections(lessonId);
  const currentSectionIdByTitle = new Map(
    (currentSections ?? []).map((s) => [s.title, s.id]),
  );

  const resolvedMap = new Map<string, RecommendedLessonRef & { sourceChapterId?: string }>();
  for (const link of deps.links) {
    let sourceSectionTitle: string | undefined;
    let targetLessonId: string;
    let targetSectionTitle: string | undefined;
    if (link.from === lessonId) {
      sourceSectionTitle = link.fromSection;
      targetLessonId = link.to;
      targetSectionTitle = link.toSection;
    } else if (link.to === lessonId) {
      sourceSectionTitle = link.toSection;
      targetLessonId = link.from;
      targetSectionTitle = link.fromSection;
    } else {
      continue;
    }

    const targetLoc = lessonIndex.get(targetLessonId);
    if (!targetLoc) continue;
    if (targetLoc.course.id === course.id || sameChain(course.id, targetLoc.course.id)) continue;

    // 校验目标小节（如已指定）：精编叙事版不跳原文小节锚点；非精编版须精确匹配，否则跳过失效项
    let targetAnchor = "";
    let resolvedTargetSection = targetSectionTitle;
    if (targetSectionTitle) {
      if (NON_KNOWLEDGE_SECTIONS.has(targetSectionTitle)) continue;
      if (deps.isCurated?.(targetLessonId)) {
        resolvedTargetSection = undefined;
      } else {
        const targetSections = deps.sections(targetLessonId);
        const match = targetSections?.find((s) => s.title === targetSectionTitle);
        if (!match) continue;
        targetAnchor = `#${match.id}`;
      }
    }

    // 决定挂载到当前页哪个小节（标题精确匹配当前页原文小节时挂到小节末尾）
    let sourceChapterId: string | undefined;
    if (sourceSectionTitle && !NON_KNOWLEDGE_SECTIONS.has(sourceSectionTitle)) {
      sourceChapterId = currentSectionIdByTitle.get(sourceSectionTitle);
    }

    const status = lessonStudyStatus(targetLessonId, statusMap);
    const ref: RecommendedLessonRef & { sourceChapterId?: string } = {
      id: `${lessonId}::${targetLessonId}::${resolvedTargetSection ?? ""}`,
      targetLessonId,
      targetLessonTitle: targetLoc.lesson.title,
      targetCourseId: targetLoc.course.id,
      targetCourseTitle: targetLoc.course.title,
      targetSectionTitle: resolvedTargetSection,
      sourceSectionTitle,
      domainId: targetLoc.course.domainId,
      domainTitle: domainLabel(targetLoc.course.domainId),
      domainColor: colorOfDomain(targetLoc.course.domainId),
      href: `/learn/topics/${encodeURIComponent(targetLessonId)}${targetAnchor}`,
      status,
      statusLabel: STUDY_STATUS_LABELS[status],
      isCrossDomain: targetLoc.course.domainId !== course.domainId,
      sourceChapterId,
    };

    const existing = resolvedMap.get(targetLessonId);
    if (!existing || (!existing.targetSectionTitle && ref.targetSectionTitle)) {
      resolvedMap.set(targetLessonId, ref);
    }
  }

  const allResolved = [...resolvedMap.values()];
  const bySectionRaw = new Map<string, RecommendedLessonRef[]>();
  for (const item of allResolved) {
    if (!item.sourceChapterId) continue;
    const bucket = bySectionRaw.get(item.sourceChapterId) ?? [];
    bucket.push(stripInternal(item));
    bySectionRaw.set(item.sourceChapterId, bucket);
  }
  const bySection: Record<string, RecommendedLessonRef[]> = {};
  for (const [chapterId, items] of bySectionRaw.entries()) {
    const sorted = sortRecommendations(items, goalDomainIds).slice(0, MAX_LINKS_PER_SECTION);
    if (sorted.length > 0) bySection[chapterId] = sorted;
  }

  const sortedAll = sortRecommendations(allResolved.map(stripInternal), goalDomainIds);

  return {
    sequence: {
      courseId: course.id,
      courseTitle: course.title,
      courseHref: `/explore/${encodeURIComponent(course.id)}`,
      index,
      total: course.lessons.length,
      isFirst,
      isLast,
      prev: makeSeq(index - 1),
      next: makeSeq(index + 1),
    },
    progression: {
      prerequisites,
      nextCourses,
      sameTrackAlternatives,
    },
    bridges: {
      bySection,
      summary: sortedAll.slice(0, MAX_SUMMARY_BRIDGES),
      totalCount: sortedAll.length,
    },
  };
}

function stripInternal(
  item: RecommendedLessonRef & { sourceChapterId?: string },
): RecommendedLessonRef {
  const { sourceChapterId: _ignored, ...rest } = item;
  return rest;
}

/**
 * 纯函数核心：计算课程页「学完这门课之后」的进阶课与延伸课（按课去重，最多 6 门）。
 */
export function computeCourseAfterGuidance(
  courseId: string,
  learner: GuidanceLearnerState | null | undefined,
  deps: Omit<GuidanceDeps, "sections" | "isCurated">,
): CourseAfterGuidance {
  const courseById = new Map(deps.courses.map((c) => [c.id, c]));
  const course = courseById.get(courseId);
  if (!course) return { nextCourses: [], relatedCourses: [] };

  const domainLabel = deps.domainLabel ?? domainTitle;
  const colorOfDomain = deps.colorOfDomain ?? domainColor;
  const statusMap = buildLessonStatusMap(learner?.entries);
  const goalDomainIds = inferGoalDomainIds(learner?.currentGoal, deps.courses, domainLabel);
  const { sameChain } = coursePrerequisiteChain(deps.courses);

  const track = course.trackId ? deps.tracks.find((t) => t.id === course.trackId) : undefined;
  const sameTrackCourseIds = new Set(track?.courseIds ?? []);

  const nextCourses = sortCourses(
    deps.courses
      .filter(
        (c) =>
          c.id !== course.id &&
          c.lessons.length > 0 &&
          c.prerequisiteCourseIds.includes(course.id),
      )
      .map((c) => makeCourseRef(c, course.domainId, statusMap, domainLabel, colorOfDomain)),
    goalDomainIds,
    sameTrackCourseIds,
  );
  const nextCourseIds = new Set(nextCourses.map((c) => c.courseId));

  const lessonCourse = new Map<string, GuidanceCourse>();
  for (const c of deps.courses) for (const l of c.lessons) lessonCourse.set(l.id, c);

  const courseLessonIds = new Set(course.lessons.map((l) => l.id));
  const seenRelated = new Set<string>();
  const relatedList: CourseGuidanceRef[] = [];

  for (const link of deps.links) {
    let targetLessonId: string | null = null;
    if (courseLessonIds.has(link.from)) targetLessonId = link.to;
    else if (courseLessonIds.has(link.to)) targetLessonId = link.from;
    if (!targetLessonId) continue;

    const targetCourse = lessonCourse.get(targetLessonId);
    if (!targetCourse || !targetCourse.lessons.length) continue;
    if (
      targetCourse.id === course.id ||
      nextCourseIds.has(targetCourse.id) ||
      sameChain(course.id, targetCourse.id) ||
      seenRelated.has(targetCourse.id)
    ) {
      continue;
    }
    seenRelated.add(targetCourse.id);
    relatedList.push(
      makeCourseRef(targetCourse, course.domainId, statusMap, domainLabel, colorOfDomain),
    );
  }

  return {
    nextCourses,
    relatedCourses: sortCourses(relatedList, goalDomainIds).slice(0, MAX_COURSE_RELATED),
  };
}

/** 服务端入口：按需预读本节与相关目标节的教材小节（利用 readCoursePackage 内存缓存），再计算三层引导。 */
export async function loadReadingGuidance(
  lessonId: string,
  learner?: GuidanceLearnerState | null,
): Promise<ReadingGuidance | null> {
  const needed = new Set<string>([lessonId]);
  for (const link of lessonLinks) {
    if (link.from === lessonId) needed.add(link.to);
    else if (link.to === lessonId) needed.add(link.from);
  }
  const sectionCache = new Map<string, GuidanceSectionRef[] | null>();
  await Promise.all(
    [...needed].map(async (id) => {
      const pack = await readCoursePackage(id).catch(() => null);
      if (!pack) {
        sectionCache.set(id, null);
        return;
      }
      const parsed = lessonSections(pack.snapshot.lesson);
      sectionCache.set(
        id,
        parsed.chapters.map((ch) => ({ id: ch.id, title: ch.title })),
      );
    }),
  );

  return computeReadingGuidance(lessonId, learner, {
    courses: curriculum.courses,
    tracks: curriculumTracks,
    links: lessonLinks,
    sections: (id) => sectionCache.get(id) ?? null,
    isCurated: (id) => !!getCuratedLessonRewrite(id),
    domainLabel: (id) => contentDomains.find((d) => d.id === id)?.title ?? id,
    colorOfDomain: domainColor,
  });
}

/** 服务端入口：计算课程页「学完这门课之后」的进阶课与跨单元延伸课。 */
export function loadCourseAfterGuidance(
  courseId: string,
  learner?: GuidanceLearnerState | null,
): CourseAfterGuidance {
  return computeCourseAfterGuidance(courseId, learner, {
    courses: curriculum.courses,
    tracks: curriculumTracks,
    links: lessonLinks,
    domainLabel: (id) => contentDomains.find((d) => d.id === id)?.title ?? id,
    colorOfDomain: domainColor,
  });
}
