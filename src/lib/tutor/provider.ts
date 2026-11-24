import { readFile } from "node:fs/promises";
import { parseEnv } from "node:util";
import { ProfileError } from "../errors";
import type { TutorContext } from "./context";
import { callModel, MODEL, BASE } from "./transport";

export type TutorProvider = (
  context: TutorContext,
) => ReturnType<typeof callModel>;
export async function tutorCredential() {
  const url = process.env.DATABASE_URL;
  if (
    !url ||
    process.env.LEARNING_E2E === "1" ||
    /^learning_(test|e2e|restore)_/.test(new URL(url).pathname.slice(1))
  )
    throw new ProfileError(
      503,
      "TEST_CLOUD_DISABLED",
      "隔离测试禁止读取真实模型凭证。",
    );
  try {
    const values = parseEnv(
      await readFile("/Users/getui/bsg-algo-onto-os/yaml/.env", "utf8"),
    );
    if (
      values.ONTOOS_LLM_BASE_URL !== BASE ||
      values.ONTOOS_LLM_MODEL !== MODEL ||
      !values.ONTOOS_LLM_API_KEY ||
      /\s/.test(values.ONTOOS_LLM_API_KEY)
    )
      throw Error("configuration mismatch");
    return values.ONTOOS_LLM_API_KEY;
  } catch {
    throw new ProfileError(
      503,
      "TUTOR_CONFIGURATION",
      "辅导模型配置无法使用，请核对配置；没有切换模型。",
    );
  }
}
// Explicit injection for isolated synthetic integration. App callers use cloudTutor.
export const createTutorProvider =
  (
    credential: () => Promise<string>,
    request: typeof fetch = fetch,
  ): TutorProvider =>
  async (context) =>
    callModel(context, await credential(), request);
export const cloudTutor = createTutorProvider(tutorCredential);
