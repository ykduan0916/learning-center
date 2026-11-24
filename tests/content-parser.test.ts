import { test } from "node:test";
import assert from "node:assert/strict";
import { parseSource } from "../src/lib/content-pipeline/parse";
import { registeredSources } from "../src/lib/content-pipeline/registry";
import { fetchSource } from "../src/lib/content-pipeline/fetch";
import {
  makeContext,
  generateContent,
} from "../src/lib/content-pipeline/generate";
import { validateGeneration } from "../src/lib/content-pipeline/schema";
import { compileLesson } from "../src/lib/content-pipeline/compile";
import { publicContent } from "../src/lib/learning/content";
import { sampleBody, syntheticDraft } from "./fixtures/content-pipeline";
const source = { ...registeredSources[0], roots: ["main"] };
const doc = () => parseSource(sampleBody(), source);
test("正文保留章节代码表格公式，导航变化不造成正文改版", () => {
  const a = doc(),
    b = parseSource(
      sampleBody().replace("站点导航与广告", "新的导航内容"),
      source,
    );
  assert.equal(a.availability, "body");
  assert.equal(a.bodyHash, b.bodyHash);
  for (const k of ["heading", "paragraph", "code", "table", "formula"])
    assert.ok(a.blocks.some((b) => b.kind === k));
  assert.ok(a.blocks.find((b) => b.kind === "code")?.text.includes("\n"));
  assert.ok(a.blocks.find((b) => b.kind === "formula")?.text.includes("x^2"));
  assert.notEqual(
    a.bodyHash,
    parseSource(sampleBody("已修订"), source).bodyHash,
  );
});
test("空正文、登录页与过大块不能当成成功教学来源", () => {
  assert.equal(
    parseSource("<main><h1>短摘要</h1></main>", source).availability,
    "limited",
  );
  assert.equal(
    parseSource(
      sampleBody().replace("合成数据判断教学", "Access denied"),
      source,
    ).availability,
    "limited",
  );
  assert.equal(
    parseSource(`<main><p>${"x".repeat(16001)}</p></main>`, source)
      .availability,
    "limited",
  );
  assert.equal(
    parseSource(sampleBody(), { ...source, roots: ["#missing"] }).availability,
    "limited",
  );
});
test("嵌套列表保留模型与条件的归属，相同子句不能跨分支去重", () => {
  const body = `<main><h1>模型选择</h1><ul>
    <li>股权估值<ul><li>杠杆稳定</li><li>需要预测</li></ul></li>
    <li>企业估值<div><ul><li><p>杠杆变化</p><ol><li>债务支付不逐项进入企业现金流</li></ol></li><li>需要预测</li></ul></div></li>
  </ul></main>`;
  const parsed = parseSource(body, source);
  const texts = parsed.blocks.filter(b => b.kind === "list").map(b => b.text);
  assert.ok(texts.includes("股权估值 → 杠杆稳定"));
  assert.ok(texts.includes("企业估值 → 杠杆变化 → 债务支付不逐项进入企业现金流"));
  assert.ok(texts.includes("股权估值 → 需要预测"));
  assert.ok(texts.includes("企业估值 → 需要预测"));
  assert.ok(!texts.some(t => t.startsWith("股权估值") && t.includes("债务支付")));
  const reparented = parseSource(body.replace("股权估值", "另外一个模型"), source);
  assert.notEqual(parsed.bodyHash, reparented.bodyHash);
});
test("列表里的代码表格保持类型，引用块前后文字不因嵌套段落丢失", () => {
  const parsed = parseSource(`<main><ul><li>核查步骤<pre>SELECT 1;\nSELECT 2;</pre><table><tr><td>成本</td><td>3</td></tr></table></li></ul><blockquote>前提<p>观察</p>结论</blockquote></main>`, source);
  assert.ok(parsed.blocks.some(b => b.kind === "list" && b.text === "核查步骤"));
  assert.ok(parsed.blocks.some(b => b.kind === "code" && b.text === "SELECT 1;\nSELECT 2;"));
  assert.ok(parsed.blocks.some(b => b.kind === "table" && b.text.includes("成本")));
  assert.deepEqual(parsed.blocks.filter(b => b.kind === "paragraph").map(b => b.text), ["前提", "观察", "结论"]);
});
test("输入有限正文，输出需要真实块引用及教学结构；原答答案不提前公开", () => {
  const c = makeContext(doc(), source),
    d = syntheticDraft(c);
  validateGeneration({ drafts: [d] }, c);
  assert.throws(
    () =>
      validateGeneration({ drafts: [{ ...d, domainIds: ["imaginary"] }] }, c),
    /UNKNOWN_DOMAIN/,
  );
  assert.throws(
    () =>
      validateGeneration(
        {
          drafts: [
            {
              ...d,
              example: { ...d.example, references: ["b-0000000000000000"] },
            },
          ],
        },
        c,
      ),
    /INVALID_SOURCE_REFERENCE/,
  );
  assert.throws(
    () => validateGeneration({ drafts: [d, d] }, c),
    /DUPLICATE_TOPIC/,
  );
  assert.throws(
    () =>
      validateGeneration(
        { drafts: [{ ...d, summary: "![remote](https://x.invalid/pixel)" }] },
        c,
      ),
    /UNSUPPORTED_EMBED/,
  );
  const compiled = compileLesson(d, doc(), "public-synthetic", "v1");
  assert.ok(compiled.lesson.includes("先确定比较对象"));
  assert.ok(
    !JSON.stringify(publicContent(compiled)).includes(d.practice.reference),
  );
  assert.ok(
    !JSON.stringify(publicContent(compiled)).includes(d.transfer.reference),
  );
});
test("自动上下文只取公开结构块，限制长度且标注遗漏", () => {
  const s = doc();
  s.blocks = Array.from({ length: 100 }, (_, i) => ({
    ...s.blocks[1],
    id: `b-${String(i).padStart(16, "0")}`,
    text: "公开文字".repeat(200),
  }));
  const c = makeContext(s, source);
  assert.ok(c.omittedBlocks > 0);
  assert.ok(c.blocks.reduce((n, b) => n + b.text.length, 0) <= 14000);
  assert.ok(
    c.blocks.reduce((n, b) => n + JSON.stringify(b).length, 0) <= 30000,
  );
  assert.ok(c.blocks.length <= 180);
  assert.equal(c.totalBlocks, 100);
  assert.ok(!("profile" in c));
});
const resolve = (async () => [
  { address: "203.0.113.2", family: 4 },
]) as unknown as Parameters<typeof fetchSource>[3];
test("条件请求、跨来源跳转、非HTML和体积限制可区分", async () => {
  let condition = "";
  const same = await fetchSource(
    source,
    { etag: '"v1"', modified: "" },
    async (_url, init) => {
      condition = new Headers(init?.headers).get("if-none-match") || "";
      return new Response(null, { status: 304 });
    },
    resolve,
  );
  assert.equal(same.status, "unchanged");
  assert.equal(condition, '"v1"');
  await assert.rejects(
    () =>
      fetchSource(
        source,
        undefined,
        async () =>
          new Response(null, {
            status: 302,
            headers: { location: "https://other.invalid/path" },
          }),
        resolve,
      ),
    /REDIRECT_REQUIRES_REVIEW/,
  );
  await assert.rejects(
    () =>
      fetchSource(
        source,
        undefined,
        async () =>
          new Response("{}", {
            headers: { "content-type": "application/json" },
          }),
        resolve,
      ),
    /FORMAT_NOT_CONNECTED/,
  );
  await assert.rejects(
    () =>
      fetchSource(
        source,
        undefined,
        async () =>
          new Response("x".repeat(2097153), {
            headers: { "content-type": "text/html" },
          }),
        resolve,
      ),
    /SOURCE_TOO_LARGE/,
  );
  await assert.rejects(
    () =>
      fetchSource(
        source,
        undefined,
        async () => new Response(null, { status: 304 }),
        resolve,
      ),
    /UNEXPECTED_NOT_MODIFIED/,
  );
});
test("模型调用只接收上下文，拒绝截断、工具请求和错误出处", async () => {
  const c = makeContext(doc(), source),
    d = syntheticDraft(c);
  const modelDraft = JSON.parse(JSON.stringify(d));
  for (const section of [
    ...modelDraft.sections,
    modelDraft.example,
    modelDraft.counterexample,
    modelDraft.practice,
    modelDraft.transfer,
  ]) {
    section.references = section.references.map(
      (id: string) => `S${c.blocks.findIndex((b) => b.id === id) + 1}`,
    );
  }
  let sent: any;
  const request = async (_url: unknown, init?: RequestInit) => {
    sent = JSON.parse(String(init?.body));
    return Response.json({
      model: "synthetic",
      id: "test",
      usage: { prompt_tokens: 100, completion_tokens: 100, total_tokens: 200 },
      choices: [
        {
          finish_reason: "stop",
          message: { content: JSON.stringify({ drafts: [modelDraft] }) },
        },
      ],
    });
  };
  const r = await generateContent(c, "synthetic-key", request);
  assert.equal(r.drafts.length, 1);
  assert.deepEqual(
    r.drafts[0].sections[0].references,
    d.sections[0].references,
  );
  const wire = JSON.parse(sent.messages[1].content);
  assert.equal(wire.blocks[0].id, "S1");
  assert.equal(wire.blocks[0].text, c.blocks[0].text);
  assert.equal(wire.documentHash, c.documentHash);
  await assert.rejects(
    () =>
      generateContent(c, "synthetic-key", async () =>
        Response.json({
          choices: [{ finish_reason: "length", message: { content: "{}" } }],
        }),
      ),
    /MODEL_INCOMPLETE/,
  );
  modelDraft.example.references = ["S99999"];
  await assert.rejects(
    () => generateContent(c, "synthetic-key", request),
    /MODEL_STRUCTURE_INVALID|INVALID_SOURCE_REFERENCE/,
  );
});
