import { z } from "zod";
import { pool } from "../db";
import { curriculum } from "../curriculum/catalog";
import { readLearningCatalog } from "../learning/store";
import { CORE_WORLD_DOMAIN_IDS } from "./world-layout";
import type { ProgressState } from "./expedition";
import { ProfileError } from "../profiles";
import {
  EAST_RIDGE_UNLOCK_TOKEN,
  evaluateDomainFog,
  fogZoneToken,
  isValidFogZoneToken,
} from "./fog-rules";

export type MapTheme = "auto" | "day" | "night";

function normalizeMapTheme(raw: string | undefined | null): MapTheme {
  if (raw === "day" || raw === "night" || raw === "auto") return raw;
  return "auto";
}

export type UserWorldExplorationState = {
  spawnDomainId: string | null;
  unlockedDomainIds: string[];
  /** Persisted fog-zone unlock tokens (`zone:<domainId>:1..3`) */
  unlockedFogTokens: string[];
  eastRidgeUnlocked: boolean;
  canUnlockEastRidge: boolean;
  expeditionTargetCourseId: string | null;
  seenCompletedCourseIds: string[];
  newlyCompletedCourseIds: string[];
  mapTheme: MapTheme;
  lessonProgress: Record<string, ProgressState>;
  courseProgress: Record<string, ProgressState>;
  updatedAt: string | null;
};

const coreDomainSet = new Set<string>(CORE_WORLD_DOMAIN_IDS);
const coreCourseSet = new Set<string>(
  curriculum.courses
    .filter((c) => coreDomainSet.has(c.domainId))
    .map((c) => c.id),
);

export const explorationPatchSchema = z
  .object({
    unlockDomainId: z.string().trim().min(1).max(80).optional(),
    unlockEastRidge: z.boolean().optional(),
    unlockFogZone: z
      .object({
        domainId: z.string().trim().min(1).max(80),
        zone: z.union([z.literal(1), z.literal(2), z.literal(3)]),
      })
      .optional(),
    setSpawnDomainId: z.string().trim().min(1).max(80).optional(),
    expeditionTargetCourseId: z.string().trim().min(1).max(120).nullable().optional(),
    markSeenCompletedCourseIds: z.array(z.string().trim().min(1).max(120)).max(200).optional(),
    mapTheme: z.enum(["auto", "day", "night"]).optional(),
  })
  .strict();

export type ExplorationPatchInput = z.infer<typeof explorationPatchSchema>;

/**
 * Extension point for future Profile + Recommendation Agent Spawn Picker (D88 TODO).
 * Today: returns persisted user-chosen spawn or first domain with active learning evidence;
 * returns null for brand-new users with zero progress so they can pick their own spawn Tower
 * instead of being hardcoded to software-databases.
 */
export function resolveSpawnProvince(params: {
  persistedSpawnDomainId: string | null;
  learnedDomainIds: string[];
}): string | null {
  if (
    params.persistedSpawnDomainId &&
    coreDomainSet.has(params.persistedSpawnDomainId)
  ) {
    return params.persistedSpawnDomainId;
  }
  const firstLearned = params.learnedDomainIds.find((d) => coreDomainSet.has(d));
  return firstLearned ?? null;
}

function deriveProgressFromEntries(
  entries: Awaited<ReturnType<typeof readLearningCatalog>>["entries"],
) {
  const lessonProgress: Record<string, ProgressState> = {};
  const activeEntries = entries.filter((e) => !e.archived);
  for (const e of activeEntries) {
    const next: ProgressState =
      e.stage === "outcome" || e.stage === "transfer" ? 2 : 1;
    const prev = lessonProgress[e.unitId] ?? 0;
    if (next > prev) lessonProgress[e.unitId] = next;
  }

  const courseProgress: Record<string, ProgressState> = {};
  const learnedDomainIds: string[] = [];
  const learnedDomainSet = new Set<string>();

  for (const c of curriculum.courses) {
    if (!coreDomainSet.has(c.domainId)) continue;
    let done = 0;
    let started = 0;
    for (const l of c.lessons) {
      const st = lessonProgress[l.id] ?? 0;
      if (st === 2) {
        done += 1;
        started += 1;
      } else if (st === 1) {
        started += 1;
      }
    }
    const cState: ProgressState =
      c.lessons.length > 0 && done === c.lessons.length
        ? 2
        : started > 0
          ? 1
          : 0;
    if (cState > 0) {
      courseProgress[c.id] = cState;
      if (!learnedDomainSet.has(c.domainId)) {
        learnedDomainSet.add(c.domainId);
        learnedDomainIds.push(c.domainId);
      }
    }
  }

  return { lessonProgress, courseProgress, learnedDomainIds };
}

