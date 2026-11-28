import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { pool } from "../db";
import { ProfileError } from "../errors";
import { curriculum } from "../curriculum/catalog";
import { isCoreDomain } from "./domains";
import { fetchSource, SourceFetchError, type FetchResult } from "./fetch";
import { parseFeedEntries, type FeedEntry } from "./feed-parser";
import { parseSource, parserVersion } from "./parse";
import {
  cadenceIntervalSql,
  effectiveAuthorityTier,
  effectivePublisher,
  effectiveSourceCadence,
  effectiveSourceKind,
  registeredSources,
  type AuthorityTier,
  type RegisteredSource,
} from "./registry";
import { digest } from "./schema";
import { registerSources } from "./store";

type DB = Pick<PoolClient, "query">;

export type DeltaChangeKind =
  | "new_research"
  | "new_release"
  | "standard_update"
  | "policy_shift"
  | "correction";

export type DeltaPatchRow = {
  id: string;
  source_id: string;
  source_title: string;
  source_publisher: string;
  source_kind: string;
  domain_ids: string[];
  target_course_ids: string[];
  target_courses: { id: string; title: string }[];
  target_lesson_ids: string[];
  authority_tier: AuthorityTier;
  change_kind: DeltaChangeKind;
  title: string;
  source_url: string;
  published_at: string | null;
  key_changes: string[];
  prior_delta: string;
  study_takeaway: string;
  synthesizer: string;
  status: "review" | "published" | "dismissed";
  review_note: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
};

export function inferChangeKind(
  source: RegisteredSource,
  title: string,
): DeltaChangeKind {
  const kind = effectiveSourceKind(source);
  if (kind === "github_release") return "new_release";
  if (kind === "arxiv") return "new_research";
  if (/w3\.org|rfc|mcp|spec|standard|iso/i.test(`${source.url} ${title}`))
    return "standard_update";
  if (
    /bis\.org|federalreserve|sec\.gov|ecb\.europa|imf\.org|monetary|fomc|rule/i.test(
      `${source.url} ${title}`,
    )
  )
    return "policy_shift";
  return "new_research";
}

function tokenize(text: string): string[] {
  return [
    ...new Set(
      text
        .toLowerCase()
        .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, " ")
        .split(/\s+/)
        .filter((t) => t.length >= 2),
    ),
  ];
}

/**
 * Deterministically maps an incoming authoritative item to the most relevant
 * courses and lessons in the curriculum (within the source's domains).
 */
export function matchAffectedCurriculum(
  source: RegisteredSource,
  title: string,
  summary: string,
) {
  const haystack = `${title} ${summary} ${source.title}`.toLowerCase();
  const tokens = tokenize(haystack);

  const candidates = curriculum.courses.filter((c) =>
    source.domainIds.includes(c.domainId),
  );
  const scoredCourses = candidates
    .map((course) => {
      let score = course.sourceIds.includes(source.id) ? 10 : 1;
      const corpus = [
        course.id,
        course.title,
        course.topic,
        course.outcome,
        ...course.keywords,
        ...course.lessons.flatMap((l) => [l.title, ...(l.searchTerms ?? [])]),
      ]
        .join(" ")
        .toLowerCase();
      for (const tok of tokens) {
        if (tok.length >= 3 && corpus.includes(tok)) score += 2;
      }
      return { course, score };
    })
    .sort((a, b) => b.score - a.score || a.course.tier - b.course.tier);

  const chosenCourses = scoredCourses.slice(0, 2).map((x) => x.course);
  const targetCourseIds = chosenCourses.map((c) => c.id);

  const scoredLessons = chosenCourses
    .flatMap((course) =>
      course.lessons.map((lesson) => {
        const lCorpus = [
          lesson.title,
          ...lesson.concepts,
          ...(lesson.searchTerms ?? []),
        ]
          .join(" ")
          .toLowerCase();
        let score = lesson.sourceIds.includes(source.id) ? 8 : 1;
        for (const tok of tokens) {
          if (tok.length >= 3 && lCorpus.includes(tok)) score += 2;
        }
        return { id: lesson.id, score };
      }),
    )
    .sort((a, b) => b.score - a.score);

  const targetLessonIds = scoredLessons.slice(0, 3).map((x) => x.id);
  return { targetCourseIds, targetLessonIds };
}

