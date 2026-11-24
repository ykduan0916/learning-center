import { createHash } from "node:crypto";
import approved from "./approved-sources.json";
import type {
  PublicCatalog,
  PublicMaterial,
} from "../../src/lib/recommendation/public-catalog";
export const digest = (v: unknown) =>
  createHash("sha256").update(JSON.stringify(v)).digest("hex");
export const PARSER = "public-page-fragments-v1" as const;
export type Fragment = { digest: string; characters: number; excerpt: string };
export type Evidence = {
  id: string;
  url: string;
  finalUrl: string;
  checkedAt: string;
  parser: typeof PARSER;
  state: "readable" | "limited" | "unverified";
  code: string;
  http: number | null;
  contentType: string;
  title: string;
  etag: string;
  lastModified: string;
  digest: string | null;
  characters: number;
  fragments: Fragment[];
};
export type Comparison = {
  state: "initial" | "unchanged" | "changed" | "unverified";
  priorAt: string | null;
  added: Fragment[];
  removed: Fragment[];
  metadataChanged: boolean;
};
export function assertScope(c: PublicCatalog) {
  if (
    c.materials.length !== approved.length ||
    new Set(c.materials.map((m) => m.id)).size !== approved.length ||
    c.materials.some(
      (m) =>
        !approved.some(
          (a) => a.id === m.id && a.url === m.url && a.domain === m.domain,
        ),
    )
  )
    throw Error("SOURCE_SCOPE_CHANGED");
}
export function assertAddress(id: string, url: string, original?: string) {
  const entry = approved.find((s) => s.id === id);
  if (!entry) throw Error("UNREGISTERED_SOURCE");
  const u = new URL(url),
    base = new URL(entry.url);
  if (
    u.protocol !== "https:" ||
    u.origin !== base.origin ||
    u.username ||
    u.password ||
    (!original && u.href !== base.href)
  )
    throw Error("UNAPPROVED_REDIRECT");
}
function decode(s: string) {
  return s.replace(
    /&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi,
    (whole, x: string) => {
      const map: Record<string, string> = {
        amp: "&",
        lt: "<",
        gt: ">",
        quot: '"',
        apos: "'",
        nbsp: " ",
      };
      if (!x.startsWith("#")) return map[x.toLowerCase()] || whole;
      const n =
        x[1].toLowerCase() === "x"
          ? parseInt(x.slice(2), 16)
          : parseInt(x.slice(1), 10);
      return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "�";
    },
  );
}
export function extract(body: string, plain = false) {
  const title = plain
    ? ""
    : decode(
        (body.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "").replace(
          /<[^>]+>/g,
          " ",
        ),
      )
        .trim()
        .slice(0, 240);
  let text = body;
  if (!plain) {
    text = text
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(
        /<(script|style|noscript|svg|head)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,
        " ",
      );
    text =
      text.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] ||
      text.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i)?.[1] ||
      text;
    text = text
      .replace(
        /<(nav|header|footer|aside|form)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,
        " ",
      )
      .replace(/<\/(p|div|li|h[1-6]|section|tr)>|<br\s*\/?\s*>/gi, "\n")
      .replace(/<[^>]*>/g, " ");
    text = decode(text);
  }
  const paragraphs = text
    .split(/\n+/)
    .map((v) => v.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  if (paragraphs.length > 5000) throw Error("FRAGMENT_LIMIT");
  const normalized = paragraphs.join("\n");
  const sampleIndices = new Set(
    Array.from({ length: 10 }, (_, i) =>
      Math.floor((i * Math.max(0, paragraphs.length - 1)) / 9),
    ),
  );
  const fragments = paragraphs.map((p, i) => ({
    digest: digest(p),
    characters: p.length,
    excerpt: sampleIndices.has(i) ? p.slice(0, 100) : "",
  }));
  return {
    title,
    digest: digest(normalized),
    characters: normalized.length,
    fragments,
  }; // At most 1000 characters of excerpts; no full text leaves this function.
}
export function compare(now: Evidence, old?: Evidence): Comparison {
  if (now.state !== "readable")
    return {
      state: "unverified",
      priorAt: old?.checkedAt || null,
      added: [],
      removed: [],
      metadataChanged: false,
    };
  if (
    !old ||
    old.state !== "readable" ||
    old.url !== now.url ||
    old.finalUrl !== now.finalUrl ||
    old.parser !== now.parser
  )
    return {
      state: "initial",
      priorAt: null,
      added: [],
      removed: [],
      metadataChanged: false,
    };
  const difference = (left: Fragment[], right: Fragment[]) => {
    const counts = new Map<string, number>();
    for (const f of right)
      counts.set(f.digest, (counts.get(f.digest) || 0) + 1);
    return left.filter((f) => {
      const n = counts.get(f.digest) || 0;
      if (n) {
        counts.set(f.digest, n - 1);
        return false;
      }
      return true;
    });
  };
  return {
    state: old.digest === now.digest ? "unchanged" : "changed",
    priorAt: old.checkedAt,
    added: difference(now.fragments, old.fragments),
    removed: difference(old.fragments, now.fragments),
    metadataChanged:
      old.title !== now.title ||
      old.etag !== now.etag ||
      old.lastModified !== now.lastModified,
  };
}
export async function inspectSource(
  m: PublicMaterial,
  request: typeof fetch = fetch,
  timeoutMs = 20000,
): Promise<Evidence> {
  assertAddress(m.id, m.url);
  const r: Evidence = {
    id: m.id,
    url: m.url,
    finalUrl: m.url,
    checkedAt: new Date().toISOString(),
    parser: PARSER,
    state: "unverified",
    code: "NETWORK_ERROR",
    http: null,
    contentType: "",
    title: "",
    etag: "",
    lastModified: "",
    digest: null,
    characters: 0,
    fragments: [],
  };
  const controller = new AbortController(),
    timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    for (let hop = 0; hop <= 3; hop++) {
      const response = await request(r.finalUrl, {
        redirect: "manual",
        signal: controller.signal,
        headers: {
          Accept: "text/html, application/xhtml+xml, text/plain",
          "User-Agent": "LearningCenterSourceCheck/1.0",
        },
      });
      r.http = response.status;
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get("location");
        await response.body?.cancel();
        if (!location || hop === 3) {
          r.code = "REDIRECT_LIMIT";
          return r;
        }
        const next = new URL(location, r.finalUrl).href;
        assertAddress(m.id, next, m.url);
        r.finalUrl = next;
        continue;
      }
      if (response.status !== 200) {
        r.code = `HTTP_${response.status}`;
        await response.body?.cancel();
        return r;
      }
      r.contentType = response.headers.get("content-type") || "";
      if (
        !/^(text\/html|application\/xhtml\+xml|text\/plain)\b/i.test(
          r.contentType,
        )
      ) {
        r.code = "CONTENT_TYPE_UNSUPPORTED";
        await response.body?.cancel();
        return r;
      }
      const charset = r.contentType
        .match(/charset=["']?([^;"' ]+)/i)?.[1]
        ?.toLowerCase();
      if (charset && !["utf-8", "utf8", "us-ascii"].includes(charset)) {
        r.code = "CHARSET_UNSUPPORTED";
        await response.body?.cancel();
        return r;
      }
      if (
        Number(response.headers.get("content-length") || 0) >
        2 * 1024 * 1024
      ) {
        r.code = "RESPONSE_TOO_LARGE";
        await response.body?.cancel();
        return r;
      }
      r.etag = (response.headers.get("etag") || "").slice(0, 300);
      r.lastModified = (response.headers.get("last-modified") || "").slice(
        0,
        200,
      );
      const reader = response.body?.getReader();
      if (!reader) {
        r.code = "EMPTY_BODY";
        return r;
      }
      const chunks: Uint8Array[] = [];
      let bytes = 0;
      try {
        while (true) {
          const part = await reader.read();
          if (part.done) break;
          bytes += part.value.byteLength;
          if (bytes > 2 * 1024 * 1024) {
            r.code = "RESPONSE_TOO_LARGE";
            await reader.cancel();
            return r;
          }
          chunks.push(part.value);
        }
      } finally {
        reader.releaseLock();
      }
      const extracted = extract(
        Buffer.concat(chunks).toString("utf8"),
        r.contentType.startsWith("text/plain"),
      );
      if (
        /^(just a moment|access denied|attention required|verify.*human|sign in|log in)/i.test(
          extracted.title,
        )
      ) {
        r.code = "ACCESS_CHALLENGE";
        return r;
      }
      Object.assign(r, extracted);
      r.state = extracted.characters >= 200 ? "readable" : "limited";
      r.code = r.state === "readable" ? "OBSERVED_TEXT" : "INSUFFICIENT_TEXT";
      return r;
    }
    r.code = "REDIRECT_LIMIT";
    return r;
  } catch (e) {
    r.code = controller.signal.aborted
      ? "TIMEOUT"
      : e instanceof Error &&
          ["UNAPPROVED_REDIRECT", "FRAGMENT_LIMIT"].includes(e.message)
        ? e.message
        : "NETWORK_ERROR";
    return r;
  } finally {
    clearTimeout(timer);
  }
}
