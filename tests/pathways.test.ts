import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import { migrate } from "../scripts/migrate";
import { assertTestDatabase, closeTestDatabase } from "./database-cleanup";
import { readPathway, pathTemplates, planFromPathway } from "../src/lib/pathways/catalog";
import { matchPathway } from "../src/lib/pathways/match";
import { emptyProfile } from "../src/lib/profile-schema";
import { inspectRoute } from "../src/lib/routes/inspect";
import { unitIds, publicUnitIds } from "../src/lib/learning/units";
import {
  loadLearningContent,
  publicContent,
  contentHash,
} from "../src/lib/learning/content";
import {
  blankDraft,
  snapshotSchema,
  type LearningOperation,
} from "../src/lib/learning/schema";
const original = process.env.DATABASE_URL!,
  admin = new Pool({ connectionString: original }),
  name = `learning_test_${randomUUID().replaceAll("-", "")}`,
  a = randomUUID(),
  b = randomUUID();
let db: Pool,
  routes: typeof import("../src/lib/routes/store"),
  learning: typeof import("../src/lib/learning/store"),
  tutor: typeof import("../src/lib/tutor/store");
before(async () => {
  await admin.query(`CREATE DATABASE "${name}"`);
  const url = new URL(original);
  url.pathname = `/${name}`;
  process.env.DATABASE_URL = url.toString();
  db = (await import("../src/lib/db")).pool;
  await assertTestDatabase(db, name);
  await migrate(db);
  await migrate(db);
  routes = await import("../src/lib/routes/store");
  learning = await import("../src/lib/learning/store");
  tutor = await import("../src/lib/tutor/store");
  for (const user of [a, b])
    await db.query(
      'INSERT INTO "user"(id,name,email,"emailVerified","createdAt","updatedAt") VALUES($1,\'路线试学合成用户\',$2,true,now(),now())',
      [user, `${user}@example.test`],
    );
});
after(async () => {
  await closeTestDatabase(admin, db, name);
  await admin.end();
});
const send = (operation: LearningOperation, user = a) =>
  learning.mutateLearning(user, { requestId: randomUUID(), operation });
const adopt = (templateId = "ai-systems", id = randomUUID()) => ({
  requestId: randomUUID(),
  operation: {
    type: "adopt" as const,
    id,
    templateId,
    templateVersion: "1.1.0" as const,
    goalId: null,
    goalFingerprint: null,
    acknowledgeExploration: true as const,
  },
});
const rejects = (fn: () => Promise<unknown>, code: string) =>
  assert.rejects(
    fn,
    (e: unknown) => e instanceof Error && "code" in e && e.code === code,
  );
test("所有公开主题均有正文、练习、变式和可核查材料；参考答案不泄露到初始正文", async () => {
  assert.equal(unitIds.length, 12);
  for (const id of publicUnitIds) {
    const s = await loadLearningContent(id),
      p = publicContent(s);
    assert.match(p.lesson, /具体例子/);
    assert.ok(
      p.unit.goals.length && p.assessment.criteria.length && p.materials.length,
    );
    assert.ok(p.assessment.transfer.prompt);
    assert.ok(!JSON.stringify(p).includes(s.assessment.transfer.reference));
    assert.ok(!JSON.stringify(p).includes(s.unit.activities[0].hints[1].text));
  }
});
test("8条候选路线覆盖既有12单元，学习和检验均有材料与产出；先修不伪称必要", async () => {
  const paths = await Promise.all(pathTemplates.map(async p=>(await readPathway(p.id))!));
  assert.equal(paths.length, 8);
  assert.deepEqual(
    [...new Set(paths.flatMap((p) => p.lessons.map((u) => u.id)))].sort(),
    [...unitIds].sort(),
  );
  for (const p of paths) {
    const plan = await planFromPathway(p.id, randomUUID(), null);
    const r = inspectRoute(plan, { currentGoal: null, notes: [] });
    assert.equal(r.readiness, "structure_ready", JSON.stringify(r.gaps));
    assert.ok(plan.relations.every((r) => r.kind === "recommended"));
  }
});
test("匹配只解释主题命中，不按职位年限推断能力；未知和未覆盖都不假装匹配", async () => {
  const paths = await Promise.all(pathTemplates.map(async p=>(await readPathway(p.id))!));
  const sql = paths.find((p) => p.id === "sql-analysis")!;
  assert.equal(
    matchPathway(sql, {
      ...emptyProfile,
      background: "数据库专家",
      workExperience: "10+",
    }).matched,
    false,
  );
  assert.equal(
    matchPathway(sql, {
      ...emptyProfile,
      goal: { ...emptyProfile.goal, topic: "SQL行数与分析" },
    }).matched,
    true,
  );
  assert.equal(
    matchPathway(sql, {
      ...emptyProfile,
      goal: { ...emptyProfile.goal, topic: "管弦乐编曲" },
    }).matched,
    false,
  );
});
let routeId = "",
  attempt = "";
