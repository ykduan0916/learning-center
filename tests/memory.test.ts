import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { Pool } from "pg";
import { migrate } from "../scripts/migrate";
import { closeTestDatabase, assertTestDatabase } from "./database-cleanup";
import {
  captureDeletionLedger,
  applyMemoryRestoreGuard,
} from "../scripts/memory-restore";
import type {
  MemoryEdit,
  MemoryOperation,
  MemoryRecord,
} from "../src/lib/memory/schema";
const original = process.env.DATABASE_URL!,
  admin = new Pool({ connectionString: original }),
  name = `learning_test_${randomUUID().replaceAll("-", "")}`;
const a = randomUUID(),
  b = randomUUID();
let db: Pool,
  store: typeof import("../src/lib/memory/store"),
  knowledge: typeof import("../src/lib/knowledge/store"),
  profiles: typeof import("../src/lib/profiles");
const domain = { id: randomUUID(), title: "学习记忆合成领域", description: "" };
const node = {
  id: randomUUID(),
  domainId: domain.id,
  title: "成本与成交额",
  summary: "合成笔记",
  note: {
    id: randomUUID(),
    format: "markdown-math" as const,
    formatVersion: 1 as const,
    body: "原有正文不得被迁移改变",
  },
  sources: [],
};
const fresh = (patch: Partial<MemoryEdit> = {}): MemoryEdit => ({
  id: randomUUID(),
  category: "blocker",
  body: "仍需理解成交额分母",
  topic: "量化成本",
  source: { type: "user_statement" },
  goal: { type: "none" },
  nature: "self_report",
  confirmation: "confirmed",
  lifecycle: "active",
  ...patch,
});
const send = (op: MemoryOperation, user = a, requestId = randomUUID()) =>
  store.mutateMemory(user, { requestId, operation: op });
const record = async (id: string, user = a) =>
  (await store.readMemories(user)).records.find((r) => r.id === id)!;
const edit = (r: MemoryRecord): MemoryEdit => ({
  ...fresh(),
  id: r.id,
  category: r.category,
  body: r.body,
  topic: r.topic,
  nature: r.nature,
  confirmation: r.confirmation,
  lifecycle: r.lifecycle,
  source: { type: "keep" },
  goal: { type: "keep" },
});
const rejects = (fn: () => Promise<unknown>, code: string) =>
  assert.rejects(fn, (e: any) => e.code === code);
