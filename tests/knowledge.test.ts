import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { migrate } from "../scripts/migrate";
import { closeTestDatabase, assertTestDatabase } from "./database-cleanup";
import type {
  DomainData,
  NodeData,
  Operation,
  Relation,
} from "../src/lib/knowledge/schema";
const original = process.env.DATABASE_URL!;
const admin = new Pool({ connectionString: original });
const name = `learning_test_${randomUUID().replaceAll("-", "")}`;
let pool: Pool,
  store: typeof import("../src/lib/knowledge/store"),
  userA: string,
  userB: string;
const domain: DomainData = {
  id: randomUUID(),
  title: "投资研究与判断",
  description: "合成测试领域",
};
const node: NodeData = {
  id: randomUUID(),
  domainId: domain.id,
  title: "成本与结果",
  summary: "保留数据、假设与解释",
  note: {
    id: randomUUID(),
    format: "markdown-math",
    formatVersion: 1,
    body: "金额 $100 与 $250。\n\n$$\n\\frac{a}{b}\n$$\n\n| 假设 | 结果 |\n|---|---|\n| 测试 | 保留 |",
  },
  sources: [
    {
      id: randomUUID(),
      title: "原始材料",
      url: "HTTPS://example.com/document",
      locator: "第 2 节",
      purpose: "核对定义",
    },
  ],
};
const send = (op: Operation, uid = userA, requestId = randomUUID()) =>
  store.mutateKnowledge(uid, { requestId, operation: op });
