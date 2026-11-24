import { checkOrigin, readJson } from "@/lib/http";
import {
  resetPassword,
  sendResetCode,
  verifyResetCode,
} from "@/lib/password-reset/store";
import { RegistrationError } from "@/lib/registration/error";
import { sendCodeSchema, verifyCodeSchema } from "@/lib/registration/schema";
import { z } from "zod";
const resetSchema = z
  .object({
    email: z.string(),
    ticket: z.string().min(1).max(256),
    password: z.string(),
  })
  .strict();
export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const input = await readJson(request, 4096);
    if (input?.action === "send") {
      const parsed = sendCodeSchema.safeParse({ email: input.email });
      if (!parsed.success)
        throw new RegistrationError(
          400,
          "INVALID_EMAIL",
          "请填写有效的邮箱地址。",
        );
      return Response.json(await sendResetCode(parsed.data.email), {
        headers: { "Cache-Control": "no-store" },
      });
    }
    if (input?.action === "verify") {
      const parsed = verifyCodeSchema.safeParse({
        email: input.email,
        challenge: input.challenge,
        code: input.code,
      });
      if (!parsed.success)
        throw new RegistrationError(
          400,
          "INVALID_CODE",
          "请填写邮件中的6位验证码。",
        );
      return Response.json(
        await verifyResetCode(
          parsed.data.email,
          parsed.data.challenge,
          parsed.data.code,
        ),
        { headers: { "Cache-Control": "no-store" } },
      );
    }
    if (input?.action === "reset") {
      const parsed = resetSchema.safeParse({
        email: input.email,
        ticket: input.ticket,
        password: input.password,
      });
      if (!parsed.success)
        throw new RegistrationError(
          400,
          "INVALID_RESET",
          "重置信息不完整，请重新验证邮箱后再试。",
        );
      return Response.json(
        await resetPassword(
          parsed.data.email,
          parsed.data.ticket,
          parsed.data.password,
        ),
        { headers: { "Cache-Control": "no-store" } },
      );
    }
    throw new RegistrationError(
      400,
      "INVALID_ACTION",
      "无法识别当前找回密码步骤，请刷新后重试。",
    );
  } catch (error) {
    const known = error instanceof RegistrationError;
    if (
      !known &&
      error instanceof Error &&
      "status" in error &&
      typeof error.status === "number"
    )
      return Response.json(
        { message: error.message },
        { status: error.status },
      );
    return Response.json(
      {
        code: known ? error.code : "UNAVAILABLE",
        message: known ? error.message : "暂时无法完成找回密码，请稍后重试。",
      },
      {
        status: known ? error.status : 503,
        headers: {
          "Cache-Control": "no-store",
          ...(known && error.retryAfter
            ? { "Retry-After": String(error.retryAfter) }
            : {}),
        },
      },
    );
  }
}