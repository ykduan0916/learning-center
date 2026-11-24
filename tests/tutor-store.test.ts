import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { migrate } from "../scripts/migrate";
import { assertTestDatabase, closeTestDatabase } from "./database-cleanup";
import { blankDraft } from "../src/lib/learning/schema";
import type { TutorProvider } from "../src/lib/tutor/provider";
import type { TutorContext } from "../src/lib/tutor/context";
import { MODEL } from "../src/lib/tutor/transport";
const original = process.env.DATABASE_URL!,
  admin = new Pool({ connectionString: original }),
  name = `learning_test_${randomUUID().replaceAll("-", "")}`,
  a = randomUUID(),
  b = randomUUID();
let db: Pool,
  store: typeof import("../src/lib/tutor/store"),
  learn: typeof import("../src/lib/learning/store");
before(async () => {
  await admin.query(`CREATE DATABASE "${name}"`);
  const url = new URL(original);
  url.pathname = `/${name}`;
  process.env.DATABASE_URL = url.toString();
  db = (await import("../src/lib/db")).pool;
  await assertTestDatabase(db, name);
  await migrate(db);
  await migrate(db);
  store = await import("../src/lib/tutor/store");
  learn = await import("../src/lib/learning/store");
  for (const user of [a, b])
    await db.query(
      'INSERT INTO "user"(id,name,email,"emailVerified","createdAt","updatedAt") VALUES($1,\'辅导合成验收\',$2,false,now(),now())',
      [user, `${user}@example.test`],
    );
});
after(async () => {
  await closeTestDatabase(admin, db, name);
  await admin.end();
});
const reject = (fn: () => Promise<unknown>, code: string) =>
  assert.rejects(
    fn,
    (e: unknown) => e instanceof Error && "code" in e && e.code === code,
  );