test("确认路线事务保存固定版本；原请求和不同标签重复确认都复用，同账号隔离", async () => {
  const command = adopt(),
    r = await routes.mutateRoute(a, command);
  routeId = r.id!;
  assert.deepEqual(await routes.mutateRoute(a, command), r);
  const concurrent = await Promise.all([
    routes.mutateRoute(a, adopt()),
    routes.mutateRoute(a, adopt()),
  ]);
  assert.ok(concurrent.every((x) => x.id === routeId));
  const d = await routes.readRoute(a, routeId, 1);
  assert.equal(d.plan.guidance?.templateId, "ai-systems");
  assert.equal(d.version, 1);
  assert.equal((await routes.readRoutes(a)).routes.length, 1);
  await rejects(() => routes.readRoute(b, routeId, 1), "NOT_FOUND");
  await rejects(
    () =>
      routes.mutateRoute(a, {
        ...adopt(),
        operation: { ...adopt().operation, templateVersion: "9" },
      }),
    "INVALID_INPUT",
  );
});
test("路线进入第一节并复用已存在尝试；拒绝越权和不在路线里的单元", async () => {
  const path = { routeId, version: 1 },
    op = {
      type: "start" as const,
      id: randomUUID(),
      unitId: "entity-identity" as const,
      goalId: null,
      acknowledgeInternal: true as const,
      path,
    };
  const r = await send(op);
  attempt = r.id;
  assert.equal((await send({ ...op, id: randomUUID() })).id, attempt);
  await rejects(() => send({ ...op, id: randomUUID() }, b), "PATH_NOT_FOUND");
  await rejects(
    () => send({ ...op, id: randomUUID(), unitId: "data-grain" }),
    "PATH_CONTENT_CHANGED",
  );
  assert.deepEqual((await learning.readLearningSession(a, attempt)).path, path);
});
test("公共单元保存原答、提示、变式、自评并读回；不自动开放模型或代码", async () => {
  let d = await learning.readLearningSession(a, attempt);
  await send({
    type: "submit",
    id: attempt,
    revision: d.revision,
    stage: "practice",
    draft: {
      ...blankDraft(),
      stage: "practice",
      answers: {
        interpretation:
          "先确认对象层次，再检查标识的来源与有效时间；名称是候选线索。",
      },
    },
  });
  d = await learning.readLearningSession(a, attempt);
  await send({
    type: "help",
    id: attempt,
    revision: d.revision,
    helpId: "practice-reference",
  });
  d = await learning.readLearningSession(a, attempt);
  assert.equal(d.help[0].kind, "reference");
  await send({
    type: "submit",
    id: attempt,
    revision: d.revision,
    stage: "transfer",
    draft: {
      ...d.draft,
      stage: "transfer",
      answers: {
        ...d.draft.answers,
        reasoning:
          "历史订单归属保留事件时主体，查合并生效和承接规则，未确认不迁移。",
      },
    },
  });
  d = await learning.readLearningSession(a, attempt);
  assert.equal(d.submissionsList.length, 2);
  assert.deepEqual(d.submittedStages?.sort(), ["practice", "transfer"]);
  assert.ok(
    d.submissionsList.at(-1)!.assistance.helpIds.includes("practice-reference"),
  );
  await send({
    type: "self-review",
    id: attempt,
    revision: d.revision,
    submissionId: d.submissionsList.at(-1)!.id,
    criterionId: d.content.assessment.criteria[0].id,
    level: 1,
    basis: "还需要核对主体继承规则",
    supersedesId: null,
  });
  assert.equal(
    (await learning.readLearningSession(a, attempt)).selfReviews.length,
    1,
  );
  assert.deepEqual(await tutor.exportTutorRecords(a, attempt), []);
  await rejects(
    () => tutor.tutorCatalog(a, attempt, "practice"),
    "TUTOR_SCOPE",
  );
  await rejects(
    async () =>
      send({
        type: "run",
        id: attempt,
        revision: (await learning.readLearningSession(a, attempt)).revision,
        draft: d.draft,
      }),
    "NO_CALCULATION",
  );
});
test("归档不另建路线尝试；删除计划后原答仍可找回，旧请求不能复活计划", async () => {
  let d = await learning.readLearningSession(a, attempt);
  await send({
    type: "archive",
    id: attempt,
    revision: d.revision,
    archived: true,
  });
  await rejects(
    () =>
      send({
        type: "start",
        id: randomUUID(),
        unitId: "entity-identity",
        goalId: null,
        acknowledgeInternal: true,
        path: { routeId, version: 1 },
      }),
    "PATH_ATTEMPT_ARCHIVED",
  );
  const r = await routes.readRoute(a, routeId, 1);
  await routes.mutateRoute(a, {
    requestId: randomUUID(),
    operation: { type: "delete", id: routeId, revision: r.revision },
  });
  assert.equal(
    (await learning.readLearningSession(a, attempt)).submissionsList.length,
    2,
  );
  await rejects(
    () =>
      send({
        type: "start",
        id: randomUUID(),
        unitId: "agent-boundary",
        goalId: null,
        acknowledgeInternal: true,
        path: { routeId, version: 1 },
      }),
    "PATH_NOT_FOUND",
  );
});
test("正文更新后旧内容与作答仍按原版读回，新尝试采用新版且评价和数据未变", async () => {
  const old = snapshotSchema.parse(
    JSON.parse(await readFile("content/library/v1/data-grain.json", "utf8")),
  );
  const current = await loadLearningContent("data-grain");
  assert.equal(old.unit.version, "1.0.0");
  assert.equal(current.unit.version, "1.1.0");
  assert.notEqual(current.lesson, old.lesson);
  assert.deepEqual(current.assessment, old.assessment);
  assert.deepEqual(current.dataset, old.dataset);
  assert.deepEqual(current.unit.activities, old.unit.activities);
  const oldId = randomUUID(),
    oldHash = contentHash(old);
  await db.query(
    "INSERT INTO teaching_snapshots(id,unit_id,unit_version,dataset_id,dataset_version,rubric_id,rubric_version,rules_version,content) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)",
    [
      oldHash,
      old.unit.id,
      old.unit.version,
      old.dataset.id,
      old.dataset.version,
      old.assessment.id,
      old.assessment.version,
      old.rulesVersion,
      JSON.stringify(old),
    ],
  );
  await db.query(
    "INSERT INTO learning_sessions(user_id,id,snapshot_id,revision,stage,draft) VALUES($1,$2,$3,1,'understand',$4)",
    [
      b,
      oldId,
      oldHash,
      JSON.stringify({
        ...blankDraft(),
        stage: "understand",
        answers: { baseline: "旧版起点原答" },
      }),
    ],
  );
  const start = await send(
    {
      type: "start",
      id: randomUUID(),
      unitId: "data-grain",
      goalId: null,
      acknowledgeInternal: true,
    },
    b,
  );
  const restored = await learning.readLearningSession(b, oldId);
  assert.equal(restored.content.unit.version, "1.0.0");
  assert.equal(restored.content.lesson, old.lesson);
  assert.equal(restored.draft.answers.baseline, "旧版起点原答");
  assert.equal(
    (await learning.readLearningSession(b, start.id)).content.lesson,
    current.lesson,
  );
  await rejects(() => learning.readLearningSession(a, oldId), "NOT_FOUND");
});
test("旧路线内容变化时拒绝静默开新课，确认新版不会误复用或覆盖旧路线", async () => {
  const oldPlan = await planFromPathway("quant-research", randomUUID(), null);
  oldPlan.guidance!.templateVersion = "1.0.0";
  for (const s of oldPlan.steps)
    if (s.learningTarget) s.learningTarget.unitVersion = "1.0.0";
  for (const m of oldPlan.materials)
    if (m.source.type === "external") m.source.version = "1.0.0";
  const saved = await routes.mutateRoute(b, {
    requestId: randomUUID(),
    operation: { type: "save", revision: 0, plan: oldPlan },
  });
  const confirmed = await routes.mutateRoute(b, {
    requestId: randomUUID(),
    operation: {
      type: "confirm",
      id: saved.id!,
      revision: saved.revision!,
      acknowledgeExploration: true,
    },
  });
  await rejects(
    () =>
      send(
        {
          type: "start",
          id: randomUUID(),
          unitId: "point-in-time",
          goalId: null,
          acknowledgeInternal: true,
          path: { routeId: saved.id!, version: confirmed.version! },
        },
        b,
      ),
    "PATH_CONTENT_CHANGED",
  );
  const stale = adopt("quant-research");
  await rejects(
    () =>
      routes.mutateRoute(b, {
        ...stale,
        operation: { ...stale.operation, templateVersion: "1.0.0" },
      }),
    "PATH_CHANGED",
  );
  const newer = await routes.mutateRoute(b, adopt("quant-research"));
  assert.notEqual(newer.id, saved.id);
  assert.equal(
    (await routes.readRoute(b, saved.id!, confirmed.version!)).plan.guidance
      ?.templateVersion,
    "1.0.0",
  );
  assert.equal(
    (await routes.readRoute(b, newer.id!, newer.version!)).plan.guidance
      ?.templateVersion,
    "1.1.0",
  );
});
