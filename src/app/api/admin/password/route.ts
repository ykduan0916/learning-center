import { NextResponse } from "next/server";
import { auth, internalAuth } from "@/lib/auth";
import { checkOrigin, readJson } from "@/lib/http";
import { isAdminUser } from "@/lib/account/admin";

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
      { status: 401 },
    );
  }
  if (!isAdminUser(session.user)) {
    return NextResponse.json(
      { ok: false, error: "ADMIN_REQUIRED", message: "仅系统管理员可修改管理员密码。" },
      { status: 403 },
    );
  }

  let body: { currentPassword?: unknown; newPassword?: unknown } = {};
  try {
    body = (await readJson(request, 8192)) as {
      currentPassword?: unknown;
      newPassword?: unknown;
    };
  } catch {
    return NextResponse.json(
      { ok: false, error: "INVALID_BODY", message: "请求格式不正确。" },
      { status: 400 },
    );
  }

  const currentPassword =
    typeof body.currentPassword === "string" ? body.currentPassword : "";
  const newPassword =
    typeof body.newPassword === "string" ? body.newPassword : "";

  if (!currentPassword) {
    return NextResponse.json(
      { ok: false, error: "CURRENT_PASSWORD_REQUIRED", message: "请输入当前密码。" },
      { status: 400 },
    );
  }
  if (newPassword.length < 12 || newPassword.length > 128) {
    return NextResponse.json(
      { ok: false, error: "INVALID_PASSWORD", message: "新密码需为 12—128 位字符。" },
      { status: 400 },
    );
  }
  if (newPassword === currentPassword) {
    return NextResponse.json(
      { ok: false, error: "SAME_PASSWORD", message: "新密码不能与当前密码相同。" },
      { status: 400 },
    );
  }

  try {
    await internalAuth.api.changePassword({
      body: {
        currentPassword,
        newPassword,
        revokeOtherSessions: true,
      },
      headers: request.headers,
    });
    return NextResponse.json(
      { ok: true, message: "管理员密码已更新，其余会话已强制失效。" },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err: unknown) {
    const code =
      typeof err === "object" && err && "body" in err
        ? String((err as { body?: { code?: unknown } }).body?.code ?? "")
        : "";
    if (code === "INVALID_PASSWORD") {
      return NextResponse.json(
        { ok: false, error: "INVALID_CURRENT_PASSWORD", message: "当前密码不正确。" },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }
    return NextResponse.json(
      { ok: false, error: "PASSWORD_CHANGE_FAILED", message: "密码更新失败，请检查当前密码后重试。" },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }
}