function buildDeterministicDelta(
  source: RegisteredSource,
  entry: FeedEntry,
  changeKind: DeltaChangeKind,
) {
  const sentences = entry.summary
    .split(/(?<=[。.!?;\n])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 16);

  const keyChanges = (
    sentences.length
      ? sentences.slice(0, 3)
      : [
          `来源「${effectivePublisher(source)}」发布新条目：${entry.title}`,
          entry.authors.length
            ? `作者/发布机构：${entry.authors.join("、")}`
            : `原始出处：${entry.url}`,
        ]
  ).map((s) => s.slice(0, 260));

  const kindText: Record<DeltaChangeKind, string> = {
    new_research:
      "该前沿研究补充了既有基础教材之外的最新实证结论或方法变体，可对照课程核心假设检视适用边界。",
    new_release:
      "该版本更新带来了工程接口、性能特性或行为变更，实操时需对照本版 Release Notes 核对兼容性。",
    standard_update:
      "国际标准或协议规范出现更新，落地实现需对照新条款核查既有 Schema 与契约兼容性。",
    policy_shift:
      "监管机构或央行发布了最新研究/政策口径，分析与建模时需结合最新宏观与合规前提更新假设。",
    correction: "权威来源对既有口径或技术细节进行了修订，需核对历史笔记与练习结论。",
  };

  const studyTakeaway =
    changeKind === "new_release"
      ? `建议在对应实战课程练习时核对「${entry.title}」中的变更项与迁移说明，并按需补充到个人笔记。`
      : `建议先速览原文摘要与核心证据（${effectivePublisher(source)}），再结合站内对应课程检验它扩展或修正了哪条既有结论。`;

  return {
    title: entry.title.slice(0, 220),
    keyChanges,
    priorDelta: kindText[changeKind],
    studyTakeaway,
    synthesizer: "deterministic-extract",
  };
}

const llmDeltaSchema = z.object({
  titleZh: z.string().min(4).max(200),
  keyChanges: z.array(z.string().min(6).max(260)).min(1).max(4),
  priorDelta: z.string().min(8).max(400),
  studyTakeaway: z.string().min(8).max(400),
});

async function synthesizeDelta(
  source: RegisteredSource,
  entry: FeedEntry,
  changeKind: DeltaChangeKind,
  courseTitles: string[],
  enableLlm: boolean,
) {
  const fallback = buildDeterministicDelta(source, entry, changeKind);
  const apiKey = process.env.LEARNING_TUTOR_API_KEY?.trim();
  const baseUrl = process.env.LEARNING_TUTOR_BASE_URL?.trim();
  const model = process.env.LEARNING_TUTOR_MODEL?.trim() || "deepseek-flash";
  if (!enableLlm || !apiKey || !baseUrl || process.env.LEARNING_E2E === "1") {
    return fallback;
  }

  try {
    const res = await fetch(`${baseUrl.replace(/\/$/, "")}/chat/completions`, {
      method: "POST",
      signal: AbortSignal.timeout(15000),
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content:
              "你是严谨的科技与金融课程知识增量编辑。只能依据用户提供的真实权威来源摘要，提炼中文结构化增量演进补丁（Delta Patch）。禁止编造摘要中没有的实验数字、性能倍数或结论。必须输出严格 JSON：{\"titleZh\":\"简洁中文标题（保留关键专有名词）\",\"keyChanges\":[\"要点1\",\"要点2\"],\"priorDelta\":\"相比既有经典方法/旧版本新增或修正了什么\",\"studyTakeaway\":\"给学习者的具体核验或实践建议\"}。",
          },
          {
            role: "user",
            content: JSON.stringify({
              publisher: effectivePublisher(source),
              authorityTier: effectiveAuthorityTier(source),
              changeKind,
              relatedCourses: courseTitles,
              originalTitle: entry.title,
              publishedAt: entry.publishedAt,
              authors: entry.authors,
              summary: entry.summary.slice(0, 1500),
            }),
          },
        ],
      }),
    });
    if (!res.ok) return fallback;
    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const raw = json.choices?.[0]?.message?.content?.trim();
    if (!raw) return fallback;
    const parsed = llmDeltaSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) return fallback;
    return {
      title: parsed.data.titleZh,
      keyChanges: parsed.data.keyChanges,
      priorDelta: parsed.data.priorDelta,
      studyTakeaway: parsed.data.studyTakeaway,
      synthesizer: model,
    };
  } catch {
    return fallback;
  }
}

