import type { WorldMapData } from "./world-layout";

export type ProgressState = 0 | 1 | 2; // 0 = unstarted, 1 = in_progress, 2 = completed

export type ExpeditionShortcut = {
  fromCourseId: string;
  toCourseId: string;
  count: number;
};

export type WorldExpeditionPlan = {
  targetCourseId: string;
  orderedCourseIds: string[];
  edges: { fromCourseId: string; toCourseId: string }[];
  shortcuts: ExpeditionShortcut[];
  nextStepCourseId: string;
  completedCount: number;
  remainingCount: number;
};

export function computeWorldExpedition(
  world: WorldMapData,
  targetCourseId: string,
  courseStatusById: ReadonlyMap<string, ProgressState>,
): WorldExpeditionPlan | null {
  const courseMap = new Map(world.courses.map((c) => [c.id, c]));
  if (!courseMap.has(targetCourseId)) return null;

  // 1. Topological prerequisite closure (acyclic guaranteed)
  const visited = new Set<string>();
  const orderedCourseIds: string[] = [];

  function dfs(id: string) {
    if (visited.has(id)) return;
    visited.add(id);
    const c = courseMap.get(id);
    if (!c) return;
    for (const pid of c.prerequisiteCourseIds) {
      if (courseMap.has(pid)) dfs(pid);
    }
    orderedCourseIds.push(id);
  }
  dfs(targetCourseId);

  const edges: { fromCourseId: string; toCourseId: string }[] = [];
  for (const id of orderedCourseIds) {
    const c = courseMap.get(id)!;
    for (const pid of c.prerequisiteCourseIds) {
      if (visited.has(pid)) edges.push({ fromCourseId: pid, toCourseId: id });
    }
  }

  // 2. Discover up to 2 highest-signal cross-province resonance shortcuts from currently learned courses
  const learnedIds = new Set<string>();
  for (const [cid, st] of courseStatusById.entries()) {
    if (st >= 1 && courseMap.has(cid)) learnedIds.add(cid);
  }

  const shortcutCandidates: ExpeditionShortcut[] = [];
  for (const stationId of orderedCourseIds) {
    if (learnedIds.has(stationId)) continue;
    const station = courseMap.get(stationId)!;
    let bestFrom: string | null = null;
    let bestCount = 0;

    for (const br of world.courseBridges) {
      let otherId: string | null = null;
      if (br.fromCourseId === stationId) otherId = br.toCourseId;
      else if (br.toCourseId === stationId) otherId = br.fromCourseId;
      if (!otherId || !learnedIds.has(otherId)) continue;
      const other = courseMap.get(otherId)!;
      if (other.domainId === station.domainId) continue;
      if (br.count > bestCount) {
        bestCount = br.count;
        bestFrom = otherId;
      }
    }

    if (bestFrom) {
      shortcutCandidates.push({
        fromCourseId: bestFrom,
        toCourseId: stationId,
        count: bestCount,
      });
    }
  }
  shortcutCandidates.sort((a, b) => b.count - a.count);
  const shortcuts = shortcutCandidates.slice(0, 2);

  const completedCount = orderedCourseIds.filter(
    (id) => (courseStatusById.get(id) ?? 0) === 2,
  ).length;
  const remainingCount = orderedCourseIds.length - completedCount;
  const nextStepCourseId =
    orderedCourseIds.find((id) => (courseStatusById.get(id) ?? 0) < 2) ??
    targetCourseId;

  return {
    targetCourseId,
    orderedCourseIds,
    edges,
    shortcuts,
    nextStepCourseId,
    completedCount,
    remainingCount,
  };
}
