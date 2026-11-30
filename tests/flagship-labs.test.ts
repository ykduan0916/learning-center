import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  FLAGSHIP_LABS,
  SQL_PRESETS,
  computeAiKvCache,
  computeDcf,
  computeDid,
  computeQuant,
  defaultAgentState,
  defaultAiJudgeState,
  defaultAiKvCacheState,
  defaultAiRagState,
  defaultDataAbPowerState,
  defaultDidState,
  defaultFinanceRiskState,
  defaultFinanceState,
  defaultGraphRagState,
  defaultOntologyState,
  defaultQuantFactorState,
  defaultQuantState,
  defaultShaclState,
  defaultSparqlState,
  defaultSwCacheCapacityState,
  defaultSwQueryPlanState,
  evaluateAgent,
  evaluateAiJudge,
  evaluateAiRag,
  evaluateDataAbPower,
  evaluateFinanceRisk,
  evaluateGraphRagAndAction,
  evaluateOntology,
  evaluateQuantFactor,
  evaluateShacl,
  evaluateSparql,
  evaluateSwCacheCapacity,
  evaluateSwQueryPlan,
  getFlagshipLabByUnitId,
  runMiniSql,
} from "../src/lib/learning/flagship-labs";
import {
  getUnitExperimentDataset,
  getUnitExperimentSpec,
} from "../src/lib/experiment/datasets";
import { codeExamplesForUnit } from "../src/lib/experiment/examples";
import { getCuratedLessonRewrite } from "../src/lib/learning/curated-rewrites";
import { readingSections } from "../src/lib/learning/reading-presentation";
import { loadLearningContent, publicContent } from "../src/lib/learning/content";

test("all flagship labs map to real published curriculum units with rich lectures and verified CSV micro-datasets", async () => {
  assert.ok(FLAGSHIP_LABS.length >= 17);
  assert.ok(
    FLAGSHIP_LABS.filter((l) => l.domainId === "software-databases").length >= 3,
    "software-databases domain should have 3 flagship interactive labs",
  );
  assert.ok(
    FLAGSHIP_LABS.filter((l) => l.domainId === "ontology").length >= 4,
    "ontology domain should have 4 flagship interactive labs",
  );
  assert.ok(
    FLAGSHIP_LABS.filter((l) => l.domainId === "ai-agents").length >= 4,
    "ai-agents domain should have 4 flagship interactive labs",
  );
  assert.ok(
    FLAGSHIP_LABS.filter((l) => l.domainId === "finance").length >= 2,
    "finance domain should have 2 flagship interactive labs",
  );
  assert.ok(
    FLAGSHIP_LABS.filter((l) => l.domainId === "quantitative").length >= 2,
    "quantitative domain should have 2 flagship interactive labs",
  );
  assert.ok(
    FLAGSHIP_LABS.filter((l) => l.domainId === "data-analysis").length >= 2,
    "data-analysis domain should have 2 flagship interactive labs",
  );
  for (const lab of FLAGSHIP_LABS) {
    assert.equal(getFlagshipLabByUnitId(lab.unitId)?.kind, lab.kind);
    const snap = await loadLearningContent(lab.unitId);
    const rewrite = getCuratedLessonRewrite(lab.unitId);
    if (rewrite) {
      assert.ok(rewrite.chapters.length >= 5, `${lab.unitId} rewrite chapters < 5`);
    } else {
      const nativeSections = readingSections(snap.lesson, lab.unitId);
      assert.ok(
        nativeSections.chapters.length >= 4,
        `${lab.unitId} missing curated rewrite and native chapters < 4`,
      );
    }

    const spec = getUnitExperimentSpec(lab.unitId);
    const ds = getUnitExperimentDataset(lab.unitId);
    assert.ok(spec && ds, `missing experiment dataset for ${lab.unitId}`);
    assert.match(ds.filename, /^[a-z0-9_-]{1,40}\.csv$/);
    assert.equal(
      ds.sha256,
      createHash("sha256").update(ds.csv).digest("hex"),
    );

    const examples = codeExamplesForUnit(lab.unitId);
    assert.ok(examples.sql.includes(spec.tableName));
    assert.ok(examples.python.includes(`/${spec.filename}`));

    const pub = publicContent(snap);
    assert.ok(pub.experimentDataset, `publicContent missing dataset for ${lab.unitId}`);
    assert.equal(pub.experimentDataset.sha256, ds.sha256);
  }
});

