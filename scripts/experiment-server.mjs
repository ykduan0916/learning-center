import http from "node:http";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
const root = new URL("../", import.meta.url);
export async function startExperimentServer({ test = false } = {}) {
  const port = test ? 3228 : 3227,
    origin = `http://learning-runtime.localhost:${port}`,
    parent = test ? "http://127.0.0.1:3211" : "http://127.0.0.1:3210";
  const dir = new URL(
    test ? ".runtime-assets-test/" : ".runtime-assets/",
    root,
  );
  const manifest = JSON.parse(
    await readFile(new URL("manifest.json", dir), "utf8"),
  );
  if (manifest.version !== "experiment-runtime-v1")
    throw Error("实验资产版本不匹配，请重新构建。");
  const permitted = [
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
  ];
  const assets = new Map();
  for (const path of permitted) {
    const meta = manifest.files[path];
    if (!meta || meta.file !== path.slice(1))
      throw Error("实验资产目录不匹配。");
    const data = await readFile(new URL(meta.file, dir));
    if (createHash("sha256").update(data).digest("hex") !== meta.sha256)
      throw Error("实验资产校验失败，未启动。");
    assets.set(path, data);
  }
  const server = http.createServer((req, res) => {
    let url;
    try {
      url = new URL(req.url, origin);
    } catch {
      res.writeHead(400);
      res.end();
      return;
    }
    const path = url.pathname;
    const health =
      path === "/health" && req.headers.host === `127.0.0.1:${port}`;
    if (req.headers.host !== new URL(origin).host && !health) {
      res.writeHead(421);
      res.end();
      return;
    }
    const headers = {
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      "Permissions-Policy":
        "camera=(), microphone=(), geolocation=(), usb=(), payment=()",
      "Content-Security-Policy": `default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src ${origin}/py/ ${origin}/duck/; style-src 'none'; img-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors ${parent}`,
    };
    if (req.method !== "GET" || url.search) {
      res.writeHead(404, headers);
      res.end();
      return;
    }
    if (path === "/health") {
      res.writeHead(200, {
        ...headers,
        "Content-Type": "application/json",
        "X-Learning-Runtime": "local-v1",
      });
      res.end(
        JSON.stringify({
          ready: true,
          service: "learning-experiment",
          digest: manifest.digest,
        }),
      );
      return;
    }
    const data = assets.get(path);
    if (!data) {
      res.writeHead(404, headers);
      res.end();
      return;
    }
    const type = path.endsWith(".html")
      ? "text/html"
      : path.endsWith(".wasm")
        ? "application/wasm"
        : path.endsWith(".zip")
          ? "application/zip"
          : path.endsWith(".json")
            ? "application/json"
            : "text/javascript";
    res.writeHead(200, {
      ...headers,
      "Content-Type": type,
      "Content-Length": data.length,
    });
    res.end(data);
  });
  server.requestTimeout = 10000;
  server.headersTimeout = 10000;
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
  let closing;
  return {
    origin,
    digest: manifest.digest,
    close: () =>
      (closing ??= new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      })),
  };
}
