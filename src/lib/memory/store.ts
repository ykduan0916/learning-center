import { createHash, randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { pool } from "../db";
import { ProfileError } from "../profiles";
import {
  commandSchema,
  contentSchema,
  contextSchema,
  type GoalBinding,
  type MemoryCatalog,
  type MemoryContent,
  type MemoryEdit,
  type MemoryPackage,
  type MemoryRecord,
  type MemoryResult,
  type MemorySource,
  type ReviewReason,
} from "./schema";
type DB = Pick<PoolClient, "query">;
function fail(status: number, code: string, message: string): never {
  throw new ProfileError(status, code, message);
}
const hash = (v: unknown) =>
  createHash("sha256").update(JSON.stringify(v)).digest("hex");
export const memoryScope = (userId: string) =>
  hash(["memory-package-v1", userId]);
function goal(
  row: { id: string; topic: string; outcome: string } | undefined,
): GoalBinding | null {
  if (!row || (!row.topic && !row.outcome)) return null;
  return { ...row, fingerprint: hash([row.topic, row.outcome]) };
}
async function currentGoal(db: DB, userId: string) {
  return goal(
    (
      await db.query(
        "SELECT g.id,g.topic,g.outcome FROM learner_profiles p JOIN learning_goals g ON g.user_id=p.user_id AND g.id=p.current_goal_id WHERE p.user_id=$1",
        [userId],
      )
    ).rows[0],
  );
}
const select = `SELECT m.*, n.title AS source_title,n.revision AS source_revision,b.id AS source_note_id
FROM learning_memories m LEFT JOIN knowledge_nodes n ON n.user_id=m.user_id AND n.id::text=m.source->>'nodeId'
LEFT JOIN knowledge_notes b ON b.user_id=n.user_id AND b.node_id=n.id WHERE m.user_id=$1`;
export function portableMemory(m: MemoryContent): MemoryContent {
  return contentSchema.parse({
    id: m.id,
    category: m.category,
    body: m.body,
    topic: m.topic,
    goalBinding: m.goalBinding,
    source: m.source,
    nature: m.nature,
    confirmation: m.confirmation,
    lifecycle: m.lifecycle,
  });
}
function rowRecord(
  row: Record<string, any>,
  g: GoalBinding | null,
): MemoryRecord {
  const content = portableMemory({
    id: row.id,
    category: row.category,
    body: row.body,
    topic: row.topic,
    goalBinding: row.goal_binding,
    source: row.source,
    nature: row.nature,
    confirmation: row.confirmation,
    lifecycle: row.lifecycle,
  });
  const reasons: ReviewReason[] = [];
  if (content.goalBinding) {
    if (!g || g.id !== content.goalBinding.id) reasons.push("goal_missing");
    else if (g.fingerprint !== content.goalBinding.fingerprint)
      reasons.push("goal_changed");
  }
  let currentSource: MemoryRecord["currentSource"] = null;
  if (content.source.type === "note_reference") {
    if (!row.source_note_id || row.source_note_id !== content.source.noteId)
      reasons.push("source_missing");
    else {
      currentSource = {
        title: row.source_title,
        revision: row.source_revision,
        noteId: row.source_note_id,
      };
      if (row.source_revision !== content.source.revision)
        reasons.push("source_changed");
    }
  }
  return {
    ...content,
    revision: row.revision,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    confirmedAt: row.confirmed_at?.toISOString() ?? null,
    reviewReasons: reasons,
    currentGoal: g,
    currentSource,
    effective:
      content.lifecycle === "active" &&
      content.confirmation === "confirmed" &&
      reasons.length === 0,
  };
}
export async function memoryCatalogInTransaction(
  db: DB,
  userId: string,
): Promise<MemoryCatalog> {
  const g = await currentGoal(db, userId);
  const rows = (
    await db.query(select + " ORDER BY m.updated_at DESC,m.id", [userId])
  ).rows;
  const notes = (
    await db.query(
      'SELECT n.id,n.title,n.revision,b.id AS "noteId" FROM knowledge_nodes n JOIN knowledge_notes b ON b.user_id=n.user_id AND b.node_id=n.id WHERE n.user_id=$1 ORDER BY n.title,n.id',
      [userId],
    )
  ).rows;
  return {
    records: rows.map((r) => rowRecord(r, g)),
    goal: g,
    notes,
    deletedIds: (
      await db.query("SELECT id FROM memory_deletions WHERE user_id=$1", [
        userId,
      ])
    ).rows.map((r) => r.id),
  };
}
async function readTransaction<T>(fn: (db: DB) => Promise<T>): Promise<T> {
  const db = await pool.connect();
  try {
    await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const v = await fn(db);
    await db.query("COMMIT");
    return v;
  } catch (e) {
    await db.query("ROLLBACK");
    throw e;
  } finally {
    db.release();
  }
}
export function readMemories(userId: string) {
  return readTransaction((db) => memoryCatalogInTransaction(db, userId));
}
export function exportMemories(userId: string): Promise<MemoryPackage> {
  return readTransaction(async (db) => ({
    format: "learning-center/memory",
    version: 1,
    originScope: memoryScope(userId),
    exportedAt: new Date().toISOString(),
    records: (await memoryCatalogInTransaction(db, userId)).records.map(
      portableMemory,
    ),
  }));
}
export async function readMemoryContext(userId: string, input: unknown) {
  const parsed = contextSchema.safeParse(input);
  if (!parsed.success)
    fail(400, "SCOPE_REQUIRED", "需要明确主题或当前目标，不读取无范围的历史。");
  return readTransaction(async (db) => {
    const scope = parsed.data,
      g = await currentGoal(db, userId);
    if (
      "goalId" in scope &&
      (!g || g.id !== scope.goalId || g.fingerprint !== scope.fingerprint)
    )
      fail(409, "GOAL_CHANGED", "目标已经变化，请重新确认本次范围。");
    const where =
      "topic" in scope
        ? " AND m.topic=$2"
        : " AND m.goal_binding->>'id'=$2 AND m.goal_binding->>'fingerprint'=$3";
    const values =
      "topic" in scope
        ? [userId, scope.topic]
        : [userId, scope.goalId, scope.fingerprint];
    const records = (
      await db.query(
        select + where + " ORDER BY m.updated_at DESC,m.id",
        values,
      )
    ).rows
      .map((r) => rowRecord(r, g))
      .filter((m) => m.effective);
    return {
      scope,
      records: records.map((m) => ({
        id: m.id,
        revision: m.revision,
        category: m.category,
        topic: m.topic,
        body: m.body,
        nature: m.nature,
        source: m.source,
        goalBinding: m.goalBinding,
        confirmedAt: m.confirmedAt,
      })),
    };
  });
}
async function resolveSource(
  db: DB,
  userId: string,
  choice: MemoryEdit["source"],
  old?: MemorySource,
): Promise<MemorySource> {
  if (choice.type === "keep") {
    if (!old) fail(400, "SOURCE_REQUIRED", "新记忆需要选择来源。");
    return old;
  }
  if (choice.type === "user_statement")
    return old?.type === "user_statement"
      ? old
      : {
          type: "user_statement",
          id: randomUUID(),
          recordedAt: new Date().toISOString(),
        };
  const { rows } = await db.query(
    "SELECT n.revision,b.id FROM knowledge_nodes n JOIN knowledge_notes b ON b.user_id=n.user_id AND b.node_id=n.id WHERE n.user_id=$1 AND n.id=$2",
    [userId, choice.nodeId],
  );
  if (!rows[0] || rows[0].id !== choice.noteId)
    fail(
      404,
      "SOURCE_NOT_FOUND",
      "所选笔记不存在或不属于当前账号。草稿仍保留。",
    );
  if (rows[0].revision !== choice.revision)
    fail(409, "SOURCE_CHANGED", "笔记已更新，请读取最新版本并核对来源后保存。");
  const same =
    old?.type === "note_reference" &&
    old.nodeId === choice.nodeId &&
    old.noteId === choice.noteId;
  return {
    ...choice,
    id: same ? old.id : randomUUID(),
    recordedAt: new Date().toISOString(),
  };
}
async function resolveGoal(
  db: DB,
  userId: string,
  choice: MemoryEdit["goal"],
  old: GoalBinding | null | undefined,
): Promise<GoalBinding | null> {
  if (choice.type === "keep") return old ?? null;
  if (choice.type === "none") return null;
  const g = await currentGoal(db, userId);
  if (!g || g.id !== choice.id || g.fingerprint !== choice.fingerprint)
    fail(409, "GOAL_CHANGED", "目标已变化，请核对最新目标后关联。");
  return g;
}
async function put(db: DB, userId: string, m: MemoryContent, revision: number) {
  await db.query(
    `INSERT INTO learning_memories(user_id,id,category,body,topic,goal_binding,source,nature,confirmation,lifecycle,revision,confirmed_at)
  VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,CASE WHEN $9='confirmed' THEN now() ELSE NULL END)
  ON CONFLICT(user_id,id) DO UPDATE SET category=EXCLUDED.category,body=EXCLUDED.body,topic=EXCLUDED.topic,goal_binding=EXCLUDED.goal_binding,source=EXCLUDED.source,nature=EXCLUDED.nature,confirmation=EXCLUDED.confirmation,lifecycle=EXCLUDED.lifecycle,revision=EXCLUDED.revision,confirmed_at=EXCLUDED.confirmed_at,updated_at=now()`,
    [
      userId,
      m.id,
      m.category,
      m.body,
      m.topic,
      m.goalBinding ? JSON.stringify(m.goalBinding) : null,
      JSON.stringify(m.source),
      m.nature,
      m.confirmation,
      m.lifecycle,
      revision,
    ],
  );
}
async function importPackage(
  db: DB,
  userId: string,
  pkg: MemoryPackage,
): Promise<MemoryResult> {
  const current = await memoryCatalogInTransaction(db, userId),
    byId = new Map(current.records.map((r) => [r.id, r]));
  const ids = pkg.records.map((r) => r.id);
  if (
    (
      await db.query(
        "SELECT 1 FROM memory_deletions WHERE user_id=$1 AND id=ANY($2::uuid[]) LIMIT 1",
        [userId, ids],
      )
    ).rowCount
  )
    fail(
      409,
      "DELETED_MEMORY",
      "文件含已删除记忆，整包未导入；旧包不能恢复已删除记录。",
    );
  const sameOwner = pkg.originScope === memoryScope(userId),
    notes = new Map(current.notes.map((n) => [n.id, n]));
  const additions: MemoryContent[] = [];
  let skipped = 0;
  for (const raw of pkg.records) {
    const knownSource =
      raw.source.type === "user_statement" ||
      notes.get(raw.source.nodeId)?.noteId === raw.source.noteId;
    const m = portableMemory({
      ...raw,
      confirmation: sameOwner && knownSource ? raw.confirmation : "pending",
    });
    const prior = byId.get(m.id);
    if (prior) {
      if (JSON.stringify(portableMemory(prior)) !== JSON.stringify(m))
        fail(
          409,
          "ID_CONFLICT",
          "相同记忆 ID 的内容不同，整包未导入，不覆盖当前记录。",
        );
      skipped++;
    } else additions.push(m);
  }
  for (const m of additions) await put(db, userId, m, 1);
  return { added: additions.length, skipped };
}
export async function mutateMemory(
  userId: string,
  input: unknown,
): Promise<MemoryResult> {
  const parsed = commandSchema.safeParse(input);
  if (!parsed.success)
    fail(400, "INVALID_INPUT", "记忆格式不正确，请检查主题、正文和来源。");
  const { requestId, operation: op } = parsed.data,
    digest = hash(parsed.data),
    db = await pool.connect();
  try {
    await db.query("BEGIN");
    if (
      !(
        await db.query('SELECT id FROM "user" WHERE id=$1 FOR UPDATE', [userId])
      ).rowCount
    )
      fail(401, "UNAUTHORIZED", "请重新登录。");
    if (
      op.type === "save" &&
      (
        await db.query(
          "SELECT 1 FROM memory_deletions WHERE user_id=$1 AND id=$2",
          [userId, op.data.id],
        )
      ).rowCount
    )
      fail(410, "DELETED_MEMORY", "这条记忆已删除，不再接受旧草稿或旧请求。");
    if (
      op.type === "import" &&
      (
        await db.query(
          "SELECT 1 FROM memory_deletions WHERE user_id=$1 AND id=ANY($2::uuid[]) LIMIT 1",
          [userId, op.package.records.map((r) => r.id)],
        )
      ).rowCount
    )
      fail(
        409,
        "DELETED_MEMORY",
        "文件包含已删除记忆，旧文件不能恢复这条记录。",
      );
    const prior = (
      await db.query(
        "SELECT payload_hash,result FROM memory_writes WHERE user_id=$1 AND request_id=$2",
        [userId, requestId],
      )
    ).rows[0];
    if (prior) {
      if (prior.payload_hash !== digest)
        fail(
          409,
          "REQUEST_REUSED",
          "同一请求包含不同内容，请读取已保存版本后再编辑。",
        );
      await db.query("COMMIT");
      return prior.result;
    }
    let result: MemoryResult;
    if (op.type === "import")
      result = await importPackage(db, userId, op.package);
    else {
      const id = op.type === "save" ? op.data.id : op.id;
      const current = (await db.query(select + " AND m.id=$2", [userId, id]))
        .rows[0];
      if (!current && (op.type === "delete" || op.revision > 0))
        fail(404, "NOT_FOUND", "记忆不存在或不属于当前账号。");
      if ((current?.revision ?? 0) !== op.revision)
        fail(
          409,
          "REVISION_CONFLICT",
          "另一处已更新记忆。草稿仍在，请下载草稿并读取已保存版本后再决定修改。",
        );
      if (op.type === "delete") {
        await db.query(
          "DELETE FROM learning_memories WHERE user_id=$1 AND id=$2",
          [userId, id],
        );
        await db.query(
          "INSERT INTO memory_deletions(user_id,id) VALUES($1,$2)",
          [userId, id],
        );
        result = { id, deleted: true };
      } else {
        const source = await resolveSource(
          db,
          userId,
          op.data.source,
          current?.source,
        );
        const goalBinding = await resolveGoal(
          db,
          userId,
          op.data.goal,
          current?.goal_binding,
        );
        const { goal: _, ...fields } = op.data;
        const m = portableMemory({ ...fields, source, goalBinding });
        await put(db, userId, m, op.revision + 1);
        result = { id, revision: op.revision + 1 };
      }
    }
    await db.query(
      "INSERT INTO memory_writes(user_id,request_id,payload_hash,result) VALUES($1,$2,$3,$4)",
      [userId, requestId, digest, JSON.stringify(result)],
    );
    await db.query("COMMIT");
    return result;
  } catch (e) {
    await db.query("ROLLBACK");
    throw e;
  } finally {
    db.release();
  }
}
