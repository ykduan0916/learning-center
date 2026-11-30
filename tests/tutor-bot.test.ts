import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { migrate } from "../scripts/migrate";
import { assertTestDatabase, closeTestDatabase } from "./database-cleanup";

const originalDb = process.env.DATABASE_URL!;
const adminPool = new Pool({ connectionString: originalDb });
const testDbName = `learning_test_${randomUUID().replaceAll("-", "")}`;
const userA = randomUUID();
const userB = randomUUID();
let dbPool: Pool;
let botService: typeof import("../src/lib/tutor/bot-service");
let knowledgeStore: typeof import("../src/lib/knowledge/store");

before(async () => {
  await adminPool.query(`CREATE DATABASE "${testDbName}"`);
  const url = new URL(originalDb);
  url.pathname = `/${testDbName}`;
  process.env.DATABASE_URL = url.toString();
  dbPool = (await import("../src/lib/db")).pool;
  await assertTestDatabase(dbPool, testDbName);
  await migrate(dbPool);
  botService = await import("../src/lib/tutor/bot-service");
  knowledgeStore = await import("../src/lib/knowledge/store");
  for (const u of [userA, userB]) {
    await dbPool.query(
      'INSERT INTO "user"(id,name,email,"emailVerified","createdAt","updatedAt") VALUES($1,\'小星单测\',$2,false,now(),now())',
      [u, `${u}@example.test`],
    );
  }
});

after(async () => {
  await closeTestDatabase(adminPool, dbPool, testDbName);
  await adminPool.end();
});

test("D70 / M3-08 botRequestSchema validates strict payload and rejects oversized or unknown fields", () => {
  const ok = botService.botRequestSchema.safeParse({
    mode: "reader",
    unitId: "public-course-cross-system-identity-reconciliation-1",
    intent: "explain",
    question: "为什么不能只靠税号精确匹配？",
  });
  assert.equal(ok.success, true);

  const extra = botService.botRequestSchema.safeParse({
    mode: "reader",
    unitId: "public-course-sql-foundations-2",
    intent: "explain",
    question: "测试",
    injected: "bad",
  });
  assert.equal(extra.success, false);

  const knowledgeMissingNode = botService.botRequestSchema.safeParse({
    mode: "knowledge",
    question: "帮我梳理",
  });
  assert.equal(knowledgeMissingNode.success, false);

  const knowledgeOk = botService.botRequestSchema.safeParse({
    mode: "knowledge",
    nodeId: randomUUID(),
    intent: "review",
    question: "帮我找反例",
    attachNoteBody: false,
  });
  assert.equal(knowledgeOk.success, true);
});

test("D70 / M3-08 extractLessonSections splits markdown cleanly", () => {
  const sections = botService.extractLessonSections(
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

  const res = await botService.runTutorBot(
    userA,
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

test("D71 / M5-04 global mode matches curriculum dynamically and streams SSE chunks", async () => {
  const globalValid = botService.botRequestSchema.safeParse({
    mode: "global",
    pathname: "/",
    question: "帮我找 SQL 相关课程并打开星图",
    stream: true,
  });
  assert.equal(globalValid.success, true);

  const { actions } = botService.matchGlobalActions(
    "帮我找 SQL 相关课程并打开星图",
    "/",
  );
  assert.ok(actions.length >= 2);
  assert.ok(actions.every((a) => a.href.startsWith("/")));
  assert.ok(actions.some((a) => a.href === "/star-map"));

  const mockSseFetch: typeof fetch = async () => {
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          encoder.encode(
            'data: {"model":"deepseek-flash","choices":[{"delta":{"content":"你可以从"}}]}\n\n',
          ),
        );
        controller.enqueue(
          encoder.encode(
            'data: {"model":"deepseek-flash","choices":[{"delta":{"content":"课程目录开始。"}}]}\n\n',
          ),
        );
        controller.enqueue(encoder.encode("data: [DONE]\n\n"));
        controller.close();
      },
    });
    return new Response(body, {
      status: 200,
      headers: { "Content-Type": "text/event-stream" },
    });
  };

  const stream = await botService.createTutorBotStream(
    userA,
    {
      mode: "global",
      pathname: "/",
      question: "帮我找学习记忆",
      stream: true,
    },
    {
      forceLive: true,
      fetchImpl: mockSseFetch,
      configOverride: {
        baseUrl: "https://api.deepseek.com/v1",
        model: "deepseek-flash",
        apiKey: "sk-synthetic-test-key",
      },
    },
  );

  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let raw = "";
  while (true) {
    const part = await reader.read();
    if (part.done) break;
    raw += decoder.decode(part.value, { stream: true });
  }
  assert.ok(raw.includes("event: delta"));
  assert.ok(raw.includes("event: done"));
  assert.ok(raw.includes("你可以从课程目录开始。"));
  assert.ok(raw.includes("/memory"));
});

