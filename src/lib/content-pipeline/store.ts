import type { Pool, PoolClient } from "pg";
import { pool } from "../db";
import { ProfileError } from "../errors";
import {
  registeredSources,
  definitionHash,
  effectiveAuthorityTier,
  effectiveEvolutionMode,
  effectivePublisher,
  effectiveSourceCadence,
  effectiveSourceKind,
  type EvolutionMode,
} from "./registry";
import { isCoreDomain } from "./domains";
import { listDeltaPatches } from "./incremental";
import {
  documentSchema,
  teachingDraftSchema,
  digest,
  validateGeneration,
  type GenerationContext,
} from "./schema";
import { compileLesson } from "./compile";
import { contentWorkerHealth } from "./health";
import {contextDocuments} from "../curriculum/evidence";
import {coursesForSource} from "../curriculum/catalog";
import {contextSourceState,readSourceStates,verifyContextSources} from "./provenance";
type DB = Pick<PoolClient, "query">;
export async function registerSources(db: DB = pool) {
  if (!registeredSources.length) return;
  const ids = registeredSources.map((s) => s.id);
  const hashes = registeredSources.map((s) => definitionHash(s));
  await db.query(
    `INSERT INTO content_source_state(source_id, definition_hash)
     SELECT * FROM unnest($1::text[], $2::text[]) AS t(source_id, definition_hash)
     ON CONFLICT(source_id) DO UPDATE SET
       definition_hash = EXCLUDED.definition_hash,
       next_check_at = CASE WHEN content_source_state.definition_hash <> EXCLUDED.definition_hash THEN now() ELSE content_source_state.next_check_at END,
       etag = CASE WHEN content_source_state.definition_hash <> EXCLUDED.definition_hash THEN '' ELSE content_source_state.etag END,
       last_modified = CASE WHEN content_source_state.definition_hash <> EXCLUDED.definition_hash THEN '' ELSE content_source_state.last_modified END
     WHERE content_source_state.definition_hash <> EXCLUDED.definition_hash`,
    [ids, hashes],
  );
}
export async function updateCatalog(
  db: DB = pool,
  options?: { userId?: string; includeReviewDeltas?: boolean },
) {
  const states = (
    await db.query(
      `SELECT source_id,status,checked_at,next_check_at,error_code,snapshot_id,updated_at FROM content_source_state`,
    )
  ).rows;
  let govRows: Array<{
    source_id: string;
    enabled: boolean;
    evolution_mode: EvolutionMode;
  }> = [];
  try {
    govRows = (
      await db.query<{
        source_id: string;
        enabled: boolean;
        evolution_mode: EvolutionMode;
      }>(`SELECT source_id, enabled, evolution_mode FROM content_source_governance`)
    ).rows;
  } catch {}
  const govMap = new Map(govRows.map((r) => [r.source_id, r]));
  const jobs = (
    await db.query(
      `SELECT j.id,j.status,j.error_code,j.attempts,j.created_at,j.usage,j.context,s.source_id,st.snapshot_id=j.snapshot_id AS current FROM content_generation_jobs j JOIN content_source_snapshots s ON s.id=j.snapshot_id JOIN content_source_state st ON st.source_id=s.source_id ORDER BY j.created_at DESC LIMIT 200`,
    )
  ).rows;
  const drafts = (
    await db.query(`SELECT d.id,d.lesson_id,d.status,d.created_at,d.reviewed_at,d.draft->>'title' AS title,d.draft->>'summary' AS summary,
    d.draft->'domainIds' AS domain_ids,d.draft->'topics' AS topics,j.context,s.source_id,st.snapshot_id<>d.snapshot_id AS source_changed
    FROM content_teaching_drafts d JOIN content_generation_jobs j ON j.id=d.job_id JOIN content_source_snapshots s ON s.id=d.snapshot_id JOIN content_source_state st ON st.source_id=s.source_id ORDER BY d.created_at DESC LIMIT 200`)
  ).rows;
  const published = (
    await db.query(
      `SELECT p.id,p.lesson_id,p.version,p.content->'unit'->>'title' AS title,p.content->'unit'->>'subtitle' AS summary,p.domain_ids,p.topic_labels AS topics,p.published_at,j.context,p.snapshot_id<>st.snapshot_id AS source_changed FROM content_publications p JOIN content_teaching_drafts d ON d.id=p.id JOIN content_generation_jobs j ON j.id=d.job_id JOIN content_source_snapshots s ON s.id=p.snapshot_id JOIN content_source_state st ON st.source_id=s.source_id WHERE p.active ORDER BY p.published_at DESC LIMIT 200`,
    )
  ).rows;
  const [sourceStates, deltas] = await Promise.all([
    readSourceStates(db),
    listDeltaPatches(
      db,
      120,
      options?.userId,
      options?.includeReviewDeltas ?? false,
    ),
  ]);
  const withState=(row:any)=>{const {context,...rest}=row;return {...rest,...(context?{source_changed:contextSourceState(context,sourceStates).changed,course:context.assignment??null}:{} )};};
  return {
    worker: await contentWorkerHealth(),
    sources: registeredSources.map((s) => {
      const gov = govMap.get(s.id);
      const evolutionMode = gov?.evolution_mode ?? effectiveEvolutionMode(s);
      const evolutionEnabled = gov ? gov.enabled : true;
      return {
        id: s.id,
        title: s.title,
        url: s.url,
        domainIds: s.domainIds,
        kind: effectiveSourceKind(s),
        authorityTier: effectiveAuthorityTier(s),
        cadence: effectiveSourceCadence(s),
        publisher: effectivePublisher(s),
        isCore: s.domainIds.some(isCoreDomain),
        evolutionMode,
        evolutionEnabled,
        courses:coursesForSource(s.id).map(c=>({id:c.id,title:c.title})),
        ...states.find((r) => r.source_id === s.id),
      };
    }),
    deltas,
    jobs:jobs.map(withState),
    drafts:drafts.map(withState),
    published:published.map(withState),
  };
}
export async function requestRefresh(id: string | null, db: DB = pool) {
  if (id !== null && !registeredSources.some((s) => s.id === id))
    throw new ProfileError(404, "UNKNOWN_SOURCE", "没有登记这个来源。");
  await registerSources(db);
  const r = await db.query(
    `UPDATE content_source_state SET next_check_at=now(),requested_at=now(),updated_at=now()
    WHERE ($1::text IS NULL OR source_id=$1) AND status<>'checking' AND (requested_at IS NULL OR requested_at<now()-interval '1 minute') RETURNING source_id`,
    [id],
  );
  for (const source of r.rows)
    await db.query(
      `UPDATE content_generation_jobs j SET status='queued',error_code=NULL,
    history=history||jsonb_build_array(jsonb_build_object('event','manual_retry','at',now(),'priorAttempts',attempts)),attempts=0
    FROM content_source_snapshots s WHERE j.snapshot_id=s.id AND (s.source_id=$1 OR EXISTS (SELECT 1 FROM jsonb_array_elements(COALESCE(j.context->'sources','[]'::jsonb)) x WHERE x->>'sourceId'=$1)) AND j.status='failed'`,
      [source.source_id],
    );
  return { queued: r.rows.length };
}
export async function readDraft(id: string, db: DB = pool) {
  if (!/^[a-f0-9]{64}$/.test(id)) return null;
  const r = (
    await db.query(
      `SELECT d.*,s.document,st.snapshot_id AS current_snapshot,st.status AS source_status,j.context,j.usage FROM content_teaching_drafts d JOIN content_source_snapshots s ON s.id=d.snapshot_id JOIN content_source_state st ON st.source_id=s.source_id JOIN content_generation_jobs j ON j.id=d.job_id WHERE d.id=$1`,
      [id],
    )
  ).rows[0];
  if (!r) return null;
  const provenance=await verifyContextSources(db,r.context);
  return {
    id: r.id as string,
    lessonId: r.lesson_id as string,
    status: r.status as string,
    draft: teachingDraftSchema.parse(r.draft),
    document: documentSchema.parse(r.document),
    context: r.context as GenerationContext,
    usage: r.usage,
    sourceChanged: r.current_snapshot !== r.snapshot_id || provenance.changed,
    sourceStatus: provenance.status,
    sources:contextDocuments(r.context),
    reviewNote: r.review_note as string | null,
  };
}
export async function reviseDraft(
  id: string,
  expectedDigest: string,
  input: unknown,
  note: string,
  reviewer: string,
  dbPool: Pool = pool,
) {
  if (note.trim().length < 12 || note.length > 2000)
    throw new ProfileError(
      400,
      "REVIEW_REQUIRED",
      "请说明这次修订的内容和依据。",
    );
  const db = await dbPool.connect();
  try {
    await db.query("BEGIN");
    const row = (
      await db.query(
        "SELECT * FROM content_teaching_drafts WHERE id=$1 FOR UPDATE",
        [id],
      )
    ).rows[0];
    if (!row) throw new ProfileError(404, "DRAFT_NOT_FOUND", "草稿不存在。");
    if (row.status !== "review")
      throw new ProfileError(
        409,
        "DRAFT_NOT_REVIEWABLE",
        "已发布内容不能直接改写，请先创建修订稿。",
      );
    const data = (await readDraft(id, db))!;
    if (digest(data.draft) !== expectedDigest)
      throw new ProfileError(
        409,
        "DRAFT_CHANGED",
        "草稿已被另一处修改，请先读回当前内容。",
      );
    if (data.sourceChanged)
      throw new ProfileError(
        409,
        "SOURCE_CHANGED",
        "来源已变化，请核对新的来源草稿。",
      );
    const draft = teachingDraftSchema.parse(input);
    if (draft.topicKey !== data.draft.topicKey)
      throw new ProfileError(400, "TOPIC_ID_CHANGED", "修订不能改变专题身份。");
    try {
      validateGeneration({ drafts: [draft] }, data.context);
    } catch {
      throw new ProfileError(
        400,
        "DRAFT_INVALID",
        "修订未通过结构、篇幅、领域或出处检查；编辑内容仍保留。",
      );
    }
    await db.query(
      `UPDATE content_teaching_drafts SET draft=$2,edit_history=edit_history||jsonb_build_array(jsonb_build_object('draft',draft,'at',now(),'reviewer',$3::text,'note',$4::text)) WHERE id=$1`,
      [id, draft, reviewer, note.trim()],
    );
    await db.query("COMMIT");
    return { id, digest: digest(draft) };
  } catch (e) {
    await db.query("ROLLBACK");
    throw e;
  } finally {
    db.release();
  }
}
// Corrections are new publications, even when the external source is unchanged.
// One child per parent makes duplicate clicks/retries idempotent.
export async function createEditorialRevision(
  id: string,
  expectedDigest: string,
  reviewer: string,
  dbPool: Pool = pool,
) {
  const db = await dbPool.connect();
  try {
    await db.query("BEGIN");
    await db.query("SELECT pg_advisory_xact_lock(717052)");
    const parent = (
      await db.query(
        `SELECT d.*,p.active FROM content_teaching_drafts d
       JOIN content_publications p ON p.id=d.id WHERE d.id=$1 FOR UPDATE OF d,p`,
        [id],
      )
    ).rows[0];
    if (!parent || parent.status !== "published" || !parent.active)
      throw new ProfileError(
        409,
        "PUBLICATION_CHANGED",
        "请从当前发布版本创建修订稿。",
      );
    const data = (await readDraft(id, db))!;
    if (digest(data.draft) !== expectedDigest)
      throw new ProfileError(
        409,
        "DRAFT_CHANGED",
        "内容与查看时不同，请重新打开。",
      );
    const state = await verifyContextSources(db,data.context,true);
    if (state.changed || state.status!=="ready")
      throw new ProfileError(
        409,
        "SOURCE_CHANGED",
        "来源已变化或尚未核验，请先查看来源新版本。",
      );
    const jobId = digest(["editorial-review-v1", id]);
    const draftId = digest([jobId, parent.lesson_id]);
    await db.query(
      `INSERT INTO content_generation_jobs(id,snapshot_id,status,context,processor_version,history,finished_at)
       VALUES($1,$2,'review',$3,'editorial-review-v1',$4,now()) ON CONFLICT(id) DO NOTHING`,
      [
        jobId,
        parent.snapshot_id,
        data.context,
        JSON.stringify([
          {
            event: "editorial_revision",
            parentId: id,
            reviewer,
            at: new Date().toISOString(),
          },
        ]),
      ],
    );
    await db.query(
      `INSERT INTO content_teaching_drafts(id,job_id,lesson_id,snapshot_id,draft)
       VALUES($1,$2,$3,$4,$5) ON CONFLICT(id) DO NOTHING`,
      [draftId, jobId, parent.lesson_id, parent.snapshot_id, data.draft],
    );
    await db.query("COMMIT");
    return { id: draftId };
  } catch (e) {
    await db.query("ROLLBACK");
    throw e;
  } finally {
    db.release();
  }
}
// Only called by the local maintainer tool after explicit review, not a learner API.
export async function publishDraft(
  id: string,
  expectedDigest: string,
  note: string,
  dbPool: Pool = pool,
  reviewer = "local-maintainer",
) {
  if (note.trim().length < 12 || note.length > 2000)
    throw new ProfileError(
      400,
      "REVIEW_REQUIRED",
      "请记录对讲解、例子、练习答案和使用边界的审核结论。",
    );
  const db = await dbPool.connect();
  try {
    await db.query("BEGIN");
    await db.query("SELECT pg_advisory_xact_lock(717052)");
    const raw = (
      await db.query(
        "SELECT * FROM content_teaching_drafts WHERE id=$1 FOR UPDATE",
        [id],
      )
    ).rows[0];
    if (!raw)
      throw new ProfileError(404, "DRAFT_NOT_FOUND", "这份草稿不存在。");
    if (raw.status === "published") {
      await db.query("COMMIT");
      return { lessonId: raw.lesson_id, alreadyPublished: true };
    }
    if (raw.status !== "review")
      throw new ProfileError(409, "DRAFT_NOT_REVIEWABLE", "这份草稿已撤回。");
    const data = await readDraft(id, db);
    if (!data) throw Error("DRAFT_NOT_FOUND");
    const state = await verifyContextSources(db,data.context,true);
    if (state.changed || state.status!=="ready")
      throw new ProfileError(
        409,
        "SOURCE_CHANGED",
        "来源已变化或尚未核验，请先查看新版本。",
      );
    if (digest(data.draft) !== expectedDigest)
      throw new ProfileError(
        409,
        "DRAFT_CHANGED",
        "待发布内容与审核时不同，请重新查看。",
      );
    const job = (
      await db.query(
        "SELECT processor_version,history FROM content_generation_jobs WHERE id=$1",
        [raw.job_id],
      )
    ).rows[0];
    if (job.processor_version === "editorial-review-v1") {
      const parentId = job.history.find(
        (h: { event: string }) => h.event === "editorial_revision",
      )?.parentId;
      const active = (
        await db.query(
          "SELECT id FROM content_publications WHERE lesson_id=$1 AND active",
          [raw.lesson_id],
        )
      ).rows[0];
      if (!parentId || active?.id !== parentId)
        throw new ProfileError(
          409,
          "PUBLICATION_CHANGED",
          "教材已有新的发布版本，请核对后从最新版本创建修订稿。",
        );
    }
    validateGeneration({ drafts: [data.draft] }, data.context);
    const version = `auto-${id.slice(0, 20)}`,
      content = compileLesson(
        data.draft,
        data.document,
        raw.lesson_id,
        version,
        true,
        data.sources,
      );
    await db.query(
      "UPDATE content_publications SET active=false WHERE lesson_id=$1 AND active",
      [raw.lesson_id],
    );
    await db.query(
      `INSERT INTO content_publications(id,lesson_id,version,snapshot_id,content,domain_ids,topic_labels,review_note,reviewed_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [
        id,
        raw.lesson_id,
        version,
        raw.snapshot_id,
        content,
        JSON.stringify(data.draft.domainIds),
        JSON.stringify(data.draft.topics),
        note.trim(),
        reviewer,
      ],
    );
    await db.query(
      `UPDATE content_teaching_drafts SET status='published',review_note=$2,reviewed_at=now(),reviewed_by=$3 WHERE id=$1`,
      [id, note.trim(), reviewer],
    );
    await db.query("COMMIT");
    return { lessonId: raw.lesson_id, alreadyPublished: false };
  } catch (e) {
    await db.query("ROLLBACK");
    throw e;
  } finally {
    db.release();
  }
}
