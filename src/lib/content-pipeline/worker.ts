import type { Pool } from "pg";
import {
  cadenceIntervalSql,
  effectiveSourceCadence,
  effectiveSourceKind,
  registeredSources,
  type RegisteredSource,
} from "./registry";
import { parseSource, parserVersion } from "./parse";
import { fetchSource, SourceFetchError, type FetchResult } from "./fetch";
import {
  cloudContent,
  makeContext,
  ContentGenerationError,
  type ContentGenerator,
} from "./generate";
import {
  documentSchema,
  digest,
  generationVersion,
  validateGeneration,
} from "./schema";
import { registerSources } from "./store";
import {coursesForSource} from "../curriculum/catalog";
import {queueCourseJobs} from "../curriculum/jobs";
import {verifyContextSources} from "./provenance";
import type {GenerationContext} from "./schema";
type Dependencies = {
  fetch?: (
    source: RegisteredSource,
    previous?: { etag: string; modified: string },
  ) => Promise<FetchResult>;
  generate?: ContentGenerator;
  sourceIds?: string[];
  maxJobs?: number;
  curriculum?: boolean;
};
const errorCode = (e: unknown) =>
  e instanceof SourceFetchError
    ? e.code
    : e instanceof Error && /^[A-Z0-9_]+$/.test(e.message)
      ? e.message
      : e instanceof Error && e.name === "TimeoutError"
        ? "TIMEOUT"
        : "PROCESSING_FAILED";
