import { routeUser } from "@/lib/routes/request";
import { errorResponse } from "@/lib/http";
import { exportRoutes } from "@/lib/routes/store";
export async function GET(request: Request) {
  try {
    const user = await routeUser(request);
    return Response.json(await exportRoutes(user.id), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (e) {
    return errorResponse(e);
  }
}
