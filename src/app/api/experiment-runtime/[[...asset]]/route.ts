import { readFile } from "node:fs/promises";
import path from "node:path";

export const dynamic = "force-dynamic";

const PERMITTED_ASSETS = new Set([
  "/runner.html",
  "/runner.js",
  "/python-worker.mjs",
  "/duck/duckdb-browser-eh.worker.js",
  "/duck/duckdb-eh.wasm",
  "/py/pyodide.mjs",
  "/py/pyodide.asm.mjs",
  "/py/pyodide.asm.wasm",
  "/py/python_stdlib.zip",
  "/py/pyodide-lock.json",
]);

function contentTypeFor(assetPath: string) {
  if (assetPath.endsWith(".html")) return "text/html; charset=utf-8";
  if (assetPath.endsWith(".wasm")) return "application/wasm";
  if (assetPath.endsWith(".zip")) return "application/zip";
  if (assetPath.endsWith(".json")) return "application/json; charset=utf-8";
  return "text/javascript; charset=utf-8";
}

export async function GET(
  request: Request,
  context: { params: Promise<{ asset?: string[] }> },
) {
  const { asset = [] } = await context.params;
  const subPath = "/" + asset.join("/");
  const testing = process.env.LEARNING_E2E === "1";
  const baseDir = path.join(
    /*turbopackIgnore: true*/ process.cwd(),
    testing ? ".runtime-assets-test" : ".runtime-assets",
  );
  const origin = new URL(request.url).origin;
  const baseHeaders: Record<string, string> = {
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "Permissions-Policy":
      "camera=(), microphone=(), geolocation=(), usb=(), payment=()",
    "Content-Security-Policy": `default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src ${origin}/api/experiment-runtime/py/ ${origin}/api/experiment-runtime/duck/; style-src 'none'; img-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self' ${origin}`,
  };

  try {
    const manifestRaw = await readFile(
      /*turbopackIgnore: true*/ path.join(
        /*turbopackIgnore: true*/ baseDir,
        "manifest.json",
      ),
      "utf8",
    );
    const manifest = JSON.parse(manifestRaw);

    if (subPath === "/health") {
      return new Response(
        JSON.stringify({
          ready: true,
          service: "learning-experiment",
          digest: manifest.digest,
        }),
        {
          status: 200,
          headers: {
            ...baseHeaders,
            "Content-Type": "application/json; charset=utf-8",
            "X-Learning-Runtime": "local-v1",
          },
        },
      );
    }

    if (!PERMITTED_ASSETS.has(subPath)) {
      return new Response("Not Found", { status: 404, headers: baseHeaders });
    }

    const fileMeta = manifest.files?.[subPath];
    if (!fileMeta || fileMeta.file !== subPath.slice(1)) {
      return new Response("Not Found", { status: 404, headers: baseHeaders });
    }

    const data = await readFile(
      /*turbopackIgnore: true*/ path.join(
        /*turbopackIgnore: true*/ baseDir,
        fileMeta.file,
      ),
    );
    return new Response(new Uint8Array(data), {
      status: 200,
      headers: {
        ...baseHeaders,
        "Content-Type": contentTypeFor(subPath),
      },
    });
  } catch {
    return new Response("Experiment runtime assets not built", {
      status: 503,
      headers: baseHeaders,
    });
  }
}
