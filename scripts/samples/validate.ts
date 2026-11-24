import assert from "node:assert/strict";
import { readFile, access } from "node:fs/promises";
import { createHash } from "node:crypto";
import { resolve, relative } from "node:path";
import { z } from "zod";
import { calculate, crossing, availability } from "./model.mjs";

const root = resolve("content/samples/v1");
const text = z.string().trim().min(1);
const version = z.literal("1.0.0");
const file = text.refine((p) => !p.includes("..") && !p.startsWith("/"), "only local package paths");
const criterion = z.object({ id: text, label: text, goalIds: z.array(text).min(1), anchors: z.array(z.object({ level: z.number().int().min(0).max(2), description: text })).length(3), remediation: text });
const unitSchema = z.object({
  format: z.literal("learning-center/teaching-unit"), schemaVersion: z.literal(1), id: text, version,
  title: text, subtitle: text, domain: text, status: z.literal("internal-draft"), ownership: z.literal("project"), author: text,
  review: z.object({ domainReviewer: z.null(), learnerTrial: z.null(), state: z.literal("not-reviewed") }),
  goals: z.array(z.object({ id: text, statement: text, evidence: text })).min(1),
  prerequisites: z.array(z.object({ id: text, statement: text, checkPrompt: text, ifUnknown: text })).min(1),
  estimatedMinutes: z.object({ min: z.number().positive(), max: z.number().positive(), basis: text }),
  lesson: file, assessment: file, dataset: file, reviewGuide: file,
  materials: z.array(z.object({ id: text, version: text, role: z.enum(["main", "supplement", "alternative"]), goalIds: z.array(text).min(1), mappingBasis: text, status: text })).min(1),
  steps: z.array(z.object({ id: text, title: text, kind: z.enum(["intro", "lesson", "practice", "transfer", "outcome"]) })).length(5),
  activities: z.array(z.object({ id: text, version, type: z.enum(["data-analysis", "scenario-judgment"]), goalIds: z.array(text).min(1), materialIds: z.array(text).min(1), datasetVersion: version,
    environment: z.enum(["fixed-parameter-browser", "browser-reading-writing"]), instructions: text,
    submissionFields: z.array(text).min(1), hints: z.array(z.object({ id: text, text })).min(1),
    evaluation: z.object({ id: text, version, mode: z.enum(["numeric-rule-and-human-explanation", "human-rubric"]), file }), feedbackPolicy: text, recordType: z.literal("learning_attempt_draft"), outcome: text })).min(1),
}).strict();
const assessmentSchema = z.object({ id: text, version, goals: z.array(text).min(1), baselinePrompt: text,
  transfer: z.object({ id: text, version, prompt: text, fields: z.array(z.discriminatedUnion("type", [
    z.object({ id: text, label: text, type: z.literal("text") }).strict(),
    z.object({ id: text, label: text, type: z.literal("number"), expected: z.number().finite(), tolerance: z.number().positive() }).strict(),
  ])).min(1), reference: text, assistancePolicy: text }), criteria: z.array(criterion).min(1), judgment: text, appeal: text }).strict();
const datasetSchema = z.object({ id: text, version, title: text, provenance: text, purpose: text, access: text,
  ownership: z.literal("project-synthetic"), grain: text, primaryKeys: z.record(z.string(), z.array(text)), coverage: text, timeSemantics: text,
  createdAt: text, retrievedAt: z.null(), verifiedAt: text, transformation: text, processingVersion: text,
  fields: z.array(z.object({ name: text, type: text, unit: text, meaning: text, missing: text })).min(1),
  informationFields: z.array(z.object({ name: text, type: text, unit: text, meaning: text, missing: text })).optional(),
  limitations: z.array(text).min(1), files: z.array(z.object({ path: file, format: z.enum(["csv", "json"]), sha256: z.string().regex(/^[a-f0-9]{64}$/), rows: z.number().int().positive() })).min(1),
}).strict();
const materialSchema = z.object({ format: z.literal("learning-center/material-catalog"), version,
  materials: z.array(z.object({ id: text, version: text, title: text, author: text, url: z.url(), language: text, form: text,
    publicationDate: z.null(), access: text, cost: text, license: text, bodyCoverage: text, locator: text, checkedAt: text,
    reviewStatus: z.literal("source-read-not-domain-reviewed"), teachingUse: text, perspective: text, updateTrigger: text }).strict()).min(1) }).strict();
