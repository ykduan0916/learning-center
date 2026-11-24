import { z } from "zod";
import { learningUser } from "@/lib/learning/request";
import { checkOrigin, errorResponse, readJson } from "@/lib/http";
import { ProfileError } from "@/lib/errors";
import {
  tutorCatalog,
  tutorHistory,
  tutorStatus,
  readTutorRecord,
  previewTutor,
  generateTutor,
  cancelTutor,
  tutorCommandSchema,
} from "@/lib/tutor/store";
export const maxDuration = 100;
const headers = { "Cache-Control": "private, no-store" };
function uuid(value: unknown) {
  const r = z.string().uuid().safeParse(value);
  if (!r.success)
    throw new ProfileError(404, "NOT_FOUND", "没有找到这条记录。");
  return r.data;
}
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await learningUser(request),
      id = uuid((await params).id),
      q = new URL(request.url).searchParams;
    let result;
    switch (q.get("mode")) {
      case "catalog":
        result = await tutorCatalog(user.id, id, q.get("stage"));
        break;
      case "history":
        result = await tutorHistory(user.id, id, Number(q.get("offset") ?? 0));
        break;
      case "request":
        result = await tutorStatus(user.id, id, uuid(q.get("requestId")));
        break;
      case "record":
        result = await readTutorRecord(user.id, id, uuid(q.get("requestId")));
        break;
      default:
        throw new ProfileError(
          400,
          "INVALID_TUTOR_QUERY",
          "请选择要读取的辅导内容。",
        );
    }
    return Response.json(result, { headers });
  } catch (e) {
    return errorResponse(e);
  }
}
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    checkOrigin(request);
    const user = await learningUser(request),
      id = uuid((await params).id),
      parsed = tutorCommandSchema.safeParse(await readJson(request, 65536));
    if (!parsed.success)
      throw new ProfileError(
        400,
        "INVALID_TUTOR_INPUT",
        "输入不完整或超过限制，请核对问题和主动思路。",
      );
    const cmd = parsed.data;
    const result =
      cmd.type === "preview"
        ? await previewTutor(user.id, id, cmd)
        : cmd.type === "cancel"
          ? await cancelTutor(user.id, id, cmd.requestId)
          : await generateTutor(user.id, id, cmd);
    // Recheck the original account before returning a potentially long-running answer.
    await learningUser(request);
    return Response.json(result, { headers });
  } catch (e) {
    return errorResponse(e);
  }
}
