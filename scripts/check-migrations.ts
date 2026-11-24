import { readFile, readdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import { Pool } from "pg";
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  connectionTimeoutMillis: 5000,
});
try {
  const { rows } = await pool.query(
    "SELECT name,checksum FROM schema_migrations",
  );
  for (const file of (await readdir("migrations")).filter((f) =>
    f.endsWith(".sql"),
  )) {
    const digest = createHash("sha256")
      .update(await readFile(`migrations/${file}`))
      .digest("hex");
    if (rows.find((r) => r.name === file)?.checksum !== digest)
      throw Error(
        "数据库迁移待核对。请先按运行文档备份并处理迁移，再启动；一键启动不会自动改表。",
      );
  }
} catch (error) {
  console.error(
    error instanceof Error && error.message.startsWith("数据库迁移")
      ? error.message
      : "无法核对数据库迁移，请检查本项目数据库服务。",
  );
  process.exitCode = 1;
} finally {
  await pool.end();
}
