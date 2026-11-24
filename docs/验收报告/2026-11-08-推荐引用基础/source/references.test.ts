import test from "node:test";
import assert from "node:assert/strict";
import {
  createReferenceRecord, reconcileReferences, ReferenceError,
  type Reference, type CurrentSource,
} from "./references";

const alice = "synthetic-alice", bob = "synthetic-bob";
const t0 = "2026-11-08T10:00:00.000Z", t1 = "2026-11-08T10:01:00.000Z", t2 = "2026-11-08T10:02:00.000Z";
const id = "00000000-0000-4000-8000-000000000001";
const ref = (kind: Reference["kind"] = "memory", visibility: Reference["visibility"] = "private"): Reference => ({
  kind, id: `${kind}-synthetic`, visibility,
  version: { revision: 1, fingerprint: "a".repeat(64) },
});
const source = (reference = ref(), ownerId: string | null = alice): CurrentSource => ({
  reference: structuredClone(reference), ownerId,
  availability: "available", eligibility: "usable",
});
const record = (references = [ref()]) => createReferenceRecord({ id, ownerId: alice, createdAt: t0, references });
const isError = (code: ReferenceError["code"]) => (e: unknown) => e instanceof ReferenceError && e.code === code && e.message === code;

test("相同依据能核对版本，但不能由元数据宣称完整背景可重放", () => {
  const refs = [ref("goal"), ref("memory"), ref("material", "public")];
  const saved = record(refs), before = JSON.stringify(saved);
  const result = reconcileReferences(saved, alice, refs.map(r => source(r, r.visibility === "public" ? null : alice)), t1);
  assert.equal(result.state, "references_current");
  assert.equal(result.mayUseAsCurrentBasis, true);
  assert.equal(result.mustClearDerivedTextAndCache, false);
  assert.equal(result.fullContextReplayAvailable, false);
  assert.equal(JSON.stringify(saved), before);
  assert.deepEqual(result.record.references, refs);
});

test("整份画像、记忆正文和未知字段不能混进引用记录，错误不泄漏输入", () => {
  const secret = "SYNTHETIC_PRIVATE_TEXT_DO_NOT_SAVE";
  const base = { id, ownerId: alice, createdAt: t0, references: [ref()] };
  for (const value of [
    { ...base, profileSnapshot: { background: secret } },
    { ...base, references: [{ ...ref(), body: secret }] },
    { ...base, references: [{ ...ref(), version: { ...ref().version, originalText: secret } }] },
  ]) assert.throws(() => createReferenceRecord(value), isError("INVALID_REFERENCE_DATA"));
  const parsed = JSON.parse(JSON.stringify(record()));
  parsed.requestBody = secret;
  assert.throws(() => reconcileReferences(parsed, alice, [source()], t1), isError("INVALID_REFERENCE_DATA"));
});

test("另一账号的保存记录拒绝读取，不回显ID或来源", () => {
  assert.throws(() => reconcileReferences(record(), bob, [], t1), isError("NOT_FOUND"));
});

test("同ID的其他账号来源或公共材料不能替代私人来源", () => {
  const saved = record([ref("material")]);
  const foreign = source(ref("material"), bob);
  const publicCopy = source(ref("material", "public"), null);
  const result = reconcileReferences(saved, alice, [foreign, publicCopy], t1);
  assert.equal(result.mayUseAsCurrentBasis, false);
  assert.deepEqual(result.currentFindings, [{ referenceIndex: 0, reason: "missing" }]);
  assert.equal(JSON.stringify(result).includes(bob), false);
});

test("目标语义变化即使修订号没变也失效；旧版本不被新版本覆盖", () => {
  const saved = record([ref("goal")]);
  for (const change of [{ revision: 2 }, { fingerprint: "b".repeat(64) }]) {
    const current = source(ref("goal"));
    Object.assign(current.reference.version, change);
    const result = reconcileReferences(saved, alice, [current], t1);
    assert.equal(result.currentFindings[0].reason, "version_changed");
    assert.equal(result.mustClearDerivedTextAndCache, true);
    assert.deepEqual(result.record.references[0].version, saved.references[0].version);
  }
});

