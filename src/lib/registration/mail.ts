import { appendFile, readFile, stat } from "node:fs/promises";
import path from "node:path";
import nodemailer from "nodemailer";
import { pool } from "../db";
import { RegistrationError } from "./error";
import { mailConfigSchema, type MailConfig } from "./schema";

export const mailConfigPath = () =>
  path.join(process.cwd(), ".runtime", "mail.private.json");

function readMailConfigFromEnv(): MailConfig | null {
  if (process.env.LEARNING_E2E === "1") return null;
  const rawJson = process.env.LEARNING_MAIL_CONFIG_JSON?.trim();
  if (rawJson) {
    return mailConfigSchema.parse(JSON.parse(rawJson));
  }
  const host = process.env.SMTP_HOST?.trim(),
    user = process.env.SMTP_USER?.trim(),
    password = process.env.SMTP_PASS?.trim();
  if (host && user && password) {
    return mailConfigSchema.parse({
      host,
      port: Number(process.env.SMTP_PORT || 465),
      user,
      password,
      from: process.env.SMTP_FROM?.trim() || user,
    });
  }
  return null;
}

export async function readMailConfig(
  file = mailConfigPath(),
): Promise<MailConfig> {
  try {
    const info = await stat(/*turbopackIgnore: true*/ file);
    if (!info.isFile() || (info.mode & 0o077) !== 0)
      throw Error("private file required");
    return mailConfigSchema.parse(
      JSON.parse(await readFile(/*turbopackIgnore: true*/ file, "utf8")),
    );
  } catch {
    try {
      if (file === mailConfigPath()) {
        const envConfig = readMailConfigFromEnv();
        if (envConfig) return envConfig;
      }
    } catch {}
    throw new RegistrationError(
      503,
      "MAIL_UNAVAILABLE",
      "验证码邮件暂时不可用，请稍后再试。已有账号可以继续登录。",
    );
  }
}
function transport(config: MailConfig) {
  return nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.port === 465,
    requireTLS: true,
    tls: { minVersion: "TLSv1.2", rejectUnauthorized: true },
    auth: { user: config.user, pass: config.password },
    connectionTimeout: 8000,
    greetingTimeout: 8000,
    socketTimeout: 15000,
    dnsTimeout: 5000,
    logger: false,
    debug: false,
    disableFileAccess: true,
    disableUrlAccess: true,
  });
}
export async function verifyMailConnection(config: MailConfig) {
  const client = transport(config);
  try {
    await client.verify();
  } finally {
    client.close();
  }
}
export async function sendMail(
  config: MailConfig,
  to: string,
  subject: string,
  text: string,
) {
  const client = transport(config);
  try {
    const result = await client.sendMail({
      from: { name: "学习中心", address: config.from },
      to,
      subject,
      text,
    });
    if (
      !result.accepted.some(
        (address) => String(address).toLowerCase() === to.toLowerCase(),
      )
    )
      throw Error("recipient not accepted");
  } finally {
    client.close();
  }
}
async function testCapturePath() {
  if (process.env.LEARNING_E2E !== "1") return null;
  const name = new URL(process.env.DATABASE_URL!).pathname.slice(1);
  if (
    !/^learning_e2e_[a-f0-9]{32}$/.test(name) ||
    process.env.BETTER_AUTH_URL !== "http://127.0.0.1:3211"
  )
    throw Error("邮件测试环境不匹配");
  if (
    (await pool.query("SELECT current_database() AS name")).rows[0].name !==
    name
  )
    throw Error("邮件测试库不匹配");
  return path.join(process.cwd(), ".runtime", `${name}-mail.jsonl`);
}
export async function prepareRegistrationMail(): Promise<
  (email: string, code: string) => Promise<void>
> {
  const capture = await testCapturePath();
  if (capture)
    return async (email, code) => {
      if (!email.endsWith("@example.test")) throw Error("测试只允许合成收件人");
      await appendFile(
        /*turbopackIgnore: true*/ capture,
        JSON.stringify({ email, code, at: new Date().toISOString() }) + "\n",
        { mode: 0o600 },
      );
    };
  const config = await readMailConfig();
  return async (email, code) => {
    try {
      await sendMail(
        config,
        email,
        "学习中心 · 注册验证码",
        `你的学习中心注册验证码是：${code}\n\n验证码在10分钟内有效，仅用于本次注册。请在刚才的注册页面输入，不要转发给他人。\n如果不是你发起的注册，请忽略这封邮件。`,
      );
    } catch {
      throw new RegistrationError(
        503,
        "MAIL_SEND_FAILED",
        "验证码邮件未能发送，请稍后重试。邮箱和当前输入仍保留。",
      );
    }
  };
}
export async function preparePasswordResetMail(): Promise<
  (email: string, code: string) => Promise<void>
> {
  const capture = await testCapturePath();
  if (capture)
    return async (email, code) => {
      if (!email.endsWith("@example.test")) throw Error("测试只允许合成收件人");
      await appendFile(
        /*turbopackIgnore: true*/ capture,
        JSON.stringify({ email, code, at: new Date().toISOString() }) + "\n",
        { mode: 0o600 },
      );
    };
  const config = await readMailConfig();
  return async (email, code) => {
    try {
      await sendMail(
        config,
        email,
        "学习中心 · 找回密码验证码",
        `你的学习中心找回密码验证码是：${code}\n\n验证码在10分钟内有效，仅用于本次重置密码。请在刚才的找回密码页面输入，不要转发给他人。\n重置成功后需要重新登录，原账号和学习记录都会保留。\n如果不是你发起的操作，请忽略这封邮件，当前密码仍然有效。`,
      );
    } catch {
      throw new RegistrationError(
        503,
        "MAIL_SEND_FAILED",
        "验证码邮件未能发送，请稍后重试。邮箱和当前输入仍保留。",
      );
    }
  };
}
