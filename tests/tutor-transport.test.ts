import test from "node:test";
import assert from "node:assert/strict";
import { fixtures } from "./fixtures/tutor";
import { callModel, BASE, MODEL } from "../src/lib/tutor/transport";
import { TutorProviderError } from "../src/lib/tutor/transport";
const ctx = (await fixtures())[0].context;
test("请求仅用固定模型和来源，没有工具/自动联网/账户数据，正文和usage之外不导出", async () => {
  let calls = 0;
  const response = await callModel(
    ctx,
    "synthetic-test-key",
    async (input, options) => {
      calls++;
      assert.equal(input, `${BASE}/chat/completions`);
      assert.equal(options!.redirect, "error");
      const b = JSON.parse(options!.body as string);
      assert.equal(b.model, MODEL);
      assert.equal(b.enable_thinking, true);
      assert.equal(b.reasoning_effort, "high");
      assert.ok(!b.tools && !b.enable_search);
      assert.equal(b.messages.length, 2);
      assert.deepEqual(JSON.parse(b.messages[1].content), ctx);
      return Response.json({
        model: MODEL,
        id: "synthetic",
        choices: [
          {
            finish_reason: "stop",
            message: {
              content: '{"answer":"合成"}',
              reasoning_content: "NOT_TO_STORE",
            },
          },
        ],
        usage: { prompt_tokens: 10, completion_tokens: 4, total_tokens: 14 },
      });
    },
  );
  assert.equal(calls, 1);
  assert.ok(!JSON.stringify(response).includes("NOT_TO_STORE"));
});
test("HTTP错误不重试，也不将服务商错误正文/凭证抛到日志", async () => {
  let calls = 0;
  await assert.rejects(
    () =>
      callModel(ctx, "synthetic-test-key", async () => {
        calls++;
        return new Response("private diagnostic", { status: 403 });
      }),
    /PROVIDER_HTTP_ERROR/,
  );
  assert.equal(calls, 1);
});
test("传输/超时错误不重试", async () => {
  let calls = 0;
  await assert.rejects(
    () =>
      callModel(ctx, "synthetic-test-key", async () => {
        calls++;
        throw new DOMException("timeout", "TimeoutError");
      }),
    { name: "TimeoutError" },
  );
  assert.equal(calls, 1);
});
test("无效用量与空白输出拒绝，不把HTTP200当回答成功", async () => {
  await assert.rejects(
    () =>
      callModel(ctx, "synthetic-test-key", async () =>
        Response.json({ choices: [{ message: { content: " " } }] }),
      ),
    /PROVIDER_CONTENT_INVALID/,
  );
  await assert.rejects(
    () =>
      callModel(ctx, "synthetic-test-key", async () =>
        Response.json({
          choices: [{ message: { content: "{}" } }],
          usage: { prompt_tokens: -1, completion_tokens: 1, total_tokens: 0 },
        }),
      ),
    /PROVIDER_USAGE_INVALID/,
  );
});
test("过大响应流中断，非JSON响应拒绝", async () => {
  await assert.rejects(
    () =>
      callModel(
        ctx,
        "synthetic-test-key",
        async () => new Response("x".repeat(262145)),
      ),
    /PROVIDER_BODY_TOO_LARGE/,
  );
  await assert.rejects(
    () =>
      callModel(
        ctx,
        "synthetic-test-key",
        async () => new Response("not json"),
      ),
    /PROVIDER_JSON_INVALID/,
  );
});

test("空回答保留安全结束原因与用量，诊断不带推理正文", async () => {
  try {
    await callModel(ctx, "synthetic-test-key", async () =>
      Response.json({
        choices: [
          {
            finish_reason: "length",
            message: { content: "", reasoning_content: "PRIVATE_REASONING" },
          },
        ],
        usage: {
          prompt_tokens: 10,
          completion_tokens: 6000,
          total_tokens: 6010,
        },
      }),
    );
    assert.fail("Expected invalid content");
  } catch (e) {
    assert.ok(e instanceof TutorProviderError);
    assert.equal(e.diagnostic?.finishReason, "length");
    assert.equal(e.diagnostic?.outputTokens, 6000);
    assert.ok(!JSON.stringify(e).includes("PRIVATE_REASONING"));
  }
});
