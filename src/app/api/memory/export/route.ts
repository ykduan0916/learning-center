import { currentUser, errorResponse } from "@/lib/http";
import { exportMemories } from "@/lib/memory/store";
export async function GET(request: Request) {
  try {
    const user = await currentUser(request);
    return Response.json(await exportMemories(user.id), {
      headers: {
        "Cache-Control": "no-store",
        "Content-Disposition": 'attachment; filename="learning-memory.json"',
      },
    });
  } catch (e) {
    return errorResponse(e);
  }
}
