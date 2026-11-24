import type { PoolClient } from "pg";
import { curriculum } from "./catalog";
import { courseEvidence } from "./evidence";
import { readCoursePackage } from "./content";
import {
  documentSchema,
  digest,
  generationVersion,
  type GenerationContext,
} from "../content-pipeline/schema";
import { registeredSources } from "../content-pipeline/registry";
type DB = Pick<PoolClient, "query">;
/** A job addresses one curriculum gap with a frozen, multi-source evidence set. */
export async function queueCourseJobs(db: DB, sourceIds?: string[]) {
  const rows = (
    await db.query(
      `SELECT st.snapshot_id,s.document FROM content_source_state st JOIN content_source_snapshots s ON s.id=st.snapshot_id WHERE st.status IN ('ready','unchanged') ORDER BY st.source_id`,
    )
  ).rows;
  const docs = rows
    .map((r) => documentSchema.parse(r.document))
    .filter((d) =>
      registeredSources.some((s) => s.id === d.sourceId && s.url === d.url),
    );
  let queued = 0;
  for (const course of curriculum.courses) {
    if (sourceIds && !course.sourceIds.some((id) => sourceIds.includes(id)))
      continue;
    for (const lesson of course.lessons) {
      let context: GenerationContext;
      try {
        context = courseEvidence(course, lesson.id, docs);
      } catch (e) {
        if (e instanceof Error && e.message === "COURSE_SOURCE_GAP") continue;
        throw e;
      }
      const hashes = Object.fromEntries(
        context.sources!.map((s) => [s.sourceId, s.bodyHash]),
      );
      const baseline = await readCoursePackage(lesson.id);
      const published = (
        await db.query(
          `SELECT j.context FROM content_publications p JOIN content_teaching_drafts d ON d.id=p.id JOIN content_generation_jobs j ON j.id=d.job_id WHERE p.lesson_id=$1 AND p.active`,
          [lesson.id],
        )
      ).rows[0];
      const publishedHashes = published?.context?.sources
        ? Object.fromEntries(
            published.context.sources.map(
              (s: { sourceId: string; bodyHash: string }) => [
                s.sourceId,
                s.bodyHash,
              ],
            ),
          )
        : null;
      // A startup/check cycle may have fetched only part of a course's sources.
      // Never replace an already reviewed lesson with a poorer partial evidence set.
      const previousHashes = publishedHashes ?? baseline?.review.sourceHashes;
      if (previousHashes && Object.keys(previousHashes).some(id => !(id in hashes))) continue;
      const equal = (other: Record<string, string> | undefined | null) =>
        !!other &&
        Object.keys(hashes).length === Object.keys(other).length &&
        Object.entries(hashes).every(([id, hash]) => other[id] === hash);
      const contractHash =
        published?.context?.assignment?.contractHash ??
        baseline?.review.contractHash;
      const urls: Record<string,string> = published?.context?.sources
        ? Object.fromEntries(published.context.sources.map((s:{sourceId:string;url:string})=>[s.sourceId,s.url]))
        : baseline?.review.sourceUrls ?? {};
      if (
        equal(publishedHashes ?? baseline?.review.sourceHashes) &&
        context.sources!.every(s=>urls[s.sourceId]===s.url) &&
        contractHash === context.assignment!.contractHash
      )
        continue;
      const anchor = rows.find(
        (r) => r.document.sourceId === context.sourceId,
      )!.snapshot_id;
      const jobId = digest([
        generationVersion,
        context.assignment!.contractHash,
        lesson.id,
        context.documentHash,
      ]);
      await db.query(
        `UPDATE content_generation_jobs SET status='superseded' WHERE status='queued' AND context->'assignment'->>'lessonId'=$1 AND id<>$2`,
        [lesson.id, jobId],
      );
      const result = await db.query(
        `INSERT INTO content_generation_jobs(id,snapshot_id,processor_version,context) VALUES($1,$2,$3,$4) ON CONFLICT(id) DO UPDATE SET status='queued' WHERE content_generation_jobs.status='superseded' AND content_generation_jobs.attempts<3 RETURNING id`,
        [jobId, anchor, generationVersion, context],
      );
      queued += result.rowCount ?? 0;
    }
  }
  return queued;
}
