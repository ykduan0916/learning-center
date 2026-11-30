import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { migrate } from "../scripts/migrate";
import { assertTestDatabase, closeTestDatabase } from "./database-cleanup";
import {
  contentDomains,
  coreDomainIds,
  domainTier,
} from "../src/lib/content-pipeline/domains";
import {
  effectiveAuthorityTier,
  effectiveEvolutionMode,
  effectiveSourceCadence,
  effectiveSourceKind,
  registeredSources,
} from "../src/lib/content-pipeline/registry";
import {
  parseFeedEntries,
  parseOpenAlexEntries,
} from "../src/lib/content-pipeline/feed-parser";
import { parseSource } from "../src/lib/content-pipeline/parse";
import { fetchSource } from "../src/lib/content-pipeline/fetch";

const original = process.env.DATABASE_URL!;
const admin = new Pool({ connectionString: original });
const dbName = `learning_test_${randomUUID().replaceAll("-", "")}`;
let db: Pool;
let incremental: typeof import("../src/lib/content-pipeline/incremental");
let userAId = "";
let userBId = "";

const SAMPLE_OPENALEX_JSON = JSON.stringify({
  results: [
    {
      id: "https://openalex.org/W900000001",
      doi: "https://doi.org/10.48550/arxiv.2606.19348",
      title: "Deterministic Verifier Scaling for Multi-Agent Tool Workflows",
      publication_date: "2026-06-18",
      cited_by_count: 1420,
      primary_location: {
        landing_page_url: "https://arxiv.org/abs/2606.19348",
        source: { display_name: "NeurIPS 2026" },
      },
      authorships: [
        { author: { display_name: "Alice Lin" } },
        { author: { display_name: "Bob Chen" } },
      ],
      abstract_inverted_index: {
        Deterministic: [0],
        schema: [1],
        guards: [2],
        and: [3],
        verifier: [4],
        guided: [5],
        search: [6],
        reduce: [7],
        multi: [8],
        agent: [9],
        tool: [10],
        execution: [11],
        failures: [12],
        across: [13],
        production: [14],
        "benchmarks.": [15],
      },
    },
    {
      id: "https://openalex.org/W900000002",
      doi: "https://doi.org/10.48550/arxiv.2607.01122",
      title: "Routine Benchmark Formatting Notes",
      publication_date: "2026-07-01",
      cited_by_count: 35,
      primary_location: {
        source: { display_name: "Workshop Notes" },
      },
      authorships: [{ author: { display_name: "Carol Zhang" } }],
      abstract_inverted_index: {
        Minor: [0],
        formatting: [1],
        adjustments: [2],
        to: [3],
        existing: [4],
        benchmark: [5],
        tables: [6],
        without: [7],
        architectural: [8],
        "changes.": [9],
      },
    },
  ],
});

const SAMPLE_GITHUB_RELEASES = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Release notes from pytorch</title>
  <entry>
    <id>tag:github.com,2008:Repository/65600975/v2.9.0</id>
    <updated>2026-11-27T18:00:00Z</updated>
    <title>PyTorch v2.9.0 Release</title>
    <content type="html">Major compiler upgrade with flex attention kernel fusion, distributed tensor checkpointing, and FP8 inference primitives.</content>
    <link href="https://github.com/pytorch/pytorch/releases/tag/v2.9.0" rel="alternate"/>
  </entry>
  <entry>
    <id>tag:github.com,2008:Repository/65600975/b12844</id>
    <updated>2026-11-27T17:00:00Z</updated>
    <title>ggml-org b12844 fix 12B label</title>
    <content type="html">fix 12B model label in CLI help text.</content>
    <link href="https://github.com/pytorch/pytorch/releases/tag/b12844" rel="alternate"/>
  </entry>
  <entry>
    <id>tag:github.com,2008:Repository/65600975/v2.8.1</id>
    <updated>2026-11-27T16:00:00Z</updated>
    <title>v2.8.1 patch bugfix</title>
    <content type="html">Minor wheel build fix for macOS ARM.</content>
    <link href="https://github.com/pytorch/pytorch/releases/tag/v2.8.1" rel="alternate"/>
  </entry>
</feed>`;

const SAMPLE_RSS_BIS = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>BIS Working Papers</title>
    <item>
      <guid>bis-wp-1299</guid>
      <title>Treasury Market Liquidity, Leverage and Basis Trades under Stress</title>
      <link>https://www.bis.org/publ/work1299.htm</link>
      <pubDate>Thu, 26 Nov 2026 09:00:00 GMT</pubDate>
      <description><![CDATA[<p>Empirical analysis of dealer balance sheet constraints and sovereign bond volatility transmission across core funding markets.</p>]]></description>
    </item>
  </channel>
</rss>`;

