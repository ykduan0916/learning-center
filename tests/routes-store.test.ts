import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { Pool } from "pg";
import { migrate } from "../scripts/migrate";
import { closeTestDatabase, assertTestDatabase } from "./database-cleanup";
import { sampleRoute } from "./fixtures/route-samples";
import {
  emptyRoute,
  type RouteOperation,
  type RoutePackage,
  type RoutePlan,
} from "../src/lib/routes/schema";
const original = process.env.DATABASE_URL!,
  admin = new Pool({ connectionString: original }),
  name = `learning_test_${randomUUID().replaceAll("-", "")}`;
const a = randomUUID(),
  b = randomUUID();
let db: Pool,
  store: typeof import("../src/lib/routes/store"),
  knowledge: typeof import("../src/lib/knowledge/store");
const send = (op: RouteOperation, user = a, requestId = randomUUID()) =>
  store.mutateRoute(user, { requestId, operation: op });
const rejects = (fn: () => Promise<unknown>, code: string) =>
  assert.rejects(fn, (e: any) => e.code === code);
before(async () => {
  await admin.query(`CREATE DATABASE "${name}"`);
  const url = new URL(original);
  url.pathname = `/${name}`;
  process.env.DATABASE_URL = url.toString();
  db = (await import("../src/lib/db")).pool;
  await assertTestDatabase(db, name);
  store = await import("../src/lib/routes/store");
  knowledge = await import("../src/lib/knowledge/store");
  await db.query(
    "CREATE TABLE schema_migrations(name text PRIMARY KEY,checksum text NOT NULL,applied_at timestamptz NOT NULL DEFAULT now())",
  );
  for (const file of [
    "001_auth.sql",
    "002_profiles.sql",
    "003_onboarding.sql",
    "004_knowledge.sql",
    "005_memories.sql",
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
      'INSERT INTO "user"(id,name,email,"emailVerified","createdAt","updatedAt") VALUES($1,\'合成路线验收\',$2,false,now(),now())',
      [id, `${id}@example.test`],
    );
  const before = (
    await db.query(
      'SELECT md5(jsonb_agg(to_jsonb(u) ORDER BY id)::text) AS h FROM "user" u',
    )
  ).rows[0].h;
  await migrate(db);
  await migrate(db);
  assert.equal(
    (
      await db.query(
        'SELECT md5(jsonb_agg(to_jsonb(u) ORDER BY id)::text) AS h FROM "user" u',
      )
    ).rows[0].h,
    before,
  );
});
after(async () => {
  await closeTestDatabase(admin, db, name);
  await admin.end();
});
async function readyPlan(): Promise<RoutePlan> {
  const { plan } = await sampleRoute("sales-discovery");
  plan.prerequisites = [];
  const source = plan.materials[0].source;
  if (source.type !== "note") throw Error("fixture");
  const domainId = randomUUID();
  await knowledge.mutateKnowledge(a, {
    requestId: randomUUID(),
    operation: {
      type: "domain.create",
      data: { id: domainId, title: "路线验收", description: "合成" },
    },
  });
  await knowledge.mutateKnowledge(a, {
    requestId: randomUUID(),
    operation: {
      type: "node.create",
      data: {
        id: source.nodeId,
        domainId,
        title: "需求判断笔记",
        summary: "",
        note: {
          id: source.noteId,
          format: "markdown-math",
          formatVersion: 1,
          body: "ONLY_IN_NOTE_BODY",
        },
        sources: [],
      },
    },
  });
  return plan;
}
test("006迁移可重入；草稿持久化、并发冲突、重复请求与归属隔离", async () => {
  const plan = emptyRoute(randomUUID()),
    requestId = randomUUID(),
    op = { type: "save" as const, revision: 0, plan };
  assert.equal((await send(op, a, requestId)).revision, 1);
  assert.equal((await send(op, a, requestId)).revision, 1);
  await rejects(
    () => send({ ...op, plan: { ...plan, title: "不同" } }, a, requestId),
    "REQUEST_REUSED",
  );
  assert.deepEqual((await store.readRoute(a, plan.id)).plan, plan);
  await rejects(() => store.readRoute(b, plan.id), "NOT_FOUND");
  await rejects(
    () => send({ type: "delete", id: plan.id, revision: 1 }, b),
    "NOT_FOUND",
  );
  const results = await Promise.allSettled([
    send({ type: "save", revision: 1, plan: { ...plan, title: "A" } }),
    send({ type: "save", revision: 1, plan: { ...plan, title: "B" } }),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal((await store.readRoute(a, plan.id)).revision, 2);
  await rejects(() => send(op, a, requestId), "REQUEST_OUTDATED");
});
test("必要覆盖未齐拒绝固定；新笔记引用核对归属；关联结构非法原子拒绝", async () => {
  const plan = emptyRoute(randomUUID());
  await send({ type: "save", revision: 0, plan });
  await rejects(
    () =>
      send({
        type: "confirm",
        id: plan.id,
        revision: 1,
        acknowledgeExploration: true,
      }),
    "ROUTE_GAPS",
  );
  const ready = await readyPlan();
  await rejects(
    () => send({ type: "save", revision: 0, plan: ready }, b),
    "SOURCE_NOT_FOUND",
  );
  ready.steps[0].stageId = randomUUID();
  await rejects(
    () => send({ type: "save", revision: 0, plan: ready }),
    "INVALID_REFERENCES",
  );
  assert.ok(!(await store.readRoutes(a)).routes.some((r) => r.id === ready.id));
});
test("固定版本不可被后续草稿覆盖；D26笔记删除后旧版本和导出均不含正文", async () => {
  const plan = await readyPlan();
  await send({ type: "save", revision: 0, plan });
  await send({
    type: "confirm",
    id: plan.id,
    revision: 1,
    acknowledgeExploration: true,
  });
  const changed = { ...plan, title: "新计划", revisionReason: "调整标题" };
  await send({ type: "save", revision: 2, plan: changed });
  assert.equal((await store.readRoute(a, plan.id, 1)).plan.title, plan.title);
  await send({
    type: "confirm",
    id: plan.id,
    revision: 3,
    acknowledgeExploration: true,
  });
  assert.equal((await store.readRoute(a, plan.id, 2)).plan.title, "新计划");
  const source = plan.materials[0].source;
  if (source.type !== "note") throw Error("fixture");
  await knowledge.mutateKnowledge(a, {
    requestId: randomUUID(),
    operation: { type: "node.delete", id: source.nodeId, revision: 1 },
  });
  for (const version of [0, 1, 2])
    assert.ok(
      (await store.readRoute(a, plan.id, version)).inspection.gaps.some(
        (g) => g.code === "source_missing",
      ),
    );
  assert.ok(
    !JSON.stringify(await store.exportRoutes(a)).includes("ONLY_IN_NOTE_BODY"),
  );
  assert.equal(
    (
      await db.query(
        "SELECT count(*)::int AS n FROM knowledge_notes WHERE user_id=$1 AND id=$2",
        [a, source.noteId],
      )
    ).rows[0].n,
    0,
  );
});
test("D28删除清计划与步骤；旧请求不复活；旧包明确确认恢复且修订递增", async () => {
  const plan = await readyPlan(),
    requestId = randomUUID(),
    op = { type: "save" as const, revision: 0, plan };
  await send(op, a, requestId);
  await send({
    type: "confirm",
    id: plan.id,
    revision: 1,
    acknowledgeExploration: true,
  });
  const exported = await store.exportRoutes(a),
    pkg = {
      ...exported,
      routes: exported.routes.filter((r) => r.draft.id === plan.id),
    };
  await send({ type: "delete", id: plan.id, revision: 2 });
  assert.equal(
    (
      await db.query(
        "SELECT count(*)::int AS n FROM route_steps WHERE user_id=$1 AND route_id=$2",
        [a, plan.id],
      )
    ).rows[0].n,
    0,
  );
  await rejects(() => send(op, a, requestId), "REQUEST_OUTDATED");
  await rejects(() => send(op), "DELETED_ROUTE");
  const p = await store.previewRoutesImport(a, pkg);
  assert.equal(p.items[0].action, "restore");
  await rejects(
    () =>
      send({
        type: "import",
        package: pkg,
        stateToken: p.stateToken,
        restoreDeletedIds: [],
      }),
    "RESTORE_CONFIRM_REQUIRED",
  );
  assert.equal(
    (
      await send({
        type: "import",
        package: pkg,
        stateToken: p.stateToken,
        restoreDeletedIds: [plan.id],
      })
    ).restored,
    1,
  );
  const restored = await store.readRoute(a, plan.id);
  assert.equal(restored.revision, 4);
  assert.deepEqual(restored.plan, plan);
  await rejects(
    () => send({ type: "save", revision: 1, plan }),
    "REVISION_CONFLICT",
  );
  assert.deepEqual((await store.readRoute(a, plan.id, 1)).plan, plan);
});
test("恢复文件不能重写已确认版本；导入同ID冲突和状态漂移均整包回滚", async () => {
  const plan = await readyPlan();
  await send({ type: "save", revision: 0, plan });
  await send({
    type: "confirm",
    id: plan.id,
    revision: 1,
    acknowledgeExploration: true,
  });
  const exported = await store.exportRoutes(a),
    pkg = {
      ...exported,
      routes: exported.routes.filter((r) => r.draft.id === plan.id),
    };
  await send({ type: "delete", id: plan.id, revision: 2 });
  const tampered = structuredClone(pkg);
  tampered.routes[0].versions[0].plan.title = "覆盖历史";
  await rejects(
    () => store.previewRoutesImport(a, tampered),
    "VERSION_CONFLICT",
  );
  const p = await store.previewRoutesImport(a, pkg);
  await send({
    type: "import",
    package: pkg,
    stateToken: p.stateToken,
    restoreDeletedIds: [plan.id],
  });
  await rejects(
    () =>
      send({
        type: "import",
        package: pkg,
        stateToken: p.stateToken,
        restoreDeletedIds: [plan.id],
      }),
    "IMPORT_CHANGED",
  );
  const other = emptyRoute(randomUUID());
  const mixed = structuredClone(pkg);
  mixed.routes.unshift({ draft: other, versions: [] });
  mixed.routes[1].draft.title = "冲突";
  await rejects(() => store.previewRoutesImport(a, mixed), "ID_CONFLICT");
  assert.ok(!(await store.readRoutes(a)).routes.some((r) => r.id === other.id));
});
test("跨账号导入只取得计划；缺失笔记保持缺口且可以继续编辑", async () => {
  const plan = await readyPlan();
  await send({ type: "save", revision: 0, plan });
  const exported = await store.exportRoutes(a),
    pkg = {
      ...exported,
      routes: exported.routes.filter((r) => r.draft.id === plan.id),
    };
  const p = await store.previewRoutesImport(b, pkg);
  await send(
    {
      type: "import",
      package: pkg,
      stateToken: p.stateToken,
      restoreDeletedIds: [],
    },
    b,
  );
  const r = await store.readRoute(b, plan.id);
  assert.ok(r.inspection.gaps.some((g) => g.code === "source_missing"));
  await send(
    { type: "save", revision: 1, plan: { ...r.plan, title: "自己的计划" } },
    b,
  );
  assert.equal((await store.readRoute(a, plan.id)).plan.title, plan.title);
});
test("真实pg_dump/pg_restore在独立库恢复非空路线、版本、删除标识与回执", async () => {
  const target = `learning_test_${randomUUID().replaceAll("-", "")}`;
  let restored: Pool | undefined;
  await admin.query(`CREATE DATABASE "${target}"`);
  try {
    const dump = spawnSync(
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
    assert.equal(dump.status, 0, "dump failed");
    const loaded = spawnSync(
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
      { input: dump.stdout, maxBuffer: 2 * 1024 * 1024 },
    );
    assert.equal(loaded.status, 0, "restore failed");
    const url = new URL(original);
    url.pathname = `/${target}`;
    restored = new Pool({ connectionString: url.toString() });
    for (const table of [
      "learning_routes",
      "route_plans",
      "route_steps",
      "route_relations",
      "route_version_fingerprints",
      "route_writes",
    ]) {
      const q = `SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),'[]'::jsonb) AS d FROM ${table} t`;
      assert.deepEqual(
        (await restored.query(q)).rows[0].d,
        (await db.query(q)).rows[0].d,
        table,
      );
    }
  } finally {
    await closeTestDatabase(admin, restored, target);
  }
});
