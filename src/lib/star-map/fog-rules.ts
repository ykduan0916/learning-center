import { curriculum } from "../curriculum/catalog";
import type { ProgressState } from "./expedition";

export type FogZoneId = 0 | 1 | 2 | 3;

export const EAST_RIDGE_UNLOCK_TOKEN = "ai-agents:east";

export function fogZoneToken(domainId: string, zone: 1 | 2 | 3): string {
  return `zone:${domainId}:${zone}`;
}

export function isValidFogZoneToken(token: string): boolean {
  return (
    token === EAST_RIDGE_UNLOCK_TOKEN ||
    /^zone:[a-z0-9-]+:[123]$/.test(token)
  );
}

const AI_COURSE_ZONES: Record<string, FogZoneId> = {
  // Zone 0: Southern Starter Peninsula (~18% of island — ONLY clear area at 0%!)
  "ai-foundations": 0,
  // Zone 1: West Midlands Crossroads, Pine Forest & Terraces
  "structured-prompt-contracts": 1,
  "rag-evidence-reranking": 1,
  "agent-engineering": 1,
  "ai-evaluation": 1,
  // Zone 2: Northern Ancient Road & Northwest Snow Peak
  "agent-memory-and-protocols": 2,
  "multi-agent-orchestration-safety": 2,
  // Zone 3: East River Canyon, Terraced Monastery & Glacier Summits
  "machine-learning": 3,
  "deep-learning": 3,
  "llm-engineering": 3,
  "mcp-and-llm-inference-systems": 3,
};

/**
 * Deterministically partitions ANY domain's courses into 4 progressive fog zones
 * so ~80%+ of the island starts shrouded in cloud sea at 0% exploration,
 * leaving only the Zone 0 Southern Starter Peninsula clear!
 */
export function computeDomainCourseFogZones(
  domainId: string,
): Map<string, FogZoneId> {
  const courses = curriculum.courses.filter((c) => c.domainId === domainId);
  const map = new Map<string, FogZoneId>();
  if (courses.length === 0) return map;

  if (domainId === "ai-agents") {
    for (const c of courses) {
      map.set(c.id, AI_COURSE_ZONES[c.id] ?? 1);
    }
    return map;
  }

  const idSet = new Set(courses.map((c) => c.id));
  const rawById = new Map(courses.map((c) => [c.id, c]));
  const prereqsOf = (id: string) =>
    (rawById.get(id)?.prerequisiteCourseIds ?? []).filter((p) => idSet.has(p));

  const depthMemo = new Map<string, number>();
  const getDepth = (id: string, stack = new Set<string>()): number => {
    if (depthMemo.has(id)) return depthMemo.get(id)!;
    if (stack.has(id)) return 0;
    stack.add(id);
    const ps = prereqsOf(id);
    const d = ps.length === 0 ? 0 : 1 + Math.max(...ps.map((p) => getDepth(p, stack)));
    depthMemo.set(id, d);
    return d;
  };
  for (const c of courses) getDepth(c.id);

  const childrenMap = new Map<string, string[]>();
  for (const c of courses) {
    for (const p of prereqsOf(c.id)) {
      const arr = childrenMap.get(p) ?? [];
      arr.push(c.id);
      childrenMap.set(p, arr);
    }
  }
  const descCount = (id: string): number => {
    const visited = new Set<string>();
    const dfs = (cur: string) => {
      for (const ch of childrenMap.get(cur) ?? []) {
        if (!visited.has(ch)) {
          visited.add(ch);
          dfs(ch);
        }
      }
    };
    dfs(id);
    return visited.size;
  };

  const roots = courses
    .filter((c) => prereqsOf(c.id).length === 0)
    .sort((a, b) => descCount(b.id) - descCount(a.id));
  const primaryRootId = roots[0]?.id ?? courses[0]!.id;
  const secondaryRootId = roots[1]?.id ?? null;

  // Check exclusive reachability from secondary root (East wing)
  const eastSet = new Set<string>();
  if (secondaryRootId) {
    const q = [secondaryRootId];
    eastSet.add(secondaryRootId);
    const westSet = new Set<string>([primaryRootId]);
    const qw = [primaryRootId];
    while (qw.length) {
      const cur = qw.shift()!;
      for (const ch of childrenMap.get(cur) ?? []) {
        if (!westSet.has(ch)) {
          westSet.add(ch);
          qw.push(ch);
        }
      }
    }
    while (q.length) {
      const cur = q.shift()!;
      for (const ch of childrenMap.get(cur) ?? []) {
        if (!eastSet.has(ch)) {
          eastSet.add(ch);
          q.push(ch);
        }
      }
    }
    for (const id of Array.from(eastSet)) {
      if (id !== secondaryRootId && westSet.has(id)) eastSet.delete(id);
    }
  }

  // Remaining non-starter courses partitioned cleanly across Zone 1, Zone 2, Zone 3
  const nonStarter = courses
    .filter((c) => c.id !== primaryRootId)
    .sort((a, b) => (depthMemo.get(a.id) ?? 0) - (depthMemo.get(b.id) ?? 0));

  map.set(primaryRootId, 0);

  nonStarter.forEach((c, idx) => {
    if (eastSet.has(c.id)) {
      map.set(c.id, 3);
      return;
    }
    const d = depthMemo.get(c.id) ?? 1;
    const ratio = (idx + 1) / Math.max(1, nonStarter.length);
    if (d <= 1 && ratio <= 0.45) {
      map.set(c.id, 1);
    } else if (ratio <= 0.74 && !secondaryRootId) {
      map.set(c.id, 2);
    } else if (secondaryRootId) {
      map.set(c.id, d <= 1 ? 1 : 2);
    } else {
      map.set(c.id, 3);
    }
  });

  return map;
}

