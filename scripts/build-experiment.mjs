import { build } from "esbuild";
import { mkdir, readFile, writeFile, copyFile, stat } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
const root = new URL("../", import.meta.url),
  out = new URL(
    process.env.LEARNING_E2E === "1"
      ? ".runtime-assets-test/"
      : ".runtime-assets/",
    root,
  );
await mkdir(out, { recursive: true });
await build({
  entryPoints: [
    fileURLToPath(new URL("src/experiment-runtime/runner.mjs", root)),
  ],
  bundle: true,
  platform: "browser",
  format: "esm",
  outfile: fileURLToPath(new URL("runner.js", out)),
});
for (const f of ["runner.html", "python-worker.mjs"])
  await copyFile(new URL("src/experiment-runtime/" + f, root), new URL(f, out));
const assets = {};
for (const f of ["runner.js", "runner.html", "python-worker.mjs"])
  assets["/" + f] = f;
for (const file of ["duckdb-browser-eh.worker.js", "duckdb-eh.wasm"]) {
  await mkdir(new URL("duck/", out), { recursive: true });
  await copyFile(
    new URL("node_modules/@duckdb/duckdb-wasm/dist/" + file, root),
    new URL("duck/" + file, out),
  );
  assets["/duck/" + file] = "duck/" + file;
}
for (const file of [
  "pyodide.mjs",
  "pyodide.asm.mjs",
  "pyodide.asm.wasm",
  "python_stdlib.zip",
  "pyodide-lock.json",
]) {
  await mkdir(new URL("py/", out), { recursive: true });
  await copyFile(
    new URL("node_modules/pyodide/" + file, root),
    new URL("py/" + file, out),
  );
  assets["/py/" + file] = "py/" + file;
}
const manifest = {
  version: "experiment-runtime-v1",
  environments: ["duckdb-wasm-1.32.0-eh-v1", "pyodide-314.0.7-stdlib-v1"],
  files: {},
};
for (const [url, file] of Object.entries(assets)) {
  const b = await readFile(new URL(file, out));
  manifest.files[url] = {
    file,
    bytes: (await stat(new URL(file, out))).size,
    sha256: createHash("sha256").update(b).digest("hex"),
  };
}
manifest.digest = createHash("sha256")
  .update(JSON.stringify(manifest))
  .digest("hex");
await writeFile(
  new URL("manifest.json", out),
  JSON.stringify(manifest, null, 2),
);
console.log("独立实验资产已构建，文件摘要已记录。");
