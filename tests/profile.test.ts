import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import { migrate } from "../scripts/migrate";
import { closeTestDatabase, assertTestDatabase } from "./database-cleanup";
const original = process.env.DATABASE_URL!;
const dbName = `learning_test_${randomUUID().replaceAll("-", "")}`;
const admin = new Pool({ connectionString: original });
let pool: Pool;
let profiles: typeof import("../src/lib/profiles");
let createAuth: (typeof import("../src/lib/auth"))["createAuth"];
let userA: string, userB: string;
const email = `a-${randomUUID()}@example.test`;
const password = `T-${randomUUID()}-pass`;
before(async () => {
  await admin.query(`CREATE DATABASE "${dbName}"`);
  const url = new URL(original);
  url.pathname = `/${dbName}`;
  process.env.DATABASE_URL = url.toString();
  pool = (await import("../src/lib/db")).pool;
  await assertTestDatabase(pool, dbName);
  await migrate(pool);
  ({ createAuth } = await import("../src/lib/auth"));
  profiles = await import("../src/lib/profiles");
  const identity = createAuth(true);
  userA = (
    await identity.api.signUpEmail({
      body: { name: "测试甲", email, password },
    })
  ).user.id;
  userB = (
    await identity.api.signUpEmail({
      body: {
        name: "测试乙",
        email: `b-${randomUUID()}@example.test`,
        password,
      },
    })
  ).user.id;
});
after(async () => {
  await closeTestDatabase(admin, pool, dbName);
  await admin.end();
});
test("账号隔离、幂等保存、修订与迁移不丢数据", async () => {
  const { emptyProfile } = await import("../src/lib/profile-schema");
  const input = {
    revision: 0,
    requestId: randomUUID(),
    profile: {
      ...emptyProfile,
      background: "销售，同时学习量化",
      goal: {
        id: null,
        topic: "财报",
        outcome: "解释收入结构",
        familiarity: null,
      },
    },
  };
  const first = await profiles.writeProfile(userA, input);
  assert.equal(first.revision, 1);
  assert.equal(first.profile.goal.familiarity, null);
  assert.deepEqual(await profiles.writeProfile(userA, input), first);
  assert.equal((await profiles.readProfile(userB)).revision, 0);
  assert.equal(
    Number(
      (
        await pool.query(
          "SELECT count(*) FROM profile_revisions WHERE user_id=$1",
          [userA],
        )
      ).rows[0].count,
    ),
    1,
  );
  await assert.rejects(
    () => profiles.writeProfile(userA, { ...input, requestId: randomUUID() }),
    (e: unknown) =>
      e instanceof profiles.ProfileError && e.code === "REVISION_CONFLICT",
  );
  await assert.rejects(
    () =>
      profiles.writeProfile(userB, {
        ...input,
        requestId: randomUUID(),
        profile: first.profile,
      }),
    (e: unknown) => e instanceof profiles.ProfileError && e.status === 403,
  );
  await assert.rejects(
    () =>
      profiles.writeProfile(userA, {
        ...input,
        profile: { ...input.profile, background: "changed" },
      }),
    (e: unknown) =>
      e instanceof profiles.ProfileError && e.code === "REQUEST_REUSED",
  );
  await assert.rejects(
    () => profiles.writeProfile(userA, { ...input, userId: userB }),
    (e: unknown) => e instanceof profiles.ProfileError && e.status === 400,
  );
  await migrate(pool);
  assert.deepEqual(await profiles.readProfile(userA), first);
  const second = await profiles.writeProfile(userA, {
    revision: 1,
    requestId: randomUUID(),
    profile: { ...first.profile, background: "纠正后的背景" },
  });
  assert.equal(second.revision, 2);
  assert.equal(second.profile.goal.id, first.profile.goal.id);
});
test("登录、注销、关闭公众注册与 HTTP 数据归属", async () => {
  const { auth } = await import("../src/lib/auth");
  await assert.rejects(() =>
    auth.api.signUpEmail({
      body: { name: "禁止公开注册", email: "denied@example.test", password },
    }),
  );
  const response = await auth.api.signInEmail({
    body: { email, password },
    asResponse: true,
  });
  assert.equal(response.status, 200);
  const cookie = response.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
  assert.ok(cookie);
  const { GET, PUT } = await import("../src/app/api/profile/route");
  const request = (method: string, body?: unknown) =>
    new Request(`${process.env.BETTER_AUTH_URL}/api/profile`, {
      method,
      headers: {
        cookie,
        origin: process.env.BETTER_AUTH_URL!,
        "content-type": "application/json",
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  assert.equal(
    (await GET(new Request("http://127.0.0.1:3210/api/profile"))).status,
    401,
  );
  const own = await (await GET(request("GET"))).json();
  assert.equal(own.profile.background, "纠正后的背景");
  const csrf = await PUT(
    new Request(`${process.env.BETTER_AUTH_URL}/api/profile`, {
      method: "PUT",
      headers: {
        cookie,
        origin: "https://untrusted.example",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        revision: own.revision,
        requestId: randomUUID(),
        profile: own.profile,
      }),
    }),
  );
  assert.equal(csrf.status, 403);
  const denied = await PUT(
    request("PUT", {
      revision: own.revision,
      requestId: randomUUID(),
      profile: own.profile,
      userId: userB,
    }),
  );
  assert.equal(denied.status, 400);
  const { POST: importProfile } =
    await import("../src/app/api/profile/import/route");
  const bad = await importProfile(
    request("POST", {
      revision: own.revision,
      requestId: randomUUID(),
      data: { format: "wrong" },
    }),
  );
  assert.equal(bad.status, 400);
  assert.equal((await profiles.readProfile(userA)).revision, own.revision);
  const { GET: exportProfile } =
    await import("../src/app/api/profile/export/route");
  const exported = await (await exportProfile(request("GET"))).json();
  assert.equal(exported.profile.goal.id, null);
  assert.equal(exported.version, 2);
  assert.equal("password" in exported, false);
  const imported = await importProfile(
    request("POST", {
      revision: own.revision,
      requestId: randomUUID(),
      data: exported,
    }),
  );
  assert.equal(imported.status, 200);
  const {
    workExperience,
    learningMode,
    learningIntent,
    onboardingStep,
    onboardingCompleted,
    ...legacy
  } = exported.profile;
  legacy.entry = "materials";
  const legacyImport = await importProfile(
    request("POST", {
      revision: own.revision + 1,
      requestId: randomUUID(),
      data: { ...exported, version: 1, profile: legacy },
    }),
  );
  assert.equal(legacyImport.status, 200);
  const upgraded = await profiles.readProfile(userA);
  assert.equal(upgraded.profile.background, legacy.background);
  assert.equal(upgraded.profile.goal.id, own.profile.goal.id);
  assert.equal(upgraded.profile.workExperience, null);
  assert.equal(upgraded.profile.learningMode, null);
  assert.equal(upgraded.profile.onboardingCompleted, true);
  assert.equal((await profiles.readProfile(userB)).revision, 0);
  await auth.api.signOut({ headers: new Headers({ cookie }) });
  assert.equal((await GET(request("GET"))).status, 401);
});

test("并发首存只有一个修订成功，另一提交明确冲突", async () => {
  const { emptyProfile } = await import("../src/lib/profile-schema");
  const results = await Promise.allSettled(
    ["方案甲", "方案乙"].map((background) =>
      profiles.writeProfile(userB, {
        revision: 0,
        requestId: randomUUID(),
        profile: { ...emptyProfile, background },
      }),
    ),
  );
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  const rejected = results.find((r) => r.status === "rejected");
  assert.ok(rejected?.status === "rejected");
  assert.equal(rejected.reason.code, "REVISION_CONFLICT");
  assert.equal((await profiles.readProfile(userB)).revision, 1);
});

test("引导未知、进度、完成校验与自由目的真实保存", async () => {
  const { emptyProfile } = await import("../src/lib/profile-schema");
  const identity = createAuth(true);
  const user = (
    await identity.api.signUpEmail({
      body: {
        name: "引导校验",
        email: `flow-${randomUUID()}@example.test`,
        password,
      },
    })
  ).user.id;
  const unknown = await profiles.writeProfile(user, {
    revision: 0,
    requestId: randomUUID(),
    profile: { ...emptyProfile, onboardingStep: 2 },
  });
  assert.equal(unknown.profile.entry, null);
  assert.equal(unknown.profile.workExperience, null);
  assert.equal(unknown.profile.learningMode, null);
  assert.equal(unknown.profile.goal.familiarity, null);
  assert.equal((await profiles.readProfile(user)).profile.onboardingStep, 2);
  for (const patch of [
    { onboardingCompleted: true },
    { workExperience: "fake" },
    { learningMode: "light", learningIntent: "冲突输入" },
  ]) {
    await assert.rejects(
      () =>
        profiles.writeProfile(user, {
          revision: 1,
          requestId: randomUUID(),
          profile: { ...unknown.profile, ...patch },
        }),
      (error: unknown) =>
        error instanceof profiles.ProfileError && error.status === 400,
    );
  }
  assert.equal((await profiles.readProfile(user)).revision, 1);
  const complete = await profiles.writeProfile(user, {
    revision: 1,
    requestId: randomUUID(),
    profile: {
      ...unknown.profile,
      workExperience: "3-5",
      learningIntent: "学习新的领域",
      onboardingStep: 3,
      onboardingCompleted: true,
    },
  });
  assert.deepEqual(await profiles.readProfile(user), complete);
});

test("003 升级保留旧画像、目标、历史修订并可重复执行", async () => {
  const name = `learning_upgrade_${randomUUID().replaceAll("-", "")}`;
  await admin.query(`CREATE DATABASE "${name}"`);
  const url = new URL(original);
  url.pathname = `/${name}`;
  const old = new Pool({ connectionString: url.toString() });
  try {
    await assertTestDatabase(old, name);
    await old.query(
      "CREATE TABLE schema_migrations(name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())",
    );
    for (const file of ["001_auth.sql", "002_profiles.sql"]) {
      const sql = await readFile(`migrations/${file}`, "utf8");
      await old.query(sql);
      await old.query(
        "INSERT INTO schema_migrations(name,checksum) VALUES($1,$2)",
        [file, createHash("sha256").update(sql).digest("hex")],
      );
    }
    const owner = randomUUID(),
      goalId = randomUUID();
    await old.query(
      'INSERT INTO "user"(id,name,email,"emailVerified","createdAt","updatedAt") VALUES($1,$2,$3,false,now(),now())',
      [owner, "旧版合成用户", `${owner}@example.test`],
    );
    await old.query(
      "INSERT INTO learning_goals(id,user_id,topic,outcome) VALUES($1,$2,'保留的旧目标','保留的成果')",
      [goalId, owner],
    );
    await old.query(
      "INSERT INTO learner_profiles(user_id,entry,background,current_goal_id,revision) VALUES($1,'materials','旧版工作背景',$2,7)",
      [owner, goalId],
    );
    await old.query(
      "INSERT INTO profile_revisions(user_id,revision,snapshot) VALUES($1,7,$2)",
      [owner, JSON.stringify({ original: "历史自述，不改写" })],
    );
    await migrate(old);
    const row = (
      await old.query("SELECT * FROM learner_profiles WHERE user_id=$1", [
        owner,
      ])
    ).rows[0];
    assert.equal(row.background, "旧版工作背景");
    assert.equal(row.entry, "materials");
    assert.equal(row.current_goal_id, goalId);
    assert.equal(row.revision, 7);
    assert.equal(row.work_experience, null);
    assert.equal(row.learning_mode, null);
    assert.equal(row.onboarding_completed, true);
    assert.equal(row.onboarding_step, 3);
    assert.deepEqual(
      (
        await old.query(
          "SELECT snapshot FROM profile_revisions WHERE user_id=$1",
          [owner],
        )
      ).rows[0].snapshot,
      { original: "历史自述，不改写" },
    );
    await migrate(old);
    assert.deepEqual(
      (
        await old.query("SELECT * FROM learner_profiles WHERE user_id=$1", [
          owner,
        ])
      ).rows[0],
      row,
    );
  } finally {
    await closeTestDatabase(admin, old, name);
  }
});
