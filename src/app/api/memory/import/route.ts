import { memoryWriter } from "@/lib/memory/request";
import { currentUser, checkOrigin, readJson, errorResponse } from "@/lib/http";
import { mutateMemory } from "@/lib/memory/store";
import { ProfileError } from "@/lib/profiles";
export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const user = await memoryWriter(request),
      data = await readJson(request, 2 * 1024 * 1024);
    if (data?.operation?.type !== "import")
      throw new ProfileError(400, "INVALID_IMPORT", "请选择记忆包。");
    return Response.json(await mutateMemory(user.id, data));
  } catch (e) {
    return errorResponse(e);
  }
}
