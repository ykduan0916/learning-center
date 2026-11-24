import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  mkdtemp,
  mkdir,
  writeFile,
  readFile,
  cp,
  rm,
  symlink,
} from "node:fs/promises";
import { resolve } from "node:path";
import {
  blankFeedback,
  feedbackSchema,
  parseFeedback,
  summarize,
} from "../tools/teaching-review/schema";
import {
  createPacket,
  inspectPacket,
  readInside,
} from "../tools/teaching-review/packet";
import { loadLearningContent, contentHash } from "../src/lib/learning/content";

await mkdir("work/teaching-review/tests", { recursive: true });
const root = await mkdtemp(resolve("work/teaching-review/tests/run-"));
test.after(async () => {
  await rm(root, { recursive: true, force: true });
});
const packet = await createPacket(resolve(root, "pack"));
const inspection = await inspectPacket(packet);
const ref = inspection.manifest.refs[0];
const draft = () =>
  blankFeedback(
    ref,
    inspection.manifest.appBuild,
    randomUUID(),
    "2026-11-07T00:00:00.000Z",
  );
const ready = () => {
  const r = draft();
  r.readiness = "ready";
  r.evidenceKind = "synthetic-test";
  r.reporter.alias = "合成检查";
  r.context.location = "成本口径段落";
  r.finding.expected = "区分资金与成交额";
  r.finding.actual = "只注意到数字没有注意到分母";
  return r;
};
test("both review refs match the actual teaching snapshots without any store/database import", async () => {
  assert.equal(inspection.current, true);
  for (const r of inspection.manifest.refs)
    assert.equal(
      contentHash(await loadLearningContent(r.unitId)),
      r.snapshotHash,
    );
  assert.equal(await createPacket(resolve(root, "pack")), packet);
});
test("drafts allow uncertainty; complete feedback requires specific observations without fabricated scores", () => {
  assert(feedbackSchema.safeParse(draft()).success);
  assert(!feedbackSchema.safeParse({ ...draft(), readiness: "ready" }).success);
  assert(feedbackSchema.safeParse(ready()).success);
  assert(!feedbackSchema.safeParse({ ...ready(), mastery: 1 }).success);
  assert(
    !feedbackSchema.safeParse({ ...ready(), expertApproved: true }).success,
  );
});
test("old source, unit, dataset and assessment references cannot be silently imported", () => {
  for (const key of [
    "sourceDigest",
    "snapshotHash",
    "unitVersion",
    "datasetVersion",
    "assessmentVersion",
  ] as const) {
    const r = ready();
    r.ref = {
      ...r.ref,
      [key]:
        key.endsWith("Digest") || key.endsWith("Hash") ? "a".repeat(64) : "old",
    };
    assert.throws(
      () => parseFeedback(r, inspection.manifest.refs),
      /另一份内容/,
    );
  }
});
test("problem closure requires accountable retest evidence; timestamps use actual instants", () => {
  const r = ready();
  r.handling.status = "closed";
  assert(!feedbackSchema.safeParse(r).success);
  r.handling.owner = "合成复核者";
  r.handling.revision = "fixture-v2";
  r.handling.retest = {
    at: r.createdAt,
    by: "合成复核者",
    version: "fixture-v2",
    evidence: "隔离测试原步骤重跑记录",
    result: "resolved",
  };
  assert(feedbackSchema.safeParse(r).success);
  r.handling.retest.result = "unresolved";
  assert(!feedbackSchema.safeParse(r).success);
  const dates = ready();
  dates.createdAt = "2026-11-07T00:00:00Z";
  dates.updatedAt = "2026-11-07T00:00:00.001Z";
  assert(feedbackSchema.safeParse(dates).success);
});
test("synthetic findings never inflate participant counts; duplicate conflicts fail closed", () => {
  const synthetic = ready(),
    participant = ready();
  participant.evidenceKind = "participant-reported";
  participant.finding.impact = "major";
  const summary = summarize([synthetic, synthetic, participant]);
  assert.equal(summary.records, 2);
  assert.equal(summary.duplicates, 1);
  assert.equal(summary.synthetic, 1);
  assert.equal(summary.participantReported, 1);
  assert.equal(summary.unresolvedHighImpact.length, 1);
  const changed = structuredClone(participant);
  changed.finding.actual = "另一份原始意见";
  assert.throws(() => summarize([participant, changed]), /不同内容/);
});
test("source edits are reported as stale without rewriting either package or current teaching files", async () => {
  const changed = resolve(root, "changed-content");
  await cp("content/samples/v1", changed, { recursive: true });
  const lesson = resolve(changed, "quant-cost/lesson.md");
  await writeFile(
    lesson,
    (await readFile(lesson, "utf8")) + "\n隔离变更夹具\n",
  );
  const stale = await inspectPacket(packet, true, changed);
  assert.equal(stale.current, false);
  assert.deepEqual(stale.changedFiles, ["quant-cost/lesson.md"]);
  assert.equal((await inspectPacket(packet, true)).current, true);
});
test("changed packet bytes and added files are detected before using feedback", async () => {
  const copied = resolve(root, "tampered");
  await cp(packet, copied, { recursive: true });
  await writeFile(resolve(copied, "index.html"), "<h1>tampered</h1>");
  await assert.rejects(inspectPacket(copied), /文件已变化/);
  await writeFile(resolve(copied, "extra.json"), "{}");
  await assert.rejects(inspectPacket(copied), /文件列表/);
});
test("traversal, external symlinks and unknown fields cannot become packet inputs", async () => {
  await assert.rejects(readInside(packet, "../outside.json"));
  const fixture = resolve(root, "paths");
  await mkdir(fixture);
  await writeFile(resolve(root, "outside.json"), "{}");
  await symlink(resolve(root, "outside.json"), resolve(fixture, "link.json"));
  await assert.rejects(readInside(fixture, "link.json"), /越过/);
  assert(
    !feedbackSchema.safeParse({ ...ready(), token: "not-a-real-token" })
      .success,
  );
});
