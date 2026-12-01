import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import path from "node:path";
import {
  curriculum,
  courseById,
  prerequisiteCourses,
  validateCurriculum,
} from "../src/lib/curriculum/catalog";
import { tracksInDomain, validateTracks } from "../src/lib/curriculum/tracks";
import {
  registeredSources,
  effectiveEvolutionMode,
  effectiveAuthorityTier,
} from "../src/lib/content-pipeline/registry";
import { readCoursePackage } from "../src/lib/curriculum/content";
import { parseBridgeChapter, readingSections } from "../src/lib/learning/reading-presentation";

test("D75 6 号本体与 1 号 AI 双域权威来源治理达标（去噪音、修 PDF、消重复、全分级）", () => {
  const ontoSources = registeredSources.filter((s) => s.domainIds.includes("ontology"));
  const aiSources = registeredSources.filter((s) => s.domainIds.includes("ai-agents"));

  assert.ok(ontoSources.length >= 35, `expected >=35 ontology sources, got ${ontoSources.length}`);
  assert.ok(aiSources.length >= 38, `expected >=38 ai-agents sources, got ${aiSources.length}`);

  const onto101 = registeredSources.find((s) => s.id === "ontology-101")!;
  assert.ok(!onto101.url.endsWith(".pdf"), "ontology-101 should point to HTML landing page instead of PDF");
  assert.match(onto101.url, /^https:\/\/protege\.stanford\.edu\//);

  const w3cBlog = registeredSources.find((s) => s.id === "w3c-blog-rss")!;
  assert.equal(effectiveEvolutionMode(w3cBlog), "off");
  assert.ok(w3cBlog.scopeNote && w3cBlog.scopeNote.length > 10);

  const legacyAnthropic = registeredSources.find((s) => s.id === "anthropic-context-engineering")!;
  assert.equal(effectiveEvolutionMode(legacyAnthropic), "off");
  assert.equal(legacyAnthropic.supersededBy, "anthropic-context");

  const csRo = registeredSources.find((s) => s.id === "arxiv-cs-ro")!;
  assert.equal(effectiveEvolutionMode(csRo), "off");
  assert.ok(csRo.scopeNote && csRo.scopeNote.length > 10);

  for (const requiredId of [
    "rdf12-concepts",
    "sparql12-query",
    "shacl12-core",
    "ontop-vkg-guide",
    "dbt-semantic-layer",
    "cube-data-modeling",
    "dataworld-kg-sql",
    "spider2-benchmark",
    "linkml-docs",
    "sssom-spec",
    "gh-lightrag-releases",
    "gh-graphiti-releases",
    "openalex-ontology-graphrag",
    "three-blue-one-brown-nn",
    "karpathy-zero-to-hero",
    "fastai-course",
    "a2a-protocol-spec",
    "agent-skills-spec",
    "letta-docs",
    "mem0-docs",
  ]) {
    const src = registeredSources.find((s) => s.id === requiredId);
    assert.ok(src, `missing D75 verified source ${requiredId}`);
    assert.ok(src!.authorityTier, `missing authorityTier on ${requiredId}`);
    assert.ok(src!.kind, `missing kind on ${requiredId}`);
    assert.ok(src!.evolutionMode, `missing evolutionMode on ${requiredId}`);
    assert.ok(["S1", "S2", "S3"].includes(effectiveAuthorityTier(src!)));
  }
});

test("D75 6 号与 1 号双域课纲架构与双主线先修 DAG 校验（RAG 解绑深度学习、新增两门核心课）", () => {
  validateCurriculum();
  validateTracks();

  const ontoCourses = curriculum.courses.filter((c) => c.domainId === "ontology");
  const aiCourses = curriculum.courses.filter((c) => c.domainId === "ai-agents");
  assert.ok(ontoCourses.length >= 11, `expected >=11 ontology courses, got ${ontoCourses.length}`);
  assert.ok(aiCourses.length >= 11, `expected >=11 ai-agents courses, got ${aiCourses.length}`);

  const ontoLessons = ontoCourses.reduce((n, c) => n + c.lessons.length, 0);
  const aiLessons = aiCourses.reduce((n, c) => n + c.lessons.length, 0);
  assert.ok(ontoLessons >= 33, `expected >=33 ontology lessons, got ${ontoLessons}`);
  assert.ok(aiLessons >= 33, `expected >=33 ai-agents lessons, got ${aiLessons}`);

  // New core courses registered in tracks & catalog
  assert.ok(courseById("semantic-layer-and-enterprise-qa"), "missing new ontology course semantic-layer-and-enterprise-qa");
  assert.ok(courseById("agent-memory-and-protocols"), "missing new ai course agent-memory-and-protocols");
  assert.ok(
    tracksInDomain("ontology")
      .find((t) => t.id === "operational-ontology-ai")!
      .courseIds.includes("semantic-layer-and-enterprise-qa"),
  );
  assert.ok(
    tracksInDomain("ai-agents")
      .find((t) => t.id === "agents")!
      .courseIds.includes("agent-memory-and-protocols"),
  );

  // Critical D75 prerequisite fix: RAG Track A course must NOT be blocked by deep-learning or machine-learning!
  const ragCourse = courseById("rag-evidence-reranking")!;
  assert.deepEqual(ragCourse.prerequisiteCourseIds, ["ai-foundations"]);
  const ragAllPrereqs = prerequisiteCourses(ragCourse).map((c) => c.id);
  assert.ok(!ragAllPrereqs.includes("deep-learning"), "RAG must not depend on deep-learning");
  assert.ok(!ragAllPrereqs.includes("machine-learning"), "RAG must not depend on machine-learning");

  // MCP moved to Track A (agent-memory-and-protocols); inference course focuses on deep-learning systems
  const memProto = courseById("agent-memory-and-protocols")!;
  assert.deepEqual(memProto.prerequisiteCourseIds, ["agent-engineering"]);
  const inference = courseById("mcp-and-llm-inference-systems")!;
  assert.deepEqual(inference.prerequisiteCourseIds, ["deep-learning"]);
});

test("D75 领域体系评估 Skill CLI 对 6 号本体与 1 号 AI 双域严格体检 0 缺陷且含可折叠速通卡", async () => {
  const scriptPath = path.resolve(
    ".agents/skills/domain-curriculum-architecture-audit/scripts/audit-domain-architecture.mjs",
  );

  for (const domainId of ["ontology", "ai-agents"]) {
    const raw = execFileSync(
      process.execPath,
      [scriptPath, "--domain", domainId, "--strict", "--json"],
      { encoding: "utf8" },
    );
    const report = JSON.parse(raw);
    assert.equal(
      report.summary.defectCounts.total,
      0,
      `${domainId} strict audit failed with defects: ${JSON.stringify(report.findings, null, 2)}`,
    );
    assert.ok(
      report.summary.bridgeCardLessons >= 2,
      `expected >=2 collapsible bridge/optional cards in ${domainId}, got ${report.summary.bridgeCardLessons}`,
    );
    assert.ok(
      report.summary.minChars >= 4200,
      `expected all ${domainId} lessons >=4200 chars, got min=${report.summary.minChars}`,
    );
  }

  // Spot-check key bridge card parsing on real loaded packages
  for (const lessonId of [
    "public-course-knowledge-modeling-2",
    "public-course-semantic-query-1",
    "public-course-machine-learning-1",
    "public-course-deep-learning-1",
  ]) {
    const pack = await readCoursePackage(lessonId);
    assert.ok(pack, `missing package ${lessonId}`);
    const chapters = readingSections(pack!.snapshot.lesson, lessonId).chapters;
    assert.ok(
      chapters.some((ch) => parseBridgeChapter(ch.title) !== null),
      `expected a collapsible bridge card chapter in ${lessonId}`,
    );
  }
});