test("ontology lab engine detects false merges without rules and reaches exact match with fuzzy_name + OWL/SHACL constraints", () => {
  const accident = evaluateOntology({
    blocking: "brand_prefix",
    threshold: 0.72,
    ruleLegalEntity: false,
    ruleRoleConflict: false,
    splitOverrides: {},
  });
  assert.equal(accident.falseMerges, 2);
  assert.equal(accident.exactMatch, false);

  const clean = evaluateOntology({
    ...defaultOntologyState(),
    blocking: "fuzzy_name",
    threshold: 0.72,
    ruleLegalEntity: true,
    ruleRoleConflict: true,
  });
  assert.equal(clean.falseMerges, 0);
  assert.equal(clean.falseSplits, 0);
  assert.equal(clean.ruleBlocks, 2);
  assert.equal(clean.exactMatch, true);

  const taxOnly = evaluateOntology({
    ...defaultOntologyState(),
    blocking: "tax_exact",
  });
  assert.equal(taxOnly.falseSplits, 1);
});

test("SQL mini-sandbox reproduces WHERE drop, COUNT(*) inflation, and exact LEFT JOIN + COUNT(o.order_id)", () => {
  const buggy = runMiniSql(SQL_PRESETS.buggy_where);
  assert.equal(buggy.passed, false);
  assert.equal(buggy.result.length, 2);

  const inflated = runMiniSql(SQL_PRESETS.fixed_on_count_star);
  assert.equal(inflated.passed, false);
  assert.equal(inflated.result.length, 4);
  assert.equal(
    inflated.result.find((r) => r.customer_id === "c4")?.paid_cnt,
    1,
  );

  const perfect = runMiniSql(SQL_PRESETS.perfect);
  assert.equal(perfect.passed, true);
  assert.equal(
    perfect.result.find((r) => r.customer_id === "c4")?.paid_cnt,
    0,
  );
});

test("DID lab accurately separates parallel trends from pre-trend drift and spillover bias", () => {
  const ok = computeDid(defaultDidState());
  assert.equal(ok.bias, 0);
  assert.equal(ok.didEst, 3.2);

  const broken = computeDid({
    scenario: "trend_broken",
    trueLift: 3.2,
    preSlopeDiff: 1.4,
  });
  assert.equal(broken.didEst, 7.4);
  assert.equal(broken.bias, 4.2);

  const spill = computeDid({
    scenario: "spillover",
    trueLift: 3.2,
    preSlopeDiff: 0,
  });
  assert.equal(spill.bias, -1.6);
});

test("Agent lab reaches 5/5 adversarial cases only when context budget is safe and all 4 guardrails are enabled", () => {
  const initial = evaluateAgent(defaultAgentState());
  assert.equal(initial.passedCount, 3);

  const safe = evaluateAgent({
    ...defaultAgentState(),
    guardInjection: true,
    guardIdempotent: true,
  });
  assert.equal(safe.passedCount, 5);

  const overflowed = evaluateAgent({
    ...defaultAgentState(),
    histBudget: 2800,
    ragBudget: 1600,
    guardInjection: true,
    guardIdempotent: true,
  });
  assert.equal(overflowed.ragTruncated, true);
  assert.ok(overflowed.passedCount < 5);
});

