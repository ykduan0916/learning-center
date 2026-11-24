import { currentUser, checkOrigin, readJson, errorResponse } from "@/lib/http";
import { searchRequestSchema } from "@/lib/search/schema";
import {
  readSearchState,
  previewSelection,
  inspectSelection,
  authorizeSelection,
  revokeSelection,
  refreshSearch,
  querySearch,
} from "@/lib/search/store";
import { ProfileError } from "@/lib/errors";
export const runtime = "nodejs";
async function searchUser(request: Request) {
  const user = await currentUser(request);
  if (request.headers.get("X-Learning-User") !== user.id)
    throw new ProfileError(
      401,
      "ACCOUNT_CHANGED",
      "账号已变化，请重新登录原账号后继续。本次未发送搜索词或资料。",
    );
  return user;
}
const response = (value: unknown) =>
  Response.json(value, { headers: { "Cache-Control": "no-store" } });
export async function GET(request: Request) {
  try {
    const user = await searchUser(request);
    return response(await readSearchState(user.id));
  } catch (e) {
    return errorResponse(e);
  }
}
export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const user = await searchUser(request),
      p = searchRequestSchema.safeParse(await readJson(request, 256 * 1024));
    if (!p.success)
      throw new ProfileError(
        400,
        "INVALID_SEARCH",
        "搜索输入无效，请核对后重试。",
      );
    const c = p.data;
    switch (c.action) {
      case "preview":
        return response(await previewSelection(user.id, c.selection));
      case "inspect":
        return response(await inspectSelection(user.id, c.selection, c.key));
      case "authorize":
        return response(
          await authorizeSelection(
            user.id,
            c.selection,
            c.revision,
            c.fingerprint,
          ),
        );
      case "revoke":
        return response(await revokeSelection(user.id, c.revision));
      case "refresh":
        return response(
          await refreshSearch(user.id, c.revision, c.fingerprint, c.key),
        );
      case "query":
        return response(
          await querySearch(user.id, c.query, c.mode, c.revision),
        );
    }
  } catch (e) {
    return errorResponse(e);
  }
}
