import { readFile, stat } from "node:fs/promises";
import { parseEnv } from "node:util";
import type { PoolClient } from "pg";
import { randomUUID } from "node:crypto";
import { ProfileError } from "../errors";
import { INSTRUCTION, MODEL } from "./text";
export type EmbeddingProvider = (
  texts: string[],
  kind: "query" | "document",
  db: PoolClient,
) => Promise<number[][]>;
const configPath = ".runtime/search-cloud.private.json";
const endpoint =
  "https://dashscope.aliyuncs.com/api/v1/services/embeddings/text-embedding/text-embedding";
function unavailable(message: string, code = "CLOUD_UNAVAILABLE"): never {
  throw new ProfileError(503, code, message);
}
async function config() {
  const info = await stat(configPath);
  if ((info.mode & 0o077) !== 0)
    unavailable("云端配置权限不正确，请检查本机配置。");
  const c = JSON.parse(await readFile(configPath, "utf8"));
  if (
    c.version !== 2 ||
    c.model !== MODEL ||
    c.region !== "cn-beijing" ||
    c.dailyLimitMicros !== null ||
    c.dailyCallLimit !== null ||
    c.credentialSource !== "ontoos_bailian"
  )
    unavailable("云端调用配置尚未确认。");
  return c;
}
export async function cloudAvailable() {
  try {
    await config();
    return process.env.LEARNING_E2E !== "1";
  } catch {
    return false;
  }
}
async function credentials() {
  // The default adapter must never read real credentials in ordinary tests.
  if (
    process.env.LEARNING_E2E === "1" ||
    /^learning_(test|e2e|restore)_/.test(
      new URL(process.env.DATABASE_URL!).pathname.slice(1),
    )
  )
    unavailable("隔离测试禁止调用真实凭证。", "TEST_CLOUD_DISABLED");
  try {
    await config();
  } catch (e) {
    if (e instanceof ProfileError) throw e;
    unavailable("云端调用尚未启用，请先完成本机配置；本地关键词仍可用。");
  }
  const values = parseEnv(
    await readFile("/Users/getui/bsg-algo-onto-os/yaml/.env", "utf8"),
  );
  if (
    values.ONTOOS_LLM_BASE_URL !==
      "https://dashscope.aliyuncs.com/compatible-mode/v1" ||
    !values.ONTOOS_LLM_API_KEY ||
    /\s/.test(values.ONTOOS_LLM_API_KEY)
  )
    unavailable("现有百炼北京配置不匹配，请核对后重试。");
  return values.ONTOOS_LLM_API_KEY;
}
export function validateVectors(
  raw: unknown,
  count: number,
): { vectors: number[][]; tokens: number } {
  const r = raw as {
    output?: { embeddings?: { text_index: number; embedding: number[] }[] };
    usage?: { total_tokens: number };
  };
  const rows = r?.output?.embeddings;
  if (!Array.isArray(rows) || rows.length !== count)
    throw Error("Invalid provider result");
  const vectors: number[][] = [];
  for (const row of rows) {
    if (
      !Number.isInteger(row.text_index) ||
      row.text_index < 0 ||
      row.text_index >= count ||
      vectors[row.text_index] ||
      !Array.isArray(row.embedding) ||
      row.embedding.length !== 1024 ||
      !row.embedding.every(
        (v) => typeof v === "number" && Number.isFinite(v),
      ) ||
      !row.embedding.some((v) => v !== 0)
    )
      throw Error("Invalid provider vector");
    vectors[row.text_index] = row.embedding;
  }
  const tokens = r.usage?.total_tokens;
  if (!Number.isSafeInteger(tokens) || tokens! < 0)
    throw Error("Invalid provider usage");
  return { vectors, tokens: tokens! };
}
export async function reserve(
  db: PoolClient,
  texts: string[],
  purpose: "query" | "document",
) {
  const tokens = texts.reduce(
      (n, s) =>
        n +
        Buffer.byteLength(s, "utf8") +
        Buffer.byteLength(INSTRUCTION, "utf8") +
        1024,
      0,
    ),
    micros = Math.ceil(tokens / 2),
    id = randomUUID();
  // D39: this is durable usage accounting, not a daily quota reservation.
  // A single insert is atomic; no cross-request quota lock is needed.
  await db.query(
    "INSERT INTO search_cloud_usage(id,day,purpose,reserved_micros,reserved_tokens,status) VALUES($1,(now() AT TIME ZONE 'Asia/Shanghai')::date,$2,$3,$4,'reserved')",
    [id, purpose, micros, tokens],
  );
  return { id, tokens };
}
// Credential/transport injection is for explicit isolated integration harnesses.
// Application callers use cloudEmbedding below, which retains the test guard.
export function createCloudEmbedding(
  loadCredential: () => Promise<string>,
  request: typeof fetch = fetch,
): EmbeddingProvider {
  return async (texts, kind, db) => {
    if (
      !texts.length ||
      texts.length > 10 ||
      texts.some((s) => !s || Buffer.byteLength(s) > 6000)
    )
      unavailable("发送片段超过范围，未发起请求。");
    const key = await loadCredential(),
      r = await reserve(db, texts, kind);
    try {
      const response = await request(endpoint, {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(10000),
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${key}`,
        },
        body: JSON.stringify({
          model: MODEL,
          input: { texts },
          parameters: {
            dimension: 1024,
            output_type: "dense",
            text_type: kind,
            ...(kind === "query" ? { instruct: INSTRUCTION } : {}),
          },
        }),
      });
      if (!response.ok) {
        await response.body?.cancel();
        unavailable(
          response.status === 401 || response.status === 403
            ? "模型服务鉴权失败，请核对配置；没有切换模型。"
            : "模型服务暂时不可用，可稍后重试。",
        );
      }
      const reader = response.body?.getReader();
      if (!reader) throw Error("Missing provider body");
      const parts: Uint8Array[] = [];
      let size = 0;
      while (true) {
        const r = await reader.read();
        if (r.done) break;
        size += r.value.byteLength;
        if (size > 1024 * 1024) {
          await reader.cancel();
          throw Error("Provider response too large");
        }
        parts.push(r.value);
      }
      const body = Buffer.concat(parts).toString("utf8");
      const { vectors, tokens } = validateVectors(
        JSON.parse(body),
        texts.length,
      );
      await db.query(
        "UPDATE search_cloud_usage SET actual_tokens=$2,status=$3 WHERE id=$1",
        [r.id, tokens, tokens > r.tokens ? "exceeded" : "ok"],
      );
      // Keep the estimate variance for audit; D39 does not impose a cost cutoff.
      return vectors;
    } catch (e) {
      await db.query(
        "UPDATE search_cloud_usage SET status='failed' WHERE id=$1 AND status='reserved'",
        [r.id],
      );
      if (e instanceof ProfileError) throw e;
      unavailable("云端调用未完成，未自动重试；本地关键词仍可用。");
    }
  };
}
export const cloudEmbedding = createCloudEmbedding(credentials);
