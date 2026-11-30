import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { pool } from "../db";
import { ProfileError } from "../errors";
import { curriculum } from "../curriculum/catalog";
import { domainTitle, isCoreDomain } from "./domains";
import { fetchSource, SourceFetchError, type FetchResult } from "./fetch";
import { parseFeedEntries, type FeedEntry } from "./feed-parser";
import { parseSource, parserVersion } from "./parse";
import {
  cadenceIntervalSql,
  effectiveAuthorityTier,
  effectiveEvolutionMode,
  effectivePublisher,
  effectiveSourceCadence,
  effectiveSourceKind,
  evolutionModeSchema,
  registeredSources,
  type AuthorityTier,
  type EvolutionMode,
  type RegisteredSource,
  type SourceCadence,
  type SourceKind,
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

export type UserDeltaDecision = "adopted" | "dismissed" | null;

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
  user_decision: UserDeltaDecision;
  user_note_id: string | null;
};

export type GateDecision = {
  pass: boolean;
  reason?: string;
};

export type SourceGovernanceRow = {
  id: string;
  title: string;
  url: string;
  domainIds: string[];
  kind: SourceKind;
  authorityTier: AuthorityTier;
  cadence: SourceCadence;
  publisher: string;
  isCore: boolean;
  defaultEvolutionMode: EvolutionMode;
  evolutionMode: EvolutionMode;
  enabled: boolean;
  reviewNote: string;
  updatedBy: string | null;
  updatedAt: string | null;
  status: string;
  checkedAt: string | null;
  errorCode: string | null;
  publishedDeltaCount: number;
  legacyReviewCount: number;
};

export function inferChangeKind(
  source: RegisteredSource,
  title: string,
): DeltaChangeKind {
  const kind = effectiveSourceKind(source);
  if (kind === "openalex" || kind === "arxiv") return "new_research";
  if (/w3\.org|rfc|mcp|spec|standard|iso/i.test(`${source.url} ${title}`))
    return "standard_update";
  if (kind === "github_release") return "new_release";
  if (
    /bis\.org|federalreserve|sec\.gov|ecb\.europa|imf\.org|monetary|fomc|rule/i.test(
      `${source.url} ${title}`,
    )
  )
    return "policy_shift";
  return "new_research";
}

/**
 * Gate 1 (D74): Deterministic zero-LLM noise filter.
 * Rejects commit/build tags (e.g. b12844), patch releases (vX.Y.Z with Z > 0),
 * pre-releases (rc/alpha/beta/nightly), routine maintenance commits, PR/event fluff,
 * and disabled/off sources before any LLM call or delta creation.
 */