before(async () => {
  await admin.query(`CREATE DATABASE "${name}"`);
  const url = new URL(original);
  url.pathname = `/${name}`;
  process.env.DATABASE_URL = url.toString();
  pool = (await import("../src/lib/db")).pool;
  await assertTestDatabase(pool, name);
  await migrate(pool);
  store = await import("../src/lib/knowledge/store");
  const { createAuth } = await import("../src/lib/auth");
  const a = createAuth(true);
  userA = (
    await a.api.signUpEmail({
      body: {
        name: "测试甲",
        email: `ka-${randomUUID()}@example.test`,
        password: `P-${randomUUID()}-test`,
      },
    })
  ).user.id;
  userB = (
    await a.api.signUpEmail({
      body: {
        name: "测试乙",
        email: `kb-${randomUUID()}@example.test`,
        password: `P-${randomUUID()}-test`,
      },
    })
  ).user.id;
});
after(async () => {
  await closeTestDatabase(admin, pool, name);
  await admin.end();
});
test("知识创建、结构化保存、稳定笔记与幂等修订", async () => {
  await send({ type: "domain.create", data: domain });
  const requestId = randomUUID();
  const op = { type: "node.create" as const, data: node };
  const first = await send(op, userA, requestId);
  assert.equal(first.revision, 1);
  assert.deepEqual(await send(op, userA, requestId), first);
  assert.deepEqual(
    store.portableNode(await store.readNode(userA, node.id)),
    node,
  );
  const changed = { ...node, summary: "纠正后的解释" };
  await send({ type: "node.update", data: changed, revision: 1 });
  const saved = await store.readNode(userA, node.id);
  assert.equal(saved.revision, 2);
  assert.equal(saved.note.id, node.note.id);
  assert.equal(saved.note.body, node.note.body);
  assert.equal(
    (
      await pool.query(
        "SELECT count(*)::int AS n FROM knowledge_revisions WHERE user_id=$1 AND node_id=$2",
        [userA, node.id],
      )
    ).rows[0].n,
    2,
  );
  await assert.rejects(
    () => send({ type: "node.update", data: node, revision: 1 }),
    (e: any) => e.code === "REVISION_CONFLICT",
  );
  await assert.rejects(
    () =>
      send({ ...op, data: { ...node, title: "不同载荷" } }, userA, requestId),
    (e: any) => e.code === "REQUEST_REUSED",
  );
});
test("归属边界、非法来源与非空领域不能删除", async () => {
  assert.equal((await store.readCatalog(userB)).nodes.length, 0);
  await assert.rejects(
    () => store.readNode(userB, node.id),
    (e: any) => e.status === 404,
  );
  await assert.rejects(
    () => send({ type: "node.delete", id: node.id, revision: 2 }, userB),
    (e: any) => e.status === 404,
  );
  await assert.rejects(
    () =>
      send({ type: "node.create", data: { ...node, id: randomUUID() } }, userB),
    (e: any) => e.status === 404,
  );
  await assert.rejects(
    () => send({ type: "domain.delete", id: domain.id, revision: 1 }),
    (e: any) => e.code === "DOMAIN_NOT_EMPTY",
  );
  const invalid = {
    ...node,
    sources: [{ ...node.sources[0], url: "javascript:alert(1)" }],
  };
  await assert.rejects(
    () => send({ type: "node.update", data: invalid, revision: 2 }),
    (e: any) => e.status === 400,
  );
  await assert.rejects(
    () =>
      store.mutateKnowledge(userA, {
        requestId: randomUUID(),
        userId: userB,
        operation: { type: "domain.create", data: domain },
      }),
    (e: any) => e.status === 400,
  );
});
test("类型关系、无向去重、先修循环拒绝及事务回滚", async () => {
  const next = {
    ...node,
    id: randomUUID(),
    note: { ...node.note, id: randomUUID() },
    sources: [],
    title: "结果解释",
  };
  await send({ type: "node.create", data: next });
  const relation: Relation = {
    id: randomUUID(),
    fromId: node.id,
    toId: next.id,
    kind: "prerequisite",
    reason: "先理解假设，再解释结果",
  };
  await send({ type: "relation.create", data: relation });
  await assert.rejects(
    () =>
      send({
        type: "relation.create",
        data: { ...relation, id: randomUUID(), fromId: next.id, toId: node.id },
      }),
    (e: any) => e.code === "PREREQUISITE_CYCLE",
  );
  const related = { ...relation, id: randomUUID(), kind: "related" as const };
  await send({ type: "relation.create", data: related });
  await assert.rejects(
    () =>
      send({
        type: "relation.create",
        data: { ...related, id: randomUUID(), fromId: next.id, toId: node.id },
      }),
    (e: any) => e.code === "RELATION_EXISTS",
  );
  assert.equal((await store.readCatalog(userA)).relations.length, 2);
  await assert.rejects(
    () =>
      send({
        type: "relation.create",
        data: { ...relation, id: randomUUID(), toId: randomUUID() },
      }),
    (e: any) => e.code === "INVALID_RELATION",
  );
  await assert.rejects(
    () =>
      send({
        type: "relation.create",
        data: { ...relation, id: randomUUID(), toId: node.id },
      }),
    (e: any) => e.status === 400,
  );
});
test("完整包跨账号导入保留 ID、内容与引用，冲突整包不写入", async () => {
  const data = await store.exportKnowledge(userA);
  const imported = await send({ type: "import", data }, userB);
  assert.equal(imported.added, 5);
  const copied = await store.exportKnowledge(userB);
  assert.deepEqual({ ...copied, exportedAt: "" }, { ...data, exportedAt: "" });
  assert.equal((await send({ type: "import", data }, userB)).added, 0);
  const incoming = {
    ...data,
    domains: [
      ...data.domains,
      { id: randomUUID(), title: "不应部分写入", description: "" },
    ],
    nodes: data.nodes.map((n) =>
      n.id === node.id ? { ...n, title: "同 ID 不同内容" } : n,
    ),
  };
  await assert.rejects(
    () => send({ type: "import", data: incoming }, userB),
    (e: any) => e.code === "IMPORT_CONFLICT",
  );
  assert.equal((await store.readCatalog(userB)).domains.length, 1);
  const dangling = {
    ...data,
    relations: [{ ...data.relations[0], toId: randomUUID() }],
  };
  await assert.rejects(
    () => send({ type: "import", data: dangling }, userB),
    (e: any) => e.status === 400,
  );
});
test("并发旧版本只有一次成功，知识删除清理来源、关系和在线内容历史", async () => {
  const saved = await store.readNode(userA, node.id);
  const outcomes = await Promise.allSettled([
    send({
      type: "node.update",
      data: { ...store.portableNode(saved), title: "窗口甲" },
      revision: saved.revision,
    }),
    send({
      type: "node.update",
      data: { ...store.portableNode(saved), title: "窗口乙" },
      revision: saved.revision,
    }),
  ]);
  assert.equal(outcomes.filter((x) => x.status === "fulfilled").length, 1);
  const current = await store.readNode(userA, node.id);
  await send({ type: "node.delete", id: node.id, revision: current.revision });
  for (const table of [
    "knowledge_notes",
    "knowledge_sources",
    "knowledge_revisions",
  ])
    assert.equal(
      (
        await pool.query(
          `SELECT count(*)::int AS n FROM ${table} WHERE user_id=$1 AND node_id=$2`,
          [userA, node.id],
        )
      ).rows[0].n,
      0,
    );
  assert.equal((await store.readCatalog(userA)).relations.length, 0);
  await assert.rejects(() => store.readNode(userA, node.id));
  assert.equal((await store.readCatalog(userB)).nodes.length, 2);
  const writes = JSON.stringify(
    (
      await pool.query("SELECT result FROM knowledge_writes WHERE user_id=$1", [
        userA,
      ])
    ).rows,
  );
  assert.equal(writes.includes("body"), false);
});
test("新增表迁移可重复执行，旧账号画像不被改写", async () => {
  const { emptyProfile } = await import("../src/lib/profile-schema");
  const profiles = await import("../src/lib/profiles");
  const record = await profiles.writeProfile(userA, {
    requestId: randomUUID(),
    revision: 0,
    profile: { ...emptyProfile, background: "保留原画像" },
  });
  const before = await store.exportKnowledge(userA);
  await migrate(pool);
  assert.deepEqual(await profiles.readProfile(userA), record);
  assert.deepEqual(
    { ...(await store.exportKnowledge(userA)), exportedAt: "" },
    { ...before, exportedAt: "" },
  );
});

test("领域改名、知识移动与空领域删除真实读回", async () => {
  const temporary = { id: randomUUID(), title: "临时整理", description: "" };
  await send({ type: "domain.create", data: temporary }, userB);
  await send(
    {
      type: "domain.update",
      data: { ...temporary, title: "重新命名的领域" },
      revision: 1,
    },
    userB,
  );
  assert.equal(
    (await store.readCatalog(userB)).domains.find((d) => d.id === temporary.id)
      ?.title,
    "重新命名的领域",
  );
  const original = await store.readNode(userB, node.id);
  await send(
    {
      type: "node.update",
      data: { ...store.portableNode(original), domainId: temporary.id },
      revision: original.revision,
    },
    userB,
  );
  const moved = await store.readNode(userB, node.id);
  assert.equal(moved.domainId, temporary.id);
  assert.equal(moved.note.body, original.note.body);
  assert.equal(moved.note.id, original.note.id);
  await assert.rejects(
    () => send({ type: "domain.delete", id: temporary.id, revision: 2 }, userB),
    (e: any) => e.code === "DOMAIN_NOT_EMPTY",
  );
  await send(
    {
      type: "node.update",
      data: store.portableNode(original),
      revision: moved.revision,
    },
    userB,
  );
  await send({ type: "domain.delete", id: temporary.id, revision: 2 }, userB);
  assert.equal(
    (await store.readCatalog(userB)).domains.some((d) => d.id === temporary.id),
    false,
  );
});
