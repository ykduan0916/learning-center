import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { migrate } from "../scripts/migrate";
import { assertTestDatabase, closeTestDatabase } from "./database-cleanup";
import { registeredSources } from "../src/lib/content-pipeline/registry";
import { digest, generationVersion } from "../src/lib/content-pipeline/schema";
import type { ContentGenerator } from "../src/lib/content-pipeline/generate";
import { sampleBody, syntheticDraft } from "./fixtures/content-pipeline";
import { blankDraft } from "../src/lib/learning/schema";
const original = process.env.DATABASE_URL!,
  admin = new Pool({ connectionString: original }),
  name = `learning_test_${randomUUID().replaceAll("-", "")}`,
  user = randomUUID();
const sourceId = registeredSources[0].id;
let db: Pool,
  worker: typeof import("../src/lib/content-pipeline/worker"),
  store: typeof import("../src/lib/content-pipeline/store");
let revision = "first",
  calls = 0,
  changed = true;
const generate: ContentGenerator = async (context) => {
  calls++;
  return {
    drafts: [syntheticDraft(context)],
    model: "synthetic-only",
    requestId: "test",
    usage: { input: 10, output: 20, total: 30 },
  };
};
const fetchBody = async () =>
  changed
    ? {
        status: "body" as const,
        body: sampleBody(revision).replace("<main>", '<main id="docContent">'),
        etag: revision,
        modified: "",
      }
    : { status: "unchanged" as const };
const cycle = () =>
  worker.contentCycle(db, {
    fetch: fetchBody,
    generate,
    sourceIds: [sourceId],
    curriculum: false,
  });
const due = () =>
  db.query(
    "UPDATE content_source_state SET next_check_at=now() WHERE source_id=$1",
    [sourceId],
  );
before(async () => {
  await admin.query(`CREATE DATABASE "${name}"`);
  const url = new URL(original);
  url.pathname = `/${name}`;
  process.env.DATABASE_URL = url.toString();
  db = (await import("../src/lib/db")).pool;
  await assertTestDatabase(db, name);
  await migrate(db);
  await migrate(db);
  worker = await import("../src/lib/content-pipeline/worker");
  store = await import("../src/lib/content-pipeline/store");
  await db.query(
    'INSERT INTO "user"(id,name,email,"emailVerified","createdAt","updatedAt") VALUES($1,\'内容链路合成验收\',$2,false,now(),now())',
    [user, `${user}@example.test`],
  );
});
after(async () => {
  await closeTestDatabase(admin, db, name);
  await admin.end();
});
test("隔离库拒绝默认真实采集和模型；锁保护不会并发生成", async () => {
  await assert.rejects(
    () => worker.contentCycle(db),
    /TEST_EXTERNAL_ACCESS_DISABLED/,
  );
  const lock = await db.connect();
  await lock.query("SELECT pg_advisory_lock(717051)");
  try {
    assert.equal((await cycle()).busy, true);
    assert.equal(calls, 0);
  } finally {
    await lock.query("SELECT pg_advisory_unlock(717051)");
    lock.release();
  }
});
test("首次取得正文自动生成完整草稿；同版本与304不重复调用模型", async () => {
  assert.equal((await cycle()).generated, 1);
  assert.equal(calls, 1);
  let catalog = await store.updateCatalog(db);
  assert.equal(catalog.drafts.length, 1);
  assert.equal(catalog.published.length, 0);
  assert.equal(catalog.jobs[0].status, "review");
  const versions = await (
    await import("../src/lib/content-pipeline/versions")
  ).sourceVersions(sourceId, db);
  assert.equal(versions.previous, null);
  assert.ok(versions.addedCount! > 0);
  assert.ok(versions.affected?.some((p) => p.versionBound === false));
  await due();
  await cycle();
  changed = false;
  await due();
  await cycle();
  assert.equal(calls, 1);
  catalog = await store.updateCatalog(db);
  assert.equal(
    catalog.sources.find((s) => s.id === sourceId)?.status,
    "unchanged",
  );
});
let lessonId = "",
  attemptId = "",
  firstVersion = "";
