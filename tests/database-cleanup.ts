import type { Pool } from "pg";

export async function assertTestDatabase(pool: Pool, name: string) {
  if (!/^learning_(?:test|upgrade|e2e)_[a-f0-9]{32}$/.test(name))
    throw Error("测试必须使用本轮随机隔离库。");
  const actual = (await pool.query("SELECT current_database() AS name")).rows[0]
    .name;
  if (actual !== name)
    throw Error("数据库连接未指向本轮测试库，拒绝迁移和任何测试写入。");
}

// pg-pool can resolve end() before the sockets finish closing. Do not force
// terminate those sockets: their late errors would escape the completed tests.
export async function closeTestDatabase(
  admin: Pool,
  pool: Pool | undefined,
  name: string,
) {
  if (!/^learning_(?:test|upgrade)_[a-f0-9]{32}$/.test(name))
    throw Error("只能清理本轮随机创建的测试库。");
  if (pool) await pool.end();
  for (let attempt = 0; attempt < 50; attempt++) {
    const result = await admin.query(
      "SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname=$1",
      [name],
    );
    if (result.rows[0].n === 0) {
      await admin.query(`DROP DATABASE "${name}"`);
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw Error("测试库仍有连接，未强制删除；请检查未关闭的测试资源。");
}