test("Quant PIT + Walk-Forward and Finance DCF binary search produce mathematically consistent outputs", () => {
  const leaky = computeQuant(defaultQuantState());
  assert.ok(leaky.grossOOS < 0);

  const disciplined = computeQuant({
    pitAligned: true,
    walkForward: true,
    turnover: 30,
    costBps: 8,
  });
  assert.ok(disciplined.grossOOS > 0);
  assert.ok(disciplined.netTotal > 0);

  const mismatched = computeDcf(defaultFinanceState());
  assert.equal(mismatched.gapPct, -26);
  assert.ok(mismatched.impliedGrowth > 5 && mismatched.impliedGrowth < 15);

  const matched = computeDcf({ ...defaultFinanceState(), mismatchMode: false });
  assert.equal(matched.gapPct, 0);
  assert.equal(matched.activeModel.ev, matched.trueModel.ev);
});

test("D72 Ontology Lab 2 (SPARQL) distinguishes explicit triples, RDFS/property-path inference, and OWA unknown risk", () => {
  const explicitOnly = evaluateSparql(defaultSparqlState());
  assert.equal(explicitOnly.matchCount, 1);
  assert.equal(explicitOnly.missedExpected, 2);

  const inferred = evaluateSparql({
    ...defaultSparqlState(),
    rdfsInference: true,
  });
  assert.equal(inferred.matchCount, 3);
  assert.equal(inferred.inferredEdges, 2);
  assert.equal(inferred.missedExpected, 0);

  const pathPlus = evaluateSparql({
    preset: "path_plus",
    rdfsInference: false,
    strictOwaCheck: false,
  });
  assert.equal(pathPlus.matchCount, 2);
  assert.equal(pathPlus.missedExpected, 0);

  const owaTrap = evaluateSparql({
    preset: "owa_audit",
    rdfsInference: false,
    strictOwaCheck: false,
  });
  assert.equal(owaTrap.owaUnknownCount, 1);

  const owaStrict = evaluateSparql({
    preset: "owa_audit",
    rdfsInference: false,
    strictOwaCheck: true,
  });
  assert.equal(owaStrict.owaUnknownCount, 0);
  assert.equal(owaStrict.exactClean, true);
});

test("D72 Ontology Lab 3 (SHACL) proves OWL OWA lets bad nodes pass while SHACL + TBox + Quarantine guards cleanly", () => {
  const owlOnly = evaluateShacl(defaultShaclState());
  assert.equal(owlOnly.conforms, true);
  assert.equal(owlOnly.slippedCount, 4);

  const noTbox = evaluateShacl({
    ...defaultShaclState(),
    mode: "shacl_cwa",
    includeTboxSubclasses: false,
  });
  assert.equal(noTbox.conforms, false);
  assert.equal(noTbox.violations, 3);
  assert.equal(noTbox.slippedCount, 1);

  const fullGuard = evaluateShacl({
    ...defaultShaclState(),
    mode: "shacl_cwa",
    includeTboxSubclasses: true,
    quarantineMode: true,
  });
  assert.equal(fullGuard.slippedCount, 0);
  assert.equal(fullGuard.violations, 3);
  assert.equal(fullGuard.warnings, 1);
  assert.equal(fullGuard.quarantinedCount, 3);
  assert.equal(fullGuard.healthyPassed, 2);
  assert.equal(fullGuard.allCleanlyGuarded, true);
});

test("D72 Ontology Lab 4 (Operational Action & GraphRAG) compares multi-hop recall and deterministic SHACL action guardrails", () => {
  const initial = evaluateGraphRagAndAction(defaultGraphRagState());
  assert.equal(initial.retrieval.hopRecallPct, 33);
  assert.equal(initial.verdict, "REJECT_WITH_SHACL_FEEDBACK");

  const unsafe = evaluateGraphRagAndAction({
    ...defaultGraphRagState(),
    shaclGuardEnabled: false,
  });
  assert.equal(unsafe.verdict, "UNSAFE_BYPASS");

  const escalate = evaluateGraphRagAndAction({
    retrievalMode: "ontology_graphrag",
    backupSupplier: "sup_b",
    orderAmountWan: 35,
    shaclGuardEnabled: true,
  });
  assert.equal(escalate.retrieval.hopRecallPct, 100);
  assert.equal(escalate.retrieval.affectedSkus.length, 2);
  assert.equal(escalate.verdict, "REQUIRE_HUMAN_APPROVAL");

  const allow = evaluateGraphRagAndAction({
    retrievalMode: "ontology_graphrag",
    backupSupplier: "sup_b",
    orderAmountWan: 15,
    shaclGuardEnabled: true,
  });
  assert.equal(allow.verdict, "ALLOW_EXECUTE");
});

