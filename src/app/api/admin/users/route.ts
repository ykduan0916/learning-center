import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { isAdminUser, listManagedUsersPage } from "@/lib/account/admin";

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
      { error: "ADMIN_REQUIRED", message: "仅系统管理员可查询用户列表。" },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }

  const url = new URL(request.url);
  const q = url.searchParams.get("q") ?? "";
  const roleParam = url.searchParams.get("role");
  const sortParam = url.searchParams.get("sort");
  const page = Number(url.searchParams.get("page") ?? "1");
  const pageSize = Number(url.searchParams.get("pageSize") ?? "20");

  const result = await listManagedUsersPage({
    q,
    role:
      roleParam === "admin" || roleParam === "learner" ? roleParam : "all",
    sort:
      sortParam === "created_asc" || sortParam === "name_asc"
        ? sortParam
        : "created_desc",
    page,
    pageSize,
  });

  return NextResponse.json(result, {
    headers: { "Cache-Control": "no-store" },
  });
}
