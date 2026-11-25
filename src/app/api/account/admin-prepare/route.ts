import { NextResponse } from "next/server";
import { ensureAdminAccount, isAdminIdentifier } from "@/lib/account/admin";

export async function POST(request: Request) {
  let body: { identifier?: unknown } = {};
  try {
    body = (await request.json()) as { identifier?: unknown };
  } catch {
    return NextResponse.json(
      { ok: false, error: "INVALID_BODY" },
      { status: 400 },
    );
  }

  const identifier =
    typeof body.identifier === "string" ? body.identifier.trim() : "";
  if (!isAdminIdentifier(identifier)) {
    return NextResponse.json(
      { ok: false, error: "NOT_ADMIN_IDENTIFIER" },
      { status: 400 },
    );
  }

  try {
    const admin = await ensureAdminAccount();
    return NextResponse.json(
      { ok: true, email: admin.email },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("Failed to prepare admin account:", error);
    return NextResponse.json(
      { ok: false, error: "ADMIN_PREPARE_FAILED" },
      { status: 503 },
    );
  }
}
