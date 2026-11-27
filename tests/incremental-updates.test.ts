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
  effectiveSourceCadence,
  effectiveSourceKind,
  registeredSources,
} from "../src/lib/content-pipeline/registry";
import { parseFeedEntries } from "../src/lib/content-pipeline/feed-parser";
import { parseSource } from "../src/lib/content-pipeline/parse";
import { fetchSource } from "../src/lib/content-pipeline/fetch";

const original = process.env.DATABASE_URL!;
const admin = new Pool({ connectionString: original });
const dbName = `learning_test_${randomUUID().replaceAll("-", "")}`;
let db: Pool;
let incremental: typeof import("../src/lib/content-pipeline/incremental");

const SAMPLE_ARXIV_ATOM = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>arXiv Query: cat:cs.AI</title>
  <entry>
    <id>http://arxiv.org/abs/2611.00123v1</id>
    <updated>2026-11-27T18:00:00Z</updated>
    <published>2026-11-27T18:00:00Z</published>
    <title>Deterministic Context Budgeting and Tool Verification for Multi-Agent Systems</title>
    <summary>We show that strict deterministic schema guards and structured context compaction cut agent tool hallucination rates by 68% across production benchmarks.</summary>
    <author><name>Alice Lin</name></author>
    <author><name>Bob Chen</name></author>
    <link href="https://arxiv.org/abs/2611.00123v1" rel="alternate" type="text/html"/>
    <category term="cs.AI"/>
  </entry>
  <entry>
    <id>http://arxiv.org/abs/2611.00456v1</id>
    <updated>2026-11-27T19:00:00Z</updated>
    <published>2026-11-27T19:00:00Z</published>
    <title>Test-Time Verification Scaling in Long-Horizon Reasoning Agents</title>
    <summary>Combining verifier-guided search with bounded tool calls outperforms unconstrained chain-of-thought sampling under equal compute budgets.</summary>
    <author><name>Carol Zhang</name></author>
    <link href="https://arxiv.org/abs/2611.00456v1" rel="alternate" type="text/html"/>
    <category term="cs.AI"/>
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

test("D73 source registry has >=200 total sources, >=40 continuous multi-protocol feeds, and strong AI/Finance S1-S3 coverage", () => {
  assert.ok(registeredSources.length >= 200);
  const feeds = registeredSources.filter((s) => effectiveSourceKind(s) !== "html");
  assert.ok(feeds.length >= 40, `expected >=40 continuous feeds, got ${feeds.length}`);

  const aiSources = registeredSources.filter((s) =>
    s.domainIds.includes("ai-agents"),
  );
  const finSources = registeredSources.filter((s) =>
    s.domainIds.includes("finance"),
  );
  assert.ok(aiSources.length >= 20, `expected >=20 AI sources, got ${aiSources.length}`);
  assert.ok(finSources.length >= 15, `expected >=15 Finance sources, got ${finSources.length}`);

  const arxiv = registeredSources.find((s) => s.id === "arxiv-cs-ai")!;
  assert.equal(effectiveSourceKind(arxiv), "arxiv");
  assert.equal(effectiveAuthorityTier(arxiv), "S1");
  assert.equal(effectiveSourceCadence(arxiv), "daily");
});

