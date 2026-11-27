import { readFile } from "node:fs/promises";
import { timingSafeEqual } from "node:crypto";
import { ProfileError } from "../errors";
import { isAdminUser } from "../account/admin";

export async function requireContentMaintainer(
  request: Request,
  userEmail?: string | null,
) {
  if (userEmail && isAdminUser({ email: userEmail })) {
    return;
  }
  const supplied = request.headers.get("x-content-review-token") || "";
  const tokenFile = `.runtime/${process.env.LEARNING_E2E === "1" ? "e2e-token" : "setup-token"}`;
  let expected = "";
  try {
    expected = (await readFile(/*turbopackIgnore: true*/ tokenFile, "utf8")).trim();
  } catch {
    if (process.env.LEARNING_E2E !== "1") {
      expected = process.env.LEARNING_SETUP_TOKEN?.trim() ?? "";
    }
  }
  if (
    !/^[a-f0-9]{64}$/.test(supplied) ||
    !/^[a-f0-9]{64}$/.test(expected) ||
    !timingSafeEqual(Buffer.from(supplied), Buffer.from(expected))
  )
    throw new ProfileError(
      403,
      "MAINTAINER_REQUIRED",
      "公共内容发布需要本机维护入口。普通学习账号不能修改公共内容。",
    );
}
