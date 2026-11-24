import { learningUser } from "@/lib/learning/request";
import { checkOrigin, readJson, errorResponse } from "@/lib/http";
import {
  readRecommendations,
  previewRecommendation,
  generateRecommendation,
  recommendationCommand,
  commandSchema,
} from "@/lib/recommendation/store";
import { ProfileError } from "@/lib/errors";
export const runtime = "nodejs";
export const maxDuration = 100;
const response = (r: unknown) =>
  Response.json(r, { headers: { "Cache-Control": "private, no-store" } });
export async function GET(request: Request) {
  try {
    const user = await learningUser(request);
    return response(
      await readRecommendations(
        user.id,
        Number(new URL(request.url).searchParams.get("offset") || 0),
      ),
    );
  } catch (e) {
    return errorResponse(e);
  }
}
export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const user = await learningUser(request),
      p = commandSchema.safeParse(await readJson(request, 16384));
    if (!p.success)
      throw new ProfileError(
        400,
        "INVALID_RECOMMENDATION",
        "输入不完整，请重新核对。",
      );
    const c = p.data;
    const result =
      c.action === "preview"
        ? await previewRecommendation(user.id, c)
        : c.action === "send"
          ? await generateRecommendation(user.id, c)
          : await recommendationCommand(user.id, c);
    await learningUser(request);
    return response(result);
  } catch (e) {
    return errorResponse(e);
  }
}
