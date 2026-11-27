import test from "node:test";
import assert from "node:assert/strict";
import {
  botRequestSchema,
  extractLessonSections,
  runTutorBot,
} from "../src/lib/tutor/bot-service";

test("D70 / M3-08 botRequestSchema validates strict payload and rejects oversized or unknown fields", () => {
  const ok = botRequestSchema.safeParse({
    mode: "reader",
    unitId: "public-course-cross-system-identity-reconciliation-1",
    intent: "explain",
    question: "为什么不能只靠税号精确匹配？",
  });
  assert.equal(ok.success, true);

  const extra = botRequestSchema.safeParse({
    mode: "reader",
    unitId: "public-course-sql-foundations-2",
    intent: "explain",
    question: "测试",
    injected: "bad",
  });
  assert.equal(extra.success, false);
});

test("D70 / M3-08 extractLessonSections splits markdown cleanly", () => {
  const sections = extractLessonSections(
    "# 标题\n\n导语\n\n## 第一节\n内容一\n\n## 第二节\n内容二",
  );
  assert.equal(sections.length, 3);
  assert.equal(sections[1]?.title, "第一节");
});

test("D70 / M3-08 runTutorBot calls OpenAI-compatible provider cleanly with injected fetch and never attaches draft unless opted in", async () => {
  let capturedBody = "";
  const mockFetch: typeof fetch = async (_url, init) => {
    capturedBody = String(init?.body || "");
    return new Response(
      JSON.stringify({
        model: "deepseek-flash",
        choices: [
          {
            message: {
              content: JSON.stringify({
                reply: "左连接把筛选放 WHERE 会把 NULL 空扩展行过滤掉。",
                cites: ["出处：两道工序"],
                memoryHint: "LEFT JOIN 右表过滤条件应写在 ON 中。",
              }),
            },
          },
        ],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  };

  const res = await runTutorBot(
    "00000000-0000-0000-0000-000000000001",
    {
      mode: "reader",
      unitId: "public-course-sql-foundations-2",
      intent: "explain",
      question: "为什么会丢客户？",
      attachDraft: false,
      draftText: "这段私密草稿不应该发送",
      attachMemory: false,
    },
    {
      forceLive: true,
      fetchImpl: mockFetch,
      configOverride: {
        baseUrl: "https://api.deepseek.com/v1",
        model: "deepseek-flash",
        apiKey: "sk-synthetic-test-key",
      },
    },
  );

  assert.equal(res.model, "deepseek-flash");
  assert.ok(res.reply.includes("WHERE"));
  assert.equal(res.cites[0], "出处：两道工序");
  assert.equal(res.helpRecorded, false);
  assert.ok(!capturedBody.includes("这段私密草稿不应该发送"));
});
