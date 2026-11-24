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
let store: typeof import("../src/lib/registration/store");
let auth: ReturnType<(typeof import("../src/lib/auth"))["createAuth"]>;
let createAuth: (typeof import("../src/lib/auth"))["createAuth"];
const captured = new Map<string, string>();
const email = () => `${randomUUID()}@example.test`;
const password = `Registration-${randomUUID()}`;
before(async () => {
  await admin.query(`CREATE DATABASE "${dbName}"`);
  const url = new URL(original);
  url.pathname = `/${dbName}`;
  process.env.DATABASE_URL = url.toString();
  pool = (await import("../src/lib/db")).pool;
  await assertTestDatabase(pool, dbName);
  await migrate(pool);
  store = await import("../src/lib/registration/store");
  ({ createAuth } = await import("../src/lib/auth"));
  auth = createAuth();
});
after(async () => {
  await closeTestDatabase(admin, pool, dbName);
  await admin.end();
});
async function send(address: string) {
  return store.sendRegistrationCode(address, {
    deliver: async (to, code) => {
      captured.set(to, code);
    },
  });
}
async function proof(address: string) {
  const result = await send(address);
  return {
    ...result,
    ...(await store.verifyRegistrationCode(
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
function signup(address: string, ticket: string, pass = password) {
  return auth.api.signUpEmail({
    body: { name: "合成注册", email: address, password: pass },
    headers: new Headers({ "x-registration-ticket": ticket }),
  });
}
test("未验证的普通注册不能绕过验证码，原命令开户关闭", async () => {
  await assert.rejects(() => signup(email(), ""));
  const { POST } = await import("../src/app/api/setup/route");
  assert.equal((await POST()).status, 410);
  assert.equal(
    (await pool.query('SELECT count(*)::int AS n FROM "user"')).rows[0].n,
    0,
  );
});
test("验证码摘要、服务端重发间隔与错误次数持久化", async () => {
  const address = email(),
    sent = await send(address);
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
      () => store.verifyRegistrationCode(address, sent.challenge, wrong),
      (e: any) => e.code === "CODE_INVALID",
    );
  assert.equal((await state(sent.challenge)).attempts, 5);
  await assert.rejects(
    () =>
      store.verifyRegistrationCode(
        address,
        sent.challenge,
        captured.get(address)!,
      ),
    (e: any) => e.code === "CODE_LOCKED",
  );
});
test("验证码过期、重发替换、邮箱绑定和15分钟发送上限", async () => {
  const address = email(),
    sent = await send(address),
    oldCode = captured.get(address)!;
  await mutate(sent.challenge, { codeExpires: Date.now() - 1 });
  await assert.rejects(
    () => store.verifyRegistrationCode(address, sent.challenge, oldCode),
    (e: any) => e.code === "CODE_EXPIRED",
  );
  await mutate(sent.challenge, { resendAt: 0 });
  const newer = await send(address);
  await assert.rejects(() =>
    store.verifyRegistrationCode(address, sent.challenge, oldCode),
  );
  await assert.rejects(() =>
    store.verifyRegistrationCode(
      email(),
      newer.challenge,
      captured.get(address)!,
    ),
  );
  await mutate(newer.challenge, { sends: 5, resendAt: 0 });
  await assert.rejects(
    () => send(address),
    (e: any) => e.code === "SEND_LIMIT",
  );
});
test("邮件发送失败不展示成功且该验证码不能用于注册", async () => {
  const address = email();
  await assert.rejects(() =>
    store.sendRegistrationCode(address, {
      deliver: async (to, code) => {
        captured.set(to, code);
        throw Error("合成邮件拒收");
      },
    }),
  );
  const row = (
    await pool.query(
      "SELECT value FROM verification WHERE value::jsonb->>'status'='failed'",
    )
  ).rows[0];
  const saved = JSON.parse(row.value);
  await assert.rejects(() =>
    store.verifyRegistrationCode(
      address,
      saved.challenge,
      captured.get(address)!,
    ),
  );
});
test("重复验证返回同一短期凭据；有效注册生成稳定ID并可邮箱密码重登", async () => {
  const address = email(),
    p = await proof(address);
  const retry = await store.verifyRegistrationCode(
    address,
    p.challenge,
    captured.get(address)!,
  );
  assert.equal(retry.ticket, p.ticket);
  assert.equal(retry.expiresAt, p.expiresAt);
  const result = await signup(address, p.ticket);
  assert.ok(result.user.id);
  assert.equal(result.user.emailVerified, true);
  const rows = await pool.query(
    'SELECT u.id,u."emailVerified",a.password FROM "user" u JOIN account a ON a."userId"=u.id WHERE u.email=$1',
    [address],
  );
  assert.equal(rows.rowCount, 1);
  assert.equal(rows.rows[0].id, result.user.id);
  assert.notEqual(rows.rows[0].password, password);
  const logged = await auth.api.signInEmail({
    body: { email: address, password },
  });
  assert.equal(logged.user.id, result.user.id);
  await assert.rejects(() => signup(address, p.ticket));
});
test("注册凭据不能跨邮箱、不能过期使用；密码长度失败可继续原凭据", async () => {
  const address = email(),
    p = await proof(address);
  await assert.rejects(() => signup(email(), p.ticket));
  await assert.rejects(() => signup(address, p.ticket, "short"));
  assert.equal((await state(p.challenge)).status, "verified");
  await mutate(p.challenge, { ticketExpires: Date.now() - 1 });
  await assert.rejects(() => signup(address, p.ticket));
});
test("并发注册只有一份账户与凭证，不可重放", async () => {
  const address = email(),
    p = await proof(address);
  const results = await Promise.allSettled([
    signup(address, p.ticket),
    signup(address, p.ticket),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(
    (
      await pool.query('SELECT count(*)::int AS n FROM "user" WHERE email=$1', [
        address,
      ])
    ).rows[0].n,
    1,
  );
});
test("创建密码凭证失败时账户事务回滚；重新验证后可以恢复注册", async () => {
  const address = email(),
    p = await proof(address);
  await pool.query(
    `CREATE FUNCTION registration_test_reject() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic credential failure'; END $$`,
  );
  await pool.query(
    `CREATE TRIGGER registration_test_failure BEFORE INSERT ON account FOR EACH ROW EXECUTE FUNCTION registration_test_reject()`,
  );
  try {
    await assert.rejects(() => signup(address, p.ticket));
    assert.equal(
      (
        await pool.query(
          'SELECT count(*)::int AS n FROM "user" WHERE email=$1',
          [address],
        )
      ).rows[0].n,
      0,
    );
    await assert.rejects(() => signup(address, p.ticket));
  } finally {
    await pool.query("DROP TRIGGER registration_test_failure ON account");
    await pool.query("DROP FUNCTION registration_test_reject()");
  }
  await mutate(p.challenge, { resendAt: 0 });
  const fresh = await proof(address);
  assert.equal((await signup(address, fresh.ticket)).user.email, address);
});
test("旧账号无需重建；重复注册不改变旧密码、ID或邮箱验证状态", async () => {
  const address = email(),
    old = await createAuth(true).api.signUpEmail({
      body: { name: "旧合成账号", email: address, password },
    });
  assert.equal(old.user.emailVerified, false);
  const before = (
    await pool.query(
      'SELECT a.password,u.id,u."emailVerified" FROM account a JOIN "user" u ON a."userId"=u.id WHERE u.email=$1',
      [address],
    )
  ).rows[0];
  const sent = await send(address);
  await assert.rejects(
    () =>
      store.verifyRegistrationCode(
        address,
        sent.challenge,
        captured.get(address)!,
      ),
    (e: any) => e.code === "ACCOUNT_EXISTS",
  );
  const logged = await auth.api.signInEmail({
    body: { email: address, password },
  });
  assert.equal(logged.user.id, old.user.id);
  const afterRow = (
    await pool.query(
      'SELECT a.password,u.id,u."emailVerified" FROM account a JOIN "user" u ON a."userId"=u.id WHERE u.email=$1',
      [address],
    )
  ).rows[0];
  assert.deepEqual(afterRow, before);
});
test("发信配置缺失不发送假码，跨站请求拒绝且请求体有上限", async () => {
  const { POST } = await import("../src/app/api/register/route");
  const base = process.env.BETTER_AUTH_URL!;
  const request = (origin: string, body: string) =>
    new Request(base + "/api/register", {
      method: "POST",
      headers: { origin, "content-type": "application/json" },
      body,
    });
  assert.equal(
    (
      await POST(
        request(
          "https://other.example",
          JSON.stringify({ action: "send", email: email() }),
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
  const { readMailConfig } = await import("../src/lib/registration/mail");
  await assert.rejects(
    () => readMailConfig(`.runtime/missing-mail-${randomUUID()}.json`),
    (e: any) => e.code === "MAIL_UNAVAILABLE",
  );
});
