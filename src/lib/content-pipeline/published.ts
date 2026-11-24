import type { PoolClient } from "pg";
import { snapshotSchema } from "../learning/schema";
import {verifyContextSources} from "./provenance";
type DB = Pick<PoolClient, "query">;
export async function publishedLessons(input?: DB) {
  const db = input ?? (await import("../db")).pool;
  return (
    await db.query(
      `SELECT p.content FROM content_publications p WHERE p.active ORDER BY p.published_at DESC,p.lesson_id`,
    )
  ).rows.map((r) => snapshotSchema.parse(r.content));
}
export async function publishedLesson(id: string, input?: DB) {
  const db = input ?? (await import("../db")).pool;
  const r = (
    await db.query(
      "SELECT content FROM content_publications WHERE lesson_id=$1 AND active",
      [id],
    )
  ).rows[0];
  return r ? snapshotSchema.parse(r.content) : null;
}
export async function publicationState(id: string, input?: DB) {
  const db = input ?? (await import("../db")).pool;
  const r = (
    await db.query(
      `SELECT j.context,p.version,p.review_note,p.published_at,p.snapshot_id<>s.snapshot_id AS source_changed,s.status AS source_status FROM content_publications p JOIN content_teaching_drafts td ON td.id=p.id JOIN content_generation_jobs j ON j.id=td.job_id JOIN content_source_snapshots d ON d.id=p.snapshot_id JOIN content_source_state s ON s.source_id=d.source_id WHERE p.lesson_id=$1 AND p.active`,
      [id],
    )
  ).rows[0];
  if(!r)return null;
  const check=await verifyContextSources(db,r.context);
  const {context,...result}=r;
  return {...result,source_changed:r.source_changed||check.changed,source_status:check.status};
}
