import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  FLAGSHIP_LABS,
  SQL_PRESETS,
  computeDcf,
  computeDid,
  computeQuant,
  defaultAgentState,
  defaultDidState,
  defaultFinanceState,
  defaultGraphRagState,
  defaultOntologyState,
  defaultQuantState,
  defaultShaclState,
  defaultSparqlState,
  evaluateAgent,
  evaluateGraphRagAndAction,
  evaluateOntology,
  evaluateShacl,
  evaluateSparql,
  getFlagshipLabByUnitId,
  runMiniSql,
} from "../src/lib/learning/flagship-labs";
import {
  getUnitExperimentDataset,
  getUnitExperimentSpec,
} from "../src/lib/experiment/datasets";
import { codeExamplesForUnit } from "../src/lib/experiment/examples";
import { getCuratedLessonRewrite } from "../src/lib/learning/curated-rewrites";
import { loadLearningContent, publicContent } from "../src/lib/learning/content";

test("all flagship labs map to real published curriculum units with curated rewrites and verified CSV micro-datasets", async () => {
  assert.ok(FLAGSHIP_LABS.length >= 9);
  assert.ok(
    FLAGSHIP_LABS.filter((l) => l.domainId === "ontology").length >= 4,
    "ontology domain should have 4 flagship interactive labs",
  );
  for (const lab of FLAGSHIP_LABS) {
    assert.equal(getFlagshipLabByUnitId(lab.unitId)?.kind, lab.kind);
    const rewrite = getCuratedLessonRewrite(lab.unitId);
    assert.ok(rewrite, `missing curated rewrite for ${lab.unitId}`);
    assert.ok(rewrite.chapters.length >= 5);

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

    const snap = await loadLearningContent(lab.unitId);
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