export async function contentCycle(dbPool: Pool, deps: Dependencies = {}) {
  const db = await dbPool.connect();
  let locked = false;
  try {
    const database = (await db.query("SELECT current_database() AS name"))
      .rows[0].name as string;
    if (
      /^learning_(test|e2e|restore|upgrade)_/.test(database) &&
      (!deps.fetch || !deps.generate)
    )
      throw Error("TEST_EXTERNAL_ACCESS_DISABLED");
    locked = !!(await db.query("SELECT pg_try_advisory_lock(717051) AS locked"))
      .rows[0].locked;
    if (!locked) return { busy: true, checked: 0, generated: 0 };
    await registerSources(db);
    // A previous worker can only be gone once its session advisory lock is free.
    await db.query(
      `UPDATE content_generation_jobs SET status=CASE WHEN attempts<3 THEN 'queued' ELSE 'failed' END,error_code='INTERRUPTED' WHERE status='running'`,
    );
    const states = (
      await db.query(
        `SELECT st.*,s.document FROM content_source_state st LEFT JOIN content_source_snapshots s ON s.id=st.snapshot_id WHERE st.next_check_at<=now() OR st.status='checking' ORDER BY st.next_check_at,st.source_id`,
      )
    ).rows;
    let checked = 0,
      generated = 0;
    for (const st of states) {
      const source = registeredSources.find((s) => s.id === st.source_id);
      if (!source || (deps.sourceIds && !deps.sourceIds.includes(source.id)))
        continue;
      // Continuous feeds (arXiv / GitHub Releases / RSS / Atom) are processed incrementally by syncIncrementalSources.
      if (!deps.sourceIds && effectiveSourceKind(source) !== "html") continue;
      const nextInterval = cadenceIntervalSql(effectiveSourceCadence(source));
      await db.query(
        `UPDATE content_source_state SET status='checking',updated_at=now() WHERE source_id=$1`,
        [source.id],
      );
      try {
        const prior =
          st.document && st.document.parserVersion === parserVersion
            ? { etag: st.etag as string, modified: st.last_modified as string }
            : undefined;
        const result = await (deps.fetch || fetchSource)(source, prior);
        if (result.status === "unchanged") {
          if (!st.snapshot_id) throw Error("MISSING_PRIOR_BODY");
          await db.query(
            `UPDATE content_source_state SET status='unchanged',checked_at=now(),next_check_at=now()+$2::interval,error_code=NULL,attempts=0,updated_at=now() WHERE source_id=$1`,
            [source.id, nextInterval],
          );
          if(deps.curriculum===false||!coursesForSource(source.id).length) await db.query(
            "INSERT INTO content_generation_jobs(id,snapshot_id,processor_version) VALUES($1,$2,$3) ON CONFLICT(id) DO NOTHING",
            [
              digest([st.snapshot_id, generationVersion]),
              st.snapshot_id,
              generationVersion,
            ],
          );
        } else {
          const doc = parseSource(result.body, source),
            snapshotId = digest([source.id, source.url, parserVersion, doc.bodyHash]);
          await db.query("BEGIN");
          try {
            await db.query(
              `INSERT INTO content_source_snapshots(id,source_id,document,raw_body) VALUES($1,$2,$3,$4) ON CONFLICT(id) DO NOTHING`,
              [snapshotId, source.id, doc, result.body],
            );
            const status =
              doc.availability === "body"
                ? st.snapshot_id === snapshotId
                  ? "unchanged"
                  : "ready"
                : "limited";
            // Limited fetches do not replace a previously usable source snapshot.
            await db.query(
              `UPDATE content_source_state SET previous_snapshot_id=CASE WHEN $2::boolean AND snapshot_id IS DISTINCT FROM $3 THEN snapshot_id ELSE previous_snapshot_id END,snapshot_id=CASE WHEN $2::boolean THEN $3 ELSE snapshot_id END,status=$4,checked_at=now(),next_check_at=now()+$8::interval,etag=CASE WHEN $2 THEN $5 ELSE '' END,last_modified=CASE WHEN $2 THEN $6 ELSE '' END,error_code=$7,attempts=0,updated_at=now() WHERE source_id=$1`,
              [
                source.id,
                doc.availability === "body",
                snapshotId,
                status,
                result.etag,
                result.modified,
                doc.availability === "body" ? null : "BODY_INCOMPLETE",
                nextInterval,
              ],
            );
            if (doc.availability === "body") {
              await db.query(
                `UPDATE content_generation_jobs SET status='superseded' WHERE snapshot_id IN (SELECT id FROM content_source_snapshots WHERE source_id=$1 AND id<>$2) AND status='queued'`,
                [source.id, snapshotId],
              );
              const jobId = digest([snapshotId, generationVersion]);
              if(deps.curriculum===false||!coursesForSource(source.id).length) await db.query(
                "INSERT INTO content_generation_jobs(id,snapshot_id,processor_version) VALUES($1,$2,$3) ON CONFLICT(id) DO UPDATE SET status='queued' WHERE content_generation_jobs.status='superseded' AND content_generation_jobs.attempts<3",
                [jobId, snapshotId, generationVersion],
              );
            }
            await db.query("COMMIT");
          } catch (e) {
            await db.query("ROLLBACK");
            throw e;
          }
        }
      } catch (e) {
        const attempt = Number(st.attempts) + 1,
          delay =
            e instanceof SourceFetchError && e.retryAfter
              ? e.retryAfter
              : attempt < 3
                ? 300 * 2 ** (attempt - 1)
                : 86400;
        await db.query(
          `UPDATE content_source_state SET status='failed',checked_at=now(),next_check_at=now()+($2*interval '1 second'),error_code=$3,attempts=$4,updated_at=now() WHERE source_id=$1`,
          [source.id, delay, errorCode(e), attempt],
        );
      }
      checked++;
    }
    if(deps.curriculum!==false) await queueCourseJobs(db,deps.sourceIds);
    const queued = (
      await db.query(
        `SELECT j.*,s.document,s.source_id FROM content_generation_jobs j JOIN content_source_snapshots s ON s.id=j.snapshot_id JOIN content_source_state st ON st.source_id=s.source_id WHERE j.status='queued' AND j.processor_version=$2 AND j.attempts<3 AND j.snapshot_id=st.snapshot_id AND st.status IN ('ready','unchanged') ORDER BY j.created_at LIMIT $1`,
        [deps.maxJobs ?? 4, generationVersion],
      )
    ).rows;
    for (const job of queued) {
      const source = registeredSources.find((s) => s.id === job.source_id);
      if (!source || (deps.sourceIds && !deps.sourceIds.includes(source.id) && !job.context?.sources?.some((s:{sourceId:string})=>deps.sourceIds!.includes(s.sourceId))))
        continue;
      await db.query(
        `UPDATE content_generation_jobs SET status='running',attempts=attempts+1,started_at=now(),error_code=NULL WHERE id=$1`,
        [job.id],
      );
      try {
        const prior = (
          await db.query(
            `SELECT DISTINCT d.draft->>'topicKey' AS key,d.draft->>'title' AS title FROM content_teaching_drafts d JOIN content_source_snapshots s ON s.id=d.snapshot_id WHERE s.source_id=$1 ORDER BY key LIMIT 20`,
            [source.id],
          )
        ).rows as { key: string; title: string }[];
        const context:GenerationContext = job.context?.assignment ? job.context : makeContext(
          documentSchema.parse(job.document),
          source,
          prior,
        );
        const before=await verifyContextSources(db,context);
        if(before.changed||before.status!=="ready"){await db.query("UPDATE content_generation_jobs SET status='superseded',finished_at=now() WHERE id=$1",[job.id]);continue;}
        await db.query(
          "UPDATE content_generation_jobs SET context=$2 WHERE id=$1",
          [job.id, context],
        );
        const result = await (deps.generate || cloudContent)(context);
        validateGeneration({ drafts: result.drafts }, context);
        await db.query("BEGIN");
        try {
          const current = (
            await db.query(
              "SELECT snapshot_id FROM content_source_state WHERE source_id=$1",
              [source.id],
            )
          ).rows[0];
          const allSources=await verifyContextSources(db,context,true);
          if (current.snapshot_id !== job.snapshot_id || allSources.changed || allSources.status!=="ready") {
            await db.query(
              `UPDATE content_generation_jobs SET status='superseded',finished_at=now(),usage=$2 WHERE id=$1`,
              [job.id, result.usage],
            );
          } else {
            for (const draft of result.drafts) {
              const id = digest([job.id, draft.topicKey]),
                lessonId = context.assignment?.lessonId ?? `public-${source.id}-${digest(draft.topicKey).slice(0, 12)}`;
              await db.query(
                `INSERT INTO content_teaching_drafts(id,job_id,lesson_id,snapshot_id,draft) VALUES($1,$2,$3,$4,$5) ON CONFLICT(id) DO NOTHING`,
                [id, job.id, lessonId, job.snapshot_id, draft],
              );
            }
            await db.query(
              `UPDATE content_generation_jobs SET status='review',finished_at=now(),usage=$2 WHERE id=$1`,
              [
                job.id,
                {
                  ...result.usage,
                  model: result.model,
                  requestId: result.requestId,
                },
              ],
            );
            generated += result.drafts.length;
          }
          await db.query("COMMIT");
        } catch (e) {
          await db.query("ROLLBACK");
          throw e;
        }
      } catch (e) {
        await db.query(
          `UPDATE content_generation_jobs SET status='failed',error_code=$2,finished_at=now(),usage=$3,history=history||jsonb_build_array(jsonb_build_object('event','failed','code',$2::text,'at',now(),'diagnostic',$3::jsonb)) WHERE id=$1`,
          [
            job.id,
            errorCode(e),
            e instanceof ContentGenerationError ? e.diagnostic : null,
          ],
        );
      }
    }
    return { busy: false, checked, generated };
  } finally {
    if (locked) await db.query("SELECT pg_advisory_unlock(717051)");
    db.release();
  }
}
