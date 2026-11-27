import { learningUser } from "@/lib/learning/request";
import { checkOrigin, errorResponse, readJson } from "@/lib/http";
import { runTutorBot } from "@/lib/tutor/bot-service";

export const maxDuration = 60;

export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const user = await learningUser(request);
    const data = await readJson(request, 65536);
    const result = await runTutorBot(user.id, data);
    return Response.json(result, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (e) {
    return errorResponse(e);
  }
}
