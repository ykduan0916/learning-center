import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { migrate } from "../scripts/migrate";
import { closeTestDatabase, assertTestDatabase } from "./database-cleanup";
import { emptySelection, type Selection } from "../src/lib/search/schema";
import { textOnly, tokenize, cosine } from "../src/lib/search/text";
import {
  validateVectors,
  reserve,
  createCloudEmbedding,
  cloudEmbedding,
} from "../src/lib/search/provider";
import { emptyRoute } from "../src/lib/routes/schema";
const original = process.env.DATABASE_URL!,
  admin = new Pool({ connectionString: original }),
  name = `learning_test_${randomUUID().replaceAll("-", "")}`;
let db: Pool,
  store: typeof import("../src/lib/search/store"),
  knowledge: typeof import("../src/lib/knowledge/store");
const a = randomUUID(),
  b = randomUUID(),
  domain = randomUUID(),
  node = randomUUID(),
  otherNode = randomUUID(),
  source = randomUUID(),
  route = randomUUID();
let calls = 0,
  sent: string[][] = [];
const vector = (n = 0) =>
  Array.from({ length: 1024 }, (_, i) => (i === n ? 1 : 0));
const provider = async (texts: string[]) => {
  calls++;
  sent.push(texts);
  return texts.map(() => vector());
};
before(async () => {
  await admin.query(`CREATE DATABASE "${name}"`);
  const url = new URL(original);
  url.pathname = `/${name}`;
  process.env.DATABASE_URL = url.toString();
  db = (await import("../src/lib/db")).pool;
  await assertTestDatabase(db, name);
  await migrate(db);
  await migrate(db);
  store = await import("../src/lib/search/store");
  knowledge = await import("../src/lib/knowledge/store");
  for (const u of [a, b]) {
    await db.query(
      'INSERT INTO "user"(id,name,email,"emailVerified","createdAt","updatedAt") VALUES($1,\'合成搜索验收\',$2,false,now(),now())',
      [u, `${u}@example.test`],
    );
    await db.query(
      "INSERT INTO knowledge_domains(user_id,id,title) VALUES($1,$2,'金融与技术学习')",
      [u, domain],
    );
  }
  for (const [u, n, title, body] of [
    [
      a,
      node,
      "C++ 对象与实体",
      "跨来源识别同一个客户对象。成本需要考虑滑点。 [来源](https://example.test/private?token=SECRET_URL)",
    ],
    [b, otherNode, "他人秘密", "OTHER_PRIVATE_SENTINEL"],
  ]) {
    await db.query(
      "INSERT INTO knowledge_nodes(user_id,id,domain_id,title) VALUES($1,$2,$3,$4)",
      [u, n, domain, title],
    );
    await db.query(
      "INSERT INTO knowledge_notes(user_id,id,node_id,content_format,format_version,body_source) VALUES($1,$2,$3,'markdown-math',1,$4)",
      [u, randomUUID(), n, body],
    );
  }
  await db.query(
    "INSERT INTO knowledge_sources(user_id,id,node_id,title,url,purpose,position) VALUES($1,$2,$3,'收藏的课程','https://example.test/?secret=URL_ONLY','理解实体对齐',0)",
    [a, source, node],
  );
  const plan = {
    ...emptyRoute(route),
    title: "实体学习路线",
    topic: "跨来源实体识别",
    outcome: "说明身份对齐依据",
    materials: [{ title: "REFERENCE_PRIVATE_SENTINEL" }],
    goalBinding: { topic: "PROFILE_SENTINEL" },
  };
  await db.query(
    "INSERT INTO learning_routes(user_id,id,revision) VALUES($1,$2,1)",
    [a, route],
  );
  await db.query(
    "INSERT INTO route_plans(user_id,route_id,version,definition) VALUES($1,$2,0,$3)",
    [a, route, JSON.stringify(plan)],
  );
});
after(async () => {
  await closeTestDatabase(admin, db, name);
  await admin.end();
});
const grant = async (s: Selection) => {
  const p = await store.previewSelection(a, s);
  return store.authorizeSelection(a, s, p.revision, p.fingerprint);
};
const selection = () => ({
  ...emptySelection(),
  domains: [domain],
  queries: true,
});
const rejects = (fn: () => Promise<unknown>, code: string) =>
  assert.rejects(
    fn,
    (e: unknown) => e instanceof Error && "code" in e && e.code === code,
  );