test("D73/M2-20 AI Lab 2 (Hybrid RAG & Reranker) catches poison chunks without reranker and achieves 100% clean precision with Cross-Encoder + cutoff", () => {
  const naive = evaluateAiRag(defaultAiRagState());
  assert.ok(naive.poisonHits >= 2);
  assert.equal(naive.optimal, false);

  const tuned = evaluateAiRag({
    alphaDense: 0.55,
    rrfK: 60,
    topK: 4,
    enableReranker: true,
    scoreCutoff: 0.45,
  });
  assert.equal(tuned.goldHits, 3);
  assert.equal(tuned.poisonHits, 0);
  assert.equal(tuned.recallPct, 100);
  assert.equal(tuned.precisionPct, 100);
  assert.equal(tuned.optimal, true);
});

test("D73/M2-20 AI Lab 3 (KV Cache & PagedAttention) detects 32B FP16 OOM and quantifies INT4 + FP8 KV + PagedAttention headroom", () => {
  const oomCase = computeAiKvCache(defaultAiKvCacheState());
  assert.equal(oomCase.isOom, true);
  assert.equal(oomCase.kvKbPerToken, 256);

  const healthy = computeAiKvCache({
    modelPreset: "32b",
    gpuVramGb: 80,
    seqLen: 8192,
    batchSize: 16,
    weightBits: 4,
    kvBits: 8,
    pagedAttention: true,
  });
  assert.equal(healthy.isOom, false);
  assert.ok(healthy.totalVramGb < 50);
  assert.ok(healthy.estTotalTps > 500);
  assert.ok(healthy.maxSafeBatch >= 40);
});

test("D73/M2-20 AI Lab 4 (LLM-as-a-Judge Calibration) blocks biased naive judge and passes CI gate after anchored rubric + debiasing", () => {
  const naive = evaluateAiJudge(defaultAiJudgeState());
  assert.equal(naive.ciVerdict, "BLOCK_RELEASE");
  assert.equal(naive.fp, 4);
  assert.ok(naive.cohenKappa < 0.2);

  const calibrated = evaluateAiJudge({
    rubricMode: "binary_anchored",
    positionSwap: true,
    lengthPenalty: true,
    heterogeneousJudge: true,
    ciKappaMin: 0.75,
  });
  assert.equal(calibrated.cohenKappa, 1);
  assert.equal(calibrated.fp, 0);
  assert.equal(calibrated.ciVerdict, "PASS_GATE");
});

test("D73/M2-21A Finance Risk Lab exposes SVB capital breach & VaR tail blindness and validates safe ES hedge", () => {
  const svbCrisis = evaluateFinanceRisk(defaultFinanceRiskState());
  assert.equal(svbCrisis.capitalBreached, true);
  assert.equal(svbCrisis.blindSpotRisk, true);
  assert.ok(svbCrisis.fatTailEsYi > svbCrisis.gaussianVarYi * 2.5);

  const safe = evaluateFinanceRisk({
    bondDuration: 3.5,
    negativeConvexity: false,
    rateShockBps: 200,
    shortGammaOptions: false,
    riskMetric: "fat_tail_es",
    equityCapitalYi: 15,
  });
  assert.equal(safe.capitalBreached, false);
  assert.equal(safe.blindSpotRisk, false);
  assert.ok(safe.capitalRemainingYi > 8);
});