export type IncrementalSyncOptions = {
  tier?: "core" | "all";
  domainId?: string;
  sourceId?: string;
  maxSources?: number;
  maxItemsPerSource?: number;
  forceDue?: boolean;
  enableLlm?: boolean;
  fetch?: (
    source: RegisteredSource,
    previous?: { etag: string; modified: string },
  ) => Promise<FetchResult>;
};

export type IncrementalSyncResult = {
  busy: boolean;
  checkedSources: number;
  unchangedSources: number;
  failedSources: number;
  newItems: number;
  createdPatches: number;
  details: Array<{
    sourceId: string;
    title: string;
    status: "updated" | "unchanged" | "failed";
    newItems: number;
    createdPatches: number;
    error?: string;
  }>;
};

/**
 * True item-level incremental ingestion engine (D73 / M3-09):
 * - Multi-protocol (arXiv / GitHub Releases / RSS / Atom / HTML block diff)
 * - Uses ETag / If-Modified-Since + content_feed_items unique cursor
 * - Only creates Delta Patches for genuinely new or modified items
 * - Always lands patches in status = 'review' (never auto-publishes!)
 */
export async function syncIncrementalSources(
  dbPool: Pool = pool,
  options: IncrementalSyncOptions = {},
): Promise<IncrementalSyncResult> {
  const db = await dbPool.connect();
  let locked = false;
  try {
    const dbName = (await db.query("SELECT current_database() AS name"))
      .rows[0].name as string;
    if (
      /^learning_(test|e2e|restore|upgrade)_/.test(dbName) &&
      !options.fetch
    ) {
      throw Error("TEST_EXTERNAL_ACCESS_DISABLED");
    }

    locked = !!(
      await db.query("SELECT pg_try_advisory_lock(717055) AS locked")
    ).rows[0].locked;
    if (!locked) {
      return {
        busy: true,
        checkedSources: 0,
        unchangedSources: 0,
        failedSources: 0,
        newItems: 0,
        createdPatches: 0,
        details: [],
      };
    }

    await registerSources(db);

    const tier = options.tier ?? "core";
    const maxSources = Math.min(Math.max(options.maxSources ?? 6, 1), 30);
    const maxItemsPerSource = Math.min(
      Math.max(options.maxItemsPerSource ?? 4, 1),
      10,
    );
    const forceDue = options.forceDue ?? false;
    const enableLlm = options.enableLlm ?? false;

    const states = (
      await db.query(
        `SELECT st.source_id, st.etag, st.last_modified, st.snapshot_id, st.next_check_at, st.checked_at, s.document
         FROM content_source_state st
         LEFT JOIN content_source_snapshots s ON s.id = st.snapshot_id`,
      )
    ).rows;
    const stateMap = new Map(states.map((r) => [r.source_id as string, r]));

    const nowMs = Date.now();
    const eligible = registeredSources
      .filter((s) => {
        if (options.sourceId) return s.id === options.sourceId;
        if (options.domainId && !s.domainIds.includes(options.domainId))
          return false;
        if (tier === "core" && !s.domainIds.some(isCoreDomain)) return false;
        // For general sweeps, prioritize continuous feeds; single sourceId allows HTML too
        if (!options.sourceId && effectiveSourceKind(s) === "html")
          return false;
        const st = stateMap.get(s.id);
        if (!forceDue && st?.next_check_at && Date.parse(st.next_check_at) > nowMs) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        // Never-checked sources first, then oldest checked_at, S1 before S2 before S3
        const sa = stateMap.get(a.id)?.checked_at
          ? Date.parse(stateMap.get(a.id)!.checked_at)
          : 0;
        const sb = stateMap.get(b.id)?.checked_at
          ? Date.parse(stateMap.get(b.id)!.checked_at)
          : 0;
        if (sa !== sb) return sa - sb;
        return effectiveAuthorityTier(a).localeCompare(
          effectiveAuthorityTier(b),
        );
      })
      .slice(0, maxSources);

    const summary: IncrementalSyncResult = {
      busy: false,
      checkedSources: 0,
      unchangedSources: 0,
      failedSources: 0,
      newItems: 0,
      createdPatches: 0,
      details: [],
    };

    const courseTitleById = new Map(
      curriculum.courses.map((c) => [c.id, c.title]),
    );

    for (const source of eligible) {
      summary.checkedSources++;
      const st = stateMap.get(source.id);
      const interval = cadenceIntervalSql(effectiveSourceCadence(source));
      await db.query(
        `UPDATE content_source_state SET status = 'checking', updated_at = now() WHERE source_id = $1`,
        [source.id],
      );

      try {
        const prior =
          st?.etag || st?.last_modified
            ? {
                etag: (st.etag as string) || "",
                modified: (st.last_modified as string) || "",
              }
            : undefined;
        const fetched = await (options.fetch || fetchSource)(source, prior);

        if (fetched.status === "unchanged") {
          summary.unchangedSources++;
          await db.query(
            `UPDATE content_source_state
             SET status = 'unchanged', checked_at = now(), next_check_at = now() + $2::interval,
                 error_code = NULL, attempts = 0, updated_at = now()
             WHERE source_id = $1`,
            [source.id, interval],
          );
          summary.details.push({
            sourceId: source.id,
            title: source.title,
            status: "unchanged",
            newItems: 0,
            createdPatches: 0,
          });
          continue;
        }

        const kind = effectiveSourceKind(source);
        const doc = parseSource(fetched.body, source);
        const snapshotId = digest([
          source.id,
          source.url,
          parserVersion,
          doc.bodyHash,
        ]);

        let entries: FeedEntry[] = [];
        if (kind !== "html") {
          entries = parseFeedEntries(fetched.body, source, maxItemsPerSource);
        } else {
          // Incremental block-level diff for HTML sources against prior snapshot
          const prevBlocks = new Set(
            ((st?.document?.blocks as Array<{ id: string }> | undefined) ?? []).map(
              (b) => b.id,
            ),
          );
          const addedBlocks = doc.blocks.filter(
            (b) => b.kind !== "heading" && !prevBlocks.has(b.id),
          );
          if (addedBlocks.length > 0 && st?.snapshot_id !== snapshotId) {
            const excerpt = addedBlocks
              .slice(0, 4)
              .map((b) => (b.heading ? `[${b.heading}] ${b.text}` : b.text))
              .join(" ")
              .slice(0, 1400);
            entries = [
              {
                itemKey: `html-diff:${doc.bodyHash.slice(0, 16)}`,
                title: `${source.title}（正文增量更新 · 新增 ${addedBlocks.length} 处内容块）`,
                url: source.url,
                publishedAt: doc.fetchedAt,
                summary: excerpt,
                authors: [effectivePublisher(source)],
                categories: source.domainIds,
                contentHash: doc.bodyHash,
              },
            ];
          }
        }

        let sourceNewItems = 0;
        let sourcePatches = 0;

        // Pre-check which entries are new/changed and run LLM synthesis OUTSIDE the DB transaction
        // so PostgreSQL row locks are never held across external HTTP calls.
        type PreparedEntry = {
          entry: FeedEntry;
          feedItemId: string;
          changeKind: DeltaChangeKind;
          targetCourseIds: string[];
          targetLessonIds: string[];
          delta: Awaited<ReturnType<typeof synthesizeDelta>>;
          patchId: string;
        };
        const unchangedIds: string[] = [];
        const pendingEntries: Array<{ entry: FeedEntry; feedItemId: string }> =
          [];
        for (const entry of entries) {
          const feedItemId = digest([source.id, entry.itemKey]);
          const existingItem = (
            await db.query(
              `SELECT content_hash FROM content_feed_items WHERE id = $1`,
              [feedItemId],
            )
          ).rows[0] as { content_hash: string } | undefined;
          if (existingItem && existingItem.content_hash === entry.contentHash) {
            unchangedIds.push(feedItemId);
          } else {
            pendingEntries.push({ entry, feedItemId });
          }
        }

        // Parallelize synthesis (concurrency 3) for responsive manual & scheduled sync
        const prepared: PreparedEntry[] = [];
        for (let i = 0; i < pendingEntries.length; i += 3) {
          const batch = pendingEntries.slice(i, i + 3);
          const batchResults = await Promise.all(
            batch.map(async ({ entry, feedItemId }) => {
              const changeKind = inferChangeKind(source, entry.title);
              const { targetCourseIds, targetLessonIds } =
                matchAffectedCurriculum(source, entry.title, entry.summary);
              const delta = await synthesizeDelta(
                source,
                entry,
                changeKind,
                targetCourseIds.map((id) => courseTitleById.get(id) || id),
                enableLlm,
              );
              const patchId = digest([
                "delta-v1",
                source.id,
                entry.itemKey,
                entry.contentHash,
              ]);
              return {
                entry,
                feedItemId,
                changeKind,
                targetCourseIds,
                targetLessonIds,
                delta,
                patchId,
              };
            }),
          );
          prepared.push(...batchResults);
        }

        await db.query("BEGIN");
        try {
          await db.query(
            `INSERT INTO content_source_snapshots(id, source_id, document, raw_body)
             VALUES($1, $2, $3, $4) ON CONFLICT(id) DO NOTHING`,
            [snapshotId, source.id, doc, fetched.body],
          );

          const nextStatus =
            doc.availability === "body"
              ? st?.snapshot_id === snapshotId
                ? "unchanged"
                : "ready"
              : "limited";

          await db.query(
            `UPDATE content_source_state
             SET previous_snapshot_id = CASE WHEN $2::boolean AND snapshot_id IS DISTINCT FROM $3 THEN snapshot_id ELSE previous_snapshot_id END,
                 snapshot_id = CASE WHEN $2::boolean THEN $3 ELSE snapshot_id END,
                 status = $4, checked_at = now(), next_check_at = now() + $5::interval,
                 etag = CASE WHEN $2 THEN $6 ELSE '' END,
                 last_modified = CASE WHEN $2 THEN $7 ELSE '' END,
                 error_code = $8, attempts = 0, updated_at = now()
             WHERE source_id = $1`,
            [
              source.id,
              doc.availability === "body",
              snapshotId,
              nextStatus,
              interval,
              fetched.etag,
              fetched.modified,
              doc.availability === "body" ? null : "BODY_INCOMPLETE",
            ],
          );

          if (unchangedIds.length > 0) {
            await db.query(
              `UPDATE content_feed_items SET last_seen_at = now() WHERE id = ANY($1::text[])`,
              [unchangedIds],
            );
          }

          for (const item of prepared) {
            sourceNewItems++;
            await db.query(
              `INSERT INTO content_feed_items(id, source_id, item_key, title, url, published_at, summary, authors, content_hash)
               VALUES($1, $2, $3, $4, $5, $6, $7, $8, $9)
               ON CONFLICT(id) DO UPDATE SET
                 title = EXCLUDED.title,
                 url = EXCLUDED.url,
                 published_at = EXCLUDED.published_at,
                 summary = EXCLUDED.summary,
                 authors = EXCLUDED.authors,
                 content_hash = EXCLUDED.content_hash,
                 last_seen_at = now()`,
              [
                item.feedItemId,
                source.id,
                item.entry.itemKey,
                item.entry.title,
                item.entry.url,
                item.entry.publishedAt,
                item.entry.summary,
                JSON.stringify(item.entry.authors),
                item.entry.contentHash,
              ],
            );

            const inserted = await db.query(
              `INSERT INTO content_delta_patches(
                 id, source_id, feed_item_id, domain_ids, target_course_ids, target_lesson_ids,
                 authority_tier, change_kind, title, source_url, published_at,
                 key_changes, prior_delta, study_takeaway, synthesizer, status
               ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,'review')
               ON CONFLICT(id) DO NOTHING
               RETURNING id`,
              [
                item.patchId,
                source.id,
                item.feedItemId,
                JSON.stringify(source.domainIds),
                JSON.stringify(item.targetCourseIds),
                JSON.stringify(item.targetLessonIds),
                effectiveAuthorityTier(source),
                item.changeKind,
                item.delta.title,
                item.entry.url,
                item.entry.publishedAt,
                JSON.stringify(item.delta.keyChanges),
                item.delta.priorDelta,
                item.delta.studyTakeaway,
                item.delta.synthesizer,
              ],
            );
            if (inserted.rowCount) sourcePatches++;
          }

          await db.query("COMMIT");
        } catch (err) {
          await db.query("ROLLBACK");
          throw err;
        }

        summary.newItems += sourceNewItems;
        summary.createdPatches += sourcePatches;
        if (sourceNewItems === 0) summary.unchangedSources++;
        summary.details.push({
          sourceId: source.id,
          title: source.title,
          status: sourceNewItems > 0 ? "updated" : "unchanged",
          newItems: sourceNewItems,
          createdPatches: sourcePatches,
        });
      } catch (err) {
        summary.failedSources++;
        const code =
          err instanceof SourceFetchError
            ? err.code
            : err instanceof Error && err.name === "TimeoutError"
              ? "TIMEOUT"
              : "PROCESSING_FAILED";
        await db.query(
          `UPDATE content_source_state
           SET status = 'failed', error_code = $2, attempts = attempts + 1,
               checked_at = now(), next_check_at = now() + interval '6 hours', updated_at = now()
           WHERE source_id = $1`,
          [source.id, code],
        );
        summary.details.push({
          sourceId: source.id,
          title: source.title,
          status: "failed",
          newItems: 0,
          createdPatches: 0,
          error: code,
        });
      }
    }

    return summary;
  } finally {
    if (locked) {
      await db.query("SELECT pg_advisory_unlock(717055)").catch(() => {});
    }
    db.release();
  }
}