async function json(path: string) { return JSON.parse(await readFile(resolve(root, path), "utf8")); }
async function safeFile(path: string) {
  const resolved = resolve(root, path);
  assert(!relative(root, resolved).startsWith(".."), "file escaped package");
  await access(resolved); return resolved;
}
function unique(ids: string[]) { assert.equal(new Set(ids).size, ids.length, "duplicate stable id"); }
const materials = materialSchema.parse(await json("materials.json"));
unique(materials.materials.map((m) => m.id));
const packs = new Map();
const checks: string[] = [];
for (const id of ["quant-cost", "sales-discovery"]) {
  const unit = unitSchema.parse(await json(`${id}/unit.json`));
  const assessment = assessmentSchema.parse(await json(`${id}/${unit.assessment}`));
  const dataset = datasetSchema.parse(await json(`${id}/${unit.dataset}`));
  assert.equal(unit.id, id);
  unique(unit.goals.map((g) => g.id)); unique(unit.activities.map((a) => a.id)); unique(unit.steps.map((s) => s.id));
  unique(assessment.transfer.fields.map((f) => f.id)); unique(assessment.criteria.map((c) => c.id));
  for (const c of assessment.criteria) assert.deepEqual(c.anchors.map((a) => a.level), [0, 1, 2]);
  assert.deepEqual(assessment.goals, unit.goals.map((g) => g.id));
  for (const c of assessment.criteria) c.goalIds.forEach(g => assert(assessment.goals.includes(g), "rubric has unknown goal"));
  for (const g of assessment.goals) assert(assessment.criteria.some(c => c.goalIds.includes(g)), "goal has no rubric criterion");
  assert(unit.estimatedMinutes.min <= unit.estimatedMinutes.max);
  for (const f of [unit.lesson, unit.assessment, unit.dataset, unit.reviewGuide]) await safeFile(`${id}/${f}`);
  for (const m of unit.materials) {
    assert(materials.materials.some((s) => s.id === m.id && s.version === m.version), "missing source version");
    m.goalIds.forEach((g) => assert(unit.goals.some((x) => x.id === g)));
  }
  for (const a of unit.activities) {
    a.goalIds.forEach((g) => assert(unit.goals.some((x) => x.id === g)));
    a.materialIds.forEach((m) => assert(unit.materials.some((x) => x.id === m)));
    assert.equal(a.datasetVersion, dataset.version); assert.equal(a.evaluation.id, assessment.id); assert.equal(a.evaluation.version, assessment.version);
  }
  for (const goal of unit.goals) assert(unit.activities.some((a) => a.goalIds.includes(goal.id)), "uncovered goal");
  for (const f of dataset.files) {
    const data = await readFile(await safeFile(`${id}/${f.path}`));
    assert.equal(createHash("sha256").update(data).digest("hex"), f.sha256, "snapshot changed without version update");
    const rows = f.format === "csv" ? data.toString().trim().split("\n").length - 1 : (() => { const v = JSON.parse(data.toString()); unique([...v.evidence, ...v.variant.evidence].map((x: { id: string }) => x.id)); return v.evidence.length + v.variant.evidence.length; })();
    assert.equal(rows, f.rows);
  }
  packs.set(id, { unit, assessment, dataset }); checks.push(`${id}: schema, ids, sources, goals, rubrics, data hashes and row counts`);
}
const routes = await json("routes.json");
assert.equal(routes.format, "learning-center/route-examples"); unique(routes.routes.map((r: {id: string}) => r.id));
function validateRoute(route: typeof routes.routes[number]) {
  assert.equal(route.maturity, "private-exploration-example");
  assert.equal(route.review.domain, "未审核"); assert.equal(route.review.trial, "未开展");
  const ids = route.steps.map((s: { id: string }) => s.id); unique(ids);
  for (const step of route.steps) {
    const pack = packs.get(step.unitId); assert(pack, "missing unit"); assert.equal(step.unitVersion, pack.unit.version);
    if (step.activityId) assert(step.activityId === pack.assessment.transfer.id || pack.unit.activities.some((a: { id: string }) => a.id === step.activityId), "missing activity");
    for (const g of step.goalIds) assert(pack.unit.goals.some((x: { id: string }) => x.id === g));
    assert(step.output && step.assessmentRef, "missing output/evaluation");
  }
  for (const g of route.goalIds) {
    assert(route.steps.some((s: { goalIds: string[]; role: string }) => s.role === "learn" && s.goalIds.includes(g)), "goal has no learning step");
    assert(route.steps.some((s: { goalIds: string[]; role: string }) => s.role === "assessment" && s.goalIds.includes(g)), "goal has no assessment");
  }
  const required = new Map<string, string[]>();
  for (const edge of route.relations) {
    assert(ids.includes(edge.from) && ids.includes(edge.to) && edge.from !== edge.to, "dangling relation"); assert(edge.basis);
    assert(["necessary", "recommended", "related", "application", "alternative"].includes(edge.kind));
    if (edge.kind === "necessary") { const links = required.get(edge.from) ?? []; links.push(edge.to); required.set(edge.from, links); }
  }
  function visit(id: string, path: Set<string>) { assert(!path.has(id), "necessary prerequisite cycle"); const next = new Set([...path, id]); for (const link of required.get(id) ?? []) visit(link, next); }
  for (const id of ids) visit(id, new Set());
}
routes.routes.forEach(validateRoute); checks.push("2 routes: goal learning/assessment coverage, version refs, relation endpoints and prerequisite cycles");
// Negative fixtures verify gates, not teaching quality.
const dangling = structuredClone(routes.routes[0]); dangling.relations[0].to = "missing"; assert.throws(() => validateRoute(dangling));
const missingTask = structuredClone(routes.routes[0]); missingTask.steps = missingTask.steps.filter((s: {role: string}) => s.role !== "assessment"); missingTask.relations = []; assert.throws(() => validateRoute(missingTask));
const cycle = structuredClone(routes.routes[0]); cycle.relations = [{from: cycle.steps[0].id, to: cycle.steps[1].id, kind: "necessary", basis: "test"}, {from: cycle.steps[1].id, to: cycle.steps[0].id, kind: "necessary", basis: "test"}]; assert.throws(() => validateRoute(cycle));
const forgedReview = structuredClone(packs.get("quant-cost").unit); forgedReview.review.state = "expert-approved"; assert(!unitSchema.safeParse(forgedReview).success);
checks.push("negative fixtures: missing endpoint, missing assessment, necessary cycle, fabricated review rejected");
assert.deepEqual(calculate(1800, 120, 2, 6), {costBps: 960, netBps: 840});
assert.equal(calculate(1200, 30, 2, 6).netBps, 960);
assert.equal(calculate(1800, 120, 2, 3).netBps, 1200);
assert.equal(calculate(1200, 30, 2, 3).netBps, 1050);
assert.equal(calculate(500, 80, 2, 6).netBps, -140);
assert.equal(calculate(420, 20, 2, 6).netBps, 260);
assert.equal(calculate(1000, 150, 2, 4).netBps, 100); assert.equal(calculate(750, 25, 2, 4).netBps, 600);
assert.equal(crossing({grossBps: 1000, tradedMultiple: 150}, {grossBps: 750, tradedMultiple: 25}).costBps, 2);
assert.equal(crossing({grossBps: 1800, tradedMultiple: 120}, {grossBps: 1200, tradedMultiple: 30}).costBps, 20/3);
assert.equal(crossing({grossBps: 10, tradedMultiple: 2}, {grossBps: 10, tradedMultiple: 2}).kind, "all");
assert.equal(crossing({grossBps: 10, tradedMultiple: 2}, {grossBps: 11, tradedMultiple: 2}).kind, "none");
assert.throws(() => calculate(1, 1, -1, 0)); assert.throws(() => calculate(1, 1, NaN, 0));
const raw = (await readFile(resolve(root, "quant-cost/information.csv"), "utf8")).trim().split("\n").map((x) => x.split(","));
const timeRows = raw.slice(1).map((r) => Object.fromEntries(raw[0].map((h, i) => [h, r[i]])));
assert.deepEqual(timeRows.map(availability), ["available", "unavailable", "unavailable", "unknown"]);
checks.push("quantitative: train/validation/transfer numbers, crossover and equal-turnover exceptions, invalid inputs, information timing");
const strategyRows = (await readFile(resolve(root, "quant-cost/strategies.csv"), "utf8")).trim().split("\n").slice(1).map(line => {
  const [window, strategy, gross, turnover] = line.split(",");
  const grossBps = Number(gross), tradedMultiple = Number(turnover);
  assert(Number.isFinite(grossBps) && Number.isFinite(tradedMultiple) && tradedMultiple >= 0);
  return {window, strategy, grossBps, tradedMultiple};
});
unique(strategyRows.map(r => `${r.window}/${r.strategy}`));
const expectedBySnapshot = new Map([["training/A",840],["training/B",960],["validation/A",-140],["validation/B",260],["transfer/X",100],["transfer/Y",600]]);
for (const r of strategyRows) assert.equal(calculate(r.grossBps, r.tradedMultiple, 2, r.window === "transfer" ? 4 : 6).netBps, expectedBySnapshot.get(`${r.window}/${r.strategy}`));
checks.push("actual CSV snapshot values independently matched to expected numerical cases");
console.log(JSON.stringify({ status: "passed", checkedAt: new Date().toISOString(), packages: packs.size, materialCards: materials.materials.length, routeExamples: routes.routes.length, checks, limits: ["not domain expert review", "not learner trial", "not account persistence", "not SQL/Python sandbox validation"] }, null, 2));