test("D73/M2-21B Quant Factor Lab exposes style-beta leakage & MVO turnover drag and reaches clean positive net Sharpe", () => {
  const leaky = evaluateQuantFactor(defaultQuantFactorState());
  assert.equal(leaky.healthy, false);
  assert.ok(leaky.styleBetaLeakPct > 60);
  assert.ok(leaky.netSharpe < 0.2);

  const clean = evaluateQuantFactor({
    madWinsorize: true,
    industryCapNeutral: true,
    orthoMode: "symmetric_lowdin",
    factorCollinearity: 0.85,
    optimizer: "shrunk_rp",
    l1TurnoverPenaltyBps: 25,
  });
  assert.equal(clean.healthy, true);
  assert.equal(clean.styleBetaLeakPct, 3);
  assert.equal(clean.effectiveIndependentFactors, 3.0);
  assert.ok(clean.netSharpe >= 1.5);
  assert.ok(clean.annualTurnover < 30);
});

test("D73/M2-21C Data A/B Power Lab quantifies peeking/multiple-testing inflation and CUPED sample-size cut", () => {
  const naive = evaluateDataAbPower(defaultDataAbPowerState());
  assert.equal(naive.healthy, false);
  assert.ok(naive.rawDays >= 20);
  assert.ok(naive.effectiveFdrPct >= 50);

  const disciplined = evaluateDataAbPower({
    relMdePct: 3,
    dailyTraffic: 15000,
    cupedEnabled: true,
    prePostCorr: 0.72,
    metricsTested: 12,
    multiCorrection: "bh_fdr",
  });
  assert.equal(disciplined.healthy, true);
  assert.ok(disciplined.varianceReductionPct > 50);
  assert.ok(disciplined.effectiveDays <= 11);
  assert.equal(disciplined.effectiveFdrPct, 5);
});

test("M5/R23 Software Query Plan Lab contrasts Filter waste, high-selectivity Seq Scan fallback, and Index Only Scan", () => {
  const def = evaluateSwQueryPlan(defaultSwQueryPlanState());
  assert.equal(def.scanNode, "Bitmap Heap Scan");
  assert.ok(def.wastedRows > 0);
  assert.equal(def.sortNeeded, true);
  assert.equal(def.optimal, false);

  const highSelFallback = evaluateSwQueryPlan({
    tableRowsWan: 100,
    indexStrategy: "single_queue",
    queueSelectivityPct: 25,
    sortClause: "none",
  });
  assert.equal(highSelFallback.scanNode, "Seq Scan");

  const covering = evaluateSwQueryPlan({
    tableRowsWan: 100,
    indexStrategy: "covering_inc",
    queueSelectivityPct: 6,
    sortClause: "order_queue",
  });
  assert.equal(covering.scanNode, "Index Only Scan");
  assert.equal(covering.heapFetches, 0);
  assert.equal(covering.wastedRows, 0);
  assert.equal(covering.sortNeeded, false);
  assert.equal(covering.optimal, true);
  assert.ok(covering.speedupVsSeq > 10);
});

test("M5/R23 Software Cache Capacity Lab matches course workload math and proves Singleflight stampede relief", () => {
  // Exact worked example from course: 4000 read, 200 write, 85% hit, 10 db workers, 4 cache workers
  const peak = evaluateSwCacheCapacity(defaultSwCacheCapacityState());
  assert.equal(peak.backendReadQps, 600);
  assert.equal(peak.backendTotalWork, 11);
  assert.equal(peak.backendUtilPct, 110);
  assert.equal(peak.cacheTotalOps, 4800);
  assert.equal(peak.cacheUtilPct, 96);
  assert.equal(peak.bottleneck, "both");
  assert.equal(peak.healthy, false);

  const stampede = evaluateSwCacheCapacity({
    ...defaultSwCacheCapacityState(),
    cacheHitPct: 95,
    backendWorkers: 12,
    cacheWorkers: 6,
    hotkeyBurst: true,
    singleflightEnabled: false,
  });
  const coalesced = evaluateSwCacheCapacity({
    ...defaultSwCacheCapacityState(),
    cacheHitPct: 95,
    backendWorkers: 12,
    cacheWorkers: 6,
    hotkeyBurst: true,
    singleflightEnabled: true,
  });
  assert.ok(stampede.backendReadQps > coalesced.backendReadQps * 3);
  assert.ok(stampede.p99LatencyMs > coalesced.p99LatencyMs);
  assert.equal(coalesced.healthy, true);
});
