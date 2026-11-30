import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { checkOrigin } from "@/lib/http";
import {
  isAdminUser,
  switchAdminToOwnerAccount,
} from "@/lib/account/admin";

/**
 * 严格白名单单向切换：仅允许当前管理员一键切换到服务端锁定的本人学习账号（dwfwxc@gmail.com）。
 * 绝不接收任何目标用户 ID / 邮箱参数，若请求体试图指定其他目标一律 400 拒绝。
 */
export async function POST(request: Request) {
  try {
    checkOrigin(request);
  } catch {
    return NextResponse.json(
      { ok: false, error: "INVALID_ORIGIN", message: "请求来源不受信任。" },
      { status: 403 },
    );
  }

  const session = await auth.api.getSession({ headers: request.headers });
  if (!session) {
    return NextResponse.json(
      { ok: false, error: "UNAUTHORIZED", message: "请先登录管理员账号。" },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }
  if (!isAdminUser(session.user)) {
    return NextResponse.json(
      { ok: false, error: "ADMIN_REQUIRED", message: "仅系统管理员可执行本人账号切换。" },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }

  // 防御式校验：拒绝任何试图指定目标用户的调用，强制只认服务端白名单
  const contentType = request.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    const raw = await request.text().catch(() => "");
    if (raw.trim().length > 0) {
      try {
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        if (
          parsed &&
          typeof parsed === "object" &&
          ("userId" in parsed || "email" in parsed || "targetEmail" in parsed)
        ) {
          return NextResponse.json(
            {
              ok: false,
              error: "TARGET_OVERRIDE_FORBIDDEN",
              message: "不允许指定目标用户，仅支持切换到绑定的本人学习账号。",
            },
            { status: 400, headers: { "Cache-Control": "no-store" } },
          );
        }
      } catch {
        return NextResponse.json(
          { ok: false, error: "INVALID_BODY", message: "请求格式不正确。" },
          { status: 400, headers: { "Cache-Control": "no-store" } },
        );
      }
    }
  }

  const result = await switchAdminToOwnerAccount(request, {
    user: { id: session.user.id, email: session.user.email },
    session: { token: session.session.token },
  });

  if (!result.ok) {
    return NextResponse.json(
      { ok: false, error: result.code, message: result.message },
      { status: result.status, headers: { "Cache-Control": "no-store" } },
    );
  }

  const response = NextResponse.json(
    {
      ok: true,
      switchedTo: result.owner,
      redirectTo: "/",
    },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
  response.headers.append("Set-Cookie", result.setCookieHeader);
  return response;
}
