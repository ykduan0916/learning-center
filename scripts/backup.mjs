import {
  mkdir,
  open,
  rename,
  readFile,
  writeFile,
  readdir,
  stat,
  unlink,
} from "node:fs/promises";
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
export async function backup({ reason = "manual", prune = true } = {}) {
  await mkdir("backups", { recursive: true, mode: 0o700 });
  const id = `${new Date().toISOString().replaceAll(":", "-")}-${randomUUID().slice(0, 8)}`;
  const name = `backups/${id}.dump`;
  const temp = `${name}.partial`;
  const out = await open(temp, "wx", 0o600);
  try {
    await new Promise((resolve, reject) => {
      const child = spawn(
        "docker",
        [
          "compose",
          "exec",
          "-T",
          "db",
          "pg_dump",
          "-U",
          process.env.POSTGRES_USER,
          "-d",
          process.env.POSTGRES_DB,
          "-Fc",
        ],
        { stdio: ["ignore", out.fd, "pipe"], timeout: 120000 },
      );
      child.stderr.resume();
      child.on("error", reject);
      child.on("exit", (code) =>
        code === 0
          ? resolve()
          : reject(Error(`备份失败（${code}），未生成有效备份。`)),
      );
    });
  } finally {
    await out.close();
  }
  const bytes = await readFile(temp);
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  await rename(temp, name);
  const manifest = {
    format: "learning-center/backup",
    version: 1,
    createdAt: new Date().toISOString(),
    reason,
    database: process.env.POSTGRES_DB,
    file: `${id}.dump`,
    sha256,
    attachments: [],
    scope: "account/profile/knowledge/memory/deletion-ledger/routes/route-versions/teaching-snapshots/learning-sessions/submissions/help/calculations/code-drafts/client-reported-code-runs/self-reviews/search-preferences/vectors/usage/tutor-requests/tutor-answers; no attachment module",
    applicationVersion: JSON.parse(await readFile("package.json", "utf8"))
      .version,
  };
  await writeFile(`backups/${id}.json`, JSON.stringify(manifest, null, 2), {
    mode: 0o600,
    flag: "wx",
  });
  // Delete only recognized, complete backup pairs after a newer backup succeeds.
  if (prune) {
    for (const file of await readdir("backups")) {
      if (!file.endsWith(".json")) continue;
      try {
        const metadata = JSON.parse(await readFile(`backups/${file}`, "utf8"));
        if (
          metadata.format !== "learning-center/backup" ||
          !/^\d{4}-.*\.dump$/.test(metadata.file) ||
          metadata.file.includes("/") ||
          Date.parse(metadata.createdAt) > Date.now() - 14 * 86400000
        )
          continue;
        await stat(`backups/${metadata.file}`);
        await unlink(`backups/${metadata.file}`);
        await unlink(`backups/${file}`);
      } catch {
        /* Unknown or incomplete files are never pruned. */
      }
    }
  }
  return name;
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  console.log(
    `备份已保存：${await backup({ reason: process.argv.includes("--migration") ? "before-migration" : "manual" })}`,
  );
}
