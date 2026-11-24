import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { Pool } from "pg";
import { migrate } from "../scripts/migrate";
import { closeTestDatabase, assertTestDatabase } from "./database-cleanup";
import {
  blankDraft,
  type LearningOperation,
  type LearningDraft,
} from "../src/lib/learning/schema";
import {
  loadLearningContent,
  publicContent,
} from "../src/lib/learning/content";
import {
  environmentIds,
  experimentPayloadSchema,
  type ExperimentPayload,
} from "../src/lib/experiment/schema";
import { initialCodeDraft } from "../src/lib/experiment/examples";
const original = process.env.DATABASE_URL!,
  admin = new Pool({ connectionString: original }),
  name = `learning_test_${randomUUID().replaceAll("-", "")}`,
  a = randomUUID(),
  b = randomUUID();
let db: Pool, store: typeof import("../src/lib/learning/store");
before(async () => {
  await admin.query(`CREATE DATABASE "${name}"`);
  const url = new URL(original);
  url.pathname = `/${name}`;
  process.env.DATABASE_URL = url.toString();
  db = (await import("../src/lib/db")).pool;
  await assertTestDatabase(db, name);
  store = await import("../src/lib/learning/store");
  await migrate(db);
  await migrate(db);
  for (const user of [a, b])
    await db.query(
      'INSERT INTO "user"(id,name,email,"emailVerified","createdAt","updatedAt") VALUES($1,\'合成学习验收\',$2,false,now(),now())',
      [user, `${user}@example.test`],
    );
});
after(async () => {
  await closeTestDatabase(admin, db, name);
  await admin.end();
});
const send = (
  operation: LearningOperation,
  user = a,
  requestId = randomUUID(),
) => store.mutateLearning(user, { requestId, operation });
const rejects = (run: () => Promise<unknown>, code: string) =>
  assert.rejects(
    run,
    (e: unknown) => e instanceof Error && "code" in e && e.code === code,
  );
const start = (unitId: "quant-cost" | "sales-discovery" = "quant-cost") =>
  send({
    type: "start",
    id: randomUUID(),
    unitId,
    goalId: null,
    acknowledgeInternal: true,
  });
