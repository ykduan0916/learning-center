import { lookup } from "node:dns/promises";
import { effectiveSourceKind, type RegisteredSource } from "./registry";

export type FetchResult =
  | { status: "unchanged" }
  | {
      status: "body";
      body: string;
      etag: string;
      modified: string;
      contentType?: string;
    };

export class SourceFetchError extends Error {
  constructor(
    public code: string,
    public retryAfter?: number,
  ) {
    super(code);
  }
}

function publicIP(ip: string) {
  return !(
    /^(0|10|127|169\.254|172\.(1[6-9]|2\d|3[01])|192\.168|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])|198\.(18|19)|22[4-9]|23\d)(\.|$)/.test(
      ip,
    ) ||
    ip === "::1" ||
    ip === "::" ||
    /^(fc|fd|fe80|::ffff:)/i.test(ip)
  );
}

function acceptHeaderFor(source: RegisteredSource) {
  const kind = effectiveSourceKind(source);
  if (kind === "html") return "text/html, application/xhtml+xml";
  if (kind === "openalex") return "application/json";
  return "application/atom+xml, application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.1";
}

function isAllowedContentType(source: RegisteredSource, contentType: string) {
  const kind = effectiveSourceKind(source);
  if (kind === "html") {
    return /^(text\/html|application\/xhtml\+xml)\b/i.test(contentType);
  }
  if (kind === "openalex") {
    return /^application\/json\b/i.test(contentType);
  }
  return /^(application\/(atom\+xml|rss\+xml|xml|rdf\+xml)|text\/xml)\b/i.test(
    contentType,
  );
}

function effectiveFetchUrl(source: RegisteredSource): string {
  if (effectiveSourceKind(source) === "openalex") {
    const apiKey = process.env.OPENALEX_API_KEY?.trim();
    if (apiKey) {
      const u = new URL(source.url);
      if (!u.searchParams.has("api_key")) {
        u.searchParams.set("api_key", apiKey);
      }
      return u.href;
    }
  }
  return source.url;
}

export async function fetchSource(
  source: RegisteredSource,
  previous?: { etag: string; modified: string },
  request: typeof fetch = fetch,
  resolve = lookup,
): Promise<FetchResult> {
  const base = new URL(source.url);
  if (base.protocol !== "https:" || base.username || base.password)
    throw new SourceFetchError("SOURCE_URL_INVALID");
  let target = effectiveFetchUrl(source);
  for (let hop = 0; hop < 4; hop++) {
    const url = new URL(target);
    if (url.origin !== base.origin || url.username || url.password)
      throw new SourceFetchError("REDIRECT_REQUIRES_REVIEW");
    const addresses = await resolve(url.hostname, { all: true });
    if (!addresses.length || addresses.some((a) => !publicIP(a.address)))
      throw new SourceFetchError("NON_PUBLIC_ADDRESS");
    const headers: Record<string, string> = {
      Accept: acceptHeaderFor(source),
      "User-Agent":
        effectiveSourceKind(source) === "openalex"
          ? "LearningCenterSourceUpdates/2.0 (mailto:admin@studylab.club)"
          : "LearningCenterSourceUpdates/2.0",
    };
    if (previous?.etag) headers["If-None-Match"] = previous.etag;
    else if (previous?.modified)
      headers["If-Modified-Since"] = previous.modified;
    const response = await request(target, {
      redirect: "manual",
      signal: AbortSignal.timeout(20000),
      headers,
    });
    if (response.status === 304) {
      await response.body?.cancel();
      if (!previous) throw new SourceFetchError("UNEXPECTED_NOT_MODIFIED");
      return { status: "unchanged" };
    }
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      await response.body?.cancel();
      if (!location) throw new SourceFetchError("REDIRECT_WITHOUT_LOCATION");
      target = new URL(location, target).href;
      continue;
    }
    if (response.status !== 200) {
      const retry = response.headers.get("retry-after");
      await response.body?.cancel();
      const seconds = retry
        ? Number(retry) || Math.max(0, (Date.parse(retry) - Date.now()) / 1000)
        : undefined;
      throw new SourceFetchError(
        `HTTP_${response.status}`,
        seconds && Number.isFinite(seconds)
          ? Math.min(seconds, 86400 * 7)
          : undefined,
      );
    }
    const contentType = response.headers.get("content-type") || "";
    if (!isAllowedContentType(source, contentType)) {
      await response.body?.cancel();
      throw new SourceFetchError("FORMAT_NOT_CONNECTED");
    }
    const charset = contentType
      .match(/charset=["']?([^;"' ]+)/i)?.[1]
      .toLowerCase();
    if (charset && !["utf-8", "utf8", "us-ascii"].includes(charset)) {
      await response.body?.cancel();
      throw new SourceFetchError("CHARSET_NOT_CONNECTED");
    }
    const reader = response.body?.getReader();
    if (!reader) throw new SourceFetchError("EMPTY_BODY");
    let total = 0;
    const chunks: Uint8Array[] = [];
    try {
      while (true) {
        const r = await reader.read();
        if (r.done) break;
        total += r.value.byteLength;
        if (total > 2097152) {
          await reader.cancel();
          throw new SourceFetchError("SOURCE_TOO_LARGE");
        }
        chunks.push(r.value);
      }
    } finally {
      reader.releaseLock();
    }
    return {
      status: "body",
      body: Buffer.concat(chunks).toString("utf8"),
      etag: (response.headers.get("etag") || "").slice(0, 500),
      modified: (response.headers.get("last-modified") || "").slice(0, 200),
      contentType: contentType.split(";")[0].trim(),
    };
  }
  throw new SourceFetchError("REDIRECT_LIMIT");
}
