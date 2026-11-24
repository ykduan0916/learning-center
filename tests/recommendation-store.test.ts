import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { migrate } from "../scripts/migrate";
import { assertTestDatabase, closeTestDatabase } from "./database-cleanup";
import { emptyProfile } from "../src/lib/profile-schema";
import { recommendationFixture as fake } from "./fixtures/recommendation";
import type { RecommendationProvider } from "../src/lib/recommendation/provider";
import { messages } from "../src/lib/recommendation/context";
const original = process.env.DATABASE_URL!,
  admin = new Pool({ connectionString: original }),
  name = `learning_test_${randomUUID().replaceAll("-", "")}`;
let db: Pool,
  store: typeof import("../src/lib/recommendation/store"),
  profiles: typeof import("../src/lib/profiles");
before(async () => {
  await admin.query(`CREATE DATABASE "${name}"`);
  const url = new URL(original);
  url.pathname = `/${name}`;
  process.env.DATABASE_URL = url.toString();
  db = (await import("../src/lib/db")).pool;
  await assertTestDatabase(db, name);
  await migrate(db);
  await migrate(db);
  store = await import("../src/lib/recommendation/store");
  profiles = await import("../src/lib/profiles");
});
after(async () => {
  await closeTestDatabase(admin, db, name);
  await admin.end();
});
async function account() {
  const id = randomUUID();
  await db.query(
    'INSERT INTO "user"(id,name,email,"emailVerified","createdAt","updatedAt") VALUES($1,\'推荐合成验收\',$2,false,now(),now())',
    [id, id + "@example.test"],
  );
  await profiles.writeProfile(id, {
    revision: 0,
    requestId: randomUUID(),
    profile: {
      ...structuredClone(emptyProfile),
      goal: {
        id: null,
        topic: "SQL",
        outcome: "读懂执行计划",
        familiarity: "deeper",
      },
      weeklyMinutes: 120,
      conditions: "优先具体例子",
    },
  });
  return id;
}
async function prepare(
  u: string,
  extra: string[] = [],
  material = "public:postgres-plan-18",
) {
  const all = await store.readRecommendations(u);
  const selection = [all.defaultGoal, material, ...extra];
  const p = await store.previewRecommendation(u, {
    action: "preview",
    selection,
  });
  return {
    action: "send" as const,
    requestId: randomUUID(),
    selection,
    packetHash: p.context.packetHash,
  };
}
const reject = (fn: () => Promise<unknown>, code: string) =>
  assert.rejects(fn, (e: any) => e.code === code);
