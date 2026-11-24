import { memoryWriter } from "@/lib/memory/request";
import { currentUser, checkOrigin, readJson, errorResponse } from "@/lib/http";
import { readMemories, mutateMemory } from "@/lib/memory/store";
import { ProfileError } from "@/lib/profiles";
export async function GET(request: Request) {
  try {
    const user = await currentUser(request);
    return Response.json(await readMemories(user.id), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (e) {
    return errorResponse(e);
  }
}
export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const user = await memoryWriter(request),
      data = await readJson(request, 64 * 1024);
    if (data?.operation?.type === "import")
      throw new ProfileError(400, "IMPORT_ENDPOINT", "请使用导入入口。");
    return Response.json(await mutateMemory(user.id, data));
  } catch (e) {
    return errorResponse(e);
  }
}
