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
  assert.ok(aiLessons >= 35, `expected >=35 ai-agents lessons, got ${aiLessons}`);
  assert.equal(courseById("deep-learning")!.lessons.length, 4, "D79 deep-learning split to 4 lessons");
  assert.equal(courseById("agent-memory-and-protocols")!.lessons.length, 4, "D79 agent-memory-and-protocols split to 4 lessons");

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

test("D75–D86 领域体系评估 Skill CLI 对全部十一大一二级领域（六大核心域 + 7 经济 + 8 科研 + 9 工业 + 10 法律 + 11 产品研究）严格体检 0 缺陷且含双向折叠卡", async () => {
  const scriptPath = path.resolve(
    ".agents/skills/domain-curriculum-architecture-audit/scripts/audit-domain-architecture.mjs",
  );

  for (const domainId of ["ontology", "ai-agents", "software-databases", "data-analysis", "quantitative", "finance", "economics", "research", "industrial", "law", "product-research"]) {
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
    assert.equal(report.summary.missingCodeLessons, 0, `${domainId} should have 0 missing-code lessons`);
    assert.equal(report.summary.legacyBlockBloatLessons, 0, `${domainId} should have 0 legacy URL-bloat lessons`);
    assert.ok(
      report.summary.bridgeCardLessons >= 2,
      `expected >=2 collapsible bridge/optional cards in ${domainId}, got ${report.summary.bridgeCardLessons}`,
    );
    assert.ok(
      report.summary.minPureChars >= 4200,
      `expected all ${domainId} lessons pure prose >=4200 chars, got min=${report.summary.minPureChars}`,
    );
  }

  // Domain #5 (D77 / D79) structural, 6-ring loop, source & evolution stream invariants
  const daCourses = curriculum.courses.filter((c) => c.domainId === "data-analysis");
  assert.ok(daCourses.length >= 11, `expected >=11 data-analysis courses, got ${daCourses.length}`);
  assert.ok(
    daCourses.reduce((n, c) => n + c.lessons.length, 0) >= 35,
    "expected >=35 data-analysis lessons",
  );
  assert.equal(
    courseById("growth-retention-and-bayesian-decisions")!.lessons.length,
    4,
    "D79 growth-retention-and-bayesian-decisions split to 4 lessons",
  );
  assert.equal(
    courseById("applied-tabular-modeling-and-uplift")!.lessons.length,
    4,
    "D79 applied-tabular-modeling-and-uplift split to 4 lessons",
  );
  const daActiveStreams = registeredSources.filter(
    (s) => s.domainIds.includes("data-analysis") && effectiveEvolutionMode(s) !== "off",
  );
  assert.equal(daActiveStreams.length, 9, `expected exactly 9 curated active evolution streams in data-analysis, got ${daActiveStreams.length}`);
  for (const daSrcId of [
    "openintro-stats",
    "think-bayes-2",
    "kohavi-trustworthy-exp",
    "lifelines-survival",
    "scipy-stats-docs",
    "statsmodels-docs",
    "islp-book",
    "molnar-iml",
    "sklearn-calibration",
    "sklearn-cross-val",
    "facure-causal-python",
    "wilke-dataviz",
    "vega-lite-docs",
    "duckdb-docs",
    "polars-user-guide",
    "parquet-format-docs",
    "dbt-best-practices",
    "gh-scikit-learn-releases",
    "gh-lightgbm-releases",
    "gh-dowhy-releases",
    "openalex-data-causal-exp",
  ]) {
    const src = registeredSources.find((s) => s.id === daSrcId);
    assert.ok(src, `missing D77 verified source ${daSrcId}`);
  }

  // Domain #2 (D76 / D78) structural & source invariants
  const swCourses = curriculum.courses.filter((c) => c.domainId === "software-databases");
  assert.ok(swCourses.length >= 15, `expected >=15 software-databases courses, got ${swCourses.length}`);
  assert.ok(
    swCourses.reduce((n, c) => n + c.lessons.length, 0) >= 55,
    "expected >=55 software-databases lessons",
  );
  assert.ok(courseById("database-internals-and-operations"), "missing D76 database internals course");
  assert.ok(courseById("distributed-systems-and-resilience"), "missing D76 distributed systems course");
  assert.ok(courseById("containers-kubernetes-and-cloud-native"), "missing D78 cloud-native infrastructure course");
  for (const swSrcId of [
    "pg-mvcc-wal",
    "pg-vacuum-wal",
    "pg-partitioning",
    "pg-fulltext",
    "gh-pgvector-releases",
    "use-the-index-luke",
    "google-sre-book",
    "otel-docs",
    "owasp-sqli",
    "owasp-session",
    "oauth2-rfc9700",
    "nextjs-rsc-docs",
    "raft-visualization",
    "grpc-core-concepts",
    "open-data-structures",
    "k8s-concepts",
    "openalex-db-distributed",
    "linux-cgroups-v2",
    "docker-compose-spec",
    "k8s-workloads-networking",
    "k8s-storage-stateful",
    "helm-docs",
    "argocd-gitops-docs",
    "gh-argocd-releases",
    "opentofu-iac-docs",
  ]) {
    const src = registeredSources.find((s) => s.id === swSrcId);
    assert.ok(src, `missing D76/D78 verified source ${swSrcId}`);
  }

  // Spot-check key bridge card parsing on real loaded packages across all 4 domains
  for (const lessonId of [
    "public-course-knowledge-modeling-2",
    "public-course-semantic-query-1",
    "public-course-machine-learning-1",
    "public-course-deep-learning-1",
    "public-course-deep-learning-4",
    "public-course-agent-memory-and-protocols-4",
    "public-course-computer-systems-1",
    "public-course-database-internals-and-operations-1",
    "public-course-software-architecture-2",
    "public-course-distributed-systems-and-resilience-1",
    "public-course-containers-kubernetes-and-cloud-native-1",
    "public-course-containers-kubernetes-and-cloud-native-2",
    "public-course-containers-kubernetes-and-cloud-native-3",
    "public-course-growth-retention-and-bayesian-decisions-3",
    "public-course-growth-retention-and-bayesian-decisions-4",
    "public-course-applied-tabular-modeling-and-uplift-1",
    "public-course-applied-tabular-modeling-and-uplift-2",
    "public-course-applied-tabular-modeling-and-uplift-4",
    "public-course-statistical-inference-2",
    "public-course-quasi-experiment-did-2",
    "public-course-quant-foundations-1",
    "public-course-alpha-factor-orthogonality-1",
    "public-course-alpha-factor-orthogonality-2",
    "public-course-walk-forward-regime-stress-3",
    "public-course-forecasting-4",
    "public-course-statistical-arbitrage-and-trend-strategies-2",
    "public-course-statistical-arbitrage-and-trend-strategies-5",
    "public-course-portfolio-research-1",
    "public-course-portfolio-research-4",
    "public-course-market-microstructure-2",
    "public-course-quant-ml-1",
    "public-course-quant-risk-sizing-and-strategy-lifecycle-1",
    "public-course-financial-reading-1",
    "public-course-earnings-quality-working-capital-3",
    "public-course-valuation-research-1",
    "public-course-multi-stage-dcf-reverse-implied-2",
    "public-course-multi-stage-dcf-reverse-implied-5",
    "public-course-corporate-finance-capital-allocation-and-ma-1",
    "public-course-asset-allocation-1",
    "public-course-asset-allocation-4",
    "public-course-fixed-income-and-credit-analysis-1",
    "public-course-fixed-income-and-credit-analysis-2",
    "public-course-financial-risk-2",
    "public-course-financial-risk-3",
    "public-course-financial-markets-1",
    "public-course-financial-markets-4",
    "public-course-economic-reasoning-1",
    "public-course-pricing-elasticity-cost-curves-4",
    "public-course-market-mechanisms-1",
    "public-course-game-theory-auctions-and-market-design-1",
    "public-course-game-theory-auctions-and-market-design-3",
    "public-course-game-theory-auctions-and-market-design-4",
    "public-course-macroeconomics-1",
    "public-course-macroeconomics-2",
    "public-course-macroeconomics-4",
    "public-course-economic-growth-business-cycles-and-labor-1",
    "public-course-economic-growth-business-cycles-and-labor-3",
    "public-course-applied-econometrics-and-policy-evaluation-1",
    "public-course-applied-econometrics-and-policy-evaluation-3",
    "public-course-industry-research-2",
    "public-course-industry-research-practice-and-sector-memos-1",
    "public-course-industry-research-practice-and-sector-memos-2",
    "public-course-international-economics-1",
    "public-course-international-economics-3",
    "public-course-international-economics-4",
    "public-course-research-design-1",
    "public-course-measurement-psychometrics-and-validity-1",
    "public-course-experimental-and-observational-designs-1",
    "public-course-experimental-and-observational-designs-4",
    "public-course-confounder-identification-preregistration-1",
    "public-course-confounder-identification-preregistration-3",
    "public-course-research-statistics-1",
    "public-course-research-statistics-3",
    "public-course-simulation-uncertainty-and-sensitivity-1",
    "public-course-simulation-uncertainty-and-sensitivity-3",
    "public-course-literature-3",
    "public-course-literature-4",
    "public-course-research-reproducibility-1",
    "public-course-research-reproducibility-3",
    "public-course-scientific-writing-2",
    "public-course-research-proposal-and-frontier-synthesis-1",
    "public-course-research-proposal-and-frontier-synthesis-3",
    "public-course-process-quality-1",
    "public-course-msa-gauge-rr-capability-1",
    "public-course-msa-gauge-rr-capability-3",
    "public-course-industrial-experiments-1",
    "public-course-industrial-experiments-3",
    "public-course-control-automation-1",
    "public-course-control-automation-3",
    "public-course-control-automation-4",
    "public-course-modern-control-mpc-and-plc-ot-1",
    "public-course-modern-control-mpc-and-plc-ot-2",
    "public-course-modern-control-mpc-and-plc-ot-3",
    "public-course-robotics-1",
    "public-course-robotics-2",
    "public-course-autonomous-navigation-and-ros2-systems-1",
    "public-course-maintenance-safety-1",
    "public-course-maintenance-safety-2",
    "public-course-maintenance-safety-4",
    "public-course-manufacturing-flow-and-factory-physics-1",
    "public-course-manufacturing-flow-and-factory-physics-2",
    "public-course-systems-engineering-and-commissioning-loop-1",
    "public-course-rights-literacy-1",
    "public-course-patent-trademark-and-trade-secrets-1",
    "public-course-patent-trademark-and-trade-secrets-3",
    "public-course-ai-rights-3",
    "public-course-ai-rights-4",
    "public-course-open-source-license-compatibility-1",
    "public-course-open-source-license-compatibility-2",
    "public-course-contracts-work-1",
    "public-course-contracts-work-2",
    "public-course-contracts-work-4",
    "public-course-corporate-rules-1",
    "public-course-corporate-rules-2",
    "public-course-corporate-rules-3",
    "public-course-privacy-rules-1",
    "public-course-privacy-rules-3",
    "public-course-privacy-rules-4",
    "public-course-data-governance-and-platform-rules-1",
    "public-course-competition-and-antitrust-compliance-1",
    "public-course-competition-and-antitrust-compliance-2",
    "public-course-compliance-audit-and-dispute-resolution-1",
    "public-course-compliance-audit-and-dispute-resolution-3",
    "public-course-product-discovery-1",
    "public-course-jtbd-workflow-bottleneck-mapping-1",
    "public-course-product-experiments-2",
    "public-course-product-experiments-4",
    "public-course-information-architecture-accessibility-and-design-systems-1",
    "public-course-information-architecture-accessibility-and-design-systems-2",
    "public-course-product-strategy-1",
    "public-course-product-strategy-4",
    "public-course-pricing-packaging-and-product-growth-loops-1",
    "public-course-pricing-packaging-and-product-growth-loops-3",
    "public-course-product-analytics-1",
    "public-course-product-analytics-2",
    "public-course-product-analytics-3",
    "public-course-product-delivery-1",
    "public-course-product-delivery-3",
    "public-course-product-delivery-4",
    "public-course-b2b-workflow-and-ai-product-design-1",
    "public-course-b2b-workflow-and-ai-product-design-2",
    "public-course-product-discovery-to-scale-capstone-1",
    "public-course-product-discovery-to-scale-capstone-3",
  ]) {
    const pack = await readCoursePackage(lessonId);
    assert.ok(pack, `missing package ${lessonId}`);
    const chapters = readingSections(pack!.snapshot.lesson, lessonId).chapters;
    assert.ok(
      chapters.some((ch) => parseBridgeChapter(ch.title) !== null),
      `expected a collapsible bridge/optional card chapter in ${lessonId}`,
    );
  }

  // Domain #4 (D80) structural, 6-ring closed-loop, 100% primary-source & 6 curated active streams invariants
  const qCourses = curriculum.courses.filter((c) => c.domainId === "quantitative");
  assert.ok(qCourses.length >= 10, `expected >=10 quantitative courses, got ${qCourses.length}`);
  assert.equal(
    qCourses.reduce((n, c) => n + c.lessons.length, 0),
    40,
    "expected exactly 40 D80 quantitative lessons",
  );
  assert.equal(courseById("quant-foundations")!.lessons.length, 4);
  assert.equal(courseById("alpha-factor-orthogonality")!.lessons.length, 4);
  assert.equal(courseById("quant-validation")!.lessons.length, 3);
  assert.equal(courseById("walk-forward-regime-stress")!.lessons.length, 4);
  assert.equal(courseById("forecasting")!.lessons.length, 5);
  assert.equal(courseById("statistical-arbitrage-and-trend-strategies")!.lessons.length, 5);
  assert.equal(courseById("portfolio-research")!.lessons.length, 5);
  assert.equal(courseById("market-microstructure")!.lessons.length, 4);
  assert.equal(courseById("quant-ml")!.lessons.length, 3);
  assert.equal(courseById("quant-risk-sizing-and-strategy-lifecycle")!.lessons.length, 3);
  const qActiveStreams = registeredSources.filter(
    (s) => s.domainIds.includes("quantitative") && effectiveEvolutionMode(s) !== "off",
  );
  assert.equal(
    qActiveStreams.length,
    6,
    `expected exactly 6 curated active evolution streams in quantitative, got ${qActiveStreams.length}`,
  );
  for (const qSrcId of [
    "boyd-convex-trading",
    "cvxpy-docs",
    "skfolio-docs",
    "scipy-optimize-docs",
    "statsmodels-tsa",
    "statsmodels-statespace",
    "arch-garch-docs",
    "quantlib-docs",
    "nyu-quant-econ",
    "arxiv-dsr-paper",
    "arxiv-pbo-paper",
    "bis-market-micro",
    "aqr-research-insights",
    "man-institute-research",
    "gh-cvxpy-releases",
    "gh-arch-releases",
    "gh-skfolio-releases",
    "gh-quantlib-releases",
    "openalex-quant-alpha-execution",
  ]) {
    const src = registeredSources.find((s) => s.id === qSrcId);
    assert.ok(src, `missing D80 verified source ${qSrcId}`);
  }

  // Domain #3 (D81) structural, 6-ring closed-loop, 100% primary-source & 6 curated active streams invariants
  const fCourses = curriculum.courses.filter((c) => c.domainId === "finance");
  assert.ok(fCourses.length >= 9, `expected >=9 finance courses, got ${fCourses.length}`);
  assert.equal(
    fCourses.reduce((n, c) => n + c.lessons.length, 0),
    34,
    "expected exactly 34 D81 finance lessons",
  );
  assert.equal(courseById("financial-reading")!.lessons.length, 3);
  assert.equal(courseById("earnings-quality-working-capital")!.lessons.length, 4);
  assert.equal(courseById("valuation-research")!.lessons.length, 3);
  assert.equal(courseById("multi-stage-dcf-reverse-implied")!.lessons.length, 5);
  assert.equal(courseById("corporate-finance-capital-allocation-and-ma")!.lessons.length, 4);
  assert.equal(courseById("asset-allocation")!.lessons.length, 4);
  assert.equal(courseById("fixed-income-and-credit-analysis")!.lessons.length, 4);
  assert.equal(courseById("financial-risk")!.lessons.length, 3);
  assert.equal(courseById("financial-markets")!.lessons.length, 4);
  const fActiveStreams = registeredSources.filter(
    (s) => s.domainIds.includes("finance") && effectiveEvolutionMode(s) !== "off",
  );
  assert.equal(
    fActiveStreams.length,
    6,
    `expected exactly 6 curated active evolution streams in finance, got ${fActiveStreams.length}`,
  );
  for (const fSrcId of [
    "mit-15401-finance",
    "yale-shiller-econ252",
    "damodaran-corpfin",
    "damodaran-equity-valuation",
    "openstax-corporate-finance",
    "ifrs-standards-list",
    "sec-edgar-guide",
    "sec-edgar-10k-fast",
    "investor-gov-bonds",
    "treasury-yield-curve",
    "bis-basel-framework",
    "fed-financial-stability",
    "nyfed-liberty-street",
    "nyfed-liberty-rss",
    "openalex-finance-asset-pricing",
  ]) {
    const src = registeredSources.find((s) => s.id === fSrcId);
    assert.ok(src, `missing D81 verified source ${fSrcId}`);
  }

  // Domain #7 (D82) structural, 6-ring closed-loop, 100% primary-source & 6 curated active streams invariants
  const eCourses = curriculum.courses.filter((c) => c.domainId === "economics");
  assert.ok(eCourses.length >= 10, `expected >=10 economics courses, got ${eCourses.length}`);
  assert.equal(
    eCourses.reduce((n, c) => n + c.lessons.length, 0),
    38,
    "expected exactly 38 D82 economics lessons",
  );
  assert.equal(tracksInDomain("economics").length, 6, "expected 6 economics tracks incl. empirical-economics");
  assert.equal(courseById("economic-reasoning")!.lessons.length, 3);
  assert.equal(courseById("pricing-elasticity-cost-curves")!.lessons.length, 4);
  assert.equal(courseById("market-mechanisms")!.lessons.length, 4);
  assert.equal(courseById("game-theory-auctions-and-market-design")!.lessons.length, 4);
  assert.equal(courseById("macroeconomics")!.lessons.length, 4);
  assert.equal(courseById("economic-growth-business-cycles-and-labor")!.lessons.length, 4);
  assert.equal(courseById("applied-econometrics-and-policy-evaluation")!.lessons.length, 4);
  assert.equal(courseById("industry-research")!.lessons.length, 4);
  assert.equal(courseById("industry-research-practice-and-sector-memos")!.lessons.length, 3);
  assert.equal(courseById("international-economics")!.lessons.length, 4);
  const eActiveStreams = registeredSources.filter(
    (s) => s.domainIds.includes("economics") && effectiveEvolutionMode(s) !== "off",
  );
  assert.equal(
    eActiveStreams.length,
    6,
    `expected exactly 6 curated active evolution streams in economics, got ${eActiveStreams.length}`,
  );
  for (const eSrcId of [
    "core-econ-micro",
    "core-econ-macro",
    "openstax-micro-3e",
    "openstax-macro-3e",
    "mit-1401-micro",
    "mit-1402-macro",
    "yale-econ159-game",
    "stanford-market-design",
    "mit-1432-econometrics",
    "mit-1454-trade",
    "bea-gdp-handbook",
    "bea-input-output",
    "fed-monetary-rules",
    "nber-business-cycles",
    "ec-competition-mergers",
    "wto-gvc-report",
    "owid-economic-growth",
    "voxeu-cepr-rss",
    "openalex-econ-policy-io",
  ]) {
    const src = registeredSources.find((s) => s.id === eSrcId);
    assert.ok(src, `missing D82 verified source ${eSrcId}`);
  }

  // Domain #8 (D83) structural, 6-ring closed-loop, 100% primary-source & 6 curated active streams invariants
  const rCourses = curriculum.courses.filter((c) => c.domainId === "research");
  assert.ok(rCourses.length >= 10, `expected >=10 research courses, got ${rCourses.length}`);
  assert.equal(
    rCourses.reduce((n, c) => n + c.lessons.length, 0),
    36,
    "expected exactly 36 D83 research lessons",
  );
  assert.equal(tracksInDomain("research").length, 6, "expected 6 research tracks incl. measurement-and-experiments");
  assert.equal(courseById("research-design")!.lessons.length, 3);
  assert.equal(courseById("measurement-psychometrics-and-validity")!.lessons.length, 3);
  assert.equal(courseById("experimental-and-observational-designs")!.lessons.length, 4);
  assert.equal(courseById("confounder-identification-preregistration")!.lessons.length, 4);
  assert.equal(courseById("research-statistics")!.lessons.length, 4);
  assert.equal(courseById("simulation-uncertainty-and-sensitivity")!.lessons.length, 3);
  assert.equal(courseById("literature")!.lessons.length, 4);
  assert.equal(courseById("research-reproducibility")!.lessons.length, 4);
  assert.equal(courseById("scientific-writing")!.lessons.length, 4);
  assert.equal(courseById("research-proposal-and-frontier-synthesis")!.lessons.length, 3);
  const rActiveStreams = registeredSources.filter(
    (s) => s.domainIds.includes("research") && effectiveEvolutionMode(s) !== "off",
  );
  assert.equal(
    rActiveStreams.length,
    6,
    `expected exactly 6 curated active evolution streams in research, got ${rActiveStreams.length}`,
  );
  for (const rSrcId of [
    "lakens-improving-inferences",
    "turing-way-handbook",
    "fair-principles",
    "equator-network",
    "consort-statement",
    "strobe-statement",
    "icmje-recommendations",
    "harrer-meta-r",
    "bayes-rules-book",
    "rethinking-stat",
    "gelman-regression-stories",
    "quarto-docs",
    "zenodo-about",
    "osf-guides",
    "nature-methods-rss",
    "science-news-rss",
    "retraction-watch-rss",
    "openalex-research-methods",
  ]) {
    const src = registeredSources.find((s) => s.id === rSrcId);
    assert.ok(src, `missing D83 verified source ${rSrcId}`);
  }

  // Domain #9 (D84) structural, 6-ring closed-loop, 100% primary-source & 6 curated active streams invariants
  const iCourses = curriculum.courses.filter((c) => c.domainId === "industrial");
  assert.ok(iCourses.length >= 10, `expected >=10 industrial courses, got ${iCourses.length}`);
  assert.equal(
    iCourses.reduce((n, c) => n + c.lessons.length, 0),
    36,
    "expected exactly 36 D84 industrial lessons",
  );
  assert.equal(tracksInDomain("industrial").length, 6, "expected 6 industrial tracks incl. systems-engineering-and-manufacturing");
  assert.equal(courseById("process-quality")!.lessons.length, 3);
  assert.equal(courseById("msa-gauge-rr-capability")!.lessons.length, 3);
  assert.equal(courseById("industrial-experiments")!.lessons.length, 4);
  assert.equal(courseById("control-automation")!.lessons.length, 4);
  assert.equal(courseById("modern-control-mpc-and-plc-ot")!.lessons.length, 4);
  assert.equal(courseById("robotics")!.lessons.length, 4);
  assert.equal(courseById("autonomous-navigation-and-ros2-systems")!.lessons.length, 3);
  assert.equal(courseById("maintenance-safety")!.lessons.length, 4);
  assert.equal(courseById("manufacturing-flow-and-factory-physics")!.lessons.length, 4);
  assert.equal(courseById("systems-engineering-and-commissioning-loop")!.lessons.length, 3);
  const iActiveStreams = registeredSources.filter(
    (s) => s.domainIds.includes("industrial") && effectiveEvolutionMode(s) !== "off",
  );
  assert.equal(
    iActiveStreams.length,
    6,
    `expected exactly 6 curated active evolution streams in industrial, got ${iActiveStreams.length}`,
  );
  for (const iSrcId of [
    "nist-rsm-doe",
    "nist-fractional-doe",
    "nist-gauge-rr",
    "mit-6302-feedback",
    "mit-2003-dynamics",
    "mit-6832-underactuated",
    "mit-manipulation",
    "kalman-github-book",
    "nav2-docs",
    "moveit2-docs",
    "opcua-reference",
    "nist-ics-sp800-82",
    "incose-se-bok",
    "gh-nav2-releases",
    "gh-moveit2-releases",
    "gh-px4-releases",
    "gh-mujoco-releases",
    "openalex-industrial-control",
  ]) {
    const src = registeredSources.find((s) => s.id === iSrcId);
    assert.ok(src, `missing D84 verified source ${iSrcId}`);
  }

  // Domain #10 (D85) structural, 6-ring closed-loop, 100% primary-source & 6 curated active streams invariants
  const lCourses = curriculum.courses.filter((c) => c.domainId === "law");
  assert.ok(lCourses.length >= 10, `expected >=10 law courses, got ${lCourses.length}`);
  assert.equal(
    lCourses.reduce((n, c) => n + c.lessons.length, 0),
    36,
    "expected exactly 36 D85 law lessons",
  );
  assert.equal(tracksInDomain("law").length, 6, "expected 6 law tracks incl. compliance-governance-and-dispute");
  assert.equal(courseById("rights-literacy")!.lessons.length, 3);
  assert.equal(courseById("patent-trademark-and-trade-secrets")!.lessons.length, 3);
  assert.equal(courseById("ai-rights")!.lessons.length, 4);
  assert.equal(courseById("open-source-license-compatibility")!.lessons.length, 4);
  assert.equal(courseById("contracts-work")!.lessons.length, 4);
  assert.equal(courseById("corporate-rules")!.lessons.length, 4);
  assert.equal(courseById("privacy-rules")!.lessons.length, 4);
  assert.equal(courseById("data-governance-and-platform-rules")!.lessons.length, 3);
  assert.equal(courseById("competition-and-antitrust-compliance")!.lessons.length, 3);
  assert.equal(courseById("compliance-audit-and-dispute-resolution")!.lessons.length, 4);
  const lActiveStreams = registeredSources.filter(
    (s) => s.domainIds.includes("law") && effectiveEvolutionMode(s) !== "off",
  );
  assert.equal(
    lActiveStreams.length,
    6,
    `expected exactly 6 curated active evolution streams in law, got ${lActiveStreams.length}`,
  );
  for (const lSrcId of [
    "eu-ai-act-ec",
    "ec-dsa-overview",
    "wipo-trademarks",
    "wipo-trade-secrets",
    "uspto-patent-basics",
    "ntia-sbom",
    "cisa-sbom",
    "openchain-iso5230",
    "fsf-licensing",
    "cornell-lii-contracts",
    "cornell-lii-corporations",
    "cornell-lii-fiduciary",
    "cornell-lii-employment",
    "cornell-lii-antitrust",
    "cornell-lii-adr",
    "edpb-guidelines",
    "uncitral-cisg",
    "edpb-news-rss",
    "osi-blog-rss",
    "eff-rss",
    "gh-spdx-spec-releases",
    "gh-cyclonedx-releases",
    "openalex-tech-law-compliance",
  ]) {
    const src = registeredSources.find((s) => s.id === lSrcId);
    assert.ok(src, `missing D85 verified source ${lSrcId}`);
  }

  // Domain #11 (D86) structural, 6-ring closed-loop, 100% primary-source & 6 curated active streams invariants
  const pCourses = curriculum.courses.filter((c) => c.domainId === "product-research");
  assert.ok(pCourses.length >= 10, `expected >=10 product-research courses, got ${pCourses.length}`);
  assert.equal(
    pCourses.reduce((n, c) => n + c.lessons.length, 0),
    36,
    "expected exactly 36 D86 product-research lessons",
  );
  assert.equal(tracksInDomain("product-research").length, 6, "expected 6 product-research tracks incl. growth-monetization-and-product-systems");
  assert.equal(courseById("product-discovery")!.lessons.length, 3);
  assert.equal(courseById("jtbd-workflow-bottleneck-mapping")!.lessons.length, 3);
  assert.equal(courseById("product-experiments")!.lessons.length, 4);
  assert.equal(courseById("information-architecture-accessibility-and-design-systems")!.lessons.length, 3);
  assert.equal(courseById("product-strategy")!.lessons.length, 4);
  assert.equal(courseById("pricing-packaging-and-product-growth-loops")!.lessons.length, 4);
  assert.equal(courseById("product-analytics")!.lessons.length, 4);
  assert.equal(courseById("product-delivery")!.lessons.length, 4);
  assert.equal(courseById("b2b-workflow-and-ai-product-design")!.lessons.length, 3);
  assert.equal(courseById("product-discovery-to-scale-capstone")!.lessons.length, 4);
  const pActiveStreams = registeredSources.filter(
    (s) => s.domainIds.includes("product-research") && effectiveEvolutionMode(s) !== "off",
  );
  assert.equal(
    pActiveStreams.length,
    6,
    `expected exactly 6 curated active evolution streams in product-research, got ${pActiveStreams.length}`,
  );
  for (const pSrcId of [
    "govuk-user-research",
    "govuk-accessibility",
    "govuk-design-services",
    "govuk-beta-live",
    "w3c-wai-aria-apg",
    "w3c-wai-usability",
    "nng-usability-testing",
    "nng-user-interviews",
    "nng-journey-mapping",
    "nng-usability-metrics",
    "nng-five-users-curve",
    "svpg-product-discovery",
    "svpg-four-risks",
    "producttalk-ost",
    "google-heart-framework",
    "evanmiller-ab-peeking",
    "growthbook-stats-docs",
    "posthog-product-analytics",
    "webdev-core-web-vitals",
    "openfeature-spec",
    "intercom-rice-scoring",
    "openstax-entrepreneurship",
    "nng-rss",
    "producttalk-rss",
    "gh-growthbook-releases",
    "gh-posthog-releases",
    "openalex-product-ux",
  ]) {
    const src = registeredSources.find((s) => s.id === pSrcId);
    assert.ok(src, `missing D86 verified source ${pSrcId}`);
  }
});