function gate() {
  let release!: () => void, entered!: () => void;
  const waiting = new Promise<void>((r) => (release = r)),
    started = new Promise<void>((r) => (entered = r));
  let calls = 0;
  const provider: RecommendationProvider = async (c) => {
    calls++;
    entered();
    await waiting;
    return fake(c);
  };
  return {
    provider,
    started,
    release,
    get calls() {
      return calls;
    },
  };
}
async function note(u: string) {
  const domain = randomUUID(),
    id = randomUUID(),
    noteId = randomUUID();
  await db.query(
    "INSERT INTO knowledge_domains(user_id,id,title) VALUES($1,$2,'合成领域')",
    [u, domain],
  );
  await db.query(
    "INSERT INTO knowledge_nodes(user_id,id,domain_id,title,summary) VALUES($1,$2,$3,'私有材料','仅用于验收')",
    [u, id, domain],
  );
  await db.query(
    "INSERT INTO knowledge_notes(user_id,id,node_id,content_format,format_version,body_source) VALUES($1,$2,$3,'markdown-math',1,'PRIVATE_NOTE_CANARY')",
    [u, noteId, id],
  );
  return { id, noteId };
}
async function memory(
  u: string,
  n?: { id: string; noteId: string },
  pending = false,
) {
  const id = randomUUID();
  await db.query(
    "INSERT INTO learning_memories(user_id,id,category,body,topic,source,nature,confirmation,lifecycle) VALUES($1,$2,'blocker','PRIVATE_MEMORY_CANARY','SQL',$3,'self_report',$4,'active')",
    [
      u,
      id,
      JSON.stringify(
        n
          ? {
              type: "note_reference",
              id: randomUUID(),
              recordedAt: new Date().toISOString(),
              locator: "",
              nodeId: n.id,
              noteId: n.noteId,
              revision: 1,
            }
          : {
              type: "user_statement",
              id: randomUUID(),
              recordedAt: new Date().toISOString(),
            },
      ),
      pending ? "pending" : "confirmed",
    ],
  );
  return id;
}
test("公开材料、既有单元与全量课程课时动态可见，预览不调用/不写回执，未知背景不自动选择", async () => {
  const { curriculum } = await import("../src/lib/curriculum/catalog");
  const { unitIds } = await import("../src/lib/learning/units");
  const expectedUnitSources =
    unitIds.length +
    curriculum.courses.reduce((n, c) => n + c.lessons.length, 0);
  const u = await account(),
    c = await store.readRecommendations(u);
  assert.equal(c.sources.filter((s) => s.key.startsWith("public:")).length, 12);
  assert.equal(
    c.sources.filter((s) => s.key.startsWith("unit:")).length,
    expectedUnitSources,
  );
  const cmd = await prepare(u);
  assert.equal(
    (
      await db.query(
        "SELECT count(*)::int n FROM recommendation_requests WHERE user_id=$1",
        [u],
      )
    ).rows[0].n,
    0,
  );
  assert.equal(cmd.selection.length, 2);
});
test("成功保存、重新读回与幂等重试不重复调用，引用不保存原文", async () => {
  const u = await account(),
    mid = await memory(u),
    cmd = await prepare(u, [`memory:${mid}`]);
  let calls = 0;
  const p: RecommendationProvider = async (c) => {
    calls++;
    const body = JSON.stringify(messages(c));
    assert(!body.includes(u));
    assert(!body.includes(mid));
    return fake(c);
  };
  const r = await store.generateRecommendation(u, cmd, p);
  assert.equal(r.state, "succeeded");
  assert(r.batch?.answer);
  assert.equal((await store.readRecommendations(u)).history[0].id, r.id);
  await store.generateRecommendation(u, cmd, p);
  assert.equal(calls, 1);
  const raw = (
    await db.query("SELECT * FROM recommendation_requests WHERE user_id=$1", [
      u,
    ])
  ).rows;
  assert(!JSON.stringify(raw).includes("PRIVATE_MEMORY_CANARY"));
  assert(
    !JSON.stringify(r.batch!.references).includes("PRIVATE_MEMORY_CANARY"),
  );
  await reject(
    () =>
      store.generateRecommendation(
        u,
        { ...cmd, packetHash: "a".repeat(64) },
        p,
      ),
    "REQUEST_REUSED",
  );
});
test("跨账号选择与读回拒绝，不发送未选、待确认或其他主题记忆", async () => {
  const u = await account(),
    v = await account(),
    n = await note(v),
    mid = await memory(u, undefined, true);
  await reject(() => prepare(u, [], `note:${n.id}`), "PREVIEW_CHANGED");
  await reject(() => prepare(u, [`memory:${mid}`]), "PREVIEW_CHANGED");
  const cmd = await prepare(v);
  await store.generateRecommendation(v, cmd, fake);
  await reject(
    () =>
      store.recommendationCommand(u, { action: "status", id: cmd.requestId }),
    "NOT_FOUND",
  );
});
test("目标变化使旧预览拒绝发送，探索不能带目标专属基础记忆", async () => {
  const u = await account(),
    mid = await memory(u),
    cmd = await prepare(u);
  await db.query(
    "UPDATE learning_goals SET outcome='新目标' WHERE user_id=$1",
    [u],
  );
  let called = false;
  await reject(
    () =>
      store.generateRecommendation(u, cmd, async (c) => {
        called = true;
        return fake(c);
      }),
    "PREVIEW_CHANGED",
  );
  assert(!called);
  await reject(
    () =>
      store.previewRecommendation(u, {
        action: "preview",
        selection: ["goal:explore", `memory:${mid}`, "public:postgres-plan-18"],
      }),
    "PREVIEW_CHANGED",
  );
});
test("同账号并发只允许一个模型请求，重复请求查回pending", async () => {
  const u = await account(),
    cmd = await prepare(u),
    g = gate(),
    p = store.generateRecommendation(u, cmd, g.provider);
  await g.started;
  assert.equal(
    (await store.generateRecommendation(u, cmd, g.provider)).state,
    "pending",
  );
  await reject(
    () =>
      store.generateRecommendation(
        u,
        { ...cmd, requestId: randomUUID() },
        g.provider,
      ),
    "RECOMMENDATION_BUSY",
  );
  g.release();
  assert.equal((await p).state, "succeeded");
  assert.equal(g.calls, 1);
});
test("取消后迟到返回不生成记录，用量仍记录", async () => {
  const u = await account(),
    cmd = await prepare(u),
    g = gate(),
    p = store.generateRecommendation(u, cmd, g.provider);
  await g.started;
  await store.recommendationCommand(u, { action: "cancel", id: cmd.requestId });
  g.release();
  assert.equal((await p).state, "cancelled");
  assert.equal((await store.readRecommendations(u)).history.length, 0);
  assert(
    (
      await db.query(
        "SELECT usage FROM recommendation_requests WHERE user_id=$1",
        [u],
      )
    ).rows[0].usage,
  );
});
test("模型等待期间删除来源，数据库事务取消旧请求且迟到不能恢复", async () => {
  const u = await account(),
    n = await note(u),
    cmd = await prepare(u, [], `note:${n.id}`),
    g = gate(),
    p = store.generateRecommendation(u, cmd, g.provider);
  await g.started;
  await db.query("DELETE FROM knowledge_nodes WHERE user_id=$1 AND id=$2", [
    u,
    n.id,
  ]);
  g.release();
  assert.equal((await p).state, "cancelled");
  assert.equal((await store.readRecommendations(u)).history.length, 0);
});
test("归档保留结果可找回；删除记忆实际清空派生结果，恢复不复活", async () => {
  const u = await account(),
    mid = await memory(u),
    cmd = await prepare(u, [`memory:${mid}`]);
  let r = await store.generateRecommendation(u, cmd, fake);
  await store.recommendationCommand(u, {
    action: "archive",
    id: r.id,
    revision: r.batch!.revision,
    archived: true,
  });
  assert((await store.readRecommendations(u)).history[0].answer);
  await db.query("DELETE FROM learning_memories WHERE user_id=$1 AND id=$2", [
    u,
    mid,
  ]);
  const row = (
    await db.query(
      "SELECT answer,invalidation FROM recommendation_batches WHERE user_id=$1",
      [u],
    )
  ).rows[0];
  assert.equal(row.answer, null);
  assert.equal(row.invalidation, "source_deleted");
  const b = (await store.readRecommendations(u)).history[0];
  assert(b.archived && b.invalidated);
  await store.recommendationCommand(u, {
    action: "archive",
    id: b.id,
    revision: b.revision,
    archived: false,
  });
  assert.equal((await store.readRecommendations(u)).history[0].answer, null);
});
test("记忆的上游笔记修改同事务清理；不相关记忆编辑不影响记录", async () => {
  const u = await account(),
    n = await note(u),
    mid = await memory(u, n),
    other = await memory(u),
    cmd = await prepare(u, [`memory:${mid}`]);
  await store.generateRecommendation(u, cmd, fake);
  await db.query(
    "UPDATE learning_memories SET body='另一条编辑',revision=revision+1 WHERE user_id=$1 AND id=$2",
    [u, other],
  );
  assert((await store.readRecommendations(u)).history[0].answer);
  await db.query(
    "UPDATE knowledge_notes SET body_source='已变化' WHERE user_id=$1 AND node_id=$2",
    [u, n.id],
  );
  assert.equal(
    (
      await db.query(
        "SELECT answer FROM recommendation_batches WHERE user_id=$1",
        [u],
      )
    ).rows[0].answer,
    null,
  );
});
test("五类反馈分别保存、可撤销；归档后不用于当前候选反馈", async () => {
  const u = await account(),
    cmd = await prepare(u);
  await store.generateRecommendation(u, cmd, fake);
  for (const reason of [
    "basic",
    "hard",
    "learned",
    "irrelevant",
    "no_time",
  ] as const) {
    const b = (await store.readRecommendations(u)).history[0];
    await store.recommendationCommand(u, {
      action: "feedback",
      id: b.id,
      revision: b.revision,
      key: "public:postgres-plan-18",
      reason,
    });
    const catalog = await store.readRecommendations(u);
    assert.equal(
      catalog.sources.find((s) => s.key === "public:postgres-plan-18")
        ?.feedbackByGoal?.[catalog.defaultGoal],
      reason,
    );
  }
  let b = (await store.readRecommendations(u)).history[0];
  await store.recommendationCommand(u, {
    action: "feedback",
    id: b.id,
    revision: b.revision,
    key: "public:postgres-plan-18",
    reason: null,
  });
  assert.equal(
    (await store.readRecommendations(u)).history[0].feedback.length,
    0,
  );
  b = (await store.readRecommendations(u)).history[0];
  await store.recommendationCommand(u, {
    action: "archive",
    id: b.id,
    revision: b.revision,
    archived: true,
  });
  await reject(
    () =>
      store.recommendationCommand(u, {
        action: "feedback",
        id: b.id,
        revision: b.revision + 1,
        key: "public:postgres-plan-18",
        reason: "hard",
      }),
    "NOT_ACTIVE",
  );
});
test("当前目标与探索材料的反馈分别保存，不跨目标排序", async () => {
  const u = await account(),
    cmd = await prepare(u);
  const a = (await store.generateRecommendation(u, cmd, fake)).batch!;
  await store.recommendationCommand(u, {
    action: "feedback",
    id: a.id,
    revision: a.revision,
    key: "public:postgres-plan-18",
    reason: "basic",
  });
  let catalog = await store.readRecommendations(u);
  const currentGoal = catalog.defaultGoal;
  assert.equal(
    catalog.sources.find((s) => s.key === "public:postgres-plan-18")
      ?.feedbackByGoal?.["goal:explore"],
    undefined,
  );
  const selection = ["goal:explore", "public:postgres-plan-18"];
  const preview = await store.previewRecommendation(u, {
    action: "preview",
    selection,
  });
  const b = (
    await store.generateRecommendation(
      u,
      {
        action: "send",
        requestId: randomUUID(),
        selection,
        packetHash: preview.context.packetHash,
      },
      fake,
    )
  ).batch!;
  await store.recommendationCommand(u, {
    action: "feedback",
    id: b.id,
    revision: b.revision,
    key: "public:postgres-plan-18",
    reason: "hard",
  });
  catalog = await store.readRecommendations(u);
  assert.deepEqual(
    catalog.sources.find((s) => s.key === "public:postgres-plan-18")
      ?.feedbackByGoal,
    {
      [currentGoal]: "basic",
      "goal:explore": "hard",
    },
  );
});
test("错误引用、截断、供应商异常均失败且没有部分结果", async () => {
  for (const type of ["citation", "length", "error"]) {
    const u = await account(),
      cmd = await prepare(u);
    const r = await store.generateRecommendation(u, cmd, async (c) => {
      if (type === "error") throw Error("secret exception");
      const result = await fake(c);
      if (type === "length") return { ...result, finishReason: "length" };
      return { ...result, content: result.content.replaceAll("E1", "UNKNOWN") };
    });
    assert.equal(r.state, "failed");
    assert.equal(r.batch, null);
    assert(!JSON.stringify(r).includes("secret exception"));
  }
});
test("过期请求不能写入，默认隔离适配器禁止加载真实凭证", async () => {
  const u = await account(),
    cmd = await prepare(u),
    g = gate(),
    p = store.generateRecommendation(u, cmd, g.provider);
  await g.started;
  await db.query(
    "UPDATE recommendation_requests SET expires_at=now()-interval '1 second' WHERE user_id=$1",
    [u],
  );
  g.release();
  assert.equal((await p).state, "expired");
  const v = await account(),
    c = await prepare(v);
  const r = await store.generateRecommendation(v, c);
  assert.equal(r.state, "failed");
  assert.equal(r.code, "TEST_CLOUD_DISABLED");
});
test("恢复检查需要的非空数据与原始画像仍保留，权限拒绝无损", async () => {
  const u = await account(),
    cmd = await prepare(u),
    r = await store.generateRecommendation(u, cmd, fake);
  await reject(
    () =>
      store.recommendationCommand(u, {
        action: "archive",
        id: r.id,
        revision: 99,
        archived: true,
      }),
    "REVISION_CONFLICT",
  );
  assert.equal((await profiles.readProfile(u)).profile.goal.topic, "SQL");
  assert((await store.readRecommendations(u)).history[0].answer);
});