test("默认不外发，读取/预览/本地查询都不调用模型", async () => {
  const s = await store.readSearchState(a);
  assert.equal(s.revision, 0);
  assert.deepEqual(s.selection, emptySelection());
  const p = await store.previewSelection(a, selection());
  assert.equal(p.documents.length, 2);
  assert.equal(calls, 0);
  assert.deepEqual(
    await store.refreshSearch(a, 0, s.indexFingerprint, undefined, provider),
    {
      processed: 0,
      remaining: 0,
    },
  );
  const r = await store.querySearch(a, "实体", "cloud", 0, provider);
  assert.equal(r.semantic, "unavailable");
  assert.ok(r.results.some((r) => r.key === `note:${node}`));
  assert.equal(calls, 0);
});
test("只投影授权字段，链接与账号/画像/引用笔记不进入发送文本", async () => {
  const s = { ...selection(), routes: [route] };
  const p = await store.previewSelection(a, s);
  assert.equal(p.documents.length, 3);
  let texts = "";
  for (const d of p.documents)
    texts += JSON.stringify(await store.inspectSelection(a, s, d.key));
  for (const secret of [
    "SECRET_URL",
    "URL_ONLY",
    "OTHER_PRIVATE_SENTINEL",
    "PROFILE_SENTINEL",
    "REFERENCE_PRIVATE_SENTINEL",
    a,
    b,
  ])
    assert.ok(!texts.includes(secret), secret);
  assert.ok(texts.includes("身份对齐依据"));
});
test("他人的条目不能选择或预览；归属在服务端验证", async () => {
  await rejects(
    () => store.previewSelection(a, { ...selection(), excluded: [otherNode] }),
    "SCOPE_CHANGED",
  );
  await rejects(
    () => store.inspectSelection(b, selection(), `note:${node}`),
    "NOT_FOUND",
  );
});
test("过期正文预览拒绝确认；无修改的重复授权不会重复升级修订", async () => {
  const p = await store.previewSelection(a, selection());
  await db.query(
    "UPDATE knowledge_notes SET body_source=body_source||' 更新后的判断。' WHERE user_id=$1 AND node_id=$2",
    [a, node],
  );
  await rejects(
    () => store.authorizeSelection(a, selection(), p.revision, p.fingerprint),
    "PREVIEW_CHANGED",
  );
  const fresh = await store.previewSelection(a, selection());
  const s = await store.authorizeSelection(
    a,
    selection(),
    fresh.revision,
    fresh.fingerprint,
  );
  const again = await store.authorizeSelection(
    a,
    selection(),
    fresh.revision,
    fresh.fingerprint,
  );
  assert.equal(s.revision, again.revision);
});
test("真实派生表保存向量，只有当前允许的资料进入模型输入；纯标题来源不伪造正文", async () => {
  const s = await store.readSearchState(a);
  const r = await store.refreshSearch(
    a,
    s.revision,
    s.indexFingerprint,
    undefined,
    provider,
  );
  assert.equal(r.processed, 2);
  assert.equal(r.remaining, 0);
  assert.equal(
    (await store.readSearchState(a)).documents.filter((d) => d.indexed).length,
    2,
  );
  assert.equal(
    (await store.querySearch(a, "对齐", "cloud", s.revision, provider))
      .semantic,
    "ready",
  );
  assert.ok(!JSON.stringify(sent).includes("https://"));
  assert.equal(
    (
      await db.query(
        "SELECT count(*)::int AS n FROM search_vectors WHERE user_id=$1",
        [b],
      )
    ).rows[0].n,
    0,
  );
});
test("精确符号保留，纯符号查询不外发；无字面结果不编造原文", async () => {
  assert.deepEqual(tokenize("C++ C# C"), ["c++", "c#", "c"]);
  assert.equal(textOnly("[资料](https://example.test/?key=x)"), "资料");
  const s = await store.readSearchState(a),
    n = calls;
  const r = await store.querySearch(a, "%_", "cloud", s.revision, provider);
  assert.equal(r.results.length, 0);
  assert.equal(r.suggestions.length, 0);
  assert.equal(calls, n);
  assert.equal(
    (await store.querySearch(a, "鹈鹕琵琶", "local", s.revision, provider))
      .results.length,
    0,
  );
});
test("正文自动保存仅让旧索引失效，不自动发送；增量刷新只重算变化项", async () => {
  const n = calls;
  await db.query(
    "UPDATE knowledge_notes SET body_source=body_source||' 最新正文。' WHERE user_id=$1 AND node_id=$2",
    [a, node],
  );
  assert.equal(calls, n);
  const s = await store.readSearchState(a);
  assert.ok(!s.documents.find((d) => d.key === `note:${node}`)!.indexed);
  assert.equal(
    (
      await db.query(
        "SELECT count(*)::int AS n FROM search_vectors WHERE user_id=$1",
        [a],
      )
    ).rows[0].n,
    0,
  );
  await store.refreshSearch(
    a,
    s.revision,
    s.indexFingerprint,
    `note:${node}`,
    provider,
  );
  const once = calls;
  assert.deepEqual(
    await store.refreshSearch(
      a,
      s.revision,
      s.indexFingerprint,
      `note:${node}`,
      provider,
    ),
    { processed: 0, remaining: 0 },
  );
  assert.equal(calls, once);
});
test("单条排除立即清除笔记及来源向量，路线不能绕过引用授权", async () => {
  const s = await grant({ ...selection(), excluded: [node], routes: [route] });
  assert.equal(
    (
      await db.query(
        "SELECT count(*)::int AS n FROM search_vectors WHERE user_id=$1",
        [a],
      )
    ).rows[0].n,
    0,
  );
  sent = [];
  await store.refreshSearch(
    a,
    s.revision,
    s.indexFingerprint,
    undefined,
    provider,
  );
  assert.equal(sent.flat().length, 1);
  assert.ok(!JSON.stringify(sent).includes("滑点"));
  assert.ok(!JSON.stringify(sent).includes("REFERENCE_PRIVATE_SENTINEL"));
});
test("全关闭后派生索引为空，旧授权写入和旧刷新不能恢复", async () => {
  const s = await store.readSearchState(a),
    p = await store.previewSelection(a, selection());
  await store.revokeSelection(a, s.revision);
  assert.equal(
    (
      await db.query(
        "SELECT count(*)::int AS n FROM search_vectors WHERE user_id=$1",
        [a],
      )
    ).rows[0].n,
    0,
  );
  await rejects(
    () => store.authorizeSelection(a, selection(), p.revision, p.fingerprint),
    "SCOPE_CONFLICT",
  );
  await rejects(
    () =>
      store.refreshSearch(
        a,
        s.revision,
        s.indexFingerprint,
        undefined,
        provider,
      ),
    "SCOPE_CONFLICT",
  );
});
test("模型错误不写索引；不自动换模型，不无限重试", async () => {
  const s = await grant(selection());
  let n = 0;
  await assert.rejects(() =>
    store.refreshSearch(
      a,
      s.revision,
      s.indexFingerprint,
      undefined,
      async () => {
        n++;
        throw Error("synthetic timeout");
      },
    ),
  );
  assert.equal(n, 1);
  assert.equal(
    (
      await db.query(
        "SELECT count(*)::int AS n FROM search_vectors WHERE user_id=$1",
        [a],
      )
    ).rows[0].n,
    0,
  );
});
test("网络调用期间删除源资料，迟到返回不恢复向量；不与现有用户锁死锁", async () => {
  const s = await store.readSearchState(a);
  let entered!: () => void, release!: () => void;
  const started = new Promise<void>((r) => (entered = r)),
    wait = new Promise<void>((r) => (release = r));
  const pending = store.refreshSearch(
    a,
    s.revision,
    s.indexFingerprint,
    `note:${node}`,
    async (texts) => {
      entered();
      await wait;
      return texts.map(() => vector());
    },
  );
  await started;
  const n = await knowledge.readNode(a, node);
  await knowledge.mutateKnowledge(a, {
    requestId: randomUUID(),
    operation: { type: "node.delete", id: node, revision: n.revision },
  });
  release();
  await rejects(() => pending, "SOURCE_CHANGED");
  assert.equal(
    (
      await db.query(
        "SELECT count(*)::int AS n FROM search_vectors WHERE user_id=$1 AND parent_key=$2",
        [a, `note:${node}`],
      )
    ).rows[0].n,
    0,
  );
  assert.ok(
    !(
      await store.querySearch(a, "滑点", "local", s.revision, provider)
    ).results.some((r) => r.key === `note:${node}`),
  );
});
test("跨会话能读回授权，索引不保存任何正文副本", async () => {
  const other = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    await assertTestDatabase(other, name);
    assert.ok(
      (
        await other.query(
          "SELECT revision FROM search_preferences WHERE user_id=$1",
          [a],
        )
      ).rowCount,
    );
    const cols = (
      await other.query(
        "SELECT column_name FROM information_schema.columns WHERE table_name='search_vectors'",
      )
    ).rows.map((r) => r.column_name);
    assert.ok(!cols.some((c) => /body|query|text|title/.test(c)));
  } finally {
    await other.end();
  }
});
test("D39无每日金额或次数上限，历史失败/超估算记录保留且不阻止发送", async () => {
  const c = await db.connect();
  try {
    await c.query("TRUNCATE search_cloud_usage");
    await c.query(
      "INSERT INTO search_cloud_usage(id,day,purpose,reserved_micros,reserved_tokens,status) SELECT gen_random_uuid(),(now() AT TIME ZONE 'Asia/Shanghai')::date,'query',1000000,2000000,CASE WHEN n%2=0 THEN 'failed' ELSE 'exceeded' END FROM generate_series(1,2001) AS n",
    );
    const r = await reserve(c, ["新的查询"], "query");
    assert.equal(
      (await c.query("SELECT count(*)::int AS n FROM search_cloud_usage"))
        .rows[0].n,
      2002,
    );
    assert.equal(
      (
        await c.query("SELECT status FROM search_cloud_usage WHERE id=$1", [
          r.id,
        ])
      ).rows[0].status,
      "reserved",
    );
  } finally {
    c.release();
  }
});
test("原生云端请求参数与真实用量入账，超估算仍返回向量且下一次可调用", async () => {
  const c = await db.connect();
  let calls = 0;
  const adapter = createCloudEmbedding(
    async () => "SYNTHETIC_KEY",
    async (url, init) => {
      calls++;
      assert.equal(
        String(url),
        "https://dashscope.aliyuncs.com/api/v1/services/embeddings/text-embedding/text-embedding",
      );
      assert.equal(init?.redirect, "error");
      const body = JSON.parse(String(init?.body));
      assert.equal(body.model, "text-embedding-v4");
      assert.equal(body.parameters.dimension, 1024);
      assert.equal(
        body.parameters.text_type,
        calls === 1 ? "query" : "document",
      );
      assert.equal(Boolean(body.parameters.instruct), calls === 1);
      assert.ok(!String(init?.body).includes("SYNTHETIC_KEY"));
      return Response.json({
        output: { embeddings: [{ text_index: 0, embedding: vector() }] },
        usage: { total_tokens: 50000 },
      });
    },
  );
  try {
    assert.deepEqual(await adapter(["合成查询"], "query", c), [vector()]);
    assert.deepEqual(await adapter(["合成资料"], "document", c), [vector()]);
    const rows = (
      await c.query(
        "SELECT status,actual_tokens FROM search_cloud_usage WHERE actual_tokens=50000",
      )
    ).rows;
    assert.equal(rows.length, 2);
    assert.ok(rows.every((r) => r.status === "exceeded"));
    assert.equal(calls, 2);
  } finally {
    c.release();
  }
});
test("网络失败只调用一次并保留未知费用；输入超限在读凭证前拒绝", async () => {
  const c = await db.connect();
  let calls = 0,
    loads = 0;
  const adapter = createCloudEmbedding(
    async () => {
      loads++;
      return "SYNTHETIC_KEY";
    },
    async () => {
      calls++;
      throw Error("SYNTHETIC_NETWORK");
    },
  );
  try {
    const before = Number(
      (
        await c.query(
          "SELECT count(*) AS n FROM search_cloud_usage WHERE status='failed'",
        )
      ).rows[0].n,
    );
    await rejects(() => adapter(["合成查询"], "query", c), "CLOUD_UNAVAILABLE");
    assert.equal(calls, 1);
    assert.equal(
      Number(
        (
          await c.query(
            "SELECT count(*) AS n FROM search_cloud_usage WHERE status='failed' AND actual_tokens IS NULL",
          )
        ).rows[0].n,
      ),
      before + 1,
    );
    await rejects(
      () => adapter(["长".repeat(2001)], "query", c),
      "CLOUD_UNAVAILABLE",
    );
    assert.equal(loads, 1);
    assert.equal(calls, 1);
  } finally {
    c.release();
  }
});
test("默认适配器在随机测试库仍禁止读真实凭证和记账", async () => {
  const c = await db.connect();
  try {
    const before = Number(
      (await c.query("SELECT count(*) AS n FROM search_cloud_usage")).rows[0].n,
    );
    await rejects(
      () => cloudEmbedding(["不得发出"], "query", c),
      "TEST_CLOUD_DISABLED",
    );
    assert.equal(
      Number(
        (await c.query("SELECT count(*) AS n FROM search_cloud_usage")).rows[0]
          .n,
      ),
      before,
    );
  } finally {
    c.release();
  }
});
test("模型维度、有限数值、文本索引和用量均核验；不把异常响应保存", () => {
  assert.deepEqual(
    validateVectors(
      {
        output: { embeddings: [{ text_index: 0, embedding: vector() }] },
        usage: { total_tokens: 2 },
      },
      1,
    ).vectors,
    [vector()],
  );
  for (const raw of [
    {
      output: { embeddings: [{ text_index: 1, embedding: vector() }] },
      usage: { total_tokens: 2 },
    },
    {
      output: { embeddings: [{ text_index: 0, embedding: [1] }] },
      usage: { total_tokens: 2 },
    },
    {
      output: { embeddings: [{ text_index: 0, embedding: vector().fill(0) }] },
      usage: { total_tokens: 2 },
    },
    {
      output: { embeddings: [{ text_index: 0, embedding: vector() }] },
      usage: { total_tokens: -1 },
    },
  ])
    assert.throws(() => validateVectors(raw, 1));
  assert.throws(() => cosine(vector(), [NaN]));
});

