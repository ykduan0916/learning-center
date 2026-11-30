import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { getAdminOverview, isAdminUser } from "@/lib/account/admin";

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
      { error: "ADMIN_REQUIRED", message: "仅系统管理员可访问控制台数据。" },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }

  const overview = await getAdminOverview();
  return NextResponse.json(overview, {
    headers: { "Cache-Control": "no-store" },
  });
}