before(async () => {
  await admin.query(`CREATE DATABASE "${name}"`);
  const url = new URL(original);
  url.pathname = `/${name}`;
  process.env.DATABASE_URL = url.toString();
  db = (await import("../src/lib/db")).pool;
  await assertTestDatabase(db, name);
  store = await import("../src/lib/memory/store");
  knowledge = await import("../src/lib/knowledge/store");
  profiles = await import("../src/lib/profiles");
  await db.query(
    "CREATE TABLE schema_migrations(name text PRIMARY KEY,checksum text NOT NULL,applied_at timestamptz NOT NULL DEFAULT now())",
  );
  for (const file of [
    "001_auth.sql",
    "002_profiles.sql",
    "003_onboarding.sql",
    "004_knowledge.sql",
  ]) {
    const sql = await readFile(`migrations/${file}`, "utf8");
    await db.query(sql);
    await db.query(
      "INSERT INTO schema_migrations(name,checksum) VALUES($1,$2)",
      [file, createHash("sha256").update(sql).digest("hex")],
    );
  }
  for (const id of [a, b])
    await db.query(
      'INSERT INTO "user"(id,name,email,"emailVerified","createdAt","updatedAt") VALUES($1,\'合成记忆验收\',$2,false,now(),now())',
      [id, `${id}@example.test`],
    );
  await knowledge.mutateKnowledge(a, {
    requestId: randomUUID(),
    operation: { type: "domain.create", data: domain },
  });
  await knowledge.mutateKnowledge(a, {
    requestId: randomUUID(),
    operation: { type: "node.create", data: node },
  });
  const { emptyProfile } = await import("../src/lib/profile-schema");
  await profiles.writeProfile(a, {
    requestId: randomUUID(),
    revision: 0,
    profile: {
      ...emptyProfile,
      goal: {
        ...emptyProfile.goal,
        topic: "理解成本",
        outcome: "解释排序变化",
      },
    },
  });
  // The current export reads columns added by later migrations (e.g. 014), so the
  // pre-migration state is captured from the 004 tables themselves.
  const knowledgeRows = async () => ({
    domains: (
      await db.query(
        "SELECT id,title,description FROM knowledge_domains WHERE user_id=$1 ORDER BY id",
        [a],
      )
    ).rows,
    nodes: (
      await db.query(
        "SELECT id,domain_id,title,summary,revision FROM knowledge_nodes WHERE user_id=$1 ORDER BY id",
        [a],
      )
    ).rows,
    notes: (
      await db.query(
        "SELECT node_id,body_source FROM knowledge_notes WHERE user_id=$1 ORDER BY node_id",
        [a],
      )
    ).rows,
  });
  const beforeKnowledge = await knowledgeRows(),
    beforeProfile = await profiles.readProfile(a);
  await migrate(db);
  await migrate(db);
  assert.deepEqual(await knowledgeRows(), beforeKnowledge);
  const exported = await knowledge.exportKnowledge(a);
  assert.deepEqual(
    exported.nodes.map((n) => [n.id, n.title]),
    beforeKnowledge.nodes.map((n) => [n.id, n.title]),
  );
  assert.deepEqual(await profiles.readProfile(a), beforeProfile);
});
after(async () => {
  await closeTestDatabase(admin, db, name);
  await admin.end();
});
test("005 迁移保留画像与笔记；无目标自述、幂等、修订冲突和并发写", async () => {
  const d = fresh(),
    requestId = randomUUID(),
    op = { type: "save" as const, revision: 0, data: d };
  const first = await send(op, a, requestId);
  assert.equal(first.revision, 1);
  assert.deepEqual(await send(op, a, requestId), first);
  await rejects(
    () => send({ ...op, data: { ...d, body: "不同" } }, a, requestId),
    "REQUEST_REUSED",
  );
  const r = await record(d.id);
  assert.equal(r.effective, true);
  assert.equal(r.goalBinding, null);
  assert.equal(r.source.type, "user_statement");
  const results = await Promise.allSettled([
    send({ type: "save", revision: 1, data: { ...edit(r), body: "纠正一" } }),
    send({ type: "save", revision: 1, data: { ...edit(r), body: "纠正二" } }),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal((await record(d.id)).revision, 2);
  await rejects(
    () => send({ type: "save", revision: 1, data: edit(r) }),
    "REVISION_CONFLICT",
  );
  const receipt = (
    await db.query(
      "SELECT result FROM memory_writes WHERE user_id=$1 AND request_id=$2",
      [a, requestId],
    )
  ).rows[0].result;
  assert.deepEqual(Object.keys(receipt).sort(), ["id", "revision"]);
});
test("有效上下文严格按主题/目标，假设待确认和停用排除，纠正实时生效", async () => {
  const d = fresh({ topic: "销售核验", body: "原先的解释" });
  await send({ type: "save", revision: 0, data: d });
  const pending = fresh({
    topic: d.topic,
    nature: "hypothesis",
    confirmation: "pending",
  });
  await send({ type: "save", revision: 0, data: pending });
  const inactive = fresh({ topic: d.topic, lifecycle: "inactive" });
  await send({ type: "save", revision: 0, data: inactive });
  assert.deepEqual(
    (await store.readMemoryContext(a, { topic: d.topic })).records.map(
      (r) => r.id,
    ),
    [d.id],
  );
  await rejects(() => store.readMemoryContext(a, {}), "SCOPE_REQUIRED");
  await rejects(
    () => store.readMemoryContext(a, { topic: "" }),
    "SCOPE_REQUIRED",
  );
  assert.equal(
    (await store.readMemoryContext(b, { topic: d.topic })).records.length,
    0,
  );
  const r = await record(d.id);
  await send({
    type: "save",
    revision: r.revision,
    data: { ...edit(r), body: "纠正后的解释" },
  });
  assert.equal(
    (await store.readMemoryContext(a, { topic: d.topic })).records[0].body,
    "纠正后的解释",
  );
});
test("两账号归属隔离，伪造来源/目标和活动证据拒绝", async () => {
  const d = fresh({
    source: {
      type: "note_reference",
      nodeId: node.id,
      noteId: node.note.id,
      revision: 1,
      locator: "第一段",
    },
  });
  await rejects(
    () => send({ type: "save", revision: 0, data: d }, b),
    "SOURCE_NOT_FOUND",
  );
  const own = fresh();
  await send({ type: "save", revision: 0, data: own });
  await rejects(
    () => send({ type: "delete", id: own.id, revision: 1 }, b),
    "NOT_FOUND",
  );
  const g = (await store.readMemories(a)).goal!;
  await rejects(
    () =>
      send(
        {
          type: "save",
          revision: 0,
          data: fresh({
            goal: { type: "current", id: g.id, fingerprint: g.fingerprint },
          }),
        },
        b,
      ),
    "GOAL_CHANGED",
  );
  await rejects(
    () =>
      store.mutateMemory(a, {
        requestId: randomUUID(),
        operation: {
          type: "save",
          revision: 0,
          data: {
            ...fresh(),
            source: { type: "activity", attemptId: randomUUID() },
          },
        },
      }),
    "INVALID_INPUT",
  );
});
test("目标沿用 ID：背景变化不误失效，语义变化需人工重新关联", async () => {
  const g = (await store.readMemories(a)).goal!,
    d = fresh({
      goal: { type: "current", id: g.id, fingerprint: g.fingerprint },
    });
  await send({ type: "save", revision: 0, data: d });
  let p = await profiles.readProfile(a);
  await profiles.writeProfile(a, {
    requestId: randomUUID(),
    revision: p.revision,
    profile: { ...p.profile, background: "另一个工作背景" },
  });
  assert.equal((await record(d.id)).effective, true);
  p = await profiles.readProfile(a);
  await profiles.writeProfile(a, {
    requestId: randomUUID(),
    revision: p.revision,
    profile: { ...p.profile, goal: { ...p.profile.goal, topic: "销售需求" } },
  });
  let r = await record(d.id);
  assert.deepEqual(r.reviewReasons, ["goal_changed"]);
  assert.equal(r.effective, false);
  assert.equal(r.currentGoal!.id, g.id);
  await rejects(
    () =>
      store.readMemoryContext(a, { goalId: g.id, fingerprint: g.fingerprint }),
    "GOAL_CHANGED",
  );
  const next = r.currentGoal!;
  await send({
    type: "save",
    revision: r.revision,
    data: {
      ...edit(r),
      goal: { type: "current", id: next.id, fingerprint: next.fingerprint },
    },
  });
  r = await record(d.id);
  assert.equal(r.effective, true);
  assert.equal(
    (
      await store.readMemoryContext(a, {
        goalId: next.id,
        fingerprint: next.fingerprint,
      })
    ).records[0].id,
    d.id,
  );
});
test("笔记修订/删除：暂不使用，明确核对或转自述后恢复", async () => {
  const d = fresh({
    topic: "来源变化",
    source: {
      type: "note_reference",
      nodeId: node.id,
      noteId: node.note.id,
      revision: 1,
      locator: "第一段",
    },
  });
  await send({ type: "save", revision: 0, data: d });
  await knowledge.mutateKnowledge(a, {
    requestId: randomUUID(),
    operation: {
      type: "node.update",
      revision: 1,
      data: { ...node, note: { ...node.note, body: "更新后的笔记" } },
    },
  });
  let r = await record(d.id);
  assert.deepEqual(r.reviewReasons, ["source_changed"]);
  assert.equal(
    (await store.readMemoryContext(a, { topic: d.topic })).records.length,
    0,
  );
  await rejects(
    () =>
      send({
        type: "save",
        revision: r.revision,
        data: { ...edit(r), source: d.source },
      }),
    "SOURCE_CHANGED",
  );
  await send({
    type: "save",
    revision: r.revision,
    data: { ...edit(r), source: { ...(d.source as any), revision: 2 } },
  });
  assert.equal((await record(d.id)).effective, true);
  await knowledge.mutateKnowledge(a, {
    requestId: randomUUID(),
    operation: { type: "node.delete", id: node.id, revision: 2 },
  });
  r = await record(d.id);
  assert.deepEqual(r.reviewReasons, ["source_missing"]);
  assert.equal(r.body, d.body);
  await send({
    type: "save",
    revision: r.revision,
    data: { ...edit(r), source: { type: "user_statement" } },
  });
  assert.equal((await record(d.id)).effective, true);
});
test("导入原子性、稳定 ID、跨账号默认待确认、缺来源不冒充有效", async () => {
  const p = await store.exportMemories(a);
  const n = p.records.length;
  assert.deepEqual(await send({ type: "import", package: p }), {
    added: 0,
    skipped: n,
  });
  const imp = await send({ type: "import", package: p }, b);
  assert.equal(imp.added, n);
  assert.ok(
    (await store.readMemories(b)).records.every(
      (r) => r.confirmation === "pending",
    ),
  );
  assert.equal(
    (await store.readMemoryContext(b, { topic: "量化成本" })).records.length,
    0,
  );
  assert.deepEqual(await send({ type: "import", package: p }, b), {
    added: 0,
    skipped: n,
  });
  const changed = structuredClone(p),
    extra = { ...changed.records[0], id: randomUUID() };
  changed.records.unshift(extra);
  changed.records[1].body = "冲突原文";
  await rejects(
    () => send({ type: "import", package: changed }),
    "ID_CONFLICT",
  );
  assert.equal(await record(extra.id), undefined);
  const missing = {
    ...p.records[0],
    id: randomUUID(),
    source: {
      type: "note_reference" as const,
      id: randomUUID(),
      recordedAt: new Date().toISOString(),
      nodeId: randomUUID(),
      noteId: randomUUID(),
      revision: 1,
      locator: "待接回",
    },
  };
  await send({ type: "import", package: { ...p, records: [missing] } });
  const mr = await record(missing.id);
  assert.equal(mr.confirmation, "pending");
  assert.deepEqual(mr.reviewReasons, ["source_missing"]);
  await rejects(
    () =>
      store.mutateMemory(a, {
        requestId: randomUUID(),
        operation: {
          type: "import",
          package: { ...p, records: [p.records[0], p.records[0]] },
        },
      }),
    "INVALID_INPUT",
  );
});
test("删除清除内容；旧导出包、原保存及原导入请求不能复活", async () => {
  const d = fresh({ body: "删除后不再出现的专用正文" }),
    createId = randomUUID(),
    op = { type: "save" as const, revision: 0, data: d };
  await send(op, a, createId);
  const p = await store.exportMemories(a),
    single = { ...p, records: [p.records.find((r) => r.id === d.id)!] },
    importId = randomUUID();
  await send({ type: "import", package: single }, a, importId);
  const deleteId = randomUUID(),
    del = { type: "delete" as const, id: d.id, revision: 1 };
  const result = await send(del, a, deleteId);
  assert.deepEqual(await send(del, a, deleteId), result);
  await rejects(() => send(op, a, createId), "DELETED_MEMORY");
  await rejects(
    () => send({ type: "import", package: single }, a, importId),
    "DELETED_MEMORY",
  );
  await rejects(
    () => send({ type: "import", package: single }),
    "DELETED_MEMORY",
  );
  assert.ok(!JSON.stringify(await store.exportMemories(a)).includes(d.body));
  assert.ok(
    !JSON.stringify(
      await store.readMemoryContext(a, { topic: d.topic }),
    ).includes(d.body),
  );
  const marker = (
    await db.query(
      "SELECT * FROM memory_deletions WHERE user_id=$1 AND id=$2",
      [a, d.id],
    )
  ).rows[0];
  assert.deepEqual(Object.keys(marker).sort(), [
    "deleted_at",
    "id",
    "sequence",
    "user_id",
  ]);
  assert.ok(
    !JSON.stringify(
      (await db.query("SELECT result FROM memory_writes")).rows,
    ).includes(d.body),
  );
});
test("真实旧备份恢复：重放删除台账；缺台账分支全部待确认", async () => {
  const d = fresh({ body: "备份后删除的内容" });
  await send({ type: "save", revision: 0, data: d });
  const dumped = spawnSync(
    "docker",
    [
      "compose",
      "exec",
      "-T",
      "db",
      "pg_dump",
      "-U",
      process.env.POSTGRES_USER!,
      "-d",
      name,
      "-Fc",
    ],
    { maxBuffer: 32 * 1024 * 1024 },
  );
  assert.equal(dumped.status, 0);
  await send({ type: "delete", id: d.id, revision: 1 });
  const ledger = await captureDeletionLedger(db);
  for (const withLedger of [true, false]) {
    const target = `learning_test_${randomUUID().replaceAll("-", "")}`;
    await admin.query(`CREATE DATABASE "${target}"`);
    const url = new URL(original);
    url.pathname = `/${target}`;
    const restored = new Pool({ connectionString: url.toString() });
    try {
      const result = spawnSync(
        "docker",
        [
          "compose",
          "exec",
          "-T",
          "db",
          "pg_restore",
          "-U",
          process.env.POSTGRES_USER!,
          "-d",
          target,
          "--exit-on-error",
          "--no-owner",
        ],
        { input: dumped.stdout, maxBuffer: 1024 * 1024 },
      );
      assert.equal(result.status, 0);
      assert.equal(
        (
          await restored.query(
            "SELECT count(*)::int AS n FROM learning_memories WHERE id=$1",
            [d.id],
          )
        ).rows[0].n,
        1,
      );
      const guarded = await applyMemoryRestoreGuard(
        restored,
        withLedger ? ledger : null,
      );
      if (withLedger) {
        assert.equal(guarded.deleted, 1);
        assert.equal(
          (
            await restored.query(
              "SELECT count(*)::int AS n FROM learning_memories WHERE id=$1",
              [d.id],
            )
          ).rows[0].n,
          0,
        );
        assert.ok(
          (
            await restored.query("SELECT 1 FROM memory_deletions WHERE id=$1", [
              d.id,
            ])
          ).rowCount,
        );
      } else {
        assert.ok(guarded.pending > 0);
        assert.equal(
          (
            await restored.query(
              "SELECT count(*)::int AS n FROM learning_memories WHERE confirmation!='pending' OR confirmed_at IS NOT NULL",
            )
          ).rows[0].n,
          0,
        );
        assert.equal(
          (await restored.query("SELECT count(*)::int AS n FROM memory_writes"))
            .rows[0].n,
          0,
        );
      }
    } finally {
      await closeTestDatabase(admin, restored, target);
    }
  }
});