test("核对摘要冲突拒绝；发布后学习、搜索、推荐共用正文，参考答案仍受提示规则控制", async () => {
  const row = (await store.updateCatalog(db)).drafts[0];
  let data = (await store.readDraft(row.id, db))!;
  const originalDigest = digest(data.draft),
    corrected = {
      ...data.draft,
      title: "合成验收：修订后的比较判断",
      domainIds: ["data-analysis", "research"],
    };
  await store.reviseDraft(
    row.id,
    originalDigest,
    corrected,
    "核对了学习目标与类别，修正标题及领域。",
    user,
    db,
  );
  await assert.rejects(
    () =>
      store.reviseDraft(
        row.id,
        originalDigest,
        corrected,
        "过期的修订不应覆盖刚保存的内容。",
        user,
        db,
      ),
    { code: "DRAFT_CHANGED" },
  );
  assert.equal(
    (
      await db.query(
        "SELECT edit_history FROM content_teaching_drafts WHERE id=$1",
        [row.id],
      )
    ).rows[0].edit_history.length,
    1,
  );
  data = (await store.readDraft(row.id, db))!;
  await assert.rejects(
    () =>
      store.publishDraft(
        row.id,
        "0".repeat(64),
        "核对了案例与答案，保留合成内容的限制。",
        db,
        user,
      ),
    { code: "DRAFT_CHANGED" },
  );
  const r = await store.publishDraft(
    row.id,
    digest(data.draft),
    "核对了案例与答案，保留合成内容的限制。",
    db,
    user,
  );
  lessonId = r.lessonId;
  assert.equal(
    (
      await store.publishDraft(
        row.id,
        digest(data.draft),
        "重复发布验收，原发布应保持不变。",
        db,
        user,
      )
    ).alreadyPublished,
    true,
  );
  const learning = await import("../src/lib/learning/store");
  assert.ok(
    (await learning.readLearningCatalog(user)).units.some(
      (u) => u.id === lessonId,
    ),
  );
  const docs = await (
    await import("../src/lib/search/sources")
  ).readDocuments(db, user);
  const { curriculum } = await import("../src/lib/curriculum/catalog");
  const { unitIds } = await import("../src/lib/learning/units");
  const expectedUnitDocs =
    unitIds.length +
    curriculum.courses.reduce((n, c) => n + c.lessons.length, 0) +
    1;
  assert.equal(docs.filter((d) => d.kind === "unit").length, expectedUnitDocs);
  assert.ok(
    docs
      .find((d) => d.key === `unit:${lessonId}`)
      ?.body.includes("先确定比较对象"),
  );
  attemptId = (
    await learning.mutateLearning(user, {
      requestId: randomUUID(),
      operation: {
        type: "start",
        id: randomUUID(),
        unitId: lessonId,
        goalId: null,
        acknowledgeInternal: true,
      },
    })
  ).id;
  const saved = await learning.mutateLearning(user, {
    requestId: randomUUID(),
    operation: {
      type: "submit",
      id: attemptId,
      revision: 1,
      stage: "start",
      draft: {
        ...blankDraft(),
        answers: { baseline: "先核对样本范围和时间。" },
      },
    },
  });
  assert.equal(saved.revision, 2);
  const entry = await learning.readLearningSession(user, attemptId);
  firstVersion = entry.content.unit.version;
  assert.equal(entry.submissionsList.length, 1);
  assert.ok(
    !JSON.stringify(entry.content).includes(data.draft.practice.reference),
  );
});
let pendingCorrection = "";
test("同来源教材纠错生成新版本；重复创建幂等，原教材和作答不变", async () => {
  const row = (await store.updateCatalog(db)).drafts.find(
    (d) => d.status === "published",
  )!;
  const old = (await store.readDraft(row.id, db))!;
  await assert.rejects(
    () => store.createEditorialRevision(row.id, "0".repeat(64), user, db),
    { code: "DRAFT_CHANGED" },
  );
  const [a, b] = await Promise.all([
    store.createEditorialRevision(row.id, digest(old.draft), user, db),
    store.createEditorialRevision(row.id, digest(old.draft), user, db),
  ]);
  assert.equal(a.id, b.id);
  assert.equal(
    (await db.query("SELECT id FROM content_publications WHERE active")).rows[0]
      .id,
    row.id,
  );
  const corrected = { ...old.draft, title: "合成验收：版本化纠错" };
  await store.reviseDraft(
    a.id,
    digest(old.draft),
    corrected,
    "修正教材表述但保留原始学习记录和版本。",
    user,
    db,
  );
  await store.publishDraft(
    a.id,
    digest(corrected),
    "核对修订内容、参考和练习，按新版本发布。",
    db,
    user,
  );
  assert.deepEqual((await store.readDraft(row.id, db))!.draft, old.draft);
  const learning = await import("../src/lib/learning/store");
  assert.equal(
    (await learning.readLearningSession(user, attemptId)).content.unit.version,
    firstVersion,
  );
  assert.equal(
    (await db.query("SELECT count(*)::int AS n FROM content_publications"))
      .rows[0].n,
    2,
  );
  await assert.rejects(
    () => store.createEditorialRevision(row.id, digest(old.draft), user, db),
    { code: "PUBLICATION_CHANGED" },
  );
  pendingCorrection = (
    await store.createEditorialRevision(a.id, digest(corrected), user, db)
  ).id;
});
test("来源变化使旧草稿不可发布，发布新版仍不改旧作答和内容快照", async () => {
  changed = true;
  revision = "second";
  await due();
  await cycle();
  assert.equal(calls, 2);
  const second = (await store.updateCatalog(db)).drafts.find(
    (d) => d.status === "review",
  )!;
  revision = "third";
  await due();
  await cycle();
  assert.equal(calls, 3);
  const old = (await store.readDraft(second.id, db))!;
  assert.equal(old.sourceChanged, true);
  const versions = await (
    await import("../src/lib/content-pipeline/versions")
  ).sourceVersions(sourceId, db);
  assert.ok(versions.addedCount! > 0 && versions.removedCount! > 0);
  assert.equal(versions.affected?.[0].changed, true);
  assert.ok(
    versions.affected?.some((p) => p.versionBound === false && p.changed),
  );
  const changedTeaching = await (
    await import("../src/lib/content-pipeline/teaching-dependencies")
  ).existingTeachingUpdates(
    [{ url: registeredSources[0].url + "#details" }],
    db,
  );
  assert.equal(changedTeaching[0]?.id, sourceId);
  await assert.rejects(
    () =>
      store.publishDraft(
        second.id,
        digest(old.draft),
        "已核对的旧版因来源变化而拒绝发布。",
        db,
        user,
      ),
    { code: "SOURCE_CHANGED" },
  );
  const current = (await store.updateCatalog(db)).drafts.find(
    (d) => d.status === "review" && !d.source_changed,
  )!;
  const data = (await store.readDraft(current.id, db))!;
  await store.publishDraft(
    current.id,
    digest(data.draft),
    "新版核对了例子、答案和范围，保留旧作答。",
    db,
    user,
  );
  const learning = await import("../src/lib/learning/store");
  const oldEntry = await learning.readLearningSession(user, attemptId);
  assert.equal(oldEntry.content.unit.version, firstVersion);
  assert.equal(oldEntry.submissionsList.length, 1);
  const published = await (
    await import("../src/lib/content-pipeline/published")
  ).publishedLesson(lessonId, db);
  assert.notEqual(published?.unit.version, firstVersion);
  assert.equal(
    (
      await db.query(
        "SELECT count(*)::int AS n FROM content_publications WHERE active",
      )
    ).rows[0].n,
    1,
  );
  const pending = (await store.readDraft(pendingCorrection, db))!;
  // Source rejection takes precedence before an old editorial branch can publish.
  await assert.rejects(
    () =>
      store.publishDraft(
        pendingCorrection,
        digest(pending.draft),
        "旧来源纠错分支不能覆盖新的来源和正式版本。",
        db,
        user,
      ),
    { code: "SOURCE_CHANGED" },
  );
});
test("取得不完整正文或请求失败时保留可用旧正文与课程", async () => {
  const previous = (
    await db.query(
      "SELECT snapshot_id FROM content_source_state WHERE source_id=$1",
      [sourceId],
    )
  ).rows[0].snapshot_id;
  await due();
  await worker.contentCycle(db, {
    sourceIds: [sourceId],
    curriculum: false,
    generate,
    fetch: async () => ({
      status: "body",
      body: '<main id="docContent"><p>没有正文</p></main>',
      etag: "limited",
      modified: "",
    }),
  });
  let row = (
    await db.query("SELECT * FROM content_source_state WHERE source_id=$1", [
      sourceId,
    ])
  ).rows[0];
  assert.equal(row.snapshot_id, previous);
  assert.equal(row.status, "limited");
  assert.equal(row.etag, "");
  await due();
  await worker.contentCycle(db, {
    sourceIds: [sourceId],
    curriculum: false,
    generate,
    fetch: async () => {
      throw Error("NETWORK_FAILED");
    },
  });
  row = (
    await db.query("SELECT * FROM content_source_state WHERE source_id=$1", [
      sourceId,
    ])
  ).rows[0];
  assert.equal(row.snapshot_id, previous);
  assert.equal(row.status, "failed");
  assert.ok(row.next_check_at > new Date());
});
test("失败任务可有限重试，进程中断恢复且保留失败历史", async () => {
  revision = "fourth";
  await due();
  await worker.contentCycle(db, {
    fetch: fetchBody,
    generate: async () => {
      throw Error("MODEL_INCOMPLETE");
    },
    sourceIds: [sourceId],
    curriculum: false,
  });
  let jobs = (await store.updateCatalog(db)).jobs;
  assert.equal(jobs[0].status, "failed");
  assert.equal(jobs[0].attempts, 1);
  await store.requestRefresh(sourceId, db);
  await cycle();
  jobs = (await store.updateCatalog(db)).jobs;
  assert.equal(jobs[0].status, "review");
  assert.ok(
    (
      await db.query(
        "SELECT history FROM content_generation_jobs WHERE id=$1",
        [jobs[0].id],
      )
    ).rows[0].history.length >= 2,
  );
  revision = "fifth";
  await due();
  await worker.contentCycle(db, {
    fetch: fetchBody,
    generate,
    sourceIds: [sourceId],
    curriculum: false,
    maxJobs: 0,
  });
  const job = (
    await db.query(
      "SELECT id FROM content_generation_jobs WHERE status='queued'",
    )
  ).rows[0];
  await db.query(
    "UPDATE content_generation_jobs SET status='running',attempts=1 WHERE id=$1",
    [job.id],
  );
  await cycle();
  assert.equal(
    (
      await db.query(
        "SELECT status,attempts FROM content_generation_jobs WHERE id=$1",
        [job.id],
      )
    ).rows[0].attempts,
    2,
  );
  assert.equal(
    (
      await db.query("SELECT status FROM content_generation_jobs WHERE id=$1", [
        job.id,
      ])
    ).rows[0].status,
    "review",
  );
});
test("正文回退到旧版时仍比较刚才的版本，不重新生成已存在草稿", async () => {
  const versions = await import("../src/lib/content-pipeline/versions");
  const before = await versions.sourceVersions(sourceId, db),
    beforeCalls = calls;
  revision = "first";
  await due();
  await cycle();
  const after = await versions.sourceVersions(sourceId, db);
  assert.equal(after.previous?.version, before.current?.version);
  assert.notEqual(after.current?.version, before.current?.version);
  assert.ok(after.addedCount! > 0 && after.removedCount! > 0);
  assert.equal(calls, beforeCalls);
  assert.equal(
    (
      await db.query(
        "SELECT id FROM content_generation_jobs j JOIN content_source_state s ON s.snapshot_id=j.snapshot_id WHERE s.source_id=$1 AND j.processor_version=$2",
        [sourceId,generationVersion],
      )
    ).rowCount,
    1,
  );
  const pending = (await store.readDraft(pendingCorrection, db))!;
  await assert.rejects(
    () =>
      store.publishDraft(
        pendingCorrection,
        digest(pending.draft),
        "来源回退也不能让过期的纠错分支覆盖新教材。",
        db,
        user,
      ),
    { code: "PUBLICATION_CHANGED" },
  );
});
