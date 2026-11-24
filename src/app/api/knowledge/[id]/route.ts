import { currentUser, errorResponse } from "@/lib/http";
import { readNode } from "@/lib/knowledge/store";
import { z } from "zod";
import { ProfileError } from "@/lib/profiles";
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await currentUser(request);
    const { id } = await params;
    if (!z.string().uuid().safeParse(id).success)
      throw new ProfileError(404, "NOT_FOUND", "知识不存在。");
    return Response.json(await readNode(user.id, id), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (e) {
    return errorResponse(e);
  }
}