test("保存成果须主动选择，按提交阶段投影；未提交答案/下一步和已归档成果不外发", async () => {
  const learning = await import("../src/lib/learning/store");
  const { blankDraft } = await import("../src/lib/learning/schema");
  const created = await learning.mutateLearning(a, {
    requestId: randomUUID(),
    operation: {
      type: "start",
      id: randomUUID(),
      unitId: "sales-discovery",
      goalId: null,
      acknowledgeInternal: true,
    },
  });
  const d = {
    ...blankDraft(),
    answers: {
      baseline: "已提交的客户判断",
      interpretation: "UNSUBMITTED_STAGE_SENTINEL",
    },
    nextStep: "PRIVATE_DRAFT_SENTINEL",
  };
  await learning.mutateLearning(a, {
    requestId: randomUUID(),
    operation: {
      type: "submit",
      id: created.id,
      revision: 1,
      stage: "start",
      draft: d,
    },
  });
  let s = await store.readSearchState(a);
  const outcome = s.documents.find(
    (x) => x.parent === `session:${created.id}`,
  )!;
  assert.ok(outcome);
  assert.equal(outcome.allowed, false);
  s = await grant({
    ...emptySelection(),
    outcomes: [outcome.key],
    queries: true,
  });
  sent = [];
  await store.refreshSearch(
    a,
    s.revision,
    s.indexFingerprint,
    undefined,
    provider,
  );
  assert.ok(JSON.stringify(sent).includes("已提交的客户判断"));
  assert.ok(!JSON.stringify(sent).includes("UNSUBMITTED_STAGE_SENTINEL"));
  assert.ok(!JSON.stringify(sent).includes("PRIVATE_DRAFT_SENTINEL"));
  const detail = await learning.readLearningSession(a, created.id);
  await learning.mutateLearning(a, {
    requestId: randomUUID(),
    operation: {
      type: "archive",
      id: created.id,
      revision: detail.revision,
      archived: true,
    },
  });
  s = await store.readSearchState(a);
  assert.equal(s.documents.find((x) => x.key === outcome.key)!.allowed, false);
  assert.equal(
    (
      await db.query(
        "SELECT count(*)::int AS n FROM search_vectors WHERE user_id=$1 AND parent_key=$2",
        [a, `session:${created.id}`],
      )
    ).rows[0].n,
    0,
  );
  const before = calls;
  await store.refreshSearch(
    a,
    s.revision,
    s.indexFingerprint,
    undefined,
    provider,
  );
  assert.equal(calls, before);
});
test("查询模型返回前删除源，结果不展示已删除路线；同账号在途写入不死锁", async () => {
  const s = await grant({
    ...emptySelection(),
    routes: [route],
    queries: true,
  });
  await store.refreshSearch(
    a,
    s.revision,
    s.indexFingerprint,
    undefined,
    provider,
  );
  let started!: () => void, release!: () => void;
  const entered = new Promise<void>((r) => (started = r)),
    wait = new Promise<void>((r) => (release = r));
  const pending = store.querySearch(
    a,
    "实体学习",
    "cloud",
    s.revision,
    async () => {
      started();
      await wait;
      return [vector()];
    },
  );
  await entered;
  await db.query(
    "UPDATE learning_routes SET deleted=true WHERE user_id=$1 AND id=$2",
    [a, route],
  );
  release();
  const result = await pending;
  assert.ok(
    ![...result.results, ...result.suggestions].some(
      (r) => r.key === `route:${route}`,
    ),
  );
});

