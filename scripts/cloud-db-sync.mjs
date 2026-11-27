#!/usr/bin/env node
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import pg from "pg";
import { ensureDockerRuntime } from "./docker-runtime.mjs";
import { ensureLocalDatabase } from "./local-database.mjs";

const { Pool } = pg;

function assertCloudUrl(urlStr) {
  if (!urlStr || !urlStr.trim()) {
    throw new Error(
      "缺少 CLOUD_DATABASE_URL。请在环境变量或 .env 中设置 CLOUD_DATABASE_URL（例如 Neon / Supabase 的 postgresql://... 连接串）。",
    );
  }
  let parsed;
  try {
    parsed = new URL(urlStr);
  } catch {
    throw new Error("CLOUD_DATABASE_URL 不是合法的 PostgreSQL URL。");
  }
  if (
    parsed.hostname === "127.0.0.1" ||
    parsed.hostname === "localhost" ||
    parsed.hostname === "::1"
  ) {
    throw new Error(
      `安全拦截：CLOUD_DATABASE_URL 的主机不能是本机 (${parsed.hostname})，严禁覆盖本机正式数据库。`,
    );
  }
  return parsed;
}

async function runCloudMigrations(cloudPool) {
  await cloudPool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  const colCheck = await cloudPool.query(`
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'schema_migrations'
      AND column_name = 'checksum'
  `);
  const hasChecksum = colCheck.rowCount > 0;
  const dir = path.join(process.cwd(), "migrations");
  const files = (await readdir(dir))
    .filter((f) => f.endsWith(".sql"))
    .sort();
  for (const file of files) {
    const exists = await cloudPool.query(
      "SELECT 1 FROM schema_migrations WHERE name = $1",
      [file],
    );
    if (exists.rowCount) continue;
    const sql = await readFile(path.join(dir, file), "utf8");
    const checksum = createHash("sha256").update(sql).digest("hex");
    const client = await cloudPool.connect();
    try {
      await client.query("BEGIN");
      await client.query(sql);
      if (hasChecksum) {
        await client.query(
          "INSERT INTO schema_migrations (name, checksum) VALUES ($1, $2)",
          [file, checksum],
        );
      } else {
        await client.query(
          "INSERT INTO schema_migrations (name) VALUES ($1)",
          [file],
        );
      }
      await client.query("COMMIT");
      console.log(`云端迁移完成：${file}`);
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }
}

async function topologicalSortTables(pool) {
  const tablesRes = await pool.query(`
    SELECT table_name
    FROM information_schema.tables
    WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
    ORDER BY table_name
  `);
  const allTables = tablesRes.rows.map((r) => r.table_name);
  const edgesRes = await pool.query(`
    SELECT
      tc.table_name AS child_table,
      ccu.table_name AS parent_table
    FROM information_schema.table_constraints AS tc
    JOIN information_schema.constraint_column_usage AS ccu
      ON ccu.constraint_name = tc.constraint_name
      AND ccu.table_schema = tc.table_schema
    WHERE tc.constraint_type = 'FOREIGN KEY'
      AND tc.table_schema = 'public'
  `);
  const deps = new Map(allTables.map((t) => [t, new Set()]));
  for (const row of edgesRes.rows) {
    if (
      row.child_table !== row.parent_table &&
      deps.has(row.child_table) &&
      deps.has(row.parent_table)
    ) {
      deps.get(row.child_table).add(row.parent_table);
    }
  }
  const ordered = [];
  const visited = new Set();
  const visiting = new Set();

  function visit(t) {
    if (visited.has(t)) return;
    if (visiting.has(t)) return;
    visiting.add(t);
    for (const parent of deps.get(t) ?? []) {
      visit(parent);
    }
    visiting.delete(t);
    visited.add(t);
    ordered.push(t);
  }
  for (const t of allTables) visit(t);
  return ordered;
}

async function verifyCounts(localPool, cloudPool) {
  const ordered = await topologicalSortTables(localPool);
  let totalRows = 0;
  const mismatches = [];
  for (const table of ordered) {
    const lRes = await localPool.query(
      `SELECT count(*)::int AS c FROM "${table}"`,
    );
    const cRes = await cloudPool.query(
      `SELECT count(*)::int AS c FROM "${table}"`,
    );
    const lc = lRes.rows[0].c;
    const cc = cRes.rows[0].c;
    totalRows += cc;
    if (lc !== cc) {
      mismatches.push({ table, local: lc, cloud: cc });
    }
  }
  if (mismatches.length > 0) {
    throw new Error(
      `云端与本机表行数不一致：${JSON.stringify(mismatches)}`,
    );
  }
  console.log(
    `云端数据库核验通过：共 ${ordered.length} 张表，合计 ${totalRows} 行与本机 100% 一致。`,
  );
}

async function main() {
  const isMigrateOnly = process.argv.includes("--migrate-only");
  const isPush = process.argv.includes("--push");
  const isVerify = process.argv.includes("--verify") || isPush;
  if (!isPush && !isVerify && !isMigrateOnly) {
    console.log(
      "用法：\n  npm run cloud:db:push                       # 在云端执行迁移并同步本机全部表数据\n  node --env-file=.env scripts/cloud-db-sync.mjs --migrate-only # 仅在云端执行增量迁移，不覆盖任何已有云端数据\n  npm run cloud:db:verify                     # 只读比对本机与云端全部表行数",
    );
    return;
  }
  const localUrl = process.env.DATABASE_URL;
  const cloudUrl = process.env.CLOUD_DATABASE_URL;
  assertCloudUrl(cloudUrl);
  if (isMigrateOnly) {
    const cloudPool = new Pool({
      connectionString: cloudUrl,
      max: 2,
      connectionTimeoutMillis: 15000,
    });
    try {
      await runCloudMigrations(cloudPool);
      const tbl = await cloudPool.query(
        "SELECT count(*)::int AS c FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE'",
      );
      const mig = await cloudPool.query(
        "SELECT count(*)::int AS c FROM schema_migrations",
      );
      console.log(
        `云端增量迁移完成：当前共 ${tbl.rows[0].c} 张表、${mig.rows[0].c} 次迁移（已有业务数据 0 覆盖）。`,
      );
    } finally {
      await cloudPool.end();
    }
    return;
  }
  if (!localUrl) {
    throw new Error("缺少本机 DATABASE_URL。");
  }
  ensureDockerRuntime();
  await ensureLocalDatabase();

  const localPool = new Pool({ connectionString: localUrl, max: 2 });
  const cloudPool = new Pool({
    connectionString: cloudUrl,
    max: 2,
    connectionTimeoutMillis: 15000,
  });

  try {
    if (isPush) {
      await runCloudMigrations(cloudPool);
      const ordered = await topologicalSortTables(localPool);
      const jsonColsRes = await localPool.query(`
        SELECT table_name, column_name
        FROM information_schema.columns
        WHERE table_schema = 'public' AND data_type IN ('json', 'jsonb')
      `);
      const jsonCols = new Set(
        jsonColsRes.rows.map((r) => `${r.table_name}.${r.column_name}`),
      );
      const fkRes = await cloudPool.query(`
        SELECT tc.table_name, tc.constraint_name
        FROM information_schema.table_constraints tc
        WHERE tc.table_schema = 'public' AND tc.constraint_type = 'FOREIGN KEY'
      `);
      const client = await cloudPool.connect();
      try {
        await client.query("BEGIN");
        for (const fk of fkRes.rows) {
          await client.query(
            `ALTER TABLE "${fk.table_name}" ALTER CONSTRAINT "${fk.constraint_name}" DEFERRABLE INITIALLY DEFERRED`,
          );
        }
        await client.query("SET CONSTRAINTS ALL DEFERRED");
        for (const table of [...ordered].reverse()) {
          if (table === "schema_migrations") continue;
          await client.query(`TRUNCATE TABLE "${table}" CASCADE`);
        }
        for (const table of ordered) {
          if (table === "schema_migrations") continue;
          const rows = (await localPool.query(`SELECT * FROM "${table}"`)).rows;
          if (!rows.length) continue;
          const cols = Object.keys(rows[0]);
          const quotedCols = cols.map((c) => `"${c}"`).join(", ");
          const batchSize = 25;
          for (let i = 0; i < rows.length; i += batchSize) {
            const batch = rows.slice(i, i + batchSize);
            const values = [];
            const rowPlaceholders = batch.map((row, rIdx) => {
              const ph = cols.map((c, cIdx) => {
                const rawVal = row[c];
                const isJson = jsonCols.has(`${table}.${c}`);
                values.push(
                  isJson && rawVal !== null && rawVal !== undefined
                    ? JSON.stringify(rawVal)
                    : rawVal,
                );
                return `$${rIdx * cols.length + cIdx + 1}`;
              });
              return `(${ph.join(", ")})`;
            });
            await client.query(
              `INSERT INTO "${table}" (${quotedCols}) VALUES ${rowPlaceholders.join(", ")}`,
              values,
            );
          }
        }
        await client.query("COMMIT");
        console.log(`已将本机 ${ordered.length} 张表数据原子同步至云端数据库。`);
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      } finally {
        client.release();
      }
    }
    if (isVerify) {
      await verifyCounts(localPool, cloudPool);
    }
  } finally {
    await localPool.end();
    await cloudPool.end();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
