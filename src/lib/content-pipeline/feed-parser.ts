import { effectiveSourceKind, type RegisteredSource } from "./registry";
import { digest, documentSchema, type ContentBlock } from "./schema";

export type FeedEntry = {
  itemKey: string;
  title: string;
  url: string;
  publishedAt: string | null;
  summary: string;
  authors: string[];
  categories: string[];
  contentHash: string;
  citedByCount?: number;
  venue?: string;
};

function decodeEntities(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    })
    .replace(/&#([0-9]+);/g, (_, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    })
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
}

function stripHtml(raw: string): string {
  return decodeEntities(raw)
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<\/?(p|div|li|br|h[1-6]|tr)[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function firstTag(xml: string, names: string[]): string {
  for (const name of names) {
    const escaped = name.replace(":", "\\:");
    const m = xml.match(
      new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`, "i"),
    );
    if (m && m[1].trim()) return m[1].trim();
  }
  return "";
}

function allTags(xml: string, name: string): string[] {
  const escaped = name.replace(":", "\\:");
  const re = new RegExp(
    `<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`,
    "gi",
  );
  const out: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    const cleaned = stripHtml(m[1]);
    if (cleaned) out.push(cleaned);
  }
  return out;
}

function extractAtomLink(entryXml: string): string {
  const alt = entryXml.match(
    /<link[^>]*rel=["']alternate["'][^>]*href=["']([^"']+)["'][^>]*\/?>/i,
  );
  if (alt?.[1]) return decodeEntities(alt[1]).trim();
  const hrefFirst = entryXml.match(
    /<link[^>]*href=["']([^"']+)["'][^>]*rel=["']alternate["'][^>]*\/?>/i,
  );
  if (hrefFirst?.[1]) return decodeEntities(hrefFirst[1]).trim();
  const anyHref = entryXml.match(/<link[^>]*href=["']([^"']+)["'][^>]*\/?>/i);
  if (anyHref?.[1]) return decodeEntities(anyHref[1]).trim();
  return decodeEntities(firstTag(entryXml, ["link"])).trim();
}

function safeIsoDate(raw: string): string | null {
  const cleaned = stripHtml(raw);
  if (!cleaned) return null;
  const ms = Date.parse(cleaned);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

function safeHttpUrl(candidate: string, fallback: string): string {
  try {
    const u = new URL(candidate, fallback);
    if (u.protocol === "https:" || u.protocol === "http:") return u.href;
  } catch {}
  return fallback;
}

function reconstructOpenAlexAbstract(
  invertedIndex: Record<string, number[]> | null | undefined,
): string {
  if (!invertedIndex || typeof invertedIndex !== "object") return "";
  const pairs: Array<[number, string]> = [];
  for (const [word, positions] of Object.entries(invertedIndex)) {
    if (!Array.isArray(positions)) continue;
    for (const pos of positions) {
      if (typeof pos === "number" && Number.isFinite(pos) && pos >= 0 && pos < 2000) {
        pairs.push([pos, word]);
      }
    }
  }
  if (!pairs.length) return "";
  pairs.sort((a, b) => a[0] - b[0]);
  return pairs
    .map((p) => p[1])
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

type OpenAlexWork = {
  id?: string;
  doi?: string | null;
  title?: string | null;
  publication_date?: string | null;
  cited_by_count?: number | null;
  primary_location?: {
    landing_page_url?: string | null;
    source?: { display_name?: string | null } | null;
  } | null;
  authorships?: Array<{
    author?: { display_name?: string | null } | null;
  }> | null;
  abstract_inverted_index?: Record<string, number[]> | null;
};

/**
 * Pure zero-dependency parser for OpenAlex /works JSON API responses (D74).
 */
export function parseOpenAlexEntries(
  rawJson: string,
  source: RegisteredSource,
  maxItems = 15,
): FeedEntry[] {
  let parsed: { results?: OpenAlexWork[] };
  try {
    parsed = JSON.parse(rawJson) as { results?: OpenAlexWork[] };
  } catch {
    return [];
  }
  const works = Array.isArray(parsed.results) ? parsed.results : [];
  const entries: FeedEntry[] = [];
  const seenKeys = new Set<string>();

  for (const w of works) {
    if (entries.length >= maxItems) break;
    const title = (w.title || "").replace(/\s+/g, " ").trim().slice(0, 260);
    if (!title) continue;
    const itemKey = String(w.id || w.doi || title).slice(0, 300);
    if (seenKeys.has(itemKey)) continue;
    seenKeys.add(itemKey);

    const candidateUrl =
      w.doi || w.primary_location?.landing_page_url || w.id || source.url;
    const url = safeHttpUrl(candidateUrl, source.url);
    const publishedAt = safeIsoDate(w.publication_date || "");
    const citedByCount =
      typeof w.cited_by_count === "number" && Number.isFinite(w.cited_by_count)
        ? Math.max(0, Math.floor(w.cited_by_count))
        : 0;
    const venue = (w.primary_location?.source?.display_name || "").trim();
    const authors = (w.authorships || [])
      .map((a) => (a.author?.display_name || "").trim())
      .filter(Boolean)
      .slice(0, 6);
    const abstractText = reconstructOpenAlexAbstract(w.abstract_inverted_index);
    const prefixParts = [
      citedByCount > 0 ? `学术高引 · 被引 ${citedByCount} 次` : "学术高引",
      venue ? `出处：${venue}` : "",
    ].filter(Boolean);
    const prefix = `[${prefixParts.join(" · ")}]`;
    const summary = `${prefix} ${abstractText || title}`.trim().slice(0, 2200);
    const contentHash = digest({
      itemKey,
      title,
      url,
      summary: abstractText.slice(0, 800) || title,
      publishedAt,
    });

    entries.push({
      itemKey,
      title,
      url,
      publishedAt,
      summary,
      authors,
      categories: venue ? [venue] : [],
      contentHash,
      citedByCount,
      venue: venue || undefined,
    });
  }

  return entries;
}

/**
 * Pure zero-dependency parser for Atom, RSS 2.0, RDF/RSS 1.0, arXiv API XML,
 * GitHub Releases Atom feeds, and OpenAlex JSON feeds.
 */
export function parseFeedEntries(
  xml: string,
  source: RegisteredSource,
  maxItems = 15,
): FeedEntry[] {
  if (effectiveSourceKind(source) === "openalex") {
    return parseOpenAlexEntries(xml, source, maxItems);
  }
  const atomBlocks = [...xml.matchAll(/<entry(?:\s[^>]*)?>([\s\S]*?)<\/entry>/gi)].map(
    (m) => m[1],
  );
  const rssBlocks =
    atomBlocks.length === 0
      ? [...xml.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi)].map(
          (m) => m[1],
        )
      : [];
  const rawBlocks = atomBlocks.length > 0 ? atomBlocks : rssBlocks;
  const isAtom = atomBlocks.length > 0;

  const entries: FeedEntry[] = [];
  const seenKeys = new Set<string>();

  for (const block of rawBlocks) {
    if (entries.length >= maxItems) break;
    const title = stripHtml(firstTag(block, ["title"])).replace(/\s+/g, " ").slice(0, 260);
    if (!title) continue;

    const rawUrl = isAtom
      ? extractAtomLink(block)
      : stripHtml(firstTag(block, ["link", "guid"]));
    const url = safeHttpUrl(rawUrl, source.url);

    const rawId = stripHtml(firstTag(block, ["id", "guid"])) || url || title;
    const itemKey = rawId.slice(0, 300);
    if (seenKeys.has(itemKey)) continue;
    seenKeys.add(itemKey);

    const publishedAt = safeIsoDate(
      firstTag(block, [
        "published",
        "updated",
        "pubDate",
        "dc:date",
        "dcterms:issued",
      ]),
    );

    const rawSummary = firstTag(block, [
      "summary",
      "description",
      "content",
      "content:encoded",
    ]);
    const summary = stripHtml(rawSummary).slice(0, 2200);

    const authorBlocks = isAtom
      ? [...block.matchAll(/<author(?:\s[^>]*)?>([\s\S]*?)<\/author>/gi)]
          .map((m) => stripHtml(firstTag(m[1], ["name"]) || m[1]))
          .filter(Boolean)
      : allTags(block, "dc:creator").concat(allTags(block, "author"));
    const authors = [...new Set(authorBlocks)].slice(0, 6);

    const catAttrs = [
      ...block.matchAll(/<category[^>]*term=["']([^"']+)["'][^>]*\/?>/gi),
    ].map((m) => decodeEntities(m[1]).trim());
    const catTags = allTags(block, "category");
    const categories = [...new Set([...catAttrs, ...catTags])].slice(0, 8);

    const contentHash = digest({
      itemKey,
      title,
      url,
      summary: summary.slice(0, 800),
      publishedAt,
    });

    entries.push({
      itemKey,
      title,
      url,
      publishedAt,
      summary,
      authors,
      categories,
      contentHash,
    });
  }

  return entries;
}

export function feedToSourceDocument(
  xml: string,
  source: RegisteredSource,
  parserVersion: string,
  at = new Date().toISOString(),
) {
  const entries = parseFeedEntries(xml, source, 20);
  const blocks: ContentBlock[] = [];
  for (const [idx, e] of entries.entries()) {
    const headingId = `b-${digest(["heading", e.itemKey, e.title]).slice(0, 16)}`;
    if (!blocks.some((b) => b.id === headingId)) {
      blocks.push({
        id: headingId,
        kind: "heading",
        text: e.title,
        locator: `条目 ${idx + 1}`,
        heading: e.title,
      });
    }
    const detail = [
      e.publishedAt ? `发布时间：${e.publishedAt.slice(0, 10)}` : "",
      e.authors.length ? `作者/发布方：${e.authors.join(", ")}` : "",
      e.summary || `来源链接：${e.url}`,
    ]
      .filter(Boolean)
      .join("；")
      .slice(0, 15000);
    const paraId = `b-${digest(["paragraph", e.itemKey, detail]).slice(0, 16)}`;
    if (detail && !blocks.some((b) => b.id === paraId)) {
      blocks.push({
        id: paraId,
        kind: "paragraph",
        text: detail,
        locator: `条目 ${idx + 1}`,
        heading: e.title,
      });
    }
  }
  const warnings: string[] = [];
  if (!entries.length) warnings.push("订阅流未解析出有效条目");
  return documentSchema.parse({
    sourceId: source.id,
    title: source.title,
    url: source.url,
    fetchedAt: at,
    parserVersion,
    availability: entries.length > 0 ? "body" : "limited",
    blocks,
    warnings,
    bodyHash: digest(entries.map((e) => [e.itemKey, e.contentHash])),
  });
}
