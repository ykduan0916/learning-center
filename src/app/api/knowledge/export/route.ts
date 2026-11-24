import { currentUser, errorResponse } from "@/lib/http";
import { exportKnowledge } from "@/lib/knowledge/store";
export async function GET(request: Request) {
  try {
    const user = await currentUser(request);
    return Response.json(await exportKnowledge(user.id), {
      headers: {
        "Cache-Control": "no-store",
        "Content-Disposition": 'attachment; filename="learning-knowledge.json"',
      },
    });
  } catch (e) {
    return errorResponse(e);
  }
}
