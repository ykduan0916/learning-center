import type { PoolClient } from "pg";
import { registeredSources } from "./registry";
import { unitIds } from "../learning/units";
import {curriculumSnapshots,readCoursePackage} from "../curriculum/content";
import { loadLearningContent } from "../learning/content";
const pageUrl = (value: string) => {
  const u = new URL(value);
  u.hash = "";
  return u.href;
};
export async function existingTeachingReferences(sourceId: string) {
  const source = registeredSources.find((s) => s.id === sourceId);
  if (!source) return [];
  const lessons = [...await Promise.all(unitIds.map(id=>loadLearningContent(id))),...await curriculumSnapshots()];
  return Promise.all(lessons
    .filter((c) =>
      c.materials.some((m) => pageUrl(m.url) === pageUrl(source.url)),
    )
    .map(async (c) => ({
      lesson_id: c.unit.id,
      title: c.unit.title,
      versionBound: !!(await readCoursePackage(c.unit.id)),
      expectedHash:(await readCoursePackage(c.unit.id))?.review.sourceHashes[sourceId],
    })));
}
export async function existingTeachingUpdates(
  materials: { url: string }[],
  input?: Pick<PoolClient, "query">,
  boundHashes?: Record<string,string>,
) {
  const urls = new Set(materials.map((m) => pageUrl(m.url))),
    ids = registeredSources
      .filter((s) => urls.has(pageUrl(s.url)))
      .map((s) => s.id);
  if (!ids.length) return [];
  const db = input ?? (await import("../db")).pool;
  const rows = (
    await db.query(
      "SELECT st.source_id,st.status,st.previous_snapshot_id,s.document->>'bodyHash' AS body_hash FROM content_source_state st LEFT JOIN content_source_snapshots s ON s.id=st.snapshot_id WHERE st.source_id=ANY($1::text[])",
      [ids],
    )
  ).rows;
  return rows
    .filter((r) => boundHashes?.[r.source_id] ? r.body_hash !== boundHashes[r.source_id] : r.previous_snapshot_id !== null)
    .map((r) => ({
      id: r.source_id as string,
      title: registeredSources.find((s) => s.id === r.source_id)!.title,
      status: r.status as string,
    }));
}
