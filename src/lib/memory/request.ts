import { currentUser } from "../http";
import { ProfileError } from "../profiles";
export async function memoryWriter(request: Request) {
  const user = await currentUser(request);
  if (request.headers.get("X-Learning-User") !== user.id)
    throw new ProfileError(
      401,
      "ACCOUNT_CHANGED",
      "当前账号已变化，请登录原账号后保存草稿。",
    );
  return user;
}