async function start(unitId: "quant-cost" | "sales-discovery" = "quant-cost") {
  const s = await learn.mutateLearning(a, {
    requestId: randomUUID(),
    operation: {
      type: "start",
      id: randomUUID(),
      unitId,
      goalId: null,
      acknowledgeInternal: true,
    },
  });
  return s.id;
}
async function command(
  id: string,
  intent: "explain" | "hint" | "review" | "demonstrate" = "explain",
) {
  const c = await store.tutorCatalog(a, id, "practice"),
    input = {
      snapshotHash: c.snapshotHash,
      stage: "practice",
      intent,
      question: "请解释当前任务的关键区别。",
      sourceIds: c.defaultSourceIds,
      ...(intent === "review"
        ? { attachedAttempt: "这是我主动附上的合成思路。" }
        : {}),
    };
  const p = await store.previewTutor(a, id, {
    type: "preview",
    revision: c.revision,
    input,
  });
  return {
    type: "send",
    requestId: randomUUID(),
    revision: c.revision,
    input,
    packetHash: p.context.packetHash,
  };
}
const fixture = (c: TutorContext) => ({
  schemaVersion: 1,
  intent: c.intent,
  status: "grounded",
  summary: "这是合成响应夹具，不用于评价真实模型。",
  steps: [
    {
      text: "先核对当前任务的证据与条件。",
      citations: [
        {
          sourceId: "task",
          quote: c.sources.find((s) => s.id === "task")!.text.slice(0, 24),
        },
      ],
    },
  ],
  limits: ["只有内部合成教学材料。"],
  nextQuestion: "哪一条材料支持你的判断？",
});
const provider: TutorProvider = async (c) => ({
  content: JSON.stringify(fixture(c)),
  finishReason: "stop",
  providerModel: MODEL,
  requestId: "fixture",
  usage: {
    inputTokens: 100,
    outputTokens: 200,
    totalTokens: 300,
    cachedTokens: null,
  },
  responseBytes: 1000,
});
function deferred() {
  let release!: () => void, entered!: () => void;
  const gate = new Promise<void>((r) => (release = r)),
    started = new Promise<void>((r) => (entered = r));
  let calls = 0;
  const call: TutorProvider = async (c) => {
    calls++;
    entered();
    await gate;
    return provider(c);
  };
  return {
    call,
    release,
    started,
    get calls() {
      return calls;
    },
  };
}
test("两领域四种意图：预览无写入；成功后可重建相同依据，只有主动附件", async () => {
  for (const unit of ["quant-cost", "sales-discovery"] as const)
    for (const intent of [
      "explain",
      "hint",
      "review",
      "demonstrate",
    ] as const) {
      const id = await start(unit),
        cmd = await command(id, intent);
      assert.equal(
        (
          await db.query(
            "SELECT count(*)::int n FROM tutor_requests WHERE session_id=$1",
            [id],
          )
        ).rows[0].n,
        0,
      );
      const result = await store.generateTutor(a, id, cmd, provider);
      assert.equal(result.state, "succeeded");
      assert.ok(result.record);
      const saved = await store.readTutorRecord(a, id, cmd.requestId);
      assert.equal(saved.context.packetHash, cmd.packetHash);
      assert.equal(saved.record.revision, 2);
      assert.equal(!!saved.record.input.attachedAttempt, intent === "review");
      assert.equal((await learn.readLearningSession(a, id)).tutorCount, 1);
      assert.equal((await store.exportTutorRecords(a, id)).length, 1);
    }
});
test("正式默认适配器在隔离库禁止读取真实凭证，失败不产生帮助事实", async () => {
  const id = await start(),
    cmd = await command(id),
    r = await store.generateTutor(a, id, cmd);
  assert.equal(r.state, "failed");
  assert.equal(r.code, "TEST_CLOUD_DISABLED");
  assert.equal((await store.tutorHistory(a, id)).records.length, 0);
});
test("取消先到达也能阻止延迟发送；另一页面可发现自己的待处理请求", async () => {
  const id = await start(),
    cmd = await command(id);
  await store.cancelTutor(a, id, cmd.requestId);
  await reject(
    () => store.generateTutor(a, id, cmd, provider),
    "REQUEST_REUSED",
  );
  const next = await command(id),
    d = deferred(),
    running = store.generateTutor(a, id, next, d.call);
  await d.started;
  assert.equal(
    (await store.tutorCatalog(a, id, "practice")).pendingRequest?.id,
    next.requestId,
  );
  d.release();
  await running;
});
test("跨账号读取、预览、发送、取消和回查均拒绝", async () => {
  const id = await start(),
    cmd = await command(id);
  await store.generateTutor(a, id, cmd, provider);
  for (const fn of [
    () => store.tutorCatalog(b, id, "practice"),
    () =>
      store.previewTutor(b, id, {
        type: "preview",
        revision: 1,
        input: cmd.input,
      }),
    () => store.generateTutor(b, id, cmd, provider),
    () => store.cancelTutor(b, id, cmd.requestId),
    () => store.readTutorRecord(b, id, cmd.requestId),
    () => store.tutorHistory(b, id),
    () => store.tutorStatus(b, id, cmd.requestId),
  ])
    await reject(fn, "NOT_FOUND");
});
test("预览摘要、未展示帮助、选区和额外画像字段不能绕过服务器", async () => {
  const id = await start(),
    cmd = await command(id);
  let calls = 0;
  const p: TutorProvider = async (c) => {
    calls++;
    return provider(c);
  };
  await reject(
    () => store.generateTutor(a, id, { ...cmd, packetHash: "a".repeat(64) }, p),
    "PREVIEW_CHANGED",
  );
  for (const patch of [
    { sourceIds: ["seen-help.transfer-reference"] },
    { snapshotHash: "f".repeat(64) },
    { selection: { sourceId: "task", start: 0, end: 1, text: "假的" } },
  ])
    await reject(
      () =>
        store.generateTutor(
          a,
          id,
          { ...cmd, input: { ...cmd.input, ...patch } },
          p,
        ),
      "INVALID_TUTOR_CONTEXT",
    );
  await reject(
    () =>
      store.generateTutor(
        a,
        id,
        { ...cmd, input: { ...cmd.input, profile: "不得外发" } },
        p,
      ),
    "INVALID_TUTOR_INPUT",
  );
  assert.equal(calls, 0);
});
test("并发重复与响应丢失只查原请求，一次调用一次保存；ID改内容拒绝", async () => {
  const id = await start(),
    cmd = await command(id),
    d = deferred(),
    running = store.generateTutor(a, id, cmd, d.call);
  await d.started;
  assert.equal(
    (await store.generateTutor(a, id, cmd, d.call)).state,
    "pending",
  );
  await reject(
    () =>
      store.generateTutor(a, id, { ...cmd, requestId: randomUUID() }, d.call),
    "TUTOR_BUSY",
  );
  d.release();
  const result = await running;
  assert.equal(result.state, "succeeded");
  assert.equal(
    (await store.generateTutor(a, id, cmd, d.call)).record?.id,
    result.record?.id,
  );
  assert.equal(d.calls, 1);
  await reject(
    () =>
      store.generateTutor(
        a,
        id,
        { ...cmd, input: { ...cmd.input, question: "改内容" } },
        d.call,
      ),
    "REQUEST_REUSED",
  );
});
test("模型运行不锁草稿；另一窗口修改导致旧回答拒绝，不改新草稿", async () => {
  const id = await start(),
    cmd = await command(id),
    d = deferred(),
    running = store.generateTutor(a, id, cmd, d.call);
  await d.started;
  const draft = blankDraft();
  draft.nextStep = "另一窗口保存";
  const write = await Promise.race([
    learn.mutateLearning(a, {
      requestId: randomUUID(),
      operation: { type: "save", id, revision: 1, draft },
    }),
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(Error("long lock")), 1500),
    ),
  ]);
  assert.equal(write.revision, 2);
  d.release();
  const r = await running;
  assert.equal(r.code, "REVISION_CONFLICT");
  assert.equal(
    (await learn.readLearningSession(a, id)).draft.nextStep,
    draft.nextStep,
  );
  assert.equal((await store.tutorHistory(a, id)).records.length, 0);
});
test("生成中归档后恢复也不能让旧回答写入；归档可读旧问答", async () => {
  const id = await start(),
    first = await command(id);
  await store.generateTutor(a, id, first, provider);
  const cmd = await command(id),
    d = deferred(),
    running = store.generateTutor(a, id, cmd, d.call);
  await d.started;
  await learn.mutateLearning(a, {
    requestId: randomUUID(),
    operation: { type: "archive", id, revision: 2, archived: true },
  });
  assert.equal(
    (await store.readTutorRecord(a, id, first.requestId)).record.id,
    first.requestId,
  );
  await reject(
    () =>
      store.previewTutor(a, id, {
        type: "preview",
        revision: 3,
        input: cmd.input,
      }),
    "SESSION_ARCHIVED",
  );
  await learn.mutateLearning(a, {
    requestId: randomUUID(),
    operation: { type: "archive", id, revision: 3, archived: false },
  });
  d.release();
  assert.equal((await running).code, "REVISION_CONFLICT");
  assert.equal((await store.tutorHistory(a, id)).records.length, 1);
});
test("取消与过期拒绝迟到回答，重发原ID不会重新调用", async () => {
  for (const expiry of [false, true]) {
    const id = await start(),
      cmd = await command(id),
      d = deferred(),
      running = store.generateTutor(a, id, cmd, d.call);
    await d.started;
    if (expiry)
      await db.query(
        "UPDATE tutor_requests SET expires_at=now()-interval '1 second' WHERE user_id=$1 AND id=$2",
        [a, cmd.requestId],
      );
    else
      assert.equal(
        (await store.cancelTutor(a, id, cmd.requestId)).state,
        "cancelled",
      );
    d.release();
    assert.equal((await running).state, expiry ? "expired" : "cancelled");
    await store.generateTutor(a, id, cmd, d.call);
    assert.equal(d.calls, 1);
    assert.equal((await store.tutorHistory(a, id)).records.length, 0);
  }
});
test("错误引用、截断、错误模型、网络失败均无成功记录且不自动重试", async () => {
  const variants: TutorProvider[] = [
    async (c) => ({
      ...(await provider(c)),
      content: JSON.stringify({
        ...fixture(c),
        steps: [
          { text: "假的", citations: [{ sourceId: "private", quote: "假的" }] },
        ],
      }),
    }),
    async (c) => ({ ...(await provider(c)), finishReason: "length" }),
    async (c) => ({ ...(await provider(c)), providerModel: "other" }),
    async () => {
      throw Error("contains private body which must not be stored");
    },
  ];
  for (const p of variants) {
    const id = await start(),
      cmd = await command(id);
    let count = 0;
    const r = await store.generateTutor(a, id, cmd, async (c) => {
      count++;
      return p(c);
    });
    assert.equal(r.state, "failed");
    assert.equal(count, 1);
    assert.equal((await store.tutorHistory(a, id)).records.length, 0);
    const row = (
      await db.query("SELECT * FROM tutor_requests WHERE id=$1", [
        cmd.requestId,
      ])
    ).rows[0];
    assert.ok(!JSON.stringify(row).includes("private body"));
    assert.ok(!JSON.stringify(row).includes(cmd.input.question));
  }
});
test("成功答案存储失败事务回滚：不显示、不提升修订、不登记帮助", async () => {
  const id = await start(),
    cmd = await command(id);
  await db.query(
    "CREATE FUNCTION synthetic_reject_answer() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic failure'; END $$",
  );
  await db.query(
    "CREATE TRIGGER synthetic_reject BEFORE INSERT ON tutor_answers FOR EACH ROW EXECUTE FUNCTION synthetic_reject_answer()",
  );
  try {
    const r = await store.generateTutor(a, id, cmd, provider);
    assert.equal(r.state, "failed");
    assert.equal(r.record, undefined);
    assert.equal((await learn.readLearningSession(a, id)).revision, 1);
    assert.equal((await store.tutorHistory(a, id)).records.length, 0);
  } finally {
    await db.query("DROP TRIGGER synthetic_reject ON tutor_answers");
    await db.query("DROP FUNCTION synthetic_reject_answer()");
  }
});
test("新提交保存辅导证据，旧提交不追写；新同单元尝试不会假装首次独立", async () => {
  const id = await start(),
    draft = blankDraft();
  draft.answers.baseline = "合成原答";
  await learn.mutateLearning(a, {
    requestId: randomUUID(),
    operation: { type: "submit", id, revision: 1, stage: "start", draft },
  });
  const before = (await learn.readLearningSession(a, id)).submissionsList[0];
  const cmd = await command(id, "demonstrate");
  await store.generateTutor(a, id, cmd, provider);
  const next = await start();
  await learn.mutateLearning(a, {
    requestId: randomUUID(),
    operation: { type: "submit", id: next, revision: 1, stage: "start", draft },
  });
  const after = (await learn.readLearningSession(a, id)).submissionsList[0];
  assert.deepEqual(before, after);
  assert.ok(
    (
      await learn.readLearningSession(a, next)
    ).submissionsList[0].assistance.tutorUses?.some(
      (u) => u.id === cmd.requestId && u.intent === "demonstrate",
    ),
  );
});