test("公开材料修订在隔离目录发布后，旧推荐含归档均失效，未改卡/私人笔记/教学快照保持", async () => {
  const { mkdtemp, cp, rm, writeFile, readFile } =
    await import("node:fs/promises");
  const { resolve, join } = await import("node:path");
  const { syntheticPackage, syntheticProposal } =
    await import("./fixtures/source-updates");
  const { preparePublication, publishRevision } =
    await import("../tools/source-updates/publish");
  const root = process.cwd(),
    temp = await mkdtemp(resolve("work/source-updates/store-test-"));
  const pack = await syntheticPackage();
  try {
    await cp(join(root, "content"), join(temp, "content"), { recursive: true });
    await writeFile(join(temp, "check.json"), JSON.stringify(pack));
    await writeFile(
      join(temp, "proposal.json"),
      JSON.stringify(syntheticProposal(pack)),
    );
    const u = await account(),
      unaffected = await account();
    await note(u);
    process.chdir(temp);
    const original = await store.generateRecommendation(
      u,
      await prepare(u),
      fake,
    );
    await store.recommendationCommand(u, {
      action: "archive",
      id: original.id,
      revision: original.batch!.revision,
      archived: true,
    });
    await store.generateRecommendation(
      unaffected,
      await prepare(unaffected, [], "public:postgres-select-18"),
      fake,
    );
    const fingerprints = async () =>
      Promise.all(
        ["knowledge_notes", "teaching_snapshots", "learning_sessions"].map(
          async (table) =>
            JSON.stringify(
              (
                await db.query(
                  `SELECT coalesce(jsonb_agg(v ORDER BY v::text),'[]'::jsonb) AS data FROM (SELECT to_jsonb(t) AS v FROM ${table} t) q`,
                )
              ).rows[0].data,
            ),
        ),
      );
    const before = await fingerprints();
    const catalog = join(temp, "content/recommendation/materials-v1.json"),
      check = join(temp, "check.json"),
      draft = join(temp, "proposal.json");
    const plan = await preparePublication(catalog, check, draft);
    await publishRevision(
      catalog,
      join(temp, "archive"),
      check,
      draft,
      plan.confirmation,
    );
    const changed = (await store.readRecommendations(u)).history[0];
    assert(changed.archived && changed.invalidated);
    assert.equal(changed.answer, null);
    assert((await store.readRecommendations(unaffected)).history[0].answer);
    assert.deepEqual(await fingerprints(), before);
    assert.equal(
      (await store.readRecommendations(u)).sources
        .find((s) => s.key === "public:postgres-plan-18")
        ?.text.includes("核验：2026-11-08"),
      true,
    );
  } finally {
    process.chdir(root);
    await rm(temp, { recursive: true, force: true });
  }
});