export function evaluateDeterministicGate(
  source: RegisteredSource,
  entry: FeedEntry,
  evolutionMode: EvolutionMode,
): GateDecision {
  if (evolutionMode === "off") {
    return { pass: false, reason: "source_evolution_off" };
  }

  const title = entry.title.trim();
  const summary = entry.summary.trim();
  if (!title) {
    return { pass: false, reason: "empty_title" };
  }

  if (evolutionMode === "milestone_release") {
    // Build/commit tags like "b12844", "ggml-org b12844 fix 12B label", or git short hashes
    if (/(?:^|[\s:/-])b\d{3,7}(?:$|[\s:/-])/i.test(title)) {
      return { pass: false, reason: "commit_build_tag_noise" };
    }
    if (/^[0-9a-f]{7,40}\b/i.test(title)) {
      return { pass: false, reason: "commit_hash_noise" };
    }
    // Pre-release / nightly / canary tags
    if (
      /\b(rc[\d.-]*|alpha[\d.-]*|beta[\d.-]*|nightly|canary|dev\d*|pre-?release|snapshot)\b/i.test(
        title,
      )
    ) {
      return { pass: false, reason: "prerelease_noise" };
    }
    // Patch versions x.y.Z where Z > 0 (allow major/minor like v2.9.0, v0.10.0, 3.0)
    const semverMatch = title.match(
      /(?:^|[^\d.])v?(\d+)\.(\d+)\.(\d+)(?=$|[^\d])/i,
    );
    if (semverMatch && Number(semverMatch[3]) > 0) {
      return { pass: false, reason: "patch_release_noise" };
    }
    // Routine fix/chore/typo/bump titles
    if (
      /^(fix|hotfix|chore|ci|build|docs|style|refactor|test|bump|revert|merge|typo|lint)\b[:(\s-]/i.test(
        title,
      ) ||
      /\b(fix\s+\w+\s+label|bump\s+version|dependency\s+update|minor\s+bug\s*fix)\b/i.test(
        title,
      )
    ) {
      return { pass: false, reason: "maintenance_commit_noise" };
    }
    if (summary.length < 30 && !semverMatch && !/\brelease\b/i.test(title)) {
      return { pass: false, reason: "thin_release_note" };
    }
  }

  if (evolutionMode === "curated_editorial") {
    if (
      /\b(join our team|we['’]re hiring|careers|event recap|webinar|livestream|office hours|podcast episode|weekly links|linkblog|sponsor|partnership announcement|funding round|series [a-f])\b/i.test(
        `${title} ${summary.slice(0, 220)}`,
      )
    ) {
      return { pass: false, reason: "marketing_or_event_fluff" };
    }
    if (summary.length < 70) {
      return { pass: false, reason: "short_linkpost_noise" };
    }
  }

  if (evolutionMode === "spec_standard") {
    if (/^(typo|chore|ci|docs:\s*fix\s+typo)\b/i.test(title)) {
      return { pass: false, reason: "spec_editorial_typo" };
    }
  }

  if (evolutionMode === "academic_high_signal") {
    if (
      /^(erratum|corrigendum|retraction|editorial|preface|table of contents|author correction)\b/i.test(
        title,
      )
    ) {
      return { pass: false, reason: "non_substantive_academic_notice" };
    }
    if (effectiveSourceKind(source) === "openalex" && summary.length < 50) {
      return { pass: false, reason: "missing_academic_abstract" };
    }
  }

  return { pass: true };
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
        return { id: lesson.id, title: lesson.title, concepts: lesson.concepts, score };
      }),
    )
    .sort((a, b) => b.score - a.score);

  const targetLessons = scoredLessons.slice(0, 3);
  const targetLessonIds = targetLessons.map((x) => x.id);
  return {
    targetCourseIds,
    targetLessonIds,
    lessonHints: targetLessons.map((l) => `${l.title}（${l.concepts.slice(0, 4).join("、")}）`),
  };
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
          `来源「${effectivePublisher(source)}」发布高信号进展：${entry.title}`,
          entry.authors.length
            ? `作者/发布机构：${entry.authors.join("、")}`
            : `原始出处：${entry.url}`,
        ]
  ).map((s) => s.slice(0, 260));

  const kindText: Record<DeltaChangeKind, string> = {
    new_research:
      "该高引前沿研究扩展了既有基础教材的方法或实证结论，建议对照站内课程核心假设核验适用前提。",
    new_release:
      "该重要版本引入了关键工程能力、架构优化或接口变更，实操时请对照官方 Release Notes 核查兼容性。",
    standard_update:
      "开放协议或国际标准出现重要修订，落地实现需对照新条款核查既有 Schema 与信任边界。",
    policy_shift:
      "监管机构或央行发布了最新研究/政策口径，分析与建模时需结合最新宏观与合规前提更新假设。",
    correction: "权威来源对既有口径或技术细节进行了修订，需核对历史笔记与练习结论。",
  };

  const studyTakeaway =
    changeKind === "new_release"
      ? `建议先对照原文核实「${entry.title}」的架构/API 变更项，再决定是否收录到「我的知识」。`
      : `建议对照原文（${effectivePublisher(source)}）核实核心证据与实验前提，再自主决定是否采纳进个人知识库。`;

  return {
    worthUpdating: true as const,
    rejectReason: "",
    title: entry.title.slice(0, 220),
    keyChanges,
    priorDelta: kindText[changeKind],
    studyTakeaway,
    synthesizer: "deterministic-extract",
  };
}

const llmGateDeltaSchema = z.object({
  worthUpdating: z.boolean(),
  rejectReason: z.string().max(240).optional().default(""),
  cognitiveDimension: z
    .enum([
      "paradigm_shift",
      "architecture_perf",
      "protocol_contract",
      "empirical_evidence",
      "none",
    ])
    .optional()
    .default("empirical_evidence"),
  titleZh: z.string().max(200).optional().default(""),
  keyChanges: z.array(z.string().min(4).max(260)).max(4).optional().default([]),
  priorDelta: z.string().max(400).optional().default(""),
  studyTakeaway: z.string().max(400).optional().default(""),
});

export type SynthesizedDelta =
  | {
      worthUpdating: false;
      rejectReason: string;
      synthesizer: string;
    }
  | {
      worthUpdating: true;
      rejectReason: string;
      title: string;
      keyChanges: string[];
      priorDelta: string;
      studyTakeaway: string;
      synthesizer: string;
    };

export type LlmSynthesizerFn = (
  source: RegisteredSource,
  entry: FeedEntry,
  changeKind: DeltaChangeKind,
  courseTitles: string[],
  lessonHints: string[],
  evolutionMode: EvolutionMode,
) => Promise<SynthesizedDelta>;