test("模型失败期间删除资料，本地回退也重新核对来源", async () => {
  const id = randomUUID();
  await db.query(
    "INSERT INTO learning_routes(user_id,id,revision) VALUES($1,$2,1)",
    [a, id],
  );
  await db.query(
    "INSERT INTO route_plans(user_id,route_id,version,definition) VALUES($1,$2,0,$3)",
    [a, id, JSON.stringify({ ...emptyRoute(id), title: "即将移除的成本路线" })],
  );
  const s = await grant({ ...emptySelection(), routes: [id], queries: true });
  await store.refreshSearch(
    a,
    s.revision,
    s.indexFingerprint,
    undefined,
    provider,
  );
  let started!: () => void, release!: () => void;
  const entered = new Promise<void>((r) => {
      started = r;
    }),
    wait = new Promise<void>((r) => {
      release = r;
    });
  const pending = store.querySearch(
    a,
    "成本路线",
    "cloud",
    s.revision,
    async () => {
      started();
      await wait;
      throw Error("synthetic network failure");
    },
  );
  await entered;
  await db.query(
    "UPDATE learning_routes SET deleted=true WHERE user_id=$1 AND id=$2",
    [a, id],
  );
  release();
  const result = await pending;
  assert.equal(result.semantic, "unavailable");
  assert.ok(!result.results.some((r) => r.key === `route:${id}`));
});

