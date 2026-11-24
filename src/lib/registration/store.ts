import {
  createHmac,
  randomInt,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import type { PoolClient } from "pg";
import { z } from "zod";
import { pool } from "../db";
import { RegistrationError } from "./error";
import { prepareRegistrationMail } from "./mail";
import { registrationEmail } from "./schema";

const stateSchema = z.object({
  challenge: z.string().uuid(),
  codeHash: z.string(),
  codeExpires: z.number(),
  status: z.enum(["sending", "sent", "verified", "used", "failed"]),
  attempts: z.number().int(),
  resendAt: z.number(),
  windowAt: z.number(),
  sends: z.number().int(),
  ticketHash: z.string().optional(),
  ticketExpires: z.number().optional(),
});
type State = z.infer<typeof stateSchema>;
function digest(value: string) {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret || secret.length < 32) throw Error("注册签名配置不可用");
  return createHmac("sha256", secret)
    .update("learning-registration-v1\0" + value)
    .digest("hex");
}
function equal(a: string, b: string) {
  return (
    a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))
  );
}
const key = (email: string) => "learning-registration:" + digest(email);
async function locked<T>(
  email: string,
  fn: (client: PoolClient, id: string, state: State | null) => Promise<T>,
): Promise<T> {
  const client = await pool.connect(),
    id = key(email);
  try {
    await client.query("BEGIN");
    await client.query(
      "SELECT pg_advisory_xact_lock(hashtextextended($1, 9917))",
      [id],
    );
    const row = (
      await client.query(
        "SELECT value FROM verification WHERE id=$1 FOR UPDATE",
        [id],
      )
    ).rows[0];
    const result = await fn(
      client,
      id,
      row ? stateSchema.parse(JSON.parse(row.value)) : null,
    );
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
async function save(client: PoolClient, id: string, state: State) {
  await client.query(
    'INSERT INTO verification(id,identifier,value,"expiresAt","createdAt","updatedAt") VALUES($1,$1,$2,$3,now(),now()) ON CONFLICT(id) DO UPDATE SET value=excluded.value,"expiresAt"=excluded."expiresAt","updatedAt"=now()',
    [
      id,
      JSON.stringify(state),
      new Date(
        Math.max(
          state.codeExpires,
          state.ticketExpires ?? 0,
          state.windowAt + 15 * 60_000,
        ),
      ),
    ],
  );
}
export async function sendRegistrationCode(
  rawEmail: string,
  dependencies: {
    deliver?: (email: string, code: string) => Promise<void>;
  } = {},
) {
  const email = registrationEmail.parse(rawEmail);
  const deliver = dependencies.deliver ?? (await prepareRegistrationMail());
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0"),
    now = Date.now();
  const state = await locked(email, async (client, id, old) => {
    if (old && old.resendAt > now)
      throw new RegistrationError(
        429,
        "RESEND_WAIT",
        "请稍等再重新发送验证码。",
        Math.ceil((old.resendAt - now) / 1000),
      );
    const recent = old && now - old.windowAt < 15 * 60_000;
    if (recent && old.sends >= 5)
      throw new RegistrationError(
        429,
        "SEND_LIMIT",
        "这段时间发送较多，请稍后再试。",
        Math.ceil((old.windowAt + 15 * 60_000 - now) / 1000),
      );
    const challenge = randomUUID();
    const next: State = {
      challenge,
      codeHash: digest(`${email}|${challenge}|${code}`),
      codeExpires: now + 10 * 60_000,
      status: "sending",
      attempts: 0,
      resendAt: now + 60_000,
      windowAt: recent ? old.windowAt : now,
      sends: recent ? old.sends + 1 : 1,
    };
    await save(client, id, next);
    return next;
  });
  try {
    await deliver(email, code);
    await locked(email, async (client, id, current) => {
      if (!current || current.challenge !== state.challenge)
        throw new RegistrationError(
          409,
          "CODE_REPLACED",
          "验证码已更新，请使用最近一次验证码。",
        );
      await save(client, id, { ...current, status: "sent" });
    });
    return {
      challenge: state.challenge,
      expiresAt: state.codeExpires,
      resendAt: state.resendAt,
    };
  } catch (error) {
    await locked(email, async (client, id, current) => {
      if (
        current?.challenge === state.challenge &&
        current.status === "sending"
      )
        await save(client, id, { ...current, status: "failed" });
    });
    throw error;
  }
}
export async function verifyRegistrationCode(
  rawEmail: string,
  challenge: string,
  code: string,
) {
  const email = registrationEmail.parse(rawEmail),
    now = Date.now();
  const outcome = await locked(email, async (client, id, state) => {
    if (
      !state ||
      state.challenge !== challenge ||
      state.codeExpires <= now ||
      state.status === "failed" ||
      state.status === "used"
    )
      return {
        error: new RegistrationError(
          400,
          "CODE_EXPIRED",
          "验证码已失效，请重新发送。",
        ),
      };
    if (state.status === "sending")
      return {
        error: new RegistrationError(
          409,
          "CODE_SENDING",
          "邮件仍在发送，请稍后再验证。",
        ),
      };
    if (state.attempts >= 5)
      return {
        error: new RegistrationError(
          429,
          "CODE_LOCKED",
          "验证码错误次数过多，请重新发送。",
        ),
      };
    if (
      !/^\d{6}$/.test(code) ||
      !equal(state.codeHash, digest(`${email}|${challenge}|${code}`))
    ) {
      await save(client, id, { ...state, attempts: state.attempts + 1 });
      return {
        error: new RegistrationError(
          400,
          "CODE_INVALID",
          "验证码不正确，请核对邮件中的6位数字。",
        ),
      };
    }
    const existing = await client.query(
      'SELECT id FROM "user" WHERE lower(email)=$1 LIMIT 1',
      [email],
    );
    if (existing.rowCount)
      return {
        error: new RegistrationError(
          409,
          "ACCOUNT_EXISTS",
          "这个邮箱已经有账号，请直接用邮箱和密码登录。",
        ),
      };
    const ticket = digest(`ticket|${email}|${challenge}|${state.codeHash}`);
    const expiresAt = state.ticketExpires ?? now + 10 * 60_000;
    await save(client, id, {
      ...state,
      status: "verified",
      ticketHash: digest(ticket),
      ticketExpires: expiresAt,
    });
    return { ticket, expiresAt };
  });
  if (outcome.error) throw outcome.error;
  return { ticket: outcome.ticket!, expiresAt: outcome.expiresAt! };
}
export async function consumeRegistrationTicket(
  rawEmail: string,
  ticket: string,
) {
  const email = registrationEmail.parse(rawEmail);
  await locked(email, async (client, id, state) => {
    if (
      !state ||
      state.status !== "verified" ||
      !state.ticketHash ||
      !state.ticketExpires ||
      state.ticketExpires <= Date.now() ||
      !equal(state.ticketHash, digest(ticket))
    )
      throw new RegistrationError(
        403,
        "REGISTRATION_PROOF_REQUIRED",
        "邮箱验证已过期或已用于注册。请先尝试登录，或重新验证邮箱。",
      );
    await save(client, id, { ...state, status: "used" });
  });
}
