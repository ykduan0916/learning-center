import { Pool } from "pg";
import { randomUUID, createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { saveDeletionLedger, applyMemoryRestoreGuard } from "./memory-restore";
const file = process.argv[2],
  missing = process.argv.includes("--without-ledger");
if (!file || !/^backups\/[\w.:-]+\.dump$/.test(file))
  throw Error("请提供本项目 backups/*.dump；工具只恢复到新建的隔离库。");
const manifest = JSON.parse(
    await readFile(file.replace(/\.dump$/, ".json"), "utf8"),
  ),
  dump = await readFile(file);
if (
  manifest.format !== "learning-center/backup" ||
  createHash("sha256").update(dump).digest("hex") !== manifest.sha256
)
  throw Error("备份格式或哈希校验失败。");
const original = process.env.DATABASE_URL!,
  sourceName = decodeURIComponent(new URL(original).pathname.slice(1));
if (manifest.database !== sourceName)
  throw Error("备份不属于当前配置的源库，不能使用该库的删除台账。");
const source = new Pool({ connectionString: original }),
  target = `learning_restore_${randomUUID().replaceAll("-", "")}`;
let restored: Pool | undefined,
  created = false;
try {
  // The file is written outside the future restore target. Missing-ledger mode deliberately takes no live ledger.
  const ledger = missing
    ? null
    : await saveDeletionLedger(
        source,
        `.runtime/restore-ledgers/${target}.json`,
      );
  await source.query(`CREATE DATABASE "${target}"`);
  created = true;
  const r = spawnSync(
    "docker",
    [
      "compose",
      "exec",
      "-T",
      "db",
      "pg_restore",
      "-U",
      process.env.POSTGRES_USER!,
      "-d",
      target,
      "--exit-on-error",
      "--no-owner",
    ],
    { input: dump, maxBuffer: 1024 * 1024 },
  );
  if (r.status !== 0) throw Error("隔离恢复失败，原库未改动。");
  const url = new URL(original);
  url.pathname = `/${target}`;
  restored = new Pool({ connectionString: url.toString() });
  const result = await applyMemoryRestoreGuard(restored, ledger);
  if (result.mode !== "no-memory-table") {
    const revived = (
      await restored.query(
        "SELECT count(*)::int AS n FROM learning_memories m JOIN memory_deletions d ON d.user_id=m.user_id AND d.id=m.id",
      )
    ).rows[0].n;
    if (revived) throw Error("仍有删除记录残留，不能启用该恢复库。");
    if (
      !ledger &&
      (
        await restored.query(
          "SELECT 1 FROM learning_memories WHERE confirmation!='pending' OR confirmed_at IS NOT NULL LIMIT 1",
        )
      ).rowCount
    )
      throw Error("缺少台账时存在有效确认，不能启用该恢复库。");
  }
  console.log(
    JSON.stringify({
      check: "isolated-memory-restore",
      ...result,
      originalDatabaseChanged: false,
      servedUserTraffic: false,
    }),
  );
} finally {
  if (restored) await restored.end();
  if (created) await source.query(`DROP DATABASE "${target}" WITH (FORCE)`);
  await source.end();
}
