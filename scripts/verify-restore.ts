import { Pool } from "pg";
import { randomUUID, createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { saveDeletionLedger, applyMemoryRestoreGuard } from "./memory-restore";
const file = process.argv[2];
if (!file || !/^backups\/[\w.:-]+\.dump$/.test(file))
  throw Error("传入本项目 backups/*.dump 路径，不接受覆盖目标。");
const manifest = JSON.parse(
  await readFile(file.replace(/\.dump$/, ".json"), "utf8"),
);
const dump = await readFile(file);
if (createHash("sha256").update(dump).digest("hex") !== manifest.sha256)
  throw Error("备份校验不通过。");
const original = process.env.DATABASE_URL!;
const pool = new Pool({ connectionString: original });
const target = `learning_restore_${randomUUID().replaceAll("-", "")}`;
try {
  // Persist the live deletion ledger outside the isolated restore target before restoring.
  const ledger = await saveDeletionLedger(
    pool,
    `.runtime/restore-ledgers/${target}.json`,
  );
  await pool.query(`CREATE DATABASE "${target}"`);
  const result = spawnSync(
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
  if (result.status !== 0) throw Error("独立恢复失败，原数据库未改动。");
  const url = new URL(original);
  url.pathname = `/${target}`;
  const restored = new Pool({ connectionString: url.toString() });
  try {
    for (const table of [
      "user",
      "account",
      "learner_profiles",
      "learning_goals",
      "profile_revisions",
      "profile_writes",
      "schema_migrations",
      "knowledge_domains",
      "knowledge_nodes",
      "knowledge_notes",
      "knowledge_sources",
      "knowledge_relations",
      "knowledge_revisions",
      "knowledge_writes",
      "learning_memories",
      "memory_deletions",
      "memory_writes",
      "learning_routes",
      "route_plans",
      "route_steps",
      "route_relations",
      "route_version_fingerprints",
      "route_writes",
      "teaching_snapshots",
      "learning_sessions",
      "learning_help",
      "learning_runs",
      "learning_code_runs",
      "learning_submissions",
      "learning_self_reviews",
      "learning_writes",
      "search_preferences",
      "search_vectors",
      "search_cloud_usage",
      "tutor_requests",
      "tutor_answers",
      "recommendation_requests",
      "recommendation_batches",
      "recommendation_feedback",
      "content_source_state",
      "content_source_snapshots",
      "content_generation_jobs",
      "content_teaching_drafts",
      "content_publications",
      "content_feed_items",
      "content_delta_patches",
      "content_source_governance",
      "user_delta_reviews",
      "user_map_exploration",
    ]) {
      const existsA = (
        await pool.query("SELECT to_regclass($1) AS name", [table])
      ).rows[0].name;
      const existsB = (
        await restored.query("SELECT to_regclass($1) AS name", [table])
      ).rows[0].name;
      if (!existsA && !existsB) continue;
      if (!existsA || !existsB) throw Error(`${table} 的迁移状态不一致。`);
      const query = `SELECT COALESCE(jsonb_agg(row_data ORDER BY row_data::text),'[]'::jsonb) AS data FROM (SELECT to_jsonb(t) AS row_data FROM "${table}" t) q`;
      const a = JSON.stringify((await pool.query(query)).rows[0].data);
      const b = JSON.stringify((await restored.query(query)).rows[0].data);
      if (a !== b)
        throw Error(`${table} 与当前源库不一致；确认备份后是否有新写入。`);
    }
    const guard = await applyMemoryRestoreGuard(restored, ledger);
    if (guard.deleted !== 0 || guard.pending !== 0)
      throw Error("当前快照恢复发生记忆变更，请核对删除台账与备份时间。");
    console.log(
      "独立恢复通过（含记忆、删除台账与回执）：账户、画像、目标、知识、笔记、来源、关系、修订、写入及迁移记录一致。",
    );
  } finally {
    await restored.end();
  }
} finally {
  await pool.query(`DROP DATABASE IF EXISTS "${target}" WITH (FORCE)`);
  await pool.end();
}
