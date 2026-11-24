import { checkOrigin, readJson } from "@/lib/http";
import { RegistrationError } from "@/lib/registration/error";
import { sendCodeSchema, verifyCodeSchema } from "@/lib/registration/schema";
import {
  sendRegistrationCode,
  verifyRegistrationCode,
} from "@/lib/registration/store";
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
      return Response.json(await sendRegistrationCode(parsed.data.email), {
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
        await verifyRegistrationCode(
          parsed.data.email,
          parsed.data.challenge,
          parsed.data.code,
        ),
        { headers: { "Cache-Control": "no-store" } },
      );
    }
    throw new RegistrationError(
      400,
      "INVALID_ACTION",
      "无法识别当前注册步骤，请刷新后重试。",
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
        message: known ? error.message : "暂时无法完成注册，请稍后重试。",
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
