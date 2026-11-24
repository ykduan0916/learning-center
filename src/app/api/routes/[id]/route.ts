import { z } from "zod";
import { routeUser } from "@/lib/routes/request";
import { errorResponse } from "@/lib/http";
import { readRoute } from "@/lib/routes/store";
import { ProfileError } from "@/lib/profiles";
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await routeUser(request),
      { id } = await params,
      version = Number(new URL(request.url).searchParams.get("version") ?? 0);
    if (
      !z.uuid().safeParse(id).success ||
      !Number.isSafeInteger(version) ||
      version < 0
    )
      throw new ProfileError(400, "INVALID_INPUT", "路线或版本标识不正确。");
    return Response.json(await readRoute(user.id, id, version), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (e) {
    return errorResponse(e);
  }
}
