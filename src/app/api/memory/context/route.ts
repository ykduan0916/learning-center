import { currentUser, errorResponse } from "@/lib/http";
import { readMemoryContext } from "@/lib/memory/store";
export async function GET(request: Request) {
  try {
    const user = await currentUser(request);
    return Response.json(
      await readMemoryContext(
        user.id,
        Object.fromEntries(new URL(request.url).searchParams),
      ),
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    return errorResponse(e);
  }
}
