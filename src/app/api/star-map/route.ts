import { currentUser, errorResponse } from "@/lib/http";
import { ProfileError } from "@/lib/profiles";
import { graphLayer } from "@/lib/star-map/model";
import { readStarGraph } from "@/lib/star-map/store";
export async function GET(request: Request) {
  try {
    const user = await currentUser(request);
    if (request.headers.get("X-Learning-User") !== user.id)
      throw new ProfileError(
        403,
        "ACCOUNT_CHANGED",
        "当前账号已切换，请重新打开星图。",
      );
    const layer = graphLayer(
      new URL(request.url).searchParams.get("layer") ?? undefined,
    );
    return Response.json(await readStarGraph(user.id, layer), {
      headers: { "Cache-Control": "private, no-store", Vary: "Cookie" },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
