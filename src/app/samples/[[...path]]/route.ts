import { readFile } from "node:fs/promises";
import { resolve, extname } from "node:path";
import { createHash } from "node:crypto";
import { auth } from "@/lib/auth";
export const dynamic = "force-dynamic";
const types: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".md": "text/plain; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
};
export async function GET(
  request: Request,
  { params }: { params: Promise<{ path?: string[] }> },
) {
  const headers = {
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy":
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  };
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session) return Response.redirect(new URL("/login", request.url), 307);
  const segments = (await params).path ?? ["index.html"];
  if (
    segments.some(
      (s) => !s || s.startsWith(".") || !/^[a-zA-Z0-9_.-]+$/.test(s),
    )
  )
    return new Response("未找到小样文件", { status: 404, headers });
  const path = segments.join("/");
  if (
    !/^(index\.html|quant-cost\.html|sales-discovery\.html|style\.css|client\.mjs|model\.mjs|katex\/[\w/.-]+|packages\/[\w/.-]+)$/.test(
      path,
    ) ||
    !types[extname(path)]
  )
    return new Response("未找到小样文件", { status: 404, headers });
  try {
    let bytes = await readFile(resolve(".runtime/samples", path));
    if (path.endsWith(".html")) {
      const scope = createHash("sha256")
        .update(`sample-browser:${session.user.id}`)
        .digest("hex");
      bytes = Buffer.from(
        bytes.toString("utf8").replaceAll("__SAMPLE_BROWSER_SCOPE__", scope),
      );
    }
    return new Response(new Uint8Array(bytes), {
      headers: { ...headers, "Content-Type": types[extname(path)] },
    });
  } catch {
    return new Response("小样尚未构建，请重新构建本机应用。", {
      status: 404,
      headers,
    });
  }
}
