import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { checkOrigin } from "@/lib/http";
import { getAdminSystemStatus, isAdminUser } from "@/lib/account/admin";

export async function GET(request: Request) {
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session) {
    return NextResponse.json(
      { error: "UNAUTHORIZED", message: "请先登录管理员账号。" },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }
  if (!isAdminUser(session.user)) {
    return NextResponse.json(
      { error: "ADMIN_REQUIRED", message: "仅系统管理员可查看系统状态。" },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }

  const status = await getAdminSystemStatus({ testMail: false });
  return NextResponse.json(status, {
    headers: { "Cache-Control": "no-store" },
  });
}

export async function POST(request: Request) {
  try {
    checkOrigin(request);
  } catch {
    return NextResponse.json(
      { error: "INVALID_ORIGIN", message: "请求来源不受信任。" },
      { status: 403 },
    );
  }

  const session = await auth.api.getSession({ headers: request.headers });
  if (!session) {
    return NextResponse.json(
      { error: "UNAUTHORIZED", message: "请先登录管理员账号。" },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }
  if (!isAdminUser(session.user)) {
    return NextResponse.json(
      { error: "ADMIN_REQUIRED", message: "仅系统管理员可执行连通性体检。" },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }

  const status = await getAdminSystemStatus({ testMail: true });
  return NextResponse.json(status, {
    headers: { "Cache-Control": "no-store" },
  });
}
