import { createHash } from "node:crypto";
import type { SearchDocument, Selection } from "./schema";
export const hash = (s: unknown) =>
  createHash("sha256").update(JSON.stringify(s)).digest("hex");
export const MODEL = "text-embedding-v4";
export const INSTRUCTION =
  "Given a learning-related search query, retrieve relevant learning notes, source descriptions, or learning records.";
// Display/link identifiers stay in our database, never appended to model inputs.
export function textOnly(s: string) {
  return s
    .replace(/!?\[([^\]]*)\]\([^\s)]*(?:\s+[^)]*)?\)/gu, "$1")
    .replace(/https?:\/\/[^\s<>"')]+/giu, "")
    .replace(/^记录ID：[^；\n]+；保存时间（UTC）：.*$/gmu, "")
    .replace(/<[^>]+>/gu, "")
    .trim();
}
export function document(d: Omit<SearchDocument, "hash">): SearchDocument {
  const out = { ...d, title: textOnly(d.title), body: textOnly(d.body) };
  return { ...out, hash: hash([out.key, out.version, out.title, out.body]) };
}
export function allowed(d: SearchDocument, s: Selection) {
  if (d.archived) return false;
  if (d.kind === "unit") return s.units;
  if (d.kind === "note" || d.kind === "source")
    return (
      !!d.domainId &&
      s.domains.includes(d.domainId) &&
      !s.excluded.includes(d.nodeId!)
    );
  if (d.kind === "route") return s.routes.includes(d.key.slice(6));
  return s.outcomes.includes(d.key);
}
export function chunks(d: SearchDocument) {
  const prefix = d.title + "\n",
    chars = [...d.body],
    result: string[] = [];
  for (let i = 0; i < chars.length; i += 1000)
    result.push(prefix + chars.slice(i, i + 1000).join(""));
  return result.length ? result : [d.title];
}
const normal = (s: string) => s.normalize("NFKC").toLowerCase();
const segmenter = new Intl.Segmenter("zh-CN", { granularity: "word" });
export function tokenize(s: string) {
  const v = normal(s),
    pattern = /[a-z][a-z0-9_]*(?:\+\+|#)?|\d+(?:\.\d+)?/gu;
  return [
    ...(v.match(pattern) ?? []),
    ...[...segmenter.segment(v.replace(pattern, " "))]
      .filter((s) => s.isWordLike)
      .map((s) => s.segment),
  ];
}
export function lexical(query: string, docs: SearchDocument[]) {
  const terms = [...new Set(tokenize(query))];
  if (!terms.length) return [];
  const rows = docs.map((d) => ({
    d,
    tokens: tokenize(d.title + " " + d.title + " " + d.body),
  }));
  const frequency = new Map<string, number>();
  for (const row of rows)
    for (const t of new Set(row.tokens))
      frequency.set(t, (frequency.get(t) ?? 0) + 1);
  const average =
    rows.reduce((n, r) => n + r.tokens.length, 0) / (rows.length || 1);
  return rows
    .map(({ d, tokens }) => {
      const counts = new Map<string, number>();
      for (const t of tokens) counts.set(t, (counts.get(t) ?? 0) + 1);
      let score = 0;
      for (const t of terms) {
        const count = counts.get(t) ?? 0;
        if (!count) continue;
        const df = frequency.get(t) ?? 0;
        score +=
          (Math.log(1 + (rows.length - df + 0.5) / (df + 0.5)) * count * 2.2) /
          (count + 1.2 * (0.25 + (0.75 * tokens.length) / (average || 1)));
      }
      const titleTerms = tokenize(d.title);
      return {
        d,
        score,
        exact:
          normal(d.title) === normal(query) ||
          terms.every((t) => titleTerms.includes(t)),
      };
    })
    .filter((r) => r.score > 0)
    .sort(
      (a, b) =>
        Number(b.exact) - Number(a.exact) ||
        b.score - a.score ||
        a.d.key.localeCompare(b.d.key),
    );
}
export function cosine(a: number[], b: number[]) {
  if (
    a.length !== 1024 ||
    b.length !== 1024 ||
    !a.every(Number.isFinite) ||
    !b.every(Number.isFinite)
  )
    throw Error("Invalid vector");
  let dot = 0,
    aa = 0,
    bb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    aa += a[i] * a[i];
    bb += b[i] * b[i];
  }
  if (!aa || !bb) throw Error("Zero vector");
  return Math.max(-1, Math.min(1, dot / Math.sqrt(aa * bb)));
}
export function excerpt(d: SearchDocument, q: string, chunk?: number) {
  const text =
    chunk === undefined
      ? d.body
      : chunks(d)[chunk]?.slice(d.title.length + 1) || d.body;
  const match =
    tokenize(q)
      .map((t) => normal(text).indexOf(t))
      .filter((i) => i >= 0)
      .sort((a, b) => a - b)[0] ?? 0;
  const start = Math.max(0, match - 36);
  return (
    (start ? "…" : "") +
    [...text.slice(start)].slice(0, 220).join("") +
    (text.length > start + 220 ? "…" : "")
  );
}