async function synthesizeDelta(
  source: RegisteredSource,
  entry: FeedEntry,
  changeKind: DeltaChangeKind,
  courseTitles: string[],
  lessonHints: string[],
  evolutionMode: EvolutionMode,
  enableLlm: boolean,
  customSynthesizer?: LlmSynthesizerFn,
): Promise<SynthesizedDelta> {
  if (customSynthesizer) {
    return customSynthesizer(
      source,
      entry,
      changeKind,
      courseTitles,
      lessonHints,
      evolutionMode,
    );
  }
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
      signal: AbortSignal.timeout(18000),
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.15,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content: [
              "你是严谨的科技与学术课程认知演进闸门编辑（Gate 2）。",
              "第一步：先用四个认知增量问题严格裁决本条目是否真正值得推送给学习者：",
              "1) 是否带来新范式、新核心机制或理论突破？",
              "2) 是否改写关键工程架构、推理效率或扩展边界？",
              "3) 是否变更主流开放协议、接口契约或行业标准？",
              "4) 是否提供可复现的反常识实证结果或权威评测结论？",
              "如果以上四条全部不满足（例如小补丁修复、例行依赖升级、公关新闻、泛泛活动通告、无实质内容的短链），必须输出 {\"worthUpdating\":false,\"cognitiveDimension\":\"none\",\"rejectReason\":\"简短中文拦截原因\"}。",
              "第二步：仅当满足至少一条时，严格基于用户提供的真实权威来源摘要输出 JSON（禁止编造摘要中没有的数字、倍数或结论）：",
              "{\"worthUpdating\":true,\"cognitiveDimension\":\"paradigm_shift|architecture_perf|protocol_contract|empirical_evidence\",\"titleZh\":\"简洁中文标题（保留关键专有名词）\",\"keyChanges\":[\"要点1\",\"要点2\"],\"priorDelta\":\"相比既有课程基线新增或修正了什么认知\",\"studyTakeaway\":\"给学习者的具体核验或实践建议\"}。",
            ].join("\n"),
          },
          {
            role: "user",
            content: JSON.stringify({
              publisher: effectivePublisher(source),
              authorityTier: effectiveAuthorityTier(source),
              evolutionMode,
              changeKind,
              relatedCourses: courseTitles,
              relatedLessons: lessonHints,
              originalTitle: entry.title,
              publishedAt: entry.publishedAt,
              citedByCount: entry.citedByCount,
              venue: entry.venue,
              authors: entry.authors,
              summary: entry.summary.slice(0, 1800),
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
    const parsed = llmGateDeltaSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) return fallback;
    if (!parsed.data.worthUpdating) {
      return {
        worthUpdating: false,
        rejectReason: parsed.data.rejectReason || "认知增量不足，已拦截",
        synthesizer: model,
      };
    }
    return {
      worthUpdating: true,
      rejectReason: "",
      title: parsed.data.titleZh.trim() || fallback.title,
      keyChanges:
        parsed.data.keyChanges.length > 0
          ? parsed.data.keyChanges
          : fallback.keyChanges,
      priorDelta: parsed.data.priorDelta.trim() || fallback.priorDelta,
      studyTakeaway: parsed.data.studyTakeaway.trim() || fallback.studyTakeaway,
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
  synthesize?: LlmSynthesizerFn;
};

export type IncrementalSyncResult = {
  busy: boolean;
  checkedSources: number;
  unchangedSources: number;
  failedSources: number;
  newItems: number;
  createdPatches: number;
  filteredNoise: number;
  details: Array<{
    sourceId: string;
    title: string;
    status: "updated" | "unchanged" | "failed";
    newItems: number;
    createdPatches: number;
    filteredNoise: number;
    error?: string;
  }>;
};

async function readGovernanceMap(db: DB) {
  try {
    const rows = (
      await db.query<{
        source_id: string;
        enabled: boolean;
        evolution_mode: EvolutionMode;
        review_note: string;
        updated_by: string | null;
        updated_at: Date | string;
      }>(
        `SELECT source_id, enabled, evolution_mode, review_note, updated_by, updated_at
         FROM content_source_governance`,
      )
    ).rows;
    return new Map(rows.map((r) => [r.source_id, r]));
  } catch {
    return new Map<
      string,
      {
        source_id: string;
        enabled: boolean;
        evolution_mode: EvolutionMode;
        review_note: string;
        updated_by: string | null;
        updated_at: Date | string;
      }
    >();
  }
}

/**
 * D74 / M3-10 High-Signal Knowledge Evolution Engine:
 * - Admin governs SOURCES (enabled + evolutionMode in content_source_governance)
 * - Gate 1 (deterministic rules) rejects build/patch/PR noise at zero LLM cost
 * - Gate 2 (LLM 4-question cognitive gate) evaluates real cognitive value against courses
 * - Items passing both gates from approved sources surface directly ('published') to learners
 *   with explicit source provenance and verification notice (AGENTS.md Rule 9)
 * - Rejected items still advance content_feed_items cursor so they are never re-evaluated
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
        filteredNoise: 0,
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

    const [statesRes, govMap] = await Promise.all([
      db.query(
        `SELECT st.source_id, st.etag, st.last_modified, st.snapshot_id, st.next_check_at, st.checked_at, s.document
         FROM content_source_state st
         LEFT JOIN content_source_snapshots s ON s.id = st.snapshot_id`,
      ),
      readGovernanceMap(db),
    ]);
    const stateMap = new Map(
      statesRes.rows.map((r) => [r.source_id as string, r]),
    );

    const resolvePolicy = (s: RegisteredSource) => {
      const gov = govMap.get(s.id);
      const enabled = gov ? gov.enabled : true;
      const evolutionMode: EvolutionMode =
        gov?.evolution_mode ?? effectiveEvolutionMode(s);
      return { enabled, evolutionMode };
    };

    const nowMs = Date.now();
    const eligible = registeredSources
      .filter((s) => {
        const policy = resolvePolicy(s);
        if (!policy.enabled || policy.evolutionMode === "off") return false;
        if (options.sourceId) return s.id === options.sourceId;
        if (options.domainId && !s.domainIds.includes(options.domainId))
          return false;
        if (tier === "core" && !s.domainIds.some(isCoreDomain)) return false;
        const st = stateMap.get(s.id);
        if (
          !forceDue &&
          st?.next_check_at &&
          Date.parse(st.next_check_at) > nowMs
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        // Never-checked sources first, then oldest checked_at, OpenAlex/S1 before S2 before S3
        const sa = stateMap.get(a.id)?.checked_at
          ? Date.parse(stateMap.get(a.id)!.checked_at)
          : 0;
        const sb = stateMap.get(b.id)?.checked_at
          ? Date.parse(stateMap.get(b.id)!.checked_at)
          : 0;
        if (sa !== sb) return sa - sb;
        const oa = effectiveSourceKind(a) === "openalex" ? 0 : 1;
        const ob = effectiveSourceKind(b) === "openalex" ? 0 : 1;
        if (oa !== ob) return oa - ob;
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
      filteredNoise: 0,
      details: [],
    };

    const courseTitleById = new Map(
      curriculum.courses.map((c) => [c.id, c.title]),
    );

    for (const source of eligible) {
      summary.checkedSources++;
      const policy = resolvePolicy(source);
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
            filteredNoise: 0,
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
          // Incremental block-level diff for active HTML spec_standard sources (e.g. MCP Spec latest)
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
                title: `${source.title}（标准规范更新 · 新增 ${addedBlocks.length} 处条款）`,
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
        let sourceFilteredNoise = 0;

        type PreparedEntry =
          | {
              accepted: false;
              entry: FeedEntry;
              feedItemId: string;
              reason: string;
            }
          | {
              accepted: true;
              entry: FeedEntry;
              feedItemId: string;
              changeKind: DeltaChangeKind;
              targetCourseIds: string[];
              targetLessonIds: string[];
              delta: Extract<SynthesizedDelta, { worthUpdating: true }>;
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

        const prepared: PreparedEntry[] = [];
        const gate2Candidates: Array<{ entry: FeedEntry; feedItemId: string }> =
          [];

        // Gate 1: deterministic zero-LLM noise filtering
        for (const item of pendingEntries) {
          const gate1 = evaluateDeterministicGate(
            source,
            item.entry,
            policy.evolutionMode,
          );
          if (!gate1.pass) {
            prepared.push({
              accepted: false,
              entry: item.entry,
              feedItemId: item.feedItemId,
              reason: gate1.reason || "gate1_filtered",
            });
          } else {
            gate2Candidates.push(item);
          }
        }

        // Gate 2: parallel LLM 4-question cognitive value gate & synthesis (concurrency 3)
        for (let i = 0; i < gate2Candidates.length; i += 3) {
          const batch = gate2Candidates.slice(i, i + 3);
          const batchResults = await Promise.all(
            batch.map(async ({ entry, feedItemId }): Promise<PreparedEntry> => {
              const changeKind = inferChangeKind(source, entry.title);
              const { targetCourseIds, targetLessonIds, lessonHints } =
                matchAffectedCurriculum(source, entry.title, entry.summary);
              const delta = await synthesizeDelta(
                source,
                entry,
                changeKind,
                targetCourseIds.map((id) => courseTitleById.get(id) || id),
                lessonHints,
                policy.evolutionMode,
                enableLlm,
                options.synthesize,
              );
              if (!delta.worthUpdating) {
                return {
                  accepted: false,
                  entry,
                  feedItemId,
                  reason: delta.rejectReason || "gate2_filtered",
                };
              }
              const patchId = digest([
                "delta-v1",
                source.id,
                entry.itemKey,
                entry.contentHash,
              ]);
              return {
                accepted: true,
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

            if (!item.accepted) {
              sourceFilteredNoise++;
              continue;
            }

            const inserted = await db.query(
              `INSERT INTO content_delta_patches(
                 id, source_id, feed_item_id, domain_ids, target_course_ids, target_lesson_ids,
                 authority_tier, change_kind, title, source_url, published_at,
                 key_changes, prior_delta, study_takeaway, synthesizer, status, review_note
               ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,'published',$16)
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
                "来源已认证 · 已通过双闸门认知过滤（模型提炼摘要，请对照原文核验）",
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
        summary.filteredNoise += sourceFilteredNoise;
        if (sourceNewItems === 0) summary.unchangedSources++;
        summary.details.push({
          sourceId: source.id,
          title: source.title,
          status: sourceNewItems > 0 ? "updated" : "unchanged",
          newItems: sourceNewItems,
          createdPatches: sourcePatches,
          filteredNoise: sourceFilteredNoise,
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
          filteredNoise: 0,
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
  const rawDecision = r.user_decision as string | null | undefined;
  const userDecision: UserDeltaDecision =
    rawDecision === "adopted" || rawDecision === "dismissed"
      ? rawDecision
      : null;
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
    published_at: r.published_at
      ? new Date(String(r.published_at)).toISOString()
      : null,
    key_changes: Array.isArray(r.key_changes) ? (r.key_changes as string[]) : [],
    prior_delta: (r.prior_delta as string) || "",
    study_takeaway: (r.study_takeaway as string) || "",
    synthesizer: (r.synthesizer as string) || "deterministic-extract",
    status: (r.status as "review" | "published" | "dismissed") || "published",
    review_note: (r.review_note as string | null) ?? null,
    reviewed_by: (r.reviewed_by as string | null) ?? null,
    reviewed_at: r.reviewed_at
      ? new Date(String(r.reviewed_at)).toISOString()
      : null,
    created_at: new Date(String(r.created_at)).toISOString(),
    user_decision: userDecision,
    user_note_id: (r.user_note_id as string | null) ?? null,
  };
}

export async function listDeltaPatches(
  db: DB = pool,
  limit = 120,
  userId?: string,
  includeReview = false,
): Promise<DeltaPatchRow[]> {
  try {
    const statusFilter = includeReview
      ? "p.status IN ('review', 'published')"
      : "p.status = 'published'";
    const rows = userId
      ? (
          await db.query(
            `SELECT p.*,
                    udr.decision AS user_decision,
                    CASE WHEN kn.id IS NOT NULL THEN udr.note_id::text ELSE NULL END AS user_note_id
             FROM content_delta_patches p
             LEFT JOIN user_delta_reviews udr
               ON udr.delta_id = p.id AND udr.user_id = $2
             LEFT JOIN knowledge_nodes kn
               ON kn.user_id = udr.user_id AND kn.id = udr.note_id
             WHERE ${statusFilter}
             ORDER BY COALESCE(p.published_at, p.created_at) DESC, p.created_at DESC
             LIMIT $1`,
            [limit, userId],
          )
        ).rows
      : (
          await db.query(
            `SELECT p.*, NULL::text AS user_decision, NULL::text AS user_note_id
             FROM content_delta_patches p
             WHERE ${statusFilter}
             ORDER BY COALESCE(p.published_at, p.created_at) DESC, p.created_at DESC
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
  userId?: string,
): Promise<DeltaPatchRow[]> {
  try {
    const rows = userId
      ? (
          await db.query(
            `SELECT p.*,
                    udr.decision AS user_decision,
                    CASE WHEN kn.id IS NOT NULL THEN udr.note_id::text ELSE NULL END AS user_note_id
             FROM content_delta_patches p
             LEFT JOIN user_delta_reviews udr
               ON udr.delta_id = p.id AND udr.user_id = $3
             LEFT JOIN knowledge_nodes kn
               ON kn.user_id = udr.user_id AND kn.id = udr.note_id
             WHERE p.status = 'published'
               AND COALESCE(udr.decision, '') <> 'dismissed'
               AND (
                 p.target_lesson_ids ? $1
                 OR ($2::text IS NOT NULL AND p.target_course_ids ? $2)
               )
             ORDER BY COALESCE(p.published_at, p.created_at) DESC
             LIMIT 8`,
            [lessonId, courseId ?? null, userId],
          )
        ).rows
      : (
          await db.query(
            `SELECT p.*, NULL::text AS user_decision, NULL::text AS user_note_id
             FROM content_delta_patches p
             WHERE p.status = 'published'
               AND (
                 p.target_lesson_ids ? $1
                 OR ($2::text IS NOT NULL AND p.target_course_ids ? $2)
               )
             ORDER BY COALESCE(p.published_at, p.created_at) DESC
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
      "REVIEW_NOTE_REQUIRED",
      "请填写至少 4 字的核验意见。",
    );
  }
  const res = await db.query(
    `UPDATE content_delta_patches
     SET status = $2, review_note = $3, reviewed_by = $4, reviewed_at = now()
     WHERE id = $1
     RETURNING id, status`,
    [id, decision, trimmed, reviewer],
  );
  if (!res.rowCount) {
    throw new ProfileError(404, "DELTA_NOT_FOUND", "增量补丁不存在。");
  }
  return { id, status: decision };
}

/**
 * D74: Per-user self-review and optional atomic capture into "我的知识".
 * Each learner independently adopts, saves to private knowledge, or hides for themselves only.
 */
export async function setUserDeltaDecision(
  userId: string,
  deltaId: string,
  decision: "adopted" | "dismissed" | "clear",
  saveToKnowledge = false,
  dbPool: Pool = pool,
): Promise<{
  deltaId: string;
  decision: UserDeltaDecision;
  noteId: string | null;
  noteCreated: boolean;
}> {
  if (!/^[a-f0-9]{64}$/.test(deltaId)) {
    throw new ProfileError(400, "INVALID_DELTA_ID", "演进条目编号无效。");
  }

  const db = await dbPool.connect();
  try {
    await db.query("BEGIN");
    const userExists = await db.query(
      'SELECT id FROM "user" WHERE id = $1 FOR UPDATE',
      [userId],
    );
    if (!userExists.rowCount) {
      throw new ProfileError(401, "UNAUTHORIZED", "请重新登录。");
    }

    const deltaRes = await db.query(
      `SELECT * FROM content_delta_patches WHERE id = $1 AND status = 'published'`,
      [deltaId],
    );
    if (!deltaRes.rowCount) {
      throw new ProfileError(404, "DELTA_NOT_FOUND", "该条前沿演进不存在或已下线。");
    }
    const delta = hydrateDeltaRow(deltaRes.rows[0]);

    if (decision === "clear") {
      await db.query(
        `DELETE FROM user_delta_reviews WHERE user_id = $1 AND delta_id = $2`,
        [userId, deltaId],
      );
      await db.query("COMMIT");
      return { deltaId, decision: null, noteId: null, noteCreated: false };
    }

    const existing = (
      await db.query<{ note_id: string | null }>(
        `SELECT note_id::text AS note_id FROM user_delta_reviews WHERE user_id = $1 AND delta_id = $2`,
        [userId, deltaId],
      )
    ).rows[0];

    let noteId: string | null = existing?.note_id ?? null;
    let noteCreated = false;

    if (noteId) {
      const stillThere = await db.query(
        `SELECT 1 FROM knowledge_nodes WHERE user_id = $1 AND id = $2::uuid`,
        [userId, noteId],
      );
      if (!stillThere.rowCount) noteId = null;
    }

    if (decision === "adopted" && saveToKnowledge && !noteId) {
      const targetDomainName = delta.domain_ids[0]
        ? domainTitle(delta.domain_ids[0])
        : "前沿演进笔记";
      let domainUuid = (
        await db.query<{ id: string }>(
          `SELECT id::text AS id FROM knowledge_domains WHERE user_id = $1 AND title = $2 ORDER BY created_at LIMIT 1`,
          [userId, targetDomainName],
        )
      ).rows[0]?.id;
      if (!domainUuid) {
        domainUuid = randomUUID();
        await db.query(
          `INSERT INTO knowledge_domains(user_id, id, title, description) VALUES($1, $2::uuid, $3, '')`,
          [userId, domainUuid, targetDomainName],
        );
      }

      const newNodeId = randomUUID();
      const title = delta.title.slice(0, 160);
      const summary = (
        delta.prior_delta ||
        delta.study_takeaway ||
        `来自 ${delta.source_publisher} 的前沿演进`
      ).slice(0, 1000);
      const bodyLines = [
        `> 出处说明：来自已认证权威源「${delta.source_publisher} · ${delta.authority_tier}」，以下为系统提炼摘要并由本人核验收录，建议对照[原文出处](${delta.source_url})进一步核实。`,
        "",
        "## 核心演进要点",
        ...delta.key_changes.map((c) => `- ${c}`),
        "",
        "## 与既有认知/课程基线的差异",
        delta.prior_delta || "待结合个人实践补充。",
        "",
        "## 我的核验与实践笔记",
        delta.study_takeaway || "记录你在真实项目或课程练习中的验证结论。",
      ];
      if (delta.target_courses.length > 0) {
        bodyLines.push(
          "",
          "## 关联站内课程",
          ...delta.target_courses.map(
            (c) => `- [${c.title}](/explore/${c.id})`,
          ),
        );
      }
      const bodySource = bodyLines.join("\n").slice(0, 48000);
      const sourceRecord = {
        id: randomUUID(),
        title: `${delta.source_publisher} · ${delta.title}`.slice(0, 160),
        url: delta.source_url.slice(0, 2048),
        locator: delta.published_at ? delta.published_at.slice(0, 10) : "",
        purpose: "D74 前沿知识演进原文出处（自主核验收录）",
      };

      await db.query(
        `INSERT INTO knowledge_nodes(user_id, id, domain_id, title, summary)
         VALUES($1, $2::uuid, $3::uuid, $4, $5)`,
        [userId, newNodeId, domainUuid, title, summary],
      );
      await db.query(
        `INSERT INTO knowledge_notes(user_id, id, node_id, content_format, format_version, body_source)
         VALUES($1, $2::uuid, $3::uuid, 'markdown-math', 1, $4)`,
        [userId, randomUUID(), newNodeId, bodySource],
      );
      await db.query(
        `INSERT INTO knowledge_sources(user_id, id, node_id, title, url, locator, purpose, position)
         VALUES($1, $2::uuid, $3::uuid, $4, $5, $6, $7, 0)`,
        [
          userId,
          sourceRecord.id,
          newNodeId,
          sourceRecord.title,
          sourceRecord.url,
          sourceRecord.locator,
          sourceRecord.purpose,
        ],
      );
      await db.query(
        `INSERT INTO knowledge_revisions(user_id, node_id, revision, snapshot)
         VALUES($1, $2::uuid, 1, $3)`,
        [
          userId,
          newNodeId,
          JSON.stringify({
            id: newNodeId,
            domainId: domainUuid,
            title,
            summary,
            deltaId,
            sources: [sourceRecord],
          }),
        ],
      );
      noteId = newNodeId;
      noteCreated = true;
    }

    await db.query(
      `INSERT INTO user_delta_reviews(user_id, delta_id, decision, note_id, decided_at)
       VALUES($1, $2, $3, $4::uuid, now())
       ON CONFLICT(user_id, delta_id) DO UPDATE SET
         decision = EXCLUDED.decision,
         note_id = COALESCE(EXCLUDED.note_id, user_delta_reviews.note_id),
         decided_at = now()`,
      [userId, deltaId, decision, noteId],
    );

    await db.query("COMMIT");
    return { deltaId, decision, noteId, noteCreated };
  } catch (err) {
    await db.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    db.release();
  }
}

export async function listSourcesGovernance(
  db: DB = pool,
  filters?: { domainId?: string; search?: string; onlyActive?: boolean },
): Promise<{
  items: SourceGovernanceRow[];
  summary: {
    totalSources: number;
    activeEvolutionSources: number;
    disabledSources: number;
    publishedDeltas: number;
    legacyReviewDeltas: number;
  };
}> {
  await registerSources(db);
  const [stateRes, govMap, countsRes] = await Promise.all([
    db.query<{
      source_id: string;
      status: string;
      checked_at: Date | string | null;
      error_code: string | null;
    }>(`SELECT source_id, status, checked_at, error_code FROM content_source_state`),
    readGovernanceMap(db),
    db.query<{
      source_id: string;
      published_count: number;
      review_count: number;
    }>(
      `SELECT source_id,
              COUNT(*) FILTER (WHERE status = 'published')::int AS published_count,
              COUNT(*) FILTER (WHERE status = 'review')::int AS review_count
       FROM content_delta_patches
       GROUP BY source_id`,
    ),
  ]);

  const stateMap = new Map(stateRes.rows.map((r) => [r.source_id, r]));
  const countMap = new Map(countsRes.rows.map((r) => [r.source_id, r]));

  const allItems: SourceGovernanceRow[] = registeredSources.map((s) => {
    const st = stateMap.get(s.id);
    const gov = govMap.get(s.id);
    const cnt = countMap.get(s.id);
    const defaultMode = effectiveEvolutionMode(s);
    const enabled = gov ? gov.enabled : true;
    const evolutionMode = gov?.evolution_mode ?? defaultMode;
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
      defaultEvolutionMode: defaultMode,
      evolutionMode,
      enabled,
      reviewNote: gov?.review_note ?? "",
      updatedBy: gov?.updated_by ?? null,
      updatedAt: gov?.updated_at
        ? new Date(String(gov.updated_at)).toISOString()
        : null,
      status: st?.status ?? "pending",
      checkedAt: st?.checked_at
        ? new Date(String(st.checked_at)).toISOString()
        : null,
      errorCode: st?.error_code ?? null,
      publishedDeltaCount: cnt?.published_count ?? 0,
      legacyReviewCount: cnt?.review_count ?? 0,
    };
  });

  const q = (filters?.search ?? "").trim().toLowerCase();
  const filtered = allItems
    .filter((item) => {
      if (
        filters?.domainId &&
        filters.domainId !== "all" &&
        !item.domainIds.includes(filters.domainId)
      ) {
        return false;
      }
      if (
        filters?.onlyActive &&
        (!item.enabled || item.evolutionMode === "off")
      ) {
        return false;
      }
      if (q) {
        const hay = `${item.id} ${item.title} ${item.publisher} ${item.url}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .sort((a, b) => {
      const activeA = a.enabled && a.evolutionMode !== "off" ? 0 : 1;
      const activeB = b.enabled && b.evolutionMode !== "off" ? 0 : 1;
      if (activeA !== activeB) return activeA - activeB;
      return a.authorityTier.localeCompare(b.authorityTier) || a.id.localeCompare(b.id);
    });

  return {
    items: filtered,
    summary: {
      totalSources: allItems.length,
      activeEvolutionSources: allItems.filter(
        (i) => i.enabled && i.evolutionMode !== "off",
      ).length,
      disabledSources: allItems.filter((i) => !i.enabled).length,
      publishedDeltas: allItems.reduce((s, i) => s + i.publishedDeltaCount, 0),
      legacyReviewDeltas: allItems.reduce((s, i) => s + i.legacyReviewCount, 0),
    },
  };
}

export async function updateSourceGovernance(
  sourceId: string,
  patch: {
    enabled?: boolean;
    evolutionMode?: EvolutionMode;
    reviewNote?: string;
  },
  adminUserId: string,
  db: DB = pool,
): Promise<SourceGovernanceRow> {
  const source = registeredSources.find((s) => s.id === sourceId);
  if (!source) {
    throw new ProfileError(404, "UNKNOWN_SOURCE", "未找到该权威来源。");
  }
  await registerSources(db);
  const govMap = await readGovernanceMap(db);
  const existing = govMap.get(sourceId);

  const nextEnabled =
    typeof patch.enabled === "boolean"
      ? patch.enabled
      : existing
        ? existing.enabled
        : true;
  const nextMode = patch.evolutionMode
    ? evolutionModeSchema.parse(patch.evolutionMode)
    : existing?.evolution_mode ?? effectiveEvolutionMode(source);
  const nextNote =
    typeof patch.reviewNote === "string"
      ? patch.reviewNote.trim().slice(0, 1000)
      : existing?.review_note ?? "";

  await db.query(
    `INSERT INTO content_source_governance(source_id, enabled, evolution_mode, review_note, updated_by, updated_at)
     VALUES($1, $2, $3, $4, $5, now())
     ON CONFLICT(source_id) DO UPDATE SET
       enabled = EXCLUDED.enabled,
       evolution_mode = EXCLUDED.evolution_mode,
       review_note = EXCLUDED.review_note,
       updated_by = EXCLUDED.updated_by,
       updated_at = now()`,
    [sourceId, nextEnabled, nextMode, nextNote, adminUserId],
  );

  const { items } = await listSourcesGovernance(db, { search: sourceId });
  const row = items.find((i) => i.id === sourceId);
  if (!row) {
    throw new ProfileError(500, "GOVERNANCE_READBACK_FAILED", "来源策略保存后读取失败。");
  }
  return row;
}

export async function purgeLegacyReviewNoise(
  adminUserId: string,
  db: DB = pool,
): Promise<{ purgedCount: number }> {
  const res = await db.query(
    `UPDATE content_delta_patches
     SET status = 'dismissed',
         review_note = 'D74 源治理升级：批量清理旧版未过滤噪音草稿',
         reviewed_by = $1,
         reviewed_at = now()
     WHERE status = 'review'
     RETURNING id`,
    [adminUserId],
  );
  return { purgedCount: res.rowCount ?? 0 };
}

export async function latestActiveFeedCheckAt(
  db: DB = pool,
  domainId?: string,
): Promise<string | null> {
  const activeIds = registeredSources
    .filter(
      (s) =>
        effectiveEvolutionMode(s) !== "off" &&
        (!domainId || s.domainIds.includes(domainId)),
    )
    .map((s) => s.id);
  if (!activeIds.length) return null;
  const res = await db.query<{ latest: Date | null }>(
    `SELECT MAX(checked_at) AS latest
     FROM content_source_state
     WHERE source_id = ANY($1::text[]) AND checked_at IS NOT NULL`,
    [activeIds],
  );
  const d = res.rows[0]?.latest;
  return d ? new Date(d).toISOString() : null;
}