before(async () => {
  await admin.query(`CREATE DATABASE "${dbName}"`);
  const url = new URL(original);
  url.pathname = `/${dbName}`;
  process.env.DATABASE_URL = url.toString();
  db = (await import("../src/lib/db")).pool;
  await assertTestDatabase(db, dbName);
  await migrate(db);
  incremental = await import("../src/lib/content-pipeline/incremental");

  const { createAuth } = await import("../src/lib/auth");
  const auth = createAuth(true);
  userAId = (
    await auth.api.signUpEmail({
      body: {
        name: "学习者甲",
        email: `learner-a-${randomUUID().slice(0, 6)}@example.test`,
        password: "LearnerPassword123!",
      },
    })
  ).user.id;
  userBId = (
    await auth.api.signUpEmail({
      body: {
        name: "学习者乙",
        email: `learner-b-${randomUUID().slice(0, 6)}@example.test`,
        password: "LearnerPassword123!",
      },
    })
  ).user.id;
});

after(async () => {
  await closeTestDatabase(admin, db, dbName);
  await admin.end();
});

test("D73 domain tiering puts AI/CS/Finance/Quant/Data/Ontology in core and defers social/humanities cleanly", () => {
  assert.equal(contentDomains.length, 17);
  assert.deepEqual(
    new Set(coreDomainIds),
    new Set([
      "ai-agents",
      "software-databases",
      "finance",
      "quantitative",
      "data-analysis",
      "ontology",
    ]),
  );
  assert.equal(domainTier("ai-agents"), "core");
  assert.equal(domainTier("finance"), "core");
  assert.equal(domainTier("sales"), "deferred");
  assert.equal(domainTier("communication"), "deferred");
  assert.equal(domainTier("economics"), "professional");
});

test("D74 AI source registry fixes frozen MCP spec, disables commit/raw-arXiv noise, and adds S1 OpenAlex streams", () => {
  assert.ok(registeredSources.length >= 235);

  const mcpDocs = registeredSources.find((s) => s.id === "mcp-spec-docs")!;
  assert.equal(mcpDocs.url, "https://modelcontextprotocol.io/specification/latest");
  assert.equal(effectiveEvolutionMode(mcpDocs), "spec_standard");

  const openAlex = registeredSources.find((s) => s.id === "openalex-ai-llm-agents")!;
  assert.equal(effectiveSourceKind(openAlex), "openalex");
  assert.equal(effectiveAuthorityTier(openAlex), "S1");
  assert.equal(effectiveSourceCadence(openAlex), "weekly");
  assert.equal(effectiveEvolutionMode(openAlex), "academic_high_signal");

  // Noisy AI sources kept as reference IDs with evolutionMode = "off"
  for (const offId of [
    "gh-llama-cpp-releases",
    "gh-openai-python-releases",
    "gh-anthropic-sdk-releases",
    "arxiv-cs-ai",
    "arxiv-cs-cl",
    "anthropic-context-engineering",
  ]) {
    const src = registeredSources.find((s) => s.id === offId);
    assert.ok(src, `expected reference ID ${offId} to stay registered`);
    assert.equal(effectiveEvolutionMode(src!), "off");
  }
});

test("D74 OpenAlex parser reconstructs inverted abstracts and fetchSource accepts application/json", async () => {
  const openAlexSource = registeredSources.find(
    (s) => s.id === "openalex-ai-llm-agents",
  )!;
  const bisSource = registeredSources.find((s) => s.id === "bis-research-rss")!;

  const works = parseOpenAlexEntries(SAMPLE_OPENALEX_JSON, openAlexSource);
  assert.equal(works.length, 2);
  assert.equal(works[0].itemKey, "https://openalex.org/W900000001");
  assert.equal(works[0].citedByCount, 1420);
  assert.equal(works[0].venue, "NeurIPS 2026");
  assert.deepEqual(works[0].authors, ["Alice Lin", "Bob Chen"]);
  assert.match(works[0].summary, /被引 1420 次/);
  assert.match(works[0].summary, /NeurIPS 2026/);
  assert.match(works[0].summary, /Deterministic schema guards/);

  const doc = parseSource(SAMPLE_OPENALEX_JSON, openAlexSource);
  assert.equal(doc.availability, "body");
  assert.ok(doc.blocks.length >= 4);

  const bisItems = parseFeedEntries(SAMPLE_RSS_BIS, bisSource);
  assert.equal(bisItems.length, 1);
  assert.equal(bisItems[0].itemKey, "bis-wp-1299");
  assert.ok(!bisItems[0].summary.includes("<p>"));

  const fakeFetch: typeof fetch = async () =>
    new Response(SAMPLE_OPENALEX_JSON, {
      status: 200,
      headers: {
        "content-type": "application/json; charset=utf-8",
        etag: '"etag-openalex-1"',
      },
    });
  const res = await fetchSource(
    openAlexSource,
    undefined,
    fakeFetch,
    (async () => [{ address: "104.26.10.228", family: 4 }]) as never,
  );
  assert.equal(res.status, "body");
  if (res.status === "body") assert.equal(res.etag, '"etag-openalex-1"');
});