test("分批更新固定开始时版本，自动保存的新稿不能进入下一批", async () => {
  const id = randomUUID();
  await db.query(
    "INSERT INTO knowledge_nodes(user_id,id,domain_id,title) VALUES($1,$2,$3,'固定版本长文')",
    [a, id, domain],
  );
  await db.query(
    "INSERT INTO knowledge_notes(user_id,id,node_id,content_format,format_version,body_source) VALUES($1,$2,$3,'markdown-math',1,$4)",
    [a, randomUUID(), id, "旧稿固定版本。".repeat(1800)],
  );
  const s = await grant({ ...emptySelection(), domains: [domain] });
  const first = await store.refreshSearch(
    a,
    s.revision,
    s.indexFingerprint,
    `note:${id}`,
    provider,
  );
  assert.equal(first.processed, 10);
  assert.ok(first.remaining > 0);
  await db.query(
    "UPDATE knowledge_notes SET body_source='新的中间稿，不应自动外发' WHERE user_id=$1 AND node_id=$2",
    [a, id],
  );
  const before = calls;
  await rejects(
    () =>
      store.refreshSearch(
        a,
        s.revision,
        s.indexFingerprint,
        `note:${id}`,
        provider,
      ),
    "SOURCE_CHANGED",
  );
  assert.equal(calls, before);
  assert.equal(
    (await store.readSearchState(a)).documents.find(
      (d) => d.key === `note:${id}`,
    )!.indexed,
    false,
  );
  const confirmed = await store.readSearchState(a);
  await store.refreshSearch(
    a,
    confirmed.revision,
    confirmed.indexFingerprint,
    `note:${id}`,
    provider,
  );
  assert.equal(
    (await store.readSearchState(a)).documents.find(
      (d) => d.key === `note:${id}`,
    )!.indexed,
    true,
  );
});
