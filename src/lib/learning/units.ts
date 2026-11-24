export const coreUnitIds = ["quant-cost", "sales-discovery"] as const;
export const publicUnitIds = [
  "entity-identity",
  "agent-boundary",
  "data-grain",
  "plan-cardinality",
  "point-in-time",
  "valuation-cashflow",
  "demand-evidence",
  "marketing-incrementality",
  "research-question",
  "negotiation-interests",
] as const;
export const unitIds = [...coreUnitIds, ...publicUnitIds] as const;
export const supportsTutor = (id: string) => coreUnitIds.some((v) => v === id);
// Stored references use the fixed daily origin; display known lesson links on
// the current origin so the same content is safe in the isolated test app.
export function teachingLink(url: string) {
  const prefix = "http://127.0.0.1:3210/learn/topics/";
  const id = url.startsWith(prefix) ? url.slice(prefix.length) : "";
  const internal =
    unitIds.some((u) => u === id) || /^public-[a-z0-9-]{1,100}$/.test(id);
  return { href: internal ? `/learn/topics/${id}` : url, internal };
}
/**
 * 首页、目录里的“本节开头”：取第一段真正的讲解正文，跳过学习目标清单、列表、引用、
 * 公式块和出处行，并去掉 Markdown 标记，避免把“- 目标”原样露给学习者。
 */
export function lessonExcerpt(lesson: string, fallback: string) {
  const sections = lesson.split(/^## /m).slice(1);
  for (const section of sections) {
    const [heading = "", ...rest] = section.split("\n");
    if (/学完能做|学习目标|本节目标/.test(heading)) continue;
    const paragraph = rest
      .join("\n")
      .split(/\n\s*\n/)
      .map((p) => p.trim())
      .find(
        (p) =>
          p.length >= 24 &&
          !/^([-*+>|#]|\d+[.、)]|\$\$|```|依据[:：])/.test(p),
      );
    if (paragraph) return plainExcerpt(paragraph);
  }
  return plainExcerpt(fallback);
}
function plainExcerpt(text: string) {
  const plain = text
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\$([^$]+)\$/g, "$1")
    .replace(/[#*`_]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (plain.length <= 160) return plain;
  const cut = plain.slice(0, 160),
    end = Math.max(cut.lastIndexOf("。"), cut.lastIndexOf("；"));
  return end > 60 ? cut.slice(0, end + 1) : `${cut}…`;
}
