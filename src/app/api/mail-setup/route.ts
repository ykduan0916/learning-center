import { readFile, writeFile, rename, unlink, open } from "node:fs/promises";
import path from "node:path";
import { randomUUID, timingSafeEqual } from "node:crypto";
import { checkOrigin, readJson, errorResponse } from "@/lib/http";
import { ProfileError } from "@/lib/profiles";
import { mailConfigSchema } from "@/lib/registration/schema";
import {
  mailConfigPath,
  readMailConfig,
  sendMail,
  verifyMailConnection,
} from "@/lib/registration/mail";
export async function POST(request: Request) {
  let lock: Awaited<ReturnType<typeof open>> | undefined;
  const lockPath = path.join(process.cwd(), ".runtime", "mail-config.lock");
  try {
    checkOrigin(request);
    const token = request.headers.get("x-mail-setup-token") ?? "";
    const tokenFile = path.join(
      /*turbopackIgnore: true*/ process.cwd(),
      ".runtime",
      process.env.LEARNING_E2E === "1" ? "e2e-token" : "setup-token",
    );
    let expected = "";
    try {
      expected = (
        await readFile(/*turbopackIgnore: true*/ tokenFile, "utf8")
      ).trim();
    } catch {
      if (process.env.LEARNING_E2E !== "1") {
        expected = process.env.LEARNING_SETUP_TOKEN?.trim() ?? "";
      }
    }
    if (
      !/^[a-f0-9]{64}$/.test(token) ||
      !/^[a-f0-9]{64}$/.test(expected) ||
      !timingSafeEqual(Buffer.from(token), Buffer.from(expected))
    )
      return Response.json(
        { message: "这个维护入口无效。普通注册请使用注册页面。" },
        { status: 403 },
      );
    const input = await readJson(request, 4096);
    if (input?.action === "status") {
      if (process.env.LEARNING_E2E === "1")
        return Response.json(
          { configured: false },
          { headers: { "Cache-Control": "no-store" } },
        );
      try {
        const config = await readMailConfig();
        return Response.json(
          { configured: true, from: config.from },
          { headers: { "Cache-Control": "no-store" } },
        );
      } catch {
        return Response.json(
          { configured: false },
          { headers: { "Cache-Control": "no-store" } },
        );
      }
    }
    if (process.env.LEARNING_E2E === "1")
      return Response.json(
        { message: "隔离测试不允许修改正式发信配置或发送真实邮件。" },
        { status: 403 },
      );
    if (input?.action === "save") {
      const parsed = mailConfigSchema.safeParse(input.config);
      if (!parsed.success)
        return Response.json(
          { message: "请检查邮箱、服务器、端口和授权码，端口支持465或587。" },
          { status: 400 },
        );
      try {
        lock = await open(/*turbopackIgnore: true*/ lockPath, "wx", 0o600);
      } catch {
        return Response.json(
          { message: "另一项发信配置正在处理中，请稍后再试。" },
          { status: 409 },
        );
      }
      await verifyMailConnection(parsed.data);
      const file = mailConfigPath(),
        temp = `${file}.${randomUUID()}.tmp`;
      try {
        await writeFile(/*turbopackIgnore: true*/ temp, JSON.stringify(parsed.data), {
          flag: "wx",
          mode: 0o600,
        });
        try {
          const old = await readFile(/*turbopackIgnore: true*/ file);
          await writeFile(/*turbopackIgnore: true*/ `${file}.previous`, old, { mode: 0o600 });
        } catch (error) {
          if (!(
            error instanceof Error &&
            "code" in error &&
            error.code === "ENOENT"
          ))
            throw error;
        }
        await rename(/*turbopackIgnore: true*/ temp, /*turbopackIgnore: true*/ file);
      } finally {
        await unlink(/*turbopackIgnore: true*/ temp).catch(() => {});
      }
      return Response.json({
        configured: true,
        from: parsed.data.from,
        message: "发信连接已验证并保存。现在可以发送测试邮件，或打开注册页。",
      });
    }
    if (input?.action === "test") {
      const config = await readMailConfig();
      await sendMail(
        config,
        config.from,
        "学习中心 · 发信连接测试",
        "这是你在本机学习中心主动发送的测试邮件。收到后，可以打开注册页面，填写自己的收件邮箱，完成验证码注册。\n此邮件不包含账号密码或发信授权码。",
      );
      return Response.json({
        message:
          "测试邮件已交给发信服务器，请在发件邮箱的收件箱核对。收到邮件后再验证注册流程。",
      });
    }
    return Response.json({ message: "未知维护操作。" }, { status: 400 });
  } catch (error) {
    if (error instanceof ProfileError) return errorResponse(error);
    return Response.json(
      {
        message:
          "发信连接未完成，请核对服务器、端口和授权码。原有配置与账号数据保留。",
      },
      { status: 503 },
    );
  } finally {
    if (lock) {
      await lock.close();
      await unlink(/*turbopackIgnore: true*/ lockPath).catch(() => {});
    }
  }
}