function transfer(): LearningDraft {
  return {
    ...blankDraft(),
    stage: "transfer",
    answers: {
      netX: "100",
      netY: "600",
      threshold: "2",
      timeJudgment: "逐条核对时点，保留未知。",
      reasoning: "相同口径下比较；没有验证未来收益。",
    },
  };
}
test("内容和数据摘要校验；公开契约不泄露核对值和未展示提示", async () => {
  for (const id of ["quant-cost", "sales-discovery"]) {
    const s = await loadLearningContent(id),
      p = publicContent(s);
    assert.equal(p.unit.id, id);
    assert.ok(!JSON.stringify(p).includes('"expected"'));
    assert.ok(!JSON.stringify(p).includes('"tolerance"'));
    assert.ok(!JSON.stringify(p).includes(s.assessment.transfer.reference));
    assert.ok(!JSON.stringify(p).includes(s.unit.activities[0].hints[0].text));
  }
});
test("测试库保护会拒绝正式连接及非随机名称，不执行任何测试写入", async () => {
  await assert.rejects(
    () => assertTestDatabase(admin, name),
    /未指向本轮测试库/,
  );
  await assert.rejects(
    () => assertTestDatabase(db, "learning_center"),
    /随机隔离库/,
  );
  await assertTestDatabase(db, name);
});
test("关联目标同时核对归属与内容；同ID目标改义后不悄悄沿用，历史目标保留", async () => {
  const goalId = randomUUID(),
    fingerprint = (topic: string) =>
      createHash("sha256")
        .update(JSON.stringify([topic, "有依据的判断"]))
        .digest("hex");
  await db.query(
    "INSERT INTO learning_goals(id,user_id,topic,outcome) VALUES($1,$2,'原主题','有依据的判断')",
    [goalId, a],
  );
  const op: LearningOperation = {
    type: "start",
    id: randomUUID(),
    unitId: "sales-discovery",
    goalId,
    goalFingerprint: fingerprint("原主题"),
    acknowledgeInternal: true,
  };
  await rejects(() => send(op, b), "GOAL_CHANGED");
  await db.query("UPDATE learning_goals SET topic='新主题' WHERE id=$1", [
    goalId,
  ]);
  await rejects(() => send(op), "GOAL_CHANGED");
  const started = await send({ ...op, goalFingerprint: fingerprint("新主题") });
  await db.query("UPDATE learning_goals SET topic='又一个主题' WHERE id=$1", [
    goalId,
  ]);
  assert.equal(
    (await store.readLearningSession(a, started.id)).goal?.topic,
    "新主题",
  );
  const listed = (await store.readLearningCatalog(a)).entries.find(
    (e) => e.id === started.id,
  )!;
  assert.equal(listed.goalLabel, "新主题");
  assert.equal(listed.goalLabelTruncated, false);
});
test("恢复入口只读本人摘要；长Unicode和空内容不截断原稿，开始目标仍是快照", async () => {
  const note = "先看🧭，再核对销售证据。\n".repeat(350),
    topic = "长期方向🧭".repeat(80),
    goalId = randomUUID();
  await db.query(
    "INSERT INTO learning_goals(id,user_id,topic,outcome) VALUES($1,$2,$3,'')",
    [goalId, a, topic],
  );
  const created = await send({
    type: "start",
    id: randomUUID(),
    unitId: "sales-discovery",
    goalId,
    goalFingerprint: hashGoal(topic),
    acknowledgeInternal: true,
  });
  const draft = {
    ...blankDraft(),
    stage: "understand" as const,
    nextStep: note,
  };
  await send({ type: "save", id: created.id, revision: 1, draft });
  const listed = (await store.readLearningCatalog(a)).entries.find(
    (e) => e.id === created.id,
  )!;
  assert.equal(listed.resumeNote, [...note].slice(0, 320).join(""));
  assert.equal(listed.resumeNoteTruncated, true);
  assert.equal(listed.goalLabel, [...topic].slice(0, 160).join(""));
  assert.equal(listed.goalLabelTruncated, true);
  assert.equal(listed.stage, "understand");
  assert.equal(
    (await store.readLearningSession(a, created.id)).draft.nextStep,
    note,
  );
  assert.ok(
    !(await store.readLearningCatalog(b)).entries.some(
      (e) => e.id === created.id,
    ),
  );
  await send({
    type: "save",
    id: created.id,
    revision: 2,
    draft: { ...draft, nextStep: "" },
  });
  const cleared = (await store.readLearningCatalog(a)).entries.find(
    (e) => e.id === created.id,
  )!;
  assert.equal(cleared.resumeNote, "");
  assert.equal(cleared.resumeNoteTruncated, false);
});
function hashGoal(topic: string) {
  return createHash("sha256")
    .update(JSON.stringify([topic, ""]))
    .digest("hex");
}
test("007迁移可重复；开始/保存幂等、并发冲突、隔离与伪造结果拒绝", async () => {
  const id = randomUUID(),
    requestId = randomUUID(),
    op: LearningOperation = {
      type: "start",
      id,
      unitId: "quant-cost",
      goalId: null,
      acknowledgeInternal: true,
    };
  assert.equal((await send(op, a, requestId)).revision, 1);
  assert.equal((await send(op, a, requestId)).revision, 1);
  await rejects(
    () => send({ ...op, id: randomUUID() }, a, requestId),
    "REQUEST_REUSED",
  );
  await rejects(() => store.readLearningSession(b, id), "NOT_FOUND");
  const results = await Promise.allSettled([
    send({
      type: "save",
      id,
      revision: 1,
      draft: { ...blankDraft(), nextStep: "甲" },
    }),
    send({
      type: "save",
      id,
      revision: 1,
      draft: { ...blankDraft(), nextStep: "乙" },
    }),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal((await store.readLearningSession(a, id)).revision, 2);
  await rejects(() => send(op, a, requestId), "REQUEST_OUTDATED");
  await rejects(
    () =>
      store.mutateLearning(a, {
        requestId: randomUUID(),
        operation: {
          type: "submit",
          id,
          revision: 2,
          stage: "transfer",
          draft: transfer(),
          numericChecks: [{ field: "netX", correct: true }],
        },
      }),
    "INVALID_LEARNING_INPUT",
  );
});
test("固定计算与原答由服务端保存；后续草稿不改写原答，重试不重复提交", async () => {
  const r = await start(),
    draft = {
      ...transfer(),
      stage: "practice" as const,
      answers: { interpretation: "成本会改变比较。" },
    };
  await send({ type: "run", id: r.id, revision: 1, draft });
  let d = await store.readLearningSession(a, r.id);
  assert.equal(d.runs[0].result.rows[0].netBps, 840);
  const requestId = randomUUID(),
    op: LearningOperation = {
      type: "submit",
      id: r.id,
      revision: 2,
      stage: "transfer",
      draft: transfer(),
    };
  const answer = await send(op, a, requestId);
  assert.deepEqual(await send(op, a, requestId), answer);
  await send({
    type: "save",
    id: r.id,
    revision: 3,
    draft: { ...transfer(), answers: { ...transfer().answers, netX: "wrong" } },
  });
  d = await store.readLearningSession(a, r.id);
  assert.equal(d.submissionsList.length, 1);
  assert.equal(d.submissionsList[0].draft.answers.netX, "100");
  assert.ok(d.submissionsList[0].numericChecks.every((c) => c.correct));
  assert.equal(d.submissionsList[0].explanationReview, "not_reviewed");
  const bad = {
    ...transfer(),
    answers: { ...transfer().answers, netX: "1000" },
  };
  await send({
    type: "submit",
    id: r.id,
    revision: 4,
    stage: "transfer",
    draft: bad,
  });
  assert.equal(
    (await store.readLearningSession(a, r.id)).submissionsList[1]
      .numericChecks[0].correct,
    false,
  );
});
test("帮助记录不可由草稿清除；新轮与归档记录仍计入同题帮助/作答历史", async () => {
  const r = await start();
  await send({
    type: "help",
    id: r.id,
    revision: 1,
    helpId: "transfer-reference",
  });
  let d = await store.readLearningSession(a, r.id);
  assert.ok(d.help[0].content.includes("X 净 100"));
  await send({ type: "save", id: r.id, revision: 2, draft: blankDraft() });
  assert.equal((await store.readLearningSession(a, r.id)).help.length, 1);
  await send({ type: "archive", id: r.id, revision: 3, archived: true });
  const second = await start();
  await send({
    type: "submit",
    id: second.id,
    revision: 1,
    stage: "transfer",
    draft: transfer(),
  });
  d = await store.readLearningSession(a, second.id);
  assert.ok(
    d.submissionsList[0].assistance.helpIds.includes("transfer-reference"),
  );
  assert.ok(d.submissionsList[0].assistance.previousSubmissions > 0);
});
test("自评绑定具体作答与依据；更正追加并保留原评价；跨身份与错误维度拒绝", async () => {
  const r = await start("sales-discovery"),
    draft = {
      ...blankDraft(),
      stage: "transfer" as const,
      answers: {
        evidence: "缺失资料保留未知",
        questions: "向采购核对条件",
        plan: "限定样本比较",
        uncertainty: "新资料改变判断",
      },
    };
  const submission = await send({
    type: "submit",
    id: r.id,
    revision: 1,
    stage: "transfer",
    draft,
  });
  const op: LearningOperation = {
    type: "self-review",
    id: r.id,
    revision: 2,
    submissionId: submission.recordId!,
    criterionId: "S1",
    level: 1,
    basis: "部分证据有引用，仍有缺失。",
    supersedesId: null,
  };
  await rejects(() => send(op, b), "NOT_FOUND");
  const first = await send(op);
  await rejects(
    () => send({ ...op, revision: 3, criterionId: "Q1" }),
    "UNKNOWN_CRITERION",
  );
  await rejects(() => send({ ...op, revision: 3 }), "REVIEW_CONFLICT");
  await send({
    ...op,
    revision: 3,
    level: 2,
    basis: "补充核对依据后更正自评，不是专业评议。",
    supersedesId: first.recordId!,
  });
  const d = await store.readLearningSession(a, r.id);
  assert.equal(d.selfReviews.length, 2);
  assert.equal(d.selfReviews[0].level, 1);
  assert.equal(d.selfReviews[1].supersedesId, d.selfReviews[0].id);
  assert.deepEqual(d.submissionsList[0].numericChecks, []);
});
test("归档保留全部内容并拒绝旧写入；恢复递增修订且不重复原答", async () => {
  const r = await start(),
    requestId = randomUUID(),
    save: LearningOperation = {
      type: "save",
      id: r.id,
      revision: 1,
      draft: { ...blankDraft(), nextStep: "回到这个位置" },
    };
  await send(save, a, requestId);
  await send({ type: "archive", id: r.id, revision: 2, archived: true });
  await rejects(() => send(save, a, requestId), "REQUEST_OUTDATED");
  await rejects(
    () => send({ type: "save", id: r.id, revision: 3, draft: blankDraft() }),
    "SESSION_ARCHIVED",
  );
  const before = await store.readLearningSession(a, r.id);
  assert.equal(before.draft.nextStep, "回到这个位置");
  assert.equal(before.archived, true);
  const listed = (await store.readLearningCatalog(a)).entries.find(
    (e) => e.id === r.id,
  )!;
  assert.equal(listed.archived, true);
  assert.equal(listed.resumeNote, "回到这个位置");
  assert.equal(listed.goalLabel, null);
  await send({ type: "archive", id: r.id, revision: 3, archived: false });
  const after = await store.readLearningSession(a, r.id);
  assert.equal(after.revision, 4);
  assert.equal(after.archived, false);
  assert.deepEqual(after.draft, before.draft);
});
test("已注册内容版本不可悄悄替换；旧记录使用原内容快照", async () => {
  const r = await start(),
    old = await store.readLearningSession(a, r.id);
  await assert.rejects(
    () =>
      db.query(
        "INSERT INTO teaching_snapshots SELECT repeat('f',64),unit_id,unit_version,dataset_id,dataset_version,rubric_id,rubric_version,rules_version,content,created_at FROM teaching_snapshots WHERE id=$1",
        [old.snapshotHash],
      ),
    (e: unknown) => e instanceof Error && "code" in e && e.code === "23505",
  );
  const newer = await loadLearningContent("quant-cost");
  newer.unit.version = "test-new";
  newer.lesson = "新内容不能改写旧记录";
  await db.query(
    "INSERT INTO teaching_snapshots(id,unit_id,unit_version,dataset_id,dataset_version,rubric_id,rubric_version,rules_version,content) VALUES(repeat('e',64),'quant-cost','test-new',$1,$2,$3,$4,$5,$6)",
    [
      newer.dataset.id,
      newer.dataset.version,
      newer.assessment.id,
      newer.assessment.version,
      newer.rulesVersion,
      JSON.stringify(newer),
    ],
  );
  assert.deepEqual(
    (await store.readLearningSession(a, r.id)).content,
    old.content,
  );
});

test("代码草稿与运行分开保存，来源始终为浏览器报告；重试和新请求不重复一次运行", async () => {
  const s = await start(),
    d = blankDraft();
  d.code = initialCodeDraft();
  d.stage = "practice";
  const saved = await send({
    type: "save",
    id: s.id,
    revision: s.revision,
    draft: d,
  });
  let detail = await store.readLearningSession(a, s.id);
  assert.equal(detail.draft.code?.language, "sql");
  assert.equal(detail.codeRuns.length, 0);
  const report: ExperimentPayload = {
    executionId: randomUUID(),
    language: "sql",
    environmentId: environmentIds.sql,
    code: d.code.sql,
    datasetHash: detail.content.experimentDataset!.sha256,
    status: "completed",
    output: {
      kind: "table",
      fields: ["strategy", "net_bps"],
      rows: [
        ["A", "1080"],
        ["B", "1020"],
      ],
      truncated: false,
    },
    message: "",
    elapsedMs: 20,
  };
  const op: LearningOperation = {
      type: "save-code-run",
      id: s.id,
      revision: saved.revision,
      draft: d,
      report,
    },
    requestId = randomUUID();
  const first = await send(op, a, requestId),
    replay = await send(op, a, requestId);
  assert.deepEqual(replay, first);
  const again = await send({ ...op, revision: first.revision });
  assert.equal(again.recordId, first.recordId);
  d.code.sql = "SELECT 42";
  await send({ type: "save", id: s.id, revision: again.revision, draft: d });
  detail = await store.readLearningSession(a, s.id);
  assert.equal(detail.codeRuns.length, 1);
  assert.equal(detail.codeRuns[0].report.code, report.code);
  assert.equal(detail.codeRuns[0].provenance, "client_reported");
  assert.equal(detail.draft.code?.sql, "SELECT 42");
  assert.equal(
    detail.codeRuns[0].codeHash,
    createHash("sha256").update(report.code).digest("hex"),
  );
  assert.equal(detail.codeRuns[0].dataset.sha256, report.datasetHash);
});
test("代码运行拒绝伪造数据版本、认证字段和错误环境；事务不部分更新草稿", async () => {
  const s = await start(),
    detail = await store.readLearningSession(a, s.id),
    draft = blankDraft();
  draft.code = initialCodeDraft();
  const report: ExperimentPayload = {
    executionId: randomUUID(),
    language: "python",
    environmentId: environmentIds.python,
    code: "print(42)",
    datasetHash: "a".repeat(64),
    status: "completed",
    output: { kind: "text", text: "42", truncated: false },
    message: "",
    elapsedMs: 20,
  };
  const op: LearningOperation = {
    type: "save-code-run",
    id: s.id,
    revision: s.revision,
    draft,
    report,
  };
  await rejects(() => send(op), "EXPERIMENT_DATA_CHANGED");
  const unchanged = await store.readLearningSession(a, s.id);
  assert.equal(unchanged.revision, s.revision);
  assert.equal(unchanged.draft.code, undefined);
  const good = {
    ...op,
    report: {
      ...report,
      datasetHash: detail.content.experimentDataset!.sha256,
    },
  };
  await rejects(
    () =>
      store.mutateLearning(a, {
        requestId: randomUUID(),
        operation: { ...good, report: { ...good.report, verified: true } },
      }),
    "INVALID_LEARNING_INPUT",
  );
  await rejects(
    () =>
      store.mutateLearning(a, {
        requestId: randomUUID(),
        operation: {
          ...good,
          report: { ...good.report, environmentId: environmentIds.sql },
        },
      }),
    "INVALID_LEARNING_INPUT",
  );
  await rejects(
    () =>
      store.mutateLearning(a, {
        requestId: randomUUID(),
        operation: {
          ...good,
          report: {
            ...good.report,
            output: {
              kind: "text",
              text: "中".repeat(30000),
              truncated: false,
            },
          },
        },
      }),
    "INVALID_LEARNING_INPUT",
  );
  const sales = await start("sales-discovery");
  await rejects(
    () => send({ ...op, id: sales.id, revision: sales.revision }),
    "NO_CODE_ACTIVITY",
  );
});
test("代码运行归属、归档和执行ID不可变；旧草稿无需迁移可读取", async () => {
  const s = await start(),
    detail = await store.readLearningSession(a, s.id),
    draft = blankDraft();
  assert.equal(detail.draft.code, undefined);
  const report: ExperimentPayload = {
    executionId: randomUUID(),
    language: "python",
    environmentId: environmentIds.python,
    code: "while True: pass",
    datasetHash: detail.content.experimentDataset!.sha256,
    status: "timed_out",
    output: null,
    message: "超过5秒",
    elapsedMs: 5001,
  };
  const op: LearningOperation = {
    type: "save-code-run",
    id: s.id,
    revision: s.revision,
    draft,
    report,
  };
  await rejects(() => send(op, b), "NOT_FOUND");
  const first = await send(op);
  await rejects(
    () =>
      send({
        ...op,
        revision: first.revision,
        report: { ...report, code: "print(7)" },
      }),
    "EXECUTION_REUSED",
  );
  const archived = await send({
    type: "archive",
    id: s.id,
    revision: first.revision,
    archived: true,
  });
  await rejects(
    () => send({ ...op, revision: archived.revision }),
    "SESSION_ARCHIVED",
  );
  const restored = await send({
    type: "archive",
    id: s.id,
    revision: archived.revision,
    archived: false,
  });
  await rejects(
    () => send({ ...op, revision: first.revision }),
    "REVISION_CONFLICT",
  );
  const reopened = await store.readLearningSession(a, s.id);
  assert.equal(reopened.revision, restored.revision);
  assert.equal(reopened.codeRuns[0].report.status, "timed_out");
});
test("实验输出结构、状态与字节限制不依赖客户端标记", () => {
  const common = {
    executionId: randomUUID(),
    language: "sql",
    environmentId: environmentIds.sql,
    code: "SELECT 1",
    datasetHash: "f".repeat(64),
    status: "completed",
    message: "",
    elapsedMs: 3,
  };
  assert.equal(
    experimentPayloadSchema.safeParse({
      ...common,
      output: {
        kind: "table",
        fields: ["x"],
        rows: [["1", "2"]],
        truncated: false,
      },
    }).success,
    false,
  );
  assert.equal(
    experimentPayloadSchema.safeParse({
      ...common,
      status: "stopped",
      output: { kind: "table", fields: ["x"], rows: [["1"]], truncated: false },
    }).success,
    false,
  );
  assert.equal(
    experimentPayloadSchema.safeParse({
      ...common,
      output: {
        kind: "table",
        fields: ["x"],
        rows: Array.from({ length: 101 }, () => ["1"]),
        truncated: true,
      },
    }).success,
    false,
  );
});

async function noteFixture(
  unit: "quant-cost" | "sales-discovery" = "sales-discovery",
) {
  const knowledge = await import("../src/lib/knowledge/store"),
    notes = await import("../src/lib/learning/note-store");
  const domainId = randomUUID();
  await knowledge.mutateKnowledge(a, {
    requestId: randomUUID(),
    operation: {
      type: "domain.create",
      data: { id: domainId, title: "成果笔记合成领域", description: "" },
    },
  });
  const s = await start(unit),
    draft = {
      ...blankDraft(),
      answers: {
        baseline:
          "原答：```\n<script>window.noteExecuted=true</script>\n```\n$$a^2$$",
        interpretation: "未选中的其他阶段草稿",
      },
    };
  await send({
    type: "submit",
    id: s.id,
    revision: s.revision,
    stage: "start",
    draft,
  });
  const detail = await store.readLearningSession(a, s.id);
  const command = {
    requestId: randomUUID(),
    nodeId: randomUUID(),
    noteId: randomUUID(),
    domainId,
    title: "我的独立成果笔记",
    formatVersion: 1 as const,
    items: [
      {
        kind: "submission" as const,
        id: detail.submissionsList[0].id,
        sourceId: randomUUID(),
      },
    ],
  };
  return { knowledge, notes, s, detail, command };
}
test("成果笔记：预览与来源确定、独立编辑、归档仍可回查、重试不多建、删除不复活", async () => {
  const { knowledge, notes, s, detail, command: c } = await noteFixture();
  const preview = await notes.learningNote(
    a,
    s.id,
    { mode: "preview", command: c },
    "http://127.0.0.1:3210",
  );
  assert.equal(preview.mode, "preview");
  assert.ok("node" in preview && preview.node.note.body.includes("````text"));
  if (!("node" in preview)) throw Error("Expected preview");
  assert.ok(!preview.node.note.body.includes("未选中的其他阶段草稿"));
  assert.ok(preview.node.note.body.includes(detail.snapshotHash));
  assert.ok(
    preview.node.sources[0].url.includes(
      `/learn/session/${s.id}?evidence=submission%3A${detail.submissionsList[0].id}#outcome`,
    ),
  );
  assert.ok(
    preview.node.sources[0].locator.includes(detail.submissionsList[0].id),
  );
  const created = await notes.learningNote(
    a,
    s.id,
    { mode: "create", command: c },
    "http://127.0.0.1:3210",
  );
  assert.equal("id" in created && created.id, c.nodeId);
  assert.deepEqual(
    await notes.learningNote(
      a,
      s.id,
      { mode: "create", command: c },
      "http://127.0.0.1:3210",
    ),
    created,
  );
  const note = await knowledge.readNode(a, c.nodeId);
  assert.equal(note.note.body, preview.node.note.body);
  await knowledge.mutateKnowledge(a, {
    requestId: randomUUID(),
    operation: {
      type: "node.update",
      revision: note.revision,
      data: {
        ...knowledge.portableNode(note),
        note: { ...note.note, body: "独立修改" },
      },
    },
  });
  assert.deepEqual(
    (await store.readLearningSession(a, s.id)).submissionsList,
    detail.submissionsList,
  );
  await send({
    type: "archive",
    id: s.id,
    revision: detail.revision,
    archived: true,
  });
  assert.equal((await knowledge.readNode(a, c.nodeId)).note.body, "独立修改");
  assert.equal(
    (
      await notes.learningNote(
        a,
        s.id,
        { mode: "preview", command: c },
        "http://127.0.0.1:3210",
      )
    ).mode,
    "preview",
  );
  await knowledge.mutateKnowledge(a, {
    requestId: randomUUID(),
    operation: { type: "node.delete", id: c.nodeId, revision: 2 },
  });
  await rejects(
    () =>
      notes.learningNote(
        a,
        s.id,
        { mode: "create", command: c },
        "http://127.0.0.1:3210",
      ),
    "NOTE_DELETED",
  );
  await rejects(() => knowledge.readNode(a, c.nodeId), "NOT_FOUND");
});
test("成果笔记：跨账号/跨记录/跨领域和伪造正文拒绝，混合无效选择不部分写入", async () => {
  const { knowledge, notes, s, command: c } = await noteFixture();
  const body = { mode: "create", command: c };
  await rejects(
    () => notes.learningNote(b, s.id, body, "http://127.0.0.1:3210"),
    "NOT_FOUND",
  );
  const other = await start();
  await rejects(
    () => notes.learningNote(a, other.id, body, "http://127.0.0.1:3210"),
    "SOURCE_NOT_FOUND",
  );
  const foreignDomain = randomUUID();
  await knowledge.mutateKnowledge(b, {
    requestId: randomUUID(),
    operation: {
      type: "domain.create",
      data: { id: foreignDomain, title: "另一账号领域", description: "" },
    },
  });
  await rejects(
    () =>
      notes.learningNote(
        a,
        s.id,
        { mode: "preview", command: { ...c, domainId: foreignDomain } },
        "http://127.0.0.1:3210",
      ),
    "DOMAIN_NOT_FOUND",
  );
  await assert.rejects(() =>
    notes.learningNote(
      a,
      s.id,
      { ...body, command: { ...c, domainId: foreignDomain } },
      "http://127.0.0.1:3210",
    ),
  );
  await rejects(
    () =>
      notes.learningNote(
        a,
        s.id,
        { ...body, command: { ...c, body: "伪造正文" } },
        "http://127.0.0.1:3210",
      ),
    "INVALID_INPUT",
  );
  await rejects(
    () =>
      notes.learningNote(
        a,
        s.id,
        {
          ...body,
          command: {
            ...c,
            items: [
              ...c.items,
              { kind: "code", id: randomUUID(), sourceId: randomUUID() },
            ],
          },
        },
        "http://127.0.0.1:3210",
      ),
    "SOURCE_NOT_FOUND",
  );
  await rejects(() => knowledge.readNode(a, c.nodeId), "NOT_FOUND");
});
test("成果笔记：固定计算与浏览器报告保持版本和含义；超大输出拒绝，不静默截断", async () => {
  const {
    knowledge,
    notes,
    s,
    detail,
    command: c,
  } = await noteFixture("quant-cost");
  const d = { ...blankDraft(), stage: "practice" as const };
  const run = await send({
    type: "run",
    id: s.id,
    revision: detail.revision,
    draft: d,
  });
  const report: ExperimentPayload = {
    executionId: randomUUID(),
    language: "python",
    environmentId: environmentIds.python,
    code: "print('synthetic')",
    datasetHash: detail.content.experimentDataset!.sha256,
    status: "completed",
    output: { kind: "text", text: "synthetic", truncated: true },
    message: "合成验收输出",
    elapsedMs: 10,
  };
  await send({
    type: "save-code-run",
    id: s.id,
    revision: run.revision,
    draft: d,
    report,
  });
  const full = await store.readLearningSession(a, s.id);
  const cmd = {
    ...c,
    items: [
      {
        kind: "calculation" as const,
        id: full.runs[0].id,
        sourceId: randomUUID(),
      },
      {
        kind: "code" as const,
        id: full.codeRuns[0].id,
        sourceId: randomUUID(),
      },
    ],
  };
  const p = await notes.learningNote(
    a,
    s.id,
    { mode: "preview", command: cmd },
    "http://127.0.0.1:3210",
  );
  if (!("node" in p)) throw Error("Expected preview");
  assert.ok(p.node.note.body.includes("client_reported"));
  assert.ok(p.node.note.body.includes("原运行已标记输出截断"));
  assert.ok(
    p.node.note.body.includes(report.environmentId.replaceAll(".", "\\.")),
  );
  assert.ok(p.node.note.body.includes(full.runs[0].result.rulesVersion));
  await notes.learningNote(
    a,
    s.id,
    { mode: "create", command: cmd },
    "http://127.0.0.1:3210",
  );
  assert.equal((await knowledge.readNode(a, c.nodeId)).sources.length, 2);
  await send({
    type: "save-code-run",
    id: s.id,
    revision: full.revision,
    draft: d,
    report: {
      ...report,
      executionId: randomUUID(),
      output: { kind: "text", text: "x".repeat(52000), truncated: false },
    },
  });
  const later = await store.readLearningSession(a, s.id),
    large = {
      ...c,
      requestId: randomUUID(),
      nodeId: randomUUID(),
      noteId: randomUUID(),
      items: [
        { kind: "code", id: later.codeRuns.at(-1)!.id, sourceId: randomUUID() },
      ],
    };
  await rejects(
    () =>
      notes.learningNote(
        a,
        s.id,
        { mode: "create", command: large },
        "http://127.0.0.1:3210",
      ),
    "NOTE_TOO_LARGE",
  );
  await rejects(() => knowledge.readNode(a, large.nodeId), "NOT_FOUND");
});