function hydrateDeltaRow(r: Record<string, unknown>): DeltaPatchRow {
  const source = registeredSources.find((s) => s.id === r.source_id);
  const courseMap = new Map(curriculum.courses.map((c) => [c.id, c.title]));
  const targetCourseIds = Array.isArray(r.target_course_ids)
    ? (r.target_course_ids as string[])
    : [];
  return {
    id: r.id as string,
    source_id: r.source_id as string,
    source_title: source?.title || (r.source_id as string),
    source_publisher: source ? effectivePublisher(source) : "权威来源",
    source_kind: source ? effectiveSourceKind(source) : "html",
    domain_ids: Array.isArray(r.domain_ids) ? (r.domain_ids as string[]) : [],
    target_course_ids: targetCourseIds,
    target_courses: targetCourseIds.map((id) => ({
      id,
      title: courseMap.get(id) || id,
    })),
    target_lesson_ids: Array.isArray(r.target_lesson_ids)
      ? (r.target_lesson_ids as string[])
      : [],
    authority_tier: (r.authority_tier as AuthorityTier) || "S2",
    change_kind: (r.change_kind as DeltaChangeKind) || "new_research",
    title: r.title as string,
    source_url: r.source_url as string,
    published_at: r.published_at ? new Date(String(r.published_at)).toISOString() : null,
    key_changes: Array.isArray(r.key_changes) ? (r.key_changes as string[]) : [],
    prior_delta: (r.prior_delta as string) || "",
    study_takeaway: (r.study_takeaway as string) || "",
    synthesizer: (r.synthesizer as string) || "deterministic-extract",
    status: (r.status as "review" | "published" | "dismissed") || "review",
    review_note: (r.review_note as string | null) ?? null,
    reviewed_by: (r.reviewed_by as string | null) ?? null,
    reviewed_at: r.reviewed_at ? new Date(String(r.reviewed_at)).toISOString() : null,
    created_at: new Date(String(r.created_at)).toISOString(),
  };
}

