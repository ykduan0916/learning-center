import { currentUser, errorResponse } from "@/lib/http";
import { ProfileError } from "@/lib/profiles";
import {
  patchWorldExplorationState,
  readWorldExplorationState,
} from "@/lib/star-map/exploration-store";

function assertUserHeader(request: Request, userId: string) {
  if (request.headers.get("X-Learning-User") !== userId) {
    throw new ProfileError(
      403,
      "ACCOUNT_CHANGED",
      "当前账号已切换，请重新打开知识大陆。",
    );
  }
}

export async function GET(request: Request) {
  try {
    const user = await currentUser(request);
    assertUserHeader(request, user.id);
    return Response.json(await readWorldExplorationState(user.id), {
      headers: { "Cache-Control": "private, no-store", Vary: "Cookie" },
    });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const user = await currentUser(request);
    assertUserHeader(request, user.id);
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      throw new ProfileError(400, "INVALID_INPUT", "探索状态更新参数无效。");
    }
    return Response.json(await patchWorldExplorationState(user.id, body), {
      headers: { "Cache-Control": "private, no-store", Vary: "Cookie" },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