export type FogZoneDetail = {
  zone: 1 | 2 | 3;
  title: string;
  subtitle: string;
  /** Representative beacon course peeking through this zone's cloud sea */
  towerCourseId: string;
  towerCourseTitle: string;
  requiredMasteredLessons: number;
  currentMasteredLessons: number;
  eligible: boolean;
  unlocked: boolean;
  requirementText: string;
};

export type DomainFogEvaluation = {
  domainId: string;
  starterCourseId: string;
  starterLessons: { id: string; index: number; title: string; state: ProgressState }[];
  totalMasteredInDomain: number;
  zone0Mastered: number;
  zones: Record<1 | 2 | 3, FogZoneDetail>;
  unlockedZones: FogZoneId[];
};

const ZONE_META: Record<1 | 2 | 3, { title: string; subtitle: string }> = {
  1: {
    title: "西脉林原与十字高地",
    subtitle: "松林木栈、十字古驿、高地石阶与河口观星台",
  },
  2: {
    title: "北境古道与西峰雪殿",
    subtitle: "北崖石门圣所、冰川索桥与西北雪峰神殿",
  },
  3: {
    title: "东脉峡谷与原理雪峰",
    subtitle: "跨河石拱桥、东麓峡谷关隘、梯田修道院与极北冰川观星台",
  },
};

