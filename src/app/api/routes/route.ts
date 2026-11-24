import { routeUser } from "@/lib/routes/request";
import { checkOrigin, readJson, errorResponse } from "@/lib/http";
import { readRoutes, mutateRoute } from "@/lib/routes/store";
import { ProfileError } from "@/lib/profiles";
export async function GET(request: Request) {
  try {
    const user = await routeUser(request);
    return Response.json(await readRoutes(user.id), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (e) {
    return errorResponse(e);
  }
}
export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const user = await routeUser(request),
      data = await readJson(request, 2 * 1024 * 1024);
    if (data?.operation?.type === "import")
      throw new ProfileError(
        400,
        "IMPORT_ENDPOINT",
        "请使用路线文件导入入口。",
      );
    return Response.json(await mutateRoute(user.id, data), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (e) {
    return errorResponse(e);
  }
}
