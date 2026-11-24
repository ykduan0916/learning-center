import type { PoolClient } from "pg";
import { pool } from "../db";
import { registeredSources } from "./registry";
import { documentSchema, type ContentBlock } from "./schema";
import { ProfileError } from "../errors";
import {coursesForSource} from "../curriculum/catalog";
import { existingTeachingReferences } from "./teaching-dependencies";
export function blockDifference(before: ContentBlock[], after: ContentBlock[]) {
  const old = new Set(before.map((b) => b.id)),
    current = new Set(after.map((b) => b.id));
  return {
    added: after.filter((b) => !old.has(b.id)),
    removed: before.filter((b) => !current.has(b.id)),
  };
}
export async function sourceVersions(
  id: string,
  db: Pick<PoolClient, "query"> = pool,
) {
  const registered = registeredSources.find((s) => s.id === id);
  if (!registered)
    throw new ProfileError(404, "UNKNOWN_SOURCE", "没有登记这个来源。");
  const state = (
    await db.query(
      "SELECT st.*,s.document,s.created_at FROM content_source_state st LEFT JOIN content_source_snapshots s ON s.id=st.snapshot_id WHERE st.source_id=$1",
      [id],
    )
  ).rows[0];
  if (!state?.document)
    return {
      title: registered.title,
      available: false,
      status: state?.status || "pending",
    };
  const document = documentSchema.parse(state.document),
    prior = (
      await db.query(
        "SELECT document FROM content_source_snapshots WHERE source_id=$1 AND id=$2",
        [id, state.previous_snapshot_id],
      )
    ).rows[0];
  const before = prior ? documentSchema.parse(prior.document) : null,
    delta = blockDifference(before?.blocks || [], document.blocks);
  const excerpt = (b: ContentBlock) => ({
    id: b.id,
    kind: b.kind,
    heading: b.heading || b.locator,
    text: b.text.slice(0, 1200),
    truncated: b.text.length > 1200,
  });
  const published = (
    await db.query(
      `SELECT p.lesson_id,p.content->'unit'->>'title' AS title,CASE WHEN j.context->'sources' IS NOT NULL THEN EXISTS (SELECT 1 FROM jsonb_array_elements(j.context->'sources') x WHERE x->>'sourceId'=$1 AND x->>'bodyHash'<>$3) ELSE p.snapshot_id<>$2 END AS changed FROM content_publications p JOIN content_teaching_drafts d ON d.id=p.id JOIN content_generation_jobs j ON j.id=d.job_id JOIN content_source_snapshots s ON s.id=p.snapshot_id WHERE p.active AND (s.source_id=$1 OR EXISTS (SELECT 1 FROM jsonb_array_elements(COALESCE(j.context->'sources','[]'::jsonb)) x WHERE x->>'sourceId'=$1))`,
      [id, state.snapshot_id,document.bodyHash],
    )
  ).rows;
  const affected = [
    ...published.map((p) => ({ ...p, versionBound: true })),
    ...(await existingTeachingReferences(id)).filter(p=>!published.some(x=>x.lesson_id===p.lesson_id)).map(({expectedHash,...p}) => ({
      ...p,
      changed: expectedHash ? expectedHash!==document.bodyHash : !!before,
    })),
  ];
  return {
    title: registered.title,
    available: true,
    status: state.status,
    checkedAt: state.checked_at,
    current: { version: document.bodyHash, at: document.fetchedAt },
    previous: before
      ? { version: before.bodyHash, at: before.fetchedAt }
      : null,
    addedCount: delta.added.length,
    removedCount: delta.removed.length,
    orderChanged:
      !!before &&
      delta.added.length === 0 &&
      delta.removed.length === 0 &&
      before.bodyHash !== document.bodyHash,
    added: delta.added.slice(0, 20).map(excerpt),
    removed: delta.removed.slice(0, 20).map(excerpt),
    warnings: document.warnings,
    affected,
    courses:coursesForSource(id).map(c=>({id:c.id,title:c.title,lessons:c.lessons.filter(l=>l.sourceIds.includes(id)).map(l=>({id:l.id,title:l.title}))})),
  };
}