export async function readWorldExplorationState(
  userId: string,
): Promise<UserWorldExplorationState> {
  const [rowRes, learning] = await Promise.all([
    pool.query(
      "SELECT spawn_domain_id, unlocked_domain_ids, expedition_target_course_id, seen_completed_course_ids, map_theme, updated_at FROM user_map_exploration WHERE user_id = $1",
      [userId],
    ),
    readLearningCatalog(userId),
  ]);

  const { lessonProgress, courseProgress, learnedDomainIds } =
    deriveProgressFromEntries(learning.entries);

  const row = rowRes.rows[0] as
    | {
        spawn_domain_id: string | null;
        unlocked_domain_ids: unknown;
        expedition_target_course_id: string | null;
        seen_completed_course_ids: unknown;
        map_theme: string;
        updated_at: Date;
      }
    | undefined;

  const rawPersistedUnlocked = Array.isArray(row?.unlocked_domain_ids)
    ? (row!.unlocked_domain_ids as string[])
    : [];
  const persistedUnlocked = rawPersistedUnlocked.filter((d) => coreDomainSet.has(d));
  const unlockedFogTokens = rawPersistedUnlocked.filter((d) => isValidFogZoneToken(d));
  const aiFog = evaluateDomainFog({
    domainId: "ai-agents",
    lessonProgress,
    courseProgress,
    persistedTokens: unlockedFogTokens,
  });
  const eastRidgeUnlocked = aiFog.zones[3].unlocked;
  const seenCompleted = Array.isArray(row?.seen_completed_course_ids)
    ? (row!.seen_completed_course_ids as string[]).filter((c) => coreCourseSet.has(c))
    : [];

  // Auto-unlock any province where the learner already has real study evidence
  const unlockedSet = new Set<string>([...persistedUnlocked, ...learnedDomainIds]);
  const spawnDomainId = resolveSpawnProvince({
    persistedSpawnDomainId: row?.spawn_domain_id ?? null,
    learnedDomainIds,
  });
  if (spawnDomainId) unlockedSet.add(spawnDomainId);

  const completedCourses = Object.entries(courseProgress)
    .filter(([, st]) => st >= 1)
    .map(([cid]) => cid);
  const seenSet = new Set(seenCompleted);
  const newlyCompletedCourseIds = completedCourses.filter((cid) => !seenSet.has(cid));

  const target =
    row?.expedition_target_course_id &&
    coreCourseSet.has(row.expedition_target_course_id)
      ? row.expedition_target_course_id
      : null;

  return {
    spawnDomainId,
    unlockedDomainIds: Array.from(unlockedSet),
    unlockedFogTokens,
    eastRidgeUnlocked,
    canUnlockEastRidge: aiFog.zones[3].eligible,
    expeditionTargetCourseId: target,
    seenCompletedCourseIds: seenCompleted,
    newlyCompletedCourseIds,
    mapTheme: normalizeMapTheme(row?.map_theme),
    lessonProgress,
    courseProgress,
    updatedAt: row?.updated_at ? row.updated_at.toISOString() : null,
  };
}