test("未确认、停用和上游笔记变化的记忆均不能继续驱动推荐", () => {
  for (const eligibility of ["unconfirmed", "inactive", "upstream_changed"] as const) {
    const current = { ...source(), eligibility };
    const result = reconcileReferences(record(), alice, [current], t1);
    assert.equal(result.mayUseAsCurrentBasis, false);
    assert.equal(result.currentFindings[0].reason, eligibility);
    assert.equal(result.mustClearDerivedTextAndCache, true);
  }
});

test("删除、不可获取与缺失有不同原因，但都要求清理派生文字及缓存", () => {
  const cases = [
    { sources: [{ ...source(), availability: "deleted" }], reason: "deleted" },
    { sources: [{ ...source(), availability: "unavailable" }], reason: "unavailable" },
    { sources: [], reason: "missing" },
  ];
  for (const c of cases) {
    const result = reconcileReferences(record(), alice, c.sources, t1);
    assert.equal(result.currentFindings[0].reason, c.reason);
    assert.equal(result.mustClearDerivedTextAndCache, true);
    assert.equal(result.mayUseAsCurrentBasis, false);
  }
});

test("旧ID重新出现不能自动复活推荐；保留首次失效与当前检查的区别", () => {
  const first = reconcileReferences(record(), alice, [], t1);
  const restored = reconcileReferences(JSON.parse(JSON.stringify(first.record)), alice, [source()], t2);
  assert.deepEqual(restored.currentFindings, []);
  assert.deepEqual(restored.record.invalidations, first.record.invalidations);
  assert.equal(restored.mayUseAsCurrentBasis, false);
  assert.equal(restored.mustClearDerivedTextAndCache, true);
  const deleted = reconcileReferences(first.record, alice, [{ ...source(), availability: "deleted" }], t2);
  assert.equal(deleted.record.invalidations[0].reason, "missing");
  assert.equal(deleted.currentFindings[0].reason, "deleted");
});

test("多个依据分别标记；其他主题或他人来源不改变所选依据", () => {
  const refs = [ref("goal"), ref("memory"), ref("material", "public")];
  const result = reconcileReferences(record(refs), alice, [
    source(refs[0]),
    { ...source(refs[1]), eligibility: "inactive" },
    source(refs[2], null),
    source({ ...ref(), id: "unselected-memory" }, bob),
  ], t1);
  assert.deepEqual(result.currentFindings, [{ referenceIndex: 1, reason: "inactive" }]);
  assert.equal(result.record.references.length, 3);
});

test("重复依据或同ID冲突版本原子拒绝，不让数组顺序选择赢家", () => {
  assert.throws(() => record([ref(), ref()]), isError("INVALID_REFERENCE_DATA"));
  const changed = ref(); changed.version.revision = 2;
  assert.throws(() => record([ref(), changed]), isError("INVALID_REFERENCE_DATA"));
  assert.throws(() => reconcileReferences(record(), alice, [source(), source(changed)], t1), isError("INVALID_REFERENCE_DATA"));
});

test("无依据、伪公共画像、来源中的正文与无效版本结构均拒绝", () => {
  assert.throws(() => record([]), isError("INVALID_REFERENCE_DATA"));
  assert.throws(() => record([ref("profile", "public")]), isError("INVALID_REFERENCE_DATA"));
  assert.throws(() => reconcileReferences(record(), alice, [{ ...source(), body: "PRIVATE" }], t1), isError("INVALID_REFERENCE_DATA"));
  assert.throws(() => record([{ ...ref(), version: { revision: 1, fingerprint: "这是原文，不是版本摘要" } }]), isError("INVALID_REFERENCE_DATA"));
});

test("非法失效标记和倒退的核查时间不能进入历史", () => {
  const saved = record();
  assert.throws(() => reconcileReferences(saved, alice, [source()], "2026-11-08T09:00:00.000Z"), isError("INVALID_REFERENCE_DATA"));
  const invalid = { ...saved, invalidations: [{ referenceIndex: 10, reason: "missing", detectedAt: t1 }] };
  assert.throws(() => reconcileReferences(invalid, alice, [], t2), isError("INVALID_REFERENCE_DATA"));
  const first = reconcileReferences(saved, alice, [], t2);
  assert.throws(() => reconcileReferences(first.record, alice, [], t1), isError("INVALID_REFERENCE_DATA"));
});