export async function listDeltaPatches(
  db: DB = pool,
  limit = 120,
): Promise<DeltaPatchRow[]> {
  try {
    const rows = (
      await db.query(
        `SELECT * FROM content_delta_patches
         WHERE status IN ('review', 'published')
         ORDER BY COALESCE(published_at, created_at) DESC, created_at DESC
         LIMIT $1`,
        [limit],
      )
    ).rows;
    return rows.map((r) => hydrateDeltaRow(r));
  } catch {
    return [];
  }
}

export async function publishedDeltasForLesson(
  lessonId: string,
  courseId?: string,
  db: DB = pool,
): Promise<DeltaPatchRow[]> {
  try {
    const rows = (
      await db.query(
        `SELECT * FROM content_delta_patches
         WHERE status = 'published'
           AND (
             target_lesson_ids ? $1
             OR ($2::text IS NOT NULL AND target_course_ids ? $2)
           )
         ORDER BY COALESCE(published_at, created_at) DESC
         LIMIT 8`,
        [lessonId, courseId ?? null],
      )
    ).rows;
    return rows.map((r) => hydrateDeltaRow(r));
  } catch {
    return [];
  }
}

export async function reviewDeltaPatch(
  id: string,
  decision: "published" | "dismissed",
  note: string,
  reviewer: string,
  db: DB = pool,
) {
  if (!/^[a-f0-9]{64}$/.test(id)) {
    throw new ProfileError(400, "INVALID_DELTA_ID", "增量补丁编号无效。");
  }
  const trimmed = note.trim();
  if (trimmed.length < 4 || trimmed.length > 1000) {
    throw new ProfileError(
      400,
      "REVIEW_REQUIRED",
      "请填写简短核验意见（4–1000 字）后再确认操作。",
    );
  }
  const res = await db.query(
    `UPDATE content_delta_patches
     SET status = $2, review_note = $3, reviewed_by = $4, reviewed_at = now()
     WHERE id = $1
     RETURNING *`,
    [id, decision, trimmed, reviewer],
  );
  if (!res.rowCount) {
    throw new ProfileError(404, "DELTA_NOT_FOUND", "这条增量动态不存在。");
  }
  return hydrateDeltaRow(res.rows[0]);
}
