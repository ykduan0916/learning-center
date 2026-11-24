import { createHash } from "node:crypto";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
export async function sourceFingerprint() {
  const files = [
    "package.json",
    "package-lock.json",
    "next.config.ts",
    "tsconfig.json",
  ];
  async function visit(path) {
    for (const e of await readdir(path, { withFileTypes: true })) {
      const p = path + "/" + e.name;
      if (e.isDirectory()) await visit(p);
      else if (e.isFile()) files.push(p);
    }
  }
  for (const folder of ["src", "migrations", "content", "scripts"])
    await visit(folder);
  const hash = createHash("sha256");
  for (const f of files.sort()) {
    hash.update(f);
    hash.update(await readFile(f));
  }
  return hash.digest("hex");
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  await writeFile(
    `${process.env.LEARNING_E2E === "1" ? ".next-test" : ".next"}/learning-source.json`,
    JSON.stringify({
      fingerprint: await sourceFingerprint(),
      builtAt: new Date().toISOString(),
    }),
  );
}
