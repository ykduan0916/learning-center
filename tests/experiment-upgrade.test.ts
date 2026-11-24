import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { Pool } from "pg";
import { migrate } from "../scripts/migrate";
import { assertTestDatabase, closeTestDatabase } from "./database-cleanup";
import { blankDraft } from "../src/lib/learning/schema";
import { loadLearningContent, contentHash } from "../src/lib/learning/content";

test("非空007升级至当前迁移：旧表及无代码字段的学习记录原样保留，重跑不变化", async () => {
  const original = process.env.DATABASE_URL!,
    admin = new Pool({ connectionString: original }),
    name = `learning_test_${randomUUID().replaceAll("-", "")}`;
  let db: Pool | undefined;
  try {
    await admin.query(`CREATE DATABASE "${name}"`);
    const url = new URL(original);
    url.pathname = `/${name}`;
    process.env.DATABASE_URL = url.toString();
    db = (await import("../src/lib/db")).pool;
    await assertTestDatabase(db, name);
    // Reproduce the published 001–007 state without modifying migration files.
    await db.query(
      "CREATE TABLE schema_migrations(name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())",
    );
    for (const file of (await readdir("migrations"))
      .filter((f) => /^00[1-7]_.*\.sql$/.test(f))
      .sort()) {
      const sql = await readFile(`migrations/${file}`, "utf8");
      await db.query(sql);
      await db.query(
        "INSERT INTO schema_migrations(name,checksum) VALUES($1,$2)",
        [file, createHash("sha256").update(sql).digest("hex")],
      );
    }
    const user = randomUUID(),
      id = randomUUID();
    await db.query(
      'INSERT INTO "user"(id,name,email,"emailVerified","createdAt","updatedAt") VALUES($1,\'升级合成验收\',$2,false,now(),now())',
      [user, `${user}@example.test`],
    );
    const store = await import("../src/lib/learning/store");
    const draft = {
      ...blankDraft(),
      answers: { baseline: "旧版本已保存的起点" },
    };
    // Historical fixture uses the published 007 contract, not today's writer.
    const snapshot = await loadLearningContent("quant-cost"),
      snapshotId = contentHash(snapshot);
    await db.query(
      "INSERT INTO teaching_snapshots(id,unit_id,unit_version,dataset_id,dataset_version,rubric_id,rubric_version,rules_version,content) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)",
      [
        snapshotId,
        snapshot.unit.id,
        snapshot.unit.version,
        snapshot.dataset.id,
        snapshot.dataset.version,
        snapshot.assessment.id,
        snapshot.assessment.version,
        snapshot.rulesVersion,
        JSON.stringify(snapshot),
      ],
    );
    await db.query(
      "INSERT INTO learning_sessions(user_id,id,snapshot_id,revision,stage,goal_reference,draft) VALUES($1,$2,$3,2,'start',null,$4)",
      [user, id, snapshotId, JSON.stringify(draft)],
    );
    const tables: string[] = (
      await db.query(
        "SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename <> 'schema_migrations' ORDER BY tablename",
      )
    ).rows.map((r) => r.tablename);
    const fingerprint = async () => {
      const data: Record<string, string> = {};
      for (const table of tables) {
        assert.match(table, /^[a-zA-Z_]+$/);
        data[table] = JSON.stringify(
          (
            await db!.query(
              `SELECT COALESCE(jsonb_agg(v ORDER BY v::text),'[]'::jsonb) AS data FROM (SELECT ${table === "learning_sessions" ? "to_jsonb(t)-'path_reference'" : "to_jsonb(t)"} AS v FROM "${table}" t) q`,
            )
          ).rows[0].data,
        );
      }
      return data;
    };
    const before = await fingerprint();
    await migrate(db);
    await migrate(db);
    assert.deepEqual(await fingerprint(), before);
    const record = await store.readLearningSession(user, id);
    assert.deepEqual(record.draft, draft);
    assert.deepEqual(record.codeRuns, []);
    assert.equal(record.path, null);
    assert.deepEqual(
      (
        await db.query("SELECT name FROM schema_migrations ORDER BY name")
      ).rows.map((row) => row.name),
      (await readdir("migrations"))
        .filter((file) => file.endsWith(".sql"))
        .sort(),
    );
  } finally {
    if (db) await closeTestDatabase(admin, db, name);
    else await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await admin.end();
  }
});
