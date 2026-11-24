import { currentUser, checkOrigin, readJson, errorResponse } from "@/lib/http";
import { mutateKnowledge } from "@/lib/knowledge/store";
import { ProfileError } from "@/lib/profiles";
export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const user = await currentUser(request);
    const data = await readJson(request, 10 * 1024 * 1024);
    if (data?.operation?.type !== "import")
      throw new ProfileError(400, "INVALID_IMPORT", "导入格式不正确。");
    return Response.json(await mutateKnowledge(user.id, data));
  } catch (e) {
    return errorResponse(e);
  }
}
