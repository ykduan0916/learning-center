import { learningUser } from "@/lib/learning/request";
import { checkOrigin, errorResponse, readJson } from "@/lib/http";
import { createTutorBotStream, runTutorBot } from "@/lib/tutor/bot-service";

export const maxDuration = 60;

export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const user = await learningUser(request);
    const data = (await readJson(request, 65536)) as Record<string, unknown>;
    if (data && data.stream === true) {
      const stream = await createTutorBotStream(user.id, data);
      return new Response(stream, {
        headers: {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "private, no-cache, no-transform",
          Connection: "keep-alive",
        },
      });
    }
    const result = await runTutorBot(user.id, data);
    return Response.json(result, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (e) {
    return errorResponse(e);
  }
}
