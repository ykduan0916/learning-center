import { z } from "zod";
import { currentUser, checkOrigin, readJson, errorResponse } from "@/lib/http";
import { collectLesson } from "@/lib/knowledge/collect";
import { ProfileError } from "@/lib/profiles";
const input = z.object({ lessonId: z.string().regex(/^[a-z0-9-]{1,120}$/) }).strict();
export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const user = await currentUser(request);
    const parsed = input.safeParse(await readJson(request, 1024));
    if (!parsed.success)
      throw new ProfileError(400, "INVALID_INPUT", "课程单元编号不正确。");
    return Response.json(await collectLesson(user.id, parsed.data.lessonId));
  } catch (e) {
    return errorResponse(e);
  }
}
