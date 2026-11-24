import { currentUser } from "../http";
import { ProfileError } from "../profiles";
export async function routeUser(request: Request) {
  const user = await currentUser(request);
  if (request.headers.get("X-Learning-User") !== user.id)
    throw new ProfileError(
      401,
      "ACCOUNT_CHANGED",
      "请登录原账号后继续，未把这份路线交给其他账号。",
    );
  return user;
}
