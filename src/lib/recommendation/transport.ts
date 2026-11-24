// Bounded recommendation adapter; credentials remain server-side.
import { messages, type RecommendationContext } from "./context";
export const MODEL = "deepseek-v4.1-flash";
export const BASE = "https://dashscope.aliyuncs.com/compatible-mode/v1";
export const PARAMETERS = {
  model: MODEL,
  stream: false,
  enable_thinking: true,
  reasoning_effort: "high",
  response_format: { type: "json_object" },
  max_tokens: 12000,
  temperature: 0,
};
export class RecommendationProviderError extends Error {
  constructor(
    public code: string,
    public status: number | null = null,
    public diagnostic: Record<string, string | number | null> | null = null,
  ) {
    super(code);
  }
}
export async function callModel(
  context: RecommendationContext,
  key: string,
  request: typeof fetch = fetch,
) {
  if (!key || /\s/.test(key))
    throw new RecommendationProviderError("INVALID_CREDENTIAL");
  const response = await request(`${BASE}/chat/completions`, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(90000),
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${key}`,
    },
    body: JSON.stringify({ ...PARAMETERS, messages: messages(context) }),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new RecommendationProviderError(
      "PROVIDER_HTTP_ERROR",
      response.status,
    );
  }
  const reader = response.body?.getReader();
  if (!reader) throw new RecommendationProviderError("EMPTY_PROVIDER_BODY");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > 262144) {
        await reader.cancel();
        throw new RecommendationProviderError("PROVIDER_BODY_TOO_LARGE");
      }
      chunks.push(part.value);
    }
  } finally {
    reader.releaseLock();
  }
  let data;
  try {
    data = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new RecommendationProviderError("PROVIDER_JSON_INVALID");
  }
  const choice = data?.choices?.[0],
    usage = data?.usage;
  if (
    typeof choice?.message?.content !== "string" ||
    !choice.message.content.trim() ||
    choice.message.content.length > 60000
  )
    throw new RecommendationProviderError("PROVIDER_CONTENT_INVALID", null, {
      finishReason:
        typeof choice?.finish_reason === "string" ? choice.finish_reason : null,
      contentType: typeof choice?.message?.content,
      contentLength:
        typeof choice?.message?.content === "string"
          ? choice.message.content.length
          : null,
      inputTokens: Number.isSafeInteger(usage?.prompt_tokens)
        ? usage.prompt_tokens
        : null,
      outputTokens: Number.isSafeInteger(usage?.completion_tokens)
        ? usage.completion_tokens
        : null,
      totalTokens: Number.isSafeInteger(usage?.total_tokens)
        ? usage.total_tokens
        : null,
    });
  if (choice.message.tool_calls?.length)
    throw new RecommendationProviderError("UNEXPECTED_TOOL_CALL");
  if (
    ![
      usage?.prompt_tokens,
      usage?.completion_tokens,
      usage?.total_tokens,
    ].every((x) => Number.isSafeInteger(x) && x >= 0)
  )
    throw new RecommendationProviderError("PROVIDER_USAGE_INVALID");
  // Store answer text and usage only; never return hidden reasoning or headers.
  return {
    content: choice.message.content as string,
    finishReason: String(choice.finish_reason),
    providerModel: String(data.model),
    requestId: String(data.id),
    usage: {
      inputTokens: usage.prompt_tokens as number,
      outputTokens: usage.completion_tokens as number,
      totalTokens: usage.total_tokens as number,
      cachedTokens: Number.isSafeInteger(
        usage.prompt_tokens_details?.cached_tokens,
      )
        ? usage.prompt_tokens_details.cached_tokens
        : null,
    },
    responseBytes: size,
  };
}
