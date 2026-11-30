import { NextResponse } from "next/server";
import { internalAuth } from "@/lib/auth";
import { checkOrigin, readJson } from "@/lib/http";
import { ensureAdminAccount, isAdminIdentifier } from "@/lib/account/admin";

export async function POST(request: Request) {
  try {
    checkOrigin(request);
  } catch {
    return NextResponse.json(
      { ok: false, error: "INVALID_ORIGIN", message: "请求来源不受信任。" },
      { status: 403 },
    );
  }

  let body: { identifier?: unknown; password?: unknown } = {};
  try {
    body = (await readJson(request, 8192)) as {
      identifier?: unknown;
      password?: unknown;
    };
  } catch {
    return NextResponse.json(
      { ok: false, error: "INVALID_BODY", message: "请输入管理员账号与密码。" },
      { status: 400 },
    );
  }

  const identifier =
    typeof body.identifier === "string" ? body.identifier.trim() : "";
  const password = typeof body.password === "string" ? body.password : "";

  if (!identifier || !password || password.length > 128) {
    return NextResponse.json(
      { ok: false, error: "INVALID_CREDENTIALS", message: "管理员账号或密码不正确。" },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }

  if (!isAdminIdentifier(identifier)) {
    return NextResponse.json(
      { ok: false, error: "INVALID_CREDENTIALS", message: "管理员账号或密码不正确。" },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }

  let adminEmail = "";
  try {
    const admin = await ensureAdminAccount();
    adminEmail = admin.email;
  } catch (err) {
    const code = err instanceof Error ? err.message : "ADMIN_UNAVAILABLE";
    if (code === "ADMIN_PASSWORD_NOT_CONFIGURED") {
      return NextResponse.json(
        {
          ok: false,
          error: "ADMIN_PASSWORD_NOT_CONFIGURED",
          message: "服务端尚未配置管理员强口令（LEARNING_ADMIN_PASSWORD），拒绝自动初始化。",
        },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    }
    return NextResponse.json(
      { ok: false, error: "ADMIN_UNAVAILABLE", message: "管理员认证服务暂时不可用，请稍后重试。" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    const authRes = await internalAuth.api.signInEmail({
      body: { email: adminEmail, password },
      headers: request.headers,
      asResponse: true,
    });

    if (!authRes.ok) {
      const retryAfter = authRes.headers.get("retry-after");
      const headers: Record<string, string> = { "Cache-Control": "no-store" };
      if (retryAfter) headers["Retry-After"] = retryAfter;
      return NextResponse.json(
        {
          ok: false,
          error: authRes.status === 429 ? "RATE_LIMITED" : "INVALID_CREDENTIALS",
          message:
            authRes.status === 429
              ? "尝试过于频繁，请稍后再试。"
              : "管理员账号或密码不正确。",
        },
        { status: authRes.status === 429 ? 429 : 401, headers },
      );
    }

    const response = NextResponse.json(
      { ok: true, redirectTo: "/admin" },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
    const setCookies = authRes.headers.getSetCookie?.() ?? [];
    if (setCookies.length > 0) {
      for (const cookie of setCookies) {
        response.headers.append("Set-Cookie", cookie);
      }
    } else {
      const single = authRes.headers.get("set-cookie");
      if (single) response.headers.append("Set-Cookie", single);
    }
    return response;
  } catch (err: unknown) {
    const status =
      typeof err === "object" && err && "statusCode" in err
        ? Number((err as { statusCode?: unknown }).statusCode)
        : 401;
    return NextResponse.json(
      {
        ok: false,
        error: status === 429 ? "RATE_LIMITED" : "INVALID_CREDENTIALS",
        message:
          status === 429
            ? "尝试过于频繁，请稍后再试。"
            : "管理员账号或密码不正确。",
      },
      { status: status === 429 ? 429 : 401, headers: { "Cache-Control": "no-store" } },
    );
  }
}