test("D74 Gate 1 deterministic filter blocks commit/patch/prerelease/marketing noise and accepts milestones & specs", () => {
  const pytorch = registeredSources.find((s) => s.id === "gh-pytorch-releases")!;
  const blog = registeredSources.find((s) => s.id === "openai-news-rss")!;
  const mcp = registeredSources.find((s) => s.id === "gh-mcp-spec-releases")!;

  const mk = (title: string, summary = "Detailed architectural release notes covering compiler fusion and memory planning.") => ({
    itemKey: title,
    title,
    url: "https://example.org/item",
    publishedAt: "2026-11-30T00:00:00Z",
    summary,
    authors: [],
    categories: [],
    contentHash: "abc",
  });

  // Noise blocked
  assert.equal(
    incremental.evaluateDeterministicGate(pytorch, mk("ggml-org b12844 fix 12B label"), "milestone_release").pass,
    false,
  );
  assert.equal(
    incremental.evaluateDeterministicGate(pytorch, mk("v2.8.1"), "milestone_release").pass,
    false,
  );
  assert.equal(
    incremental.evaluateDeterministicGate(pytorch, mk("v2.9.0-rc1"), "milestone_release").pass,
    false,
  );
  assert.equal(
    incremental.evaluateDeterministicGate(pytorch, mk("fix: typo in readme"), "milestone_release").pass,
    false,
  );
  assert.equal(
    incremental.evaluateDeterministicGate(blog, mk("Join our team: AI Solutions Careers"), "curated_editorial").pass,
    false,
  );
  assert.equal(
    incremental.evaluateDeterministicGate(pytorch, mk("PyTorch v2.9.0"), "off").pass,
    false,
  );

  // High-signal accepted
  assert.equal(
    incremental.evaluateDeterministicGate(pytorch, mk("PyTorch v2.9.0 Release"), "milestone_release").pass,
    true,
  );
  assert.equal(
    incremental.evaluateDeterministicGate(mcp, mk("2026-07-28 Specification Revision"), "spec_standard").pass,
    true,
  );
});

