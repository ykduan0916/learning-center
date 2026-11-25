import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { pool } from "@/lib/db";
import { validateAvatarValue } from "@/lib/account/avatar";

export async function PATCH(request: Request) {
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session) {
    return NextResponse.json(
      { error: "UNAUTHORIZED", message: "请先登录后再修改头像。" },
      { status: 401 },
    );
  }

  let body: { image?: unknown } = {};
  try {
    body = (await request.json()) as { image?: unknown };
  } catch {
    return NextResponse.json(
      { error: "INVALID_BODY", message: "请求格式不正确。" },
      { status: 400 },
    );
  }

  const checked = validateAvatarValue(body.image);
  if (!checked.ok) {
    return NextResponse.json(
      { error: "INVALID_AVATAR", message: checked.error },
      { status: 400 },
    );
  }

  await pool.query(
    'UPDATE "user" SET "image" = $1, "updatedAt" = NOW() WHERE id = $2',
    [checked.value, session.user.id],
  );

  return NextResponse.json(
    { ok: true, image: checked.value },
    { headers: { "Cache-Control": "no-store" } },
  );
}
