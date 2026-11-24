import { z } from "zod";
import { learningUser } from "@/lib/learning/request";
import { readLearningSession } from "@/lib/learning/store";
import { learningNote } from "@/lib/learning/note-store";
import { readDomains } from "@/lib/knowledge/store";
import { resolveBaseUrl } from "@/lib/auth";
import { checkOrigin, readJson, errorResponse } from "@/lib/http";
import { ProfileError } from "@/lib/errors";
type Context = { params: Promise<{ id: string }> };
async function identity(request: Request, context: Context) {
  const user = await learningUser(request),
    { id } = await context.params;
  if (!z.string().uuid().safeParse(id).success)
    throw new ProfileError(404, "NOT_FOUND", "没有找到这条学习记录。");
  return { user, id };
}
export async function GET(request: Request, context: Context) {
  try {
    const { user, id } = await identity(request, context);
    await readLearningSession(user.id, id);
    return Response.json(
      { domains: await readDomains(user.id) },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (e) {
    return errorResponse(e);
  }
}
export async function POST(request: Request, context: Context) {
  try {
    checkOrigin(request);
    const { user, id } = await identity(request, context);
    return Response.json(
      await learningNote(
        user.id,
        id,
        await readJson(request),
        resolveBaseUrl(request),
      ),
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (e) {
    return errorResponse(e);
  }
}