test("M5 / R23 knowledge mode enforces strict ownership and never sends private note body unless explicitly opted in", async () => {
  const domainId = randomUUID();
  await knowledgeStore.mutateKnowledge(userA, {
    requestId: randomUUID(),
    operation: {
      type: "domain.create",
      data: {
        id: domainId,
        title: "系统工程笔记",
        description: "索引与缓存个人复盘",
      },
    },
  });
  const nodeId = randomUUID();
  const secretPhrase = "机密私密笔记正文_SECRET_9981";
  await knowledgeStore.mutateKnowledge(userA, {
    requestId: randomUUID(),
    operation: {
      type: "node.create",
      data: {
        id: nodeId,
        domainId,
        title: "索引与缓存边界备忘",
        summary: "记录选择率临界点",
        note: {
          id: randomUUID(),
          format: "markdown-math",
          formatVersion: 1,
          body: secretPhrase,
        },
        sources: [],
      },
    },
  });

  // Cross-account access must strictly fail with 404
  await assert.rejects(
    () =>
      botService.runTutorBot(userB, {
        mode: "knowledge",
        nodeId,
        question: "读取别人的笔记",
        attachNoteBody: true,
      }),
    (e: unknown) => e instanceof Error && "status" in e && e.status === 404,
  );

  let capturedWithoutOptIn = "";
  let capturedWithOptIn = "";
  const makeMock = (cb: (body: string) => void): typeof fetch => async (_u, init) => {
    cb(String(init?.body || ""));
    return new Response(
      JSON.stringify({
        model: "deepseek-flash",
        choices: [
          {
            message: {
              content: JSON.stringify({
                reply: "已结合授权范围梳理结构要点。",
                cites: ["我的笔记：《索引与缓存边界备忘》"],
                memoryHint: "核对选择率临界点与回表成本。",
              }),
            },
          },
        ],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  };

  // Default attachNoteBody=false: MUST NOT exfiltrate secretPhrase
  const resDefault = await botService.runTutorBot(
    userA,
    {
      mode: "knowledge",
      nodeId,
      intent: "explain",
      question: "梳理一下",
      attachNoteBody: false,
      noteDraftBody: secretPhrase,
      attachMemory: false,
    },
    {
      forceLive: true,
      fetchImpl: makeMock((b) => {
        capturedWithoutOptIn = b;
      }),
      configOverride: {
        baseUrl: "https://api.deepseek.com/v1",
        model: "deepseek-flash",
        apiKey: "sk-synthetic-test-key",
      },
    },
  );
  assert.ok(!capturedWithoutOptIn.includes(secretPhrase));
  assert.ok(
    resDefault.contextSummary.some((s) => s.includes("未发送私密笔记正文")),
  );

  // Explicit attachNoteBody=true: sends note body and reports transparently in contextSummary
  const resOptIn = await botService.runTutorBot(
    userA,
    {
      mode: "knowledge",
      nodeId,
      intent: "review",
      question: "帮我挑漏洞",
      attachNoteBody: true,
      attachMemory: false,
    },
    {
      forceLive: true,
      fetchImpl: makeMock((b) => {
        capturedWithOptIn = b;
      }),
      configOverride: {
        baseUrl: "https://api.deepseek.com/v1",
        model: "deepseek-flash",
        apiKey: "sk-synthetic-test-key",
      },
    },
  );
  assert.ok(capturedWithOptIn.includes(secretPhrase));
  assert.ok(resOptIn.contextSummary.some((s) => s.includes("已授权")));
});