export async function patchWorldExplorationState(
  userId: string,
  rawInput: unknown,
): Promise<UserWorldExplorationState> {
  const input = explorationPatchSchema.parse(rawInput);

  const [existingRes, learning] = await Promise.all([
    pool.query(
      "SELECT spawn_domain_id, unlocked_domain_ids, expedition_target_course_id, seen_completed_course_ids, map_theme FROM user_map_exploration WHERE user_id = $1",
      [userId],
    ),
    readLearningCatalog(userId),
  ]);
  const { lessonProgress, courseProgress } = deriveProgressFromEntries(
    learning.entries,
  );

  const prev = existingRes.rows[0] as
    | {
        spawn_domain_id: string | null;
        unlocked_domain_ids: unknown;
        expedition_target_course_id: string | null;
        seen_completed_course_ids: unknown;
        map_theme: string;
      }
    | undefined;

  let spawnDomainId: string | null = prev?.spawn_domain_id ?? null;
  const unlocked = new Set<string>(
    Array.isArray(prev?.unlocked_domain_ids)
      ? (prev!.unlocked_domain_ids as string[]).filter(
          (d) => coreDomainSet.has(d) || isValidFogZoneToken(d),
        )
      : [],
  );
  let expeditionTarget: string | null = prev?.expedition_target_course_id ?? null;
  const seenCompleted = new Set<string>(
    Array.isArray(prev?.seen_completed_course_ids)
      ? (prev!.seen_completed_course_ids as string[]).filter((c) => coreCourseSet.has(c))
      : [],
  );
  let mapTheme: MapTheme = normalizeMapTheme(prev?.map_theme);

  const requestedZone =
    input.unlockFogZone ??
    (input.unlockEastRidge || input.unlockDomainId === EAST_RIDGE_UNLOCK_TOKEN
      ? { domainId: "ai-agents", zone: 3 as const }
      : null);

  if (requestedZone) {
    const domFog = evaluateDomainFog({
      domainId: requestedZone.domainId,
      lessonProgress,
      courseProgress,
      persistedTokens: Array.from(unlocked),
    });
    const zInfo = domFog.zones[requestedZone.zone];
    if (!zInfo.eligible) {
      throw new ProfileError(
        403,
        "FOG_ZONE_LOCKED",
        `「${zInfo.title}」云海封印中：需${zInfo.requirementText}，才可激活该区域信号塔。`,
      );
    }
    unlocked.add(fogZoneToken(requestedZone.domainId, requestedZone.zone));
    if (requestedZone.domainId === "ai-agents" && requestedZone.zone === 3) {
      unlocked.add(EAST_RIDGE_UNLOCK_TOKEN);
    }
    if (coreDomainSet.has(requestedZone.domainId)) {
      unlocked.add(requestedZone.domainId);
      if (!spawnDomainId) spawnDomainId = requestedZone.domainId;
    }
  }

  if (input.unlockDomainId && coreDomainSet.has(input.unlockDomainId)) {
    unlocked.add(input.unlockDomainId);
    if (!spawnDomainId) spawnDomainId = input.unlockDomainId;
  }
  if (input.setSpawnDomainId && coreDomainSet.has(input.setSpawnDomainId)) {
    spawnDomainId = input.setSpawnDomainId;
    unlocked.add(input.setSpawnDomainId);
  }
  if (input.expeditionTargetCourseId !== undefined) {
    expeditionTarget =
      input.expeditionTargetCourseId &&
      coreCourseSet.has(input.expeditionTargetCourseId)
        ? input.expeditionTargetCourseId
        : null;
  }
  if (input.markSeenCompletedCourseIds) {
    for (const cid of input.markSeenCompletedCourseIds) {
      if (coreCourseSet.has(cid)) seenCompleted.add(cid);
    }
  }
  if (input.mapTheme) mapTheme = input.mapTheme;

  await pool.query(
    `INSERT INTO user_map_exploration (
      user_id, spawn_domain_id, unlocked_domain_ids, expedition_target_course_id, seen_completed_course_ids, map_theme, updated_at
    ) VALUES ($1, $2, $3::jsonb, $4, $5::jsonb, $6, now())
    ON CONFLICT (user_id) DO UPDATE SET
      spawn_domain_id = EXCLUDED.spawn_domain_id,
      unlocked_domain_ids = EXCLUDED.unlocked_domain_ids,
      expedition_target_course_id = EXCLUDED.expedition_target_course_id,
      seen_completed_course_ids = EXCLUDED.seen_completed_course_ids,
      map_theme = EXCLUDED.map_theme,
      updated_at = now()`,
    [
      userId,
      spawnDomainId,
      JSON.stringify(Array.from(unlocked)),
      expeditionTarget,
      JSON.stringify(Array.from(seenCompleted)),
      mapTheme,
    ],
  );

  return readWorldExplorationState(userId);
}
