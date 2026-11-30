import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { pool } from "@/lib/db";
import { checkOrigin } from "@/lib/http";
import {
  deleteUserAccountTransactional,
  displayIdentifierForUser,
  getAdminPersonalOwnerEmail,
  isAdminUser,
} from "@/lib/account/admin";

export async function GET(request: Request) {
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session) {
    return NextResponse.json(
      { error: "UNAUTHORIZED" },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }

  const userRes = await pool.query<{
    id: string;
    name: string;
    email: string;
    image: string | null;
  }>('SELECT id, name, email, image FROM "user" WHERE id = $1 LIMIT 1', [
    session.user.id,
  ]);
  const dbUser = userRes.rows[0];
  if (!dbUser) {
    return NextResponse.json(
      { error: "USER_NOT_FOUND" },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }

  const admin = isAdminUser(dbUser);

  return NextResponse.json(
    {
      user: {
        id: dbUser.id,
        name: dbUser.name,
        email: dbUser.email,
        displayIdentifier: displayIdentifierForUser(dbUser),
        image: dbUser.image,
        isAdmin: admin,
        ...(admin ? { ownerSwitchEmail: getAdminPersonalOwnerEmail() } : {}),
      },
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function DELETE(request: Request) {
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
      { error: "UNAUTHORIZED", message: "请先登录。" },
      { status: 401 },
    );
  }

  const admin = isAdminUser(session.user);
  const result = await deleteUserAccountTransactional(session.user.id, {
    id: session.user.id,
    isAdmin: admin,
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
