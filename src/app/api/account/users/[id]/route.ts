import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { checkOrigin } from "@/lib/http";
import {
  deleteUserAccountTransactional,
  isAdminUser,
} from "@/lib/account/admin";

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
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
      { status: 401 },
    );
  }

  const admin = isAdminUser(session.user);
  if (!admin) {
    return NextResponse.json(
      { error: "ADMIN_REQUIRED", message: "仅独立系统管理员可执行用户注销。" },
      { status: 403 },
    );
  }

  const { id } = await context.params;
  if (!id || id.length > 128) {
    return NextResponse.json(
      { error: "INVALID_USER_ID", message: "用户标识无效。" },
      { status: 400 },
    );
  }

  const result = await deleteUserAccountTransactional(id, {
    id: session.user.id,
    isAdmin: true,
  });

  if (!result.ok) {
    return NextResponse.json(
      { error: result.code, message: result.message },
      { status: result.status },
    );
  }

  return NextResponse.json(
    {
      ok: true,
      deletedUserId: result.deletedUserId,
      deletedEmail: result.deletedEmail,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