test("D74 two-gate sync filters noise, publishes high-signal evolutions directly, supports source governance & per-user self-review isolation", async () => {
  // Test DB must block real external fetch when no fetch dep is injected
  await assert.rejects(
    () =>
      incremental.syncIncrementalSources(db, {
        sourceId: "openalex-ai-llm-agents",
        forceDue: true,
      }),
    /TEST_EXTERNAL_ACCESS_DISABLED/,
  );

  // 1. OpenAlex sync with Gate 2 rejecting the low-value workshop note
  const openAlexSync = await incremental.syncIncrementalSources(db, {
    sourceId: "openalex-ai-llm-agents",
    forceDue: true,
    enableLlm: true,
    fetch: async () => ({
      status: "body",
      body: SAMPLE_OPENALEX_JSON,
      etag: '"oa-v1"',
      modified: "",
    }),
    synthesize: async (_source, entry) => {
      if (entry.title.includes("Routine Benchmark Formatting")) {
        return {
          worthUpdating: false,
          rejectReason: "仅格式调整，无认知增量",
          synthesizer: "test-gate2",
        };
      }
      return {
        worthUpdating: true,
        rejectReason: "",
        title: "多智能体确定性护栏与验证器扩展规律（NeurIPS 2026）",
        keyChanges: [
          "确定性 Schema 护栏结合验证器搜索可显著降低多步工具调用失败率。",
        ],
        priorDelta: "在既有 Agent 工作流护栏基础上补齐了测试时验证器缩放实证结论。",
        studyTakeaway: "结合 AI Agent 工程课程核对原文评测设置并沉淀进个人笔记。",
        synthesizer: "test-gate2",
      };
    },
  });
  assert.equal(openAlexSync.checkedSources, 1);
  assert.equal(openAlexSync.newItems, 2);
  assert.equal(openAlexSync.createdPatches, 1);
  assert.equal(openAlexSync.filteredNoise, 1);

  // Re-running with same feed must NOT re-evaluate the rejected item (cursor saved!)
  const openAlexRetry = await incremental.syncIncrementalSources(db, {
    sourceId: "openalex-ai-llm-agents",
    forceDue: true,
    enableLlm: false,
    fetch: async () => ({
      status: "body",
      body: SAMPLE_OPENALEX_JSON,
      etag: '"oa-v1"',
      modified: "",
    }),
  });
  assert.equal(openAlexRetry.newItems, 0);
  assert.equal(openAlexRetry.createdPatches, 0);

  // 2. GitHub Releases sync: Gate 1 blocks b12844 and v2.8.1, allows PyTorch v2.9.0
  const ghSync = await incremental.syncIncrementalSources(db, {
    sourceId: "gh-pytorch-releases",
    forceDue: true,
    enableLlm: false,
    fetch: async () => ({
      status: "body",
      body: SAMPLE_GITHUB_RELEASES,
      etag: '"pt-v1"',
      modified: "",
    }),
  });
  assert.equal(ghSync.newItems, 3);
  assert.equal(ghSync.createdPatches, 1);
  assert.equal(ghSync.filteredNoise, 2);

  // 3. Both high-signal patches landed directly as 'published' for learners
  const deltasForA = await incremental.listDeltaPatches(db, 50, userAId);
  assert.equal(deltasForA.length, 2);
  assert.ok(deltasForA.every((d) => d.status === "published"));
  assert.ok(deltasForA.every((d) => !d.title.includes("b12844")));

  const paperDelta = deltasForA.find((d) => d.source_id === "openalex-ai-llm-agents")!;
  const pytorchDelta = deltasForA.find((d) => d.source_id === "gh-pytorch-releases")!;

  // 4. Learner A adopts & saves paperDelta into private "我的知识" (idempotent on repeat!)
  const adopt1 = await incremental.setUserDeltaDecision(
    userAId,
    paperDelta.id,
    "adopted",
    true,
    db,
  );
  assert.equal(adopt1.decision, "adopted");
  assert.ok(adopt1.noteId);
  assert.equal(adopt1.noteCreated, true);

  const adopt2 = await incremental.setUserDeltaDecision(
    userAId,
    paperDelta.id,
    "adopted",
    true,
    db,
  );
  assert.equal(adopt2.noteId, adopt1.noteId);
  assert.equal(adopt2.noteCreated, false);

  const noteRow = (
    await db.query(
      `SELECT n.title, b.body_source, s.url
       FROM knowledge_nodes n
       JOIN knowledge_notes b ON b.user_id = n.user_id AND b.node_id = n.id
       JOIN knowledge_sources s ON s.user_id = n.user_id AND s.node_id = n.id
       WHERE n.user_id = $1 AND n.id = $2::uuid`,
      [userAId, adopt1.noteId],
    )
  ).rows[0];
  assert.ok(noteRow);
  assert.match(noteRow.body_source, /来源已认证|出处说明/);
  assert.equal(noteRow.url, "https://doi.org/10.48550/arxiv.2606.19348");

  // 5. Per-user isolation: Learner A dismisses pytorchDelta -> hidden for A on lessons, still visible for B!
  await incremental.setUserDeltaDecision(
    userAId,
    pytorchDelta.id,
    "dismissed",
    false,
    db,
  );
  const ptLesson = pytorchDelta.target_lesson_ids[0];
  const ptCourse = pytorchDelta.target_course_ids[0];
  const mountedForA = await incremental.publishedDeltasForLesson(
    ptLesson,
    ptCourse,
    db,
    userAId,
  );
  const mountedForB = await incremental.publishedDeltasForLesson(
    ptLesson,
    ptCourse,
    db,
    userBId,
  );
  assert.ok(!mountedForA.some((d) => d.id === pytorchDelta.id));
  assert.ok(mountedForB.some((d) => d.id === pytorchDelta.id));

  // 6. Admin source governance: disabling a source stops it from syncing
  const disabled = await incremental.updateSourceGovernance(
    "gh-vllm-releases",
    { enabled: false, reviewNote: "测试停用源" },
    "admin-test",
    db,
  );
  assert.equal(disabled.enabled, false);
  const skippedSync = await incremental.syncIncrementalSources(db, {
    sourceId: "gh-vllm-releases",
    forceDue: true,
    enableLlm: false,
    fetch: async () => {
      throw Error("SHOULD_NOT_FETCH_DISABLED_SOURCE");
    },
  });
  assert.equal(skippedSync.checkedSources, 0);

  // 7. Purge legacy review noise clears old status='review' rows cleanly
  const legacyId = "a".repeat(64);
  await db.query(
    `INSERT INTO content_delta_patches(
       id, source_id, domain_ids, target_course_ids, target_lesson_ids,
       authority_tier, change_kind, title, source_url, key_changes,
       prior_delta, study_takeaway, synthesizer, status
     ) VALUES ($1,'gh-pytorch-releases','["ai-agents"]','[]','[]','S2','new_release',
       'ggml-org b12844 legacy noise','https://example.org/b12844','[]','','','deterministic-extract','review')`,
    [legacyId],
  );
  const purged = await incremental.purgeLegacyReviewNoise("admin-test", db);
  assert.equal(purged.purgedCount, 1);
  const afterPurge = await incremental.listDeltaPatches(db, 50, userAId, true);
  assert.ok(!afterPurge.some((d) => d.id === legacyId));
});
