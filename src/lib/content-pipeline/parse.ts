import { parse, type DefaultTreeAdapterTypes as T } from "parse5";
import { effectiveSourceKind, type RegisteredSource } from "./registry";
import { digest, documentSchema, type ContentBlock } from "./schema";
import { feedToSourceDocument } from "./feed-parser";
export const parserVersion = "structured-public-html-v2";
type Node = T.Node;
const children = (n: Node): Node[] => ("childNodes" in n ? n.childNodes : []);
const tag = (n: Node) => ("tagName" in n ? n.tagName : "");
const attr = (n: Node, key: string) =>
  "attrs" in n ? n.attrs.find((a) => a.name === key)?.value || "" : "";
const excluded = new Set([
  "script",
  "style",
  "noscript",
  "nav",
  "footer",
  "aside",
  "form",
  "button",
  "input",
  "svg",
]);
const ignored = (n: Node) =>
  excluded.has(tag(n)) ||
  /(^|\s)(navheader|navfooter|toc|breadcrumbs|breadcrumb)(\s|$)/.test(
    attr(n, "class"),
  ) ||
  attr(n, "aria-hidden") === "true";
function find(n: Node, p: (n: Node) => boolean): Node | undefined {
  if (p(n)) return n;
  for (const c of children(n)) {
    const hit = find(c, p);
    if (hit) return hit;
  }
}
function matches(n: Node, selector: string) {
  return selector.startsWith("#")
    ? attr(n, "id") === selector.slice(1)
    : selector.startsWith(".")
      ? attr(n, "class").split(/\s+/).includes(selector.slice(1))
      : tag(n) === selector;
}
function text(n: Node): string {
  if ("value" in n && n.nodeName === "#text") return n.value;
  if (tag(n) === "script" && attr(n, "type").startsWith("math/tex"))
    return ` $${children(n).map(text).join("")}$ `;
  if (ignored(n)) return "";
  if (tag(n) === "br") return "\n";
  if (tag(n) === "math") {
    const a = find(
      n,
      (x) =>
        tag(x) === "annotation" && attr(x, "encoding") === "application/x-tex",
    );
    return a
      ? ` $${children(a).map(text).join("")}$ `
      : children(n).map(text).join("");
  }
  return children(n).map(text).join("");
}
const normalize = (s: string) => s.replace(/\s+/g, " ").trim();
// A list item's own label excludes descendant lists and separately typed blocks.
// Keep the label on each child: otherwise truncation/deduplication can move a
// condition under a different choice (for example FCFE versus FCFF).
function listLabel(n: Node): string {
  if (["ul", "ol", "pre", "table"].includes(tag(n)) || ignored(n)) return "";
  if (n.nodeName === "#text" || ["br", "math"].includes(tag(n))) return text(n);
  return children(n).map(listLabel).join(" ");
}
export function parseSource(
  body: string,
  source: RegisteredSource,
  at = new Date().toISOString(),
) {
  if (effectiveSourceKind(source) !== "html") {
    return feedToSourceDocument(body, source, parserVersion, at);
  }
  const doc = parse(body),
    root = source.roots
      .map((s) => find(doc, (n) => matches(n, s)))
      .find(Boolean);
  const title =
    normalize(text(find(doc, (n) => tag(n) === "title") || doc)).slice(
      0,
      300,
    ) || source.title;
  const warnings = new Set<string>(),
    blocks: ContentBlock[] = [];
  if (!root) warnings.add("正文区域未找到");
  let heading = "",
    sequence = 0;
  const push = (node: Node, kind: ContentBlock["kind"], value: string) => {
    const content = kind === "code" ? value.trim() : normalize(value);
    if (!content) return;
    if (content.length > 16000) {
      warnings.add("存在过长结构块，需要拆分后审核");
      return;
    }
    const anchor = attr(node, "id"),
      locator = anchor ? `#${anchor}` : `结构块 ${++sequence}`;
    // Content identity survives unrelated insertions; locator/heading remains available for review.
    const id = `b-${digest([kind, content]).slice(0, 16)}`;
    if (!blocks.some((b) => b.id === id))
      blocks.push({
        id,
        kind,
        text: content,
        locator,
        ...(heading ? { heading } : {}),
      });
  };
  const visit = (node: Node, listPath: string[] = []) => {
    if (tag(node) === "script" && attr(node, "type").startsWith("math/tex")) {
      push(node, "formula", text(node));
      return;
    }
    if (ignored(node)) return;
    const name = tag(node);
    if (name === "li") {
      const label = normalize(listLabel(node));
      const path = label ? [...listPath, label] : listPath;
      if (label) push(node, "list", path.join(" → "));
      // Paragraphs are already part of the label; visit nested lists, code and
      // tables without flattening their text into the parent or duplicating it.
      const nested = (n: Node) => {
        if (ignored(n)) return;
        if (["ul", "ol", "pre", "table", "img"].includes(tag(n))) {
          visit(n, path);
          return;
        }
        for (const child of children(n)) nested(child);
      };
      for (const child of children(node)) nested(child);
      return;
    }
    if (/^h[1-6]$/.test(name)) {
      heading = normalize(text(node)).slice(0, 300);
      push(node, "heading", heading);
      return;
    }
    if (name === "pre") {
      const value = text(node);
      if (value.length <= 16000) {
        push(node, "code", value);
        return;
      }
      warnings.add("长代码按行分块，单块不代表完整可执行程序");
      let part = "";
      for (const line of value.split("\n")) {
        if (part.length + line.length + 1 > 15000 && part) {
          push(node, "code", part);
          part = "";
        }
        if (line.length > 16000) {
          warnings.add("存在过长结构块，需要拆分后审核");
          continue;
        }
        part += line + "\n";
      }
      if (part) push(node, "code", part);
      return;
    }
    if (name === "table") {
      const rows: string[][] = [];
      const collect = (n: Node) => {
        if (tag(n) === "tr") {
          const cells = children(n).filter((c) =>
            ["td", "th"].includes(tag(c)),
          );
          if (cells.some((c) => attr(c, "rowspan") || attr(c, "colspan")))
            warnings.add("合并单元格需要核对");
          rows.push(cells.map((c) => normalize(text(c))));
          return;
        }
        for (const c of children(n)) collect(c);
      };
      collect(node);
      let part: string[][] = [];
      for (const row of rows) {
        if (JSON.stringify([...part, row]).length > 15000 && part.length) {
          push(node, "table", JSON.stringify(part));
          part = [];
        }
        if (JSON.stringify([row]).length > 16000) {
          warnings.add("存在过长结构块，需要拆分后审核");
          continue;
        }
        part.push(row);
      }
      if (part.length) push(node, "table", JSON.stringify(part));
      return;
    }
    if (name === "img") {
      warnings.add("图片内容尚未解析");
      return;
    }
    if (name === "math") {
      push(node, "formula", text(node));
      return;
    }
    if (["p", "dt", "dd", "blockquote"].includes(name)) {
      const nested = children(node).some((c) =>
        ["p", "pre", "table", "ul", "ol", "blockquote"].includes(tag(c)),
      );
      if (!nested) {
        push(node, "paragraph", text(node));
        return;
      }
      let inline = "";
      for (const child of children(node)) {
        if (["p", "pre", "table", "ul", "ol", "blockquote"].includes(tag(child))) {
          push(node, "paragraph", inline);
          inline = "";
          visit(child, listPath);
        } else inline += text(child);
      }
      push(node, "paragraph", inline);
      return;
    }
    for (const c of children(node)) visit(c, listPath);
  };
  if (root) visit(root);
  const characters = blocks.reduce((n, b) => n + b.text.length, 0);
  if (
    /^(just a moment|access denied|attention required|sign in|log in)/i.test(
      title,
    )
  )
    warnings.add("来源要求验证或登录");
  if (!blocks.some((b) => b.kind === "heading"))
    warnings.add("没有取得可定位的章节标题");
  if (blocks.length > 5000) throw Error("BLOCK_LIMIT");
  const limited =
    characters < 500 ||
    !root ||
    warnings.has("来源要求验证或登录") ||
    warnings.has("存在过长结构块，需要拆分后审核");
  if (characters < 500) warnings.add("正文不足，不能据此生成教学");
  return documentSchema.parse({
    sourceId: source.id,
    title,
    url: source.url,
    fetchedAt: at,
    parserVersion,
    availability: limited ? "limited" : "body",
    blocks,
    warnings: [...warnings],
    bodyHash: digest(blocks.map((b) => [b.kind, b.text])),
  });
}