export function evaluateDomainFog(params: {
  domainId: string;
  lessonProgress: Record<string, ProgressState>;
  courseProgress: Record<string, ProgressState>;
  persistedTokens: readonly string[];
}): DomainFogEvaluation {
  const { domainId, lessonProgress, courseProgress, persistedTokens } = params;
  const courses = curriculum.courses.filter((c) => c.domainId === domainId);
  const zoneMap = computeDomainCourseFogZones(domainId);
  const tokenSet = new Set(persistedTokens);

  let starterCourse =
    courses.find((c) => zoneMap.get(c.id) === 0) ?? courses[0];
  let zone0Mastered = 0;
  let westMastered = 0;
  let totalMasteredInDomain = 0;
  const zoneEvidence: Record<1 | 2 | 3, boolean> = { 1: false, 2: false, 3: false };

  for (const c of courses) {
    const z = zoneMap.get(c.id) ?? 1;
    for (const l of c.lessons) {
      const st = lessonProgress[l.id] ?? 0;
      if (st === 2) {
        totalMasteredInDomain += 1;
        if (z === 0) zone0Mastered += 1;
        if (z <= 2) westMastered += 1;
      }
      if (z >= 1 && st >= 1) {
        zoneEvidence[z as 1 | 2 | 3] = true;
      }
    }
  }

  const starterLessons = (starterCourse?.lessons ?? []).map((l, idx) => ({
    id: l.id,
    index: idx + 1,
    title: l.title.split(/[：:]/)[0]?.trim() ?? l.title,
    state: (lessonProgress[l.id] ?? 0) as ProgressState,
  }));
  const starterFullMastered =
    Boolean(starterCourse && (courseProgress[starterCourse.id] ?? 0) === 2) ||
    (starterLessons.length > 0 && starterLessons.every((l) => l.state === 2));

  // Progressive unlock thresholds across the 3 fogged regions:
  // Zone 1 (West Midlands): master >= 1 starter lesson
  // Zone 2 (North Highlands & Snow Peak): master >= 2 domain lessons
  // Zone 3 (East Canyon & Glacier Peaks): master >= 3 domain lessons (or full starter course)
  const reqByZone: Record<1 | 2 | 3, number> = {
    1: 1,
    2: 2,
    3: Math.min(3, Math.max(1, starterLessons.length || 3)),
  };

  const pickTowerCourse = (z: 1 | 2 | 3) => {
    if (domainId === "ai-agents") {
      if (z === 1) return courses.find((c) => c.id === "structured-prompt-contracts") ?? courses[0];
      if (z === 2) return courses.find((c) => c.id === "agent-memory-and-protocols") ?? courses[0];
      return courses.find((c) => c.id === "machine-learning") ?? courses[0];
    }
    const inZone = courses.filter((c) => zoneMap.get(c.id) === z);
    if (inZone.length === 0) return starterCourse;
    // Pick highest-tier course in Zone 2 (North/Alpine) & lowest-tier entry in Zone 1 / Zone 3 for wide spatial separation!
    if (z === 2) return inZone[inZone.length - 1]!;
    return inZone[0]!;
  };

  const zones = {} as Record<1 | 2 | 3, FogZoneDetail>;
  const unlockedZones: FogZoneId[] = [0];

  for (const z of [1, 2, 3] as const) {
    const req = reqByZone[z];
    const progressCount =
      z === 1 ? Math.max(zone0Mastered, totalMasteredInDomain) : totalMasteredInDomain;
    const eligible =
      progressCount >= req ||
      (z === 3 && starterFullMastered) ||
      zoneEvidence[z];

    const hasToken =
      tokenSet.has(fogZoneToken(domainId, z)) ||
      (domainId === "ai-agents" && z === 3 && tokenSet.has(EAST_RIDGE_UNLOCK_TOKEN));

    // Only unlock if condition is genuinely met AND activated (or user already has real study evidence inside that zone)
    const unlocked = zoneEvidence[z] || (eligible && hasToken);
    if (unlocked) unlockedZones.push(z);

    const tc = pickTowerCourse(z);
    const starterShort = starterCourse
      ? starterCourse.title.split(/[：:]/)[0]?.trim() ?? starterCourse.title
      : "起点主课";
    const requirementText =
      z === 1
        ? `完成起点「${starterShort}」至少 1 节课节（当前 ${Math.min(req, progressCount)}/${req} 节）`
        : z === 2
          ? `累计掌握本领域至少 ${req} 节课节（当前 ${Math.min(req, progressCount)}/${req} 节）`
          : `完成「${starterShort}」全部 ${req} 节课（或累计掌握 ${req} 节课节，当前 ${Math.min(req, progressCount)}/${req} 节）`;

    zones[z] = {
      zone: z,
      title: ZONE_META[z].title,
      subtitle: ZONE_META[z].subtitle,
      towerCourseId: tc?.id ?? "",
      towerCourseTitle: tc?.title ?? ZONE_META[z].title,
      requiredMasteredLessons: req,
      currentMasteredLessons: progressCount,
      eligible,
      unlocked,
      requirementText,
    };
  }

  return {
    domainId,
    starterCourseId: starterCourse?.id ?? "",
    starterLessons,
    totalMasteredInDomain,
    zone0Mastered,
    zones,
    unlockedZones,
  };
}
