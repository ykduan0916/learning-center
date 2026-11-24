import { learningUser } from "@/lib/learning/request";
import { readLearningCatalog, mutateLearning } from "@/lib/learning/store";
import { checkOrigin, readJson, errorResponse } from "@/lib/http";
export async function GET(request: Request) {
  try {
    const user = await learningUser(request);
    return Response.json(await readLearningCatalog(user.id), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (e) {
    return errorResponse(e);
  }
}
export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const user = await learningUser(request);
    return Response.json(
      await mutateLearning(user.id, await readJson(request, 512 * 1024)),
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    return errorResponse(e);
  }
}