test("D73 multi-protocol feed parser parses arXiv Atom and BIS RSS cleanly and fetchSource accepts XML for feed sources", async () => {
  const arxivSource = registeredSources.find((s) => s.id === "arxiv-cs-ai")!;
  const bisSource = registeredSources.find((s) => s.id === "bis-research-rss")!;

  const arxivItems = parseFeedEntries(SAMPLE_ARXIV_ATOM, arxivSource);
  assert.equal(arxivItems.length, 2);
  assert.equal(arxivItems[0].itemKey, "http://arxiv.org/abs/2611.00123v1");
  assert.deepEqual(arxivItems[0].authors, ["Alice Lin", "Bob Chen"]);
  assert.match(arxivItems[0].summary, /68%/);

  const bisItems = parseFeedEntries(SAMPLE_RSS_BIS, bisSource);
  assert.equal(bisItems.length, 1);
  assert.equal(bisItems[0].itemKey, "bis-wp-1299");
  assert.ok(!bisItems[0].summary.includes("<p>"));

  const doc = parseSource(SAMPLE_ARXIV_ATOM, arxivSource);
  assert.equal(doc.availability, "body");
  assert.ok(doc.blocks.length >= 4);

  // fetchSource accepts application/atom+xml for arxiv sources
  const fakeFetch: typeof fetch = async () =>
    new Response(SAMPLE_ARXIV_ATOM, {
      status: 200,
      headers: {
        "content-type": "application/atom+xml; charset=utf-8",
        etag: '"etag-arxiv-1"',
      },
    });
  const res = await fetchSource(
    arxivSource,
    undefined,
    fakeFetch,
    (async () => [{ address: "128.84.21.199", family: 4 }]) as never,
  );
  assert.equal(res.status, "body");
  if (res.status === "body") assert.equal(res.etag, '"etag-arxiv-1"');
});

test("D73 incremental sync deduplicates items idempotently, lands Delta patches in review, and mounts on target lessons only after review publish", async () => {
  // Test DB must block real external fetch when no fetch dep is injected
  await assert.rejects(
    () =>
      incremental.syncIncrementalSources(db, {
        sourceId: "arxiv-cs-ai",
        forceDue: true,
      }),
    /TEST_EXTERNAL_ACCESS_DISABLED/,
  );

  // First sync: 2 new arXiv items -> 2 review patches
  const first = await incremental.syncIncrementalSources(db, {
    sourceId: "arxiv-cs-ai",
    forceDue: true,
    enableLlm: false,
    fetch: async () => ({
      status: "body",
      body: SAMPLE_ARXIV_ATOM,
      etag: '"v1"',
      modified: "",
    }),
  });
  assert.equal(first.checkedSources, 1);
  assert.equal(first.newItems, 2);
  assert.equal(first.createdPatches, 2);

  // Second sync with identical feed body -> 0 new items, 0 duplicate patches (idempotent!)
  const second = await incremental.syncIncrementalSources(db, {
    sourceId: "arxiv-cs-ai",
    forceDue: true,
    enableLlm: false,
    fetch: async () => ({
      status: "body",
      body: SAMPLE_ARXIV_ATOM,
      etag: '"v1"',
      modified: "",
    }),
  });
  assert.equal(second.newItems, 0);
  assert.equal(second.createdPatches, 0);

  // Patches start in 'review' and are NOT mounted on lessons yet
  const all = await incremental.listDeltaPatches(db);
  assert.equal(all.length, 2);
  assert.ok(all.every((p) => p.status === "review"));
  const targetLesson = all[0].target_lesson_ids[0];
  const targetCourse = all[0].target_course_ids[0];
  assert.ok(targetLesson && targetCourse);
  assert.equal(
    (await incremental.publishedDeltasForLesson(targetLesson, targetCourse, db))
      .length,
    0,
  );

  // Publish patch 0, dismiss patch 1
  const pub = await incremental.reviewDeltaPatch(
    all[0].id,
    "published",
    "已核对 arXiv 原文出处与核心结论，确认挂载至 Agent 工程课。",
    "reviewer-1",
    db,
  );
  assert.equal(pub.status, "published");
  await incremental.reviewDeltaPatch(
    all[1].id,
    "dismissed",
    "本轮暂不挂载该篇。",
    "reviewer-1",
    db,
  );

  // Now published patch appears on the target lesson!
  const mounted = await incremental.publishedDeltasForLesson(
    targetLesson,
    targetCourse,
    db,
  );
  assert.equal(mounted.length, 1);
  assert.equal(mounted[0].id, all[0].id);
  assert.equal(mounted[0].authority_tier, "S1");
});
