import { before, after, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { migrate } from "../scripts/migrate";
import { assertTestDatabase, closeTestDatabase } from "./database-cleanup";
const original = process.env.DATABASE_URL!;
const dbName = `learning_test_${randomUUID().replaceAll("-", "")}`;
const admin = new Pool({ connectionString: original });
let pool: Pool;
let store: typeof import("../src/lib/password-reset/store");
let registration: typeof import("../src/lib/registration/store");
let auth: ReturnType<(typeof import("../src/lib/auth"))["createAuth"]>;
let createAuth: (typeof import("../src/lib/auth"))["createAuth"];
const captured = new Map<string, string>();
const email = () => `${randomUUID()}@example.test`;
const oldPassword = `OldPassword-${randomUUID()}`;
const newPassword = `NewPassword-${randomUUID()}`;
before(async () => {
  await admin.query(`CREATE DATABASE "${dbName}"`);
  const url = new URL(original);
  url.pathname = `/${dbName}`;
  process.env.DATABASE_URL = url.toString();
  pool = (await import("../src/lib/db")).pool;
  await assertTestDatabase(pool, dbName);
  await migrate(pool);
  store = await import("../src/lib/password-reset/store");
  registration = await import("../src/lib/registration/store");
  ({ createAuth } = await import("../src/lib/auth"));
  auth = createAuth();
});
after(async () => {
  await closeTestDatabase(admin, pool, dbName);
  await admin.end();
});
async function send(address: string) {
  return store.sendResetCode(address, {
    deliver: async (to, code) => {
      captured.set(to, code);
    },
  });
}
async function account(address: string) {
  const created = await createAuth(true).api.signUpEmail({
    body: { name: "合成找回账号", email: address, password: oldPassword },
  });
  return created.user.id as string;
}
async function proof(address: string) {
  const result = await send(address);
  return {
    ...result,
    ...(await store.verifyResetCode(
      address,
      result.challenge,
      captured.get(address)!,
    )),
  };
}
async function mutate(challenge: string, fields: object) {
  await pool.query(
    "UPDATE verification SET value=(value::jsonb || $2::jsonb)::text WHERE value::jsonb->>'challenge'=$1",
    [challenge, JSON.stringify(fields)],
  );
}
async function state(challenge: string) {
  return JSON.parse(
    (
      await pool.query(
        "SELECT value FROM verification WHERE value::jsonb->>'challenge'=$1",
        [challenge],
      )
    ).rows[0].value,
  );
}
const passwordOf = (address: string) =>
  pool
    .query(
      'SELECT a.password FROM account a JOIN "user" u ON a."userId"=u.id WHERE u.email=$1 AND a."providerId"=$2',
      [address, "credential"],
    )
    .then((r) => r.rows[0]?.password as string | undefined);
test("未验证不能改密；无账号时不发信且响应与有账号同形", async () => {
  const address = email();
  await assert.rejects(
    () => store.resetPassword(address, "forged-ticket", newPassword),
    (e: any) => e.status === 403,
  );
  let delivered = 0;
  const missing = await store.sendResetCode(address, {
    deliver: async () => {
      delivered += 1;
    },
  });
  assert.equal(delivered, 0);
  assert.match(missing.challenge, /^[0-9a-f-]{36}$/);
  assert.ok(missing.expiresAt > Date.now());
  assert.ok(missing.resendAt > Date.now());
  assert.equal((await state(missing.challenge)).status, "sent");
  await assert.rejects(
    () => store.verifyResetCode(address, missing.challenge, "000000"),
    (e: any) => e.code === "CODE_INVALID",
  );
  const existing = email();
  await account(existing);
  const sent = await send(existing);
  assert.deepEqual(Object.keys(missing).sort(), Object.keys(sent).sort());
  await assert.rejects(
    () => store.verifyResetCode(existing, sent.challenge, "000000"),
    (e: any) => e.code === "CODE_INVALID",
  );
  assert.equal(
    (
      await pool.query('SELECT count(*)::int AS n FROM "user" WHERE email=$1', [
        address,
      ])
    ).rows[0].n,
    0,
  );
});
test("验证码摘要、重发间隔、错误次数与15分钟上限沿用注册规则", async () => {
  const address = email();
  await account(address);
  const sent = await send(address);
  const saved = await state(sent.challenge);
  assert.match(saved.codeHash, /^[a-f0-9]{64}$/);
  assert.notEqual(saved.codeHash, captured.get(address));
  await assert.rejects(
    () => send(address),
    (e: any) => e.status === 429 && e.retryAfter > 0,
  );
  const wrong = captured.get(address) === "000000" ? "000001" : "000000";
  for (let i = 0; i < 5; i++)
    await assert.rejects(
      () => store.verifyResetCode(address, sent.challenge, wrong),
      (e: any) => e.code === "CODE_INVALID",
    );
  assert.equal((await state(sent.challenge)).attempts, 5);
  await assert.rejects(
    () =>
      store.verifyResetCode(address, sent.challenge, captured.get(address)!),
    (e: any) => e.code === "CODE_LOCKED",
  );
  await mutate(sent.challenge, { sends: 5, resendAt: 0 });
  await assert.rejects(
    () => send(address),
    (e: any) => e.code === "SEND_LIMIT",
  );
});
test("验证码过期与重发替换后旧码失效，且不能跨邮箱使用", async () => {
  const address = email();
  await account(address);
  const sent = await send(address),
    oldCode = captured.get(address)!;
  await mutate(sent.challenge, { codeExpires: Date.now() - 1 });
  await assert.rejects(
    () => store.verifyResetCode(address, sent.challenge, oldCode),
    (e: any) => e.code === "CODE_EXPIRED",
  );
  await mutate(sent.challenge, { resendAt: 0 });
  const newer = await send(address);
  await assert.rejects(() =>
    store.verifyResetCode(address, sent.challenge, oldCode),
  );
  await assert.rejects(() =>
    store.verifyResetCode(email(), newer.challenge, captured.get(address)!),
  );
});
test("重置后旧密码失效、新密码可登录，账号ID与学习数据保留", async () => {
  const address = email(),
    userId = await account(address);
  const domainId = randomUUID();
  await pool.query(
    "INSERT INTO knowledge_domains(user_id,id,title) VALUES($1,$2,$3)",
    [userId, domainId, "合成领域"],
  );
  const before = await passwordOf(address);
  const p = await proof(address);
  assert.deepEqual(await store.resetPassword(address, p.ticket, newPassword), {
    ok: true,
  });
  const after = await passwordOf(address);
  assert.notEqual(after, before);
  assert.notEqual(after, newPassword);
  assert.match(after!, /^[a-f0-9]+:[a-f0-9]+$/);
  await assert.rejects(() =>
    auth.api.signInEmail({ body: { email: address, password: oldPassword } }),
  );
  const logged = await auth.api.signInEmail({
    body: { email: address, password: newPassword },
  });
  assert.equal(logged.user.id, userId);
  assert.equal(
    (
      await pool.query('SELECT count(*)::int AS n FROM "user" WHERE email=$1', [
        address,
      ])
    ).rows[0].n,
    1,
  );
  assert.equal(
    (
      await pool.query(
        "SELECT title FROM knowledge_domains WHERE user_id=$1 AND id=$2",
        [userId, domainId],
      )
    ).rows[0].title,
    "合成领域",
  );
});
test("重置成功后撤销该账号全部既有会话，旧会话令牌不再可用", async () => {
  const address = email(),
    userId = await account(address);
  const session = await auth.api.signInEmail({
    body: { email: address, password: oldPassword },
  });
  const token = session.token!;
  assert.ok(
    ((
      await pool.query('SELECT id FROM session WHERE "userId"=$1', [userId])
    ).rowCount ?? 0) > 0,
  );
  const p = await proof(address);
  await store.resetPassword(address, p.ticket, newPassword);
  assert.equal(
    (
      await pool.query('SELECT count(*)::int AS n FROM session WHERE "userId"=$1', [
        userId,
      ])
    ).rows[0].n,
    0,
  );
  const revoked = await auth.api.getSession({
    headers: new Headers({ authorization: `Bearer ${token}` }),
  });
  assert.equal(revoked, null);
});
test("票据一次性、跨邮箱拒绝、过期拒绝；密码长度失败保留票据", async () => {
  const address = email();
  await account(address);
  const p = await proof(address);
  const retry = await store.verifyResetCode(
    address,
    p.challenge,
    captured.get(address)!,
  );
  assert.equal(retry.ticket, p.ticket);
  await assert.rejects(
    () => store.resetPassword(email(), p.ticket, newPassword),
    (e: any) => e.status === 403,
  );
  await assert.rejects(
    () => store.resetPassword(address, p.ticket, "short"),
    (e: any) => e.code === "INVALID_PASSWORD",
  );
  assert.equal((await state(p.challenge)).status, "verified");
  await store.resetPassword(address, p.ticket, newPassword);
  assert.equal((await state(p.challenge)).status, "used");
  await assert.rejects(
    () => store.resetPassword(address, p.ticket, `Another-${randomUUID()}`),
    (e: any) => e.status === 403,
  );
  const second = email();
  await account(second);
  const q = await proof(second);
  await mutate(q.challenge, { ticketExpires: Date.now() - 1 });
  await assert.rejects(
    () => store.resetPassword(second, q.ticket, newPassword),
    (e: any) => e.status === 403,
  );
});
test("并发改密只有一次生效，不可重放", async () => {
  const address = email();
  await account(address);
  const p = await proof(address);
  const results = await Promise.allSettled([
    store.resetPassword(address, p.ticket, newPassword),
    store.resetPassword(address, p.ticket, `Race-${randomUUID()}`),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal((await state(p.challenge)).status, "used");
  const logged = await auth.api.signInEmail({
    body: { email: address, password: newPassword },
  });
  assert.ok(logged.user.id);
});
test("改密事务失败整体回滚：旧密码与旧会话保留，票据未消费", async () => {
  const address = email(),
    userId = await account(address);
  await auth.api.signInEmail({
    body: { email: address, password: oldPassword },
  });
  const before = await passwordOf(address);
  const p = await proof(address);
  await pool.query(
    `CREATE FUNCTION reset_test_reject() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic reset failure'; END $$`,
  );
  await pool.query(
    `CREATE TRIGGER reset_test_failure BEFORE UPDATE ON account FOR EACH ROW EXECUTE FUNCTION reset_test_reject()`,
  );
  try {
    await assert.rejects(() =>
      store.resetPassword(address, p.ticket, newPassword),
    );
    assert.equal(await passwordOf(address), before);
    assert.equal((await state(p.challenge)).status, "verified");
    assert.ok(
      ((
        await pool.query('SELECT id FROM session WHERE "userId"=$1', [userId])
      ).rowCount ?? 0) > 0,
    );
    const logged = await auth.api.signInEmail({
      body: { email: address, password: oldPassword },
    });
    assert.equal(logged.user.id, userId);
  } finally {
    await pool.query("DROP TRIGGER reset_test_failure ON account");
    await pool.query("DROP FUNCTION reset_test_reject()");
  }
  assert.deepEqual(await store.resetPassword(address, p.ticket, newPassword), {
    ok: true,
  });
});
test("找回密码与注册状态互不影响，注册票据不能用于改密", async () => {
  const address = email();
  await account(address);
  const resetSent = await send(address);
  await mutate(resetSent.challenge, { resendAt: 0 });
  const regSent = await registration.sendRegistrationCode(address, {
    deliver: async (to, code) => {
      captured.set(`reg:${to}`, code);
    },
  });
  assert.notEqual(regSent.challenge, resetSent.challenge);
  assert.equal((await state(resetSent.challenge)).status, "sent");
  await assert.rejects(
    () =>
      registration.verifyRegistrationCode(
        address,
        regSent.challenge,
        captured.get(`reg:${address}`)!,
      ),
    (e: any) => e.code === "ACCOUNT_EXISTS",
  );
  const p = await store.verifyResetCode(
    address,
    resetSent.challenge,
    captured.get(address)!,
  );
  await assert.rejects(
    () => store.resetPassword(address, regSent.challenge, newPassword),
    (e: any) => e.status === 403,
  );
  assert.deepEqual(await store.resetPassword(address, p.ticket, newPassword), {
    ok: true,
  });
});
test("邮件发送失败不置为已验证；跨站拒绝且请求体有上限", async () => {
  const address = email();
  await account(address);
  await assert.rejects(() =>
    store.sendResetCode(address, {
      deliver: async (to, code) => {
        captured.set(to, code);
        throw Error("合成邮件拒收");
      },
    }),
  );
  const failed = (
    await pool.query(
      "SELECT value FROM verification WHERE id LIKE 'learning-password-reset:%' AND value::jsonb->>'status'='failed'",
    )
  ).rows[0];
  const saved = JSON.parse(failed.value);
  await assert.rejects(() =>
    store.verifyResetCode(address, saved.challenge, captured.get(address)!),
  );
  const { POST } = await import("../src/app/api/password-reset/route");
  const base = process.env.BETTER_AUTH_URL!;
  const request = (origin: string, body: string) =>
    new Request(base + "/api/password-reset", {
      method: "POST",
      headers: { origin, "content-type": "application/json" },
      body,
    });
  assert.equal(
    (
      await POST(
        request(
          "https://other.example",
          JSON.stringify({ action: "send", email: address }),
        ),
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await POST(
        request(
          base,
          JSON.stringify({ action: "send", email: "a".repeat(5000) }),
        ),
      )
    ).status,
    413,
  );
  assert.equal(
    (
      await POST(request(base, JSON.stringify({ action: "unknown" })))
    ).status,
    400,
  );
});