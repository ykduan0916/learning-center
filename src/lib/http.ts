import { auth } from "./auth";
import { ProfileError } from "./profiles";
export async function currentUser(request: Request) {
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session)
    throw new ProfileError(
      401,
      "UNAUTHORIZED",
      "登录已失效，草稿仍保留，请重新登录。",
    );
  return session.user;
}
export function checkOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) {
    throw new ProfileError(403, "INVALID_ORIGIN", "请求来源不受信任。");
  }
  const allowed = new Set<string>();
  if (process.env.BETTER_AUTH_URL) allowed.add(process.env.BETTER_AUTH_URL);
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    allowed.add(`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`);
  }
  if (process.env.VERCEL_URL) {
    allowed.add(`https://${process.env.VERCEL_URL}`);
  }
  if (process.env.VERCEL === "1") {
    const fwdHost =
      request.headers.get("x-forwarded-host") || request.headers.get("host");
    if (fwdHost) {
      allowed.add(`https://${fwdHost}`);
    }
    try {
      allowed.add(new URL(request.url).origin);
    } catch {}
  }
  if (!allowed.has(origin)) {
    throw new ProfileError(403, "INVALID_ORIGIN", "请求来源不受信任。");
  }
}
export async function readJson(request: Request, maxBytes = 32768) {
  if (!request.headers.get("content-type")?.startsWith("application/json"))
    throw new ProfileError(415, "INVALID_TYPE", "需要 JSON 格式。");
  const reader = request.body?.getReader();
  if (!reader) throw new ProfileError(400, "INVALID_JSON", "输入为空。");
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new ProfileError(413, "TOO_LARGE", "输入超过大小限制。");
    }
    chunks.push(value);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new ProfileError(400, "INVALID_JSON", "无法读取输入。");
  }
}
export function errorResponse(error: unknown) {
  if (error instanceof ProfileError)
    return Response.json(
      { code: error.code, message: error.message },
      { status: error.status },
    );
  console.error(
    "Request failed",
    error instanceof Error ? error.name : "UnknownError",
  );
  return Response.json(
    { code: "UNAVAILABLE", message: "暂时无法保存或读取，请保留草稿后重试。" },
    { status: 503 },
  );
}
