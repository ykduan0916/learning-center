import { createHash } from "node:crypto";
import type { PoolClient } from "pg";
import { pool } from "../db";
import { ProfileError } from "../profiles";
import {
  commandSchema,
  type Catalog,
  type DomainData,
  type DomainRecord,
  type NodeData,
  type NodeRecord,
  type Relation,
  type KnowledgePackage,
  type MutationResult,
  type Operation,
} from "./schema";
type DB = Pick<PoolClient, "query">;
function fail(status: number, code: string, message: string): never {
  throw new ProfileError(status, code, message);
}
const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);
export function portableNode(n: NodeRecord): NodeData {
  return {
    id: n.id,
    domainId: n.domainId,
    title: n.title,
    summary: n.summary,
    note: n.note,
    sources: n.sources,
  };
}
function normalized(r: Relation): Relation {
  return r.kind === "related" && r.fromId > r.toId
    ? { ...r, fromId: r.toId, toId: r.fromId }
    : r;
}
async function domains(db: DB, userId: string): Promise<DomainRecord[]> {
  return (
    await db.query(
      "SELECT id,title,description,revision FROM knowledge_domains WHERE user_id=$1 ORDER BY created_at,id",
      [userId],
    )
  ).rows;
}
export function readDomains(userId: string): Promise<DomainRecord[]> {
  return domains(pool, userId);
}
async function relations(db: DB, userId: string): Promise<Relation[]> {
  return (
    await db.query(
      'SELECT id,from_id AS "fromId",to_id AS "toId",kind,reason FROM knowledge_relations WHERE user_id=$1 ORDER BY id',
      [userId],
    )
  ).rows;
}
const fullNode = `SELECT n.id,n.domain_id AS "domainId",n.title,n.summary,n.revision,n.updated_at AS "updatedAt",n.origin_lesson_id AS "originLessonId",
 jsonb_build_object('id',b.id,'format',b.content_format,'formatVersion',b.format_version,'body',b.body_source) AS note,
 COALESCE((SELECT jsonb_agg(jsonb_build_object('id',s.id,'title',s.title,'url',s.url,'locator',s.locator,'purpose',s.purpose) ORDER BY s.position) FROM knowledge_sources s WHERE s.user_id=n.user_id AND s.node_id=n.id),'[]'::jsonb) AS sources
 FROM knowledge_nodes n JOIN knowledge_notes b ON b.user_id=n.user_id AND b.node_id=n.id WHERE n.user_id=$1`;
function nodeRow(r: NodeRecord & { updatedAt: Date | string }): NodeRecord {
  return {
    id: r.id,
    domainId: r.domainId,
    title: r.title,
    summary: r.summary,
    note: {
      id: r.note.id,
      format: r.note.format,
      formatVersion: r.note.formatVersion,
      body: r.note.body,
    },
    sources: r.sources.map((s) => ({
      id: s.id,
      title: s.title,
      url: s.url,
      locator: s.locator,
      purpose: s.purpose,
    })),
    revision: r.revision,
    updatedAt: new Date(r.updatedAt).toISOString(),
    originLessonId: r.originLessonId ?? null,
  };
}
async function getNode(
  db: DB,
  userId: string,
  id: string,
): Promise<NodeRecord> {
  const r = await db.query(fullNode + " AND n.id=$2", [userId, id]);
  if (!r.rowCount) fail(404, "NOT_FOUND", "这条知识不存在，或不属于当前账号。");
  return nodeRow(r.rows[0]);
}
export function readNode(userId: string, id: string) {
  return getNode(pool, userId, id);
}
export async function readCatalog(userId: string): Promise<Catalog> {
  const db = await pool.connect();
  try {
    await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const d = await domains(db, userId);
    const r = await relations(db, userId);
    const n = (
      await db.query(
        `SELECT n.id,n.domain_id AS "domainId",n.title,n.summary,n.revision,n.updated_at AS "updatedAt",n.origin_lesson_id AS "originLessonId",length(b.body_source) AS "noteLength",(SELECT count(*)::int FROM knowledge_sources s WHERE s.user_id=n.user_id AND s.node_id=n.id) AS "sourceCount",(SELECT count(*)::int FROM knowledge_relations r WHERE r.user_id=n.user_id AND (r.from_id=n.id OR r.to_id=n.id)) AS "relationCount",COALESCE((SELECT jsonb_agg(jsonb_build_object('title',s.title,'url',s.url,'locator',s.locator,'purpose',s.purpose) ORDER BY s.position) FROM knowledge_sources s WHERE s.user_id=n.user_id AND s.node_id=n.id),'[]'::jsonb) AS "sourceRefs" FROM knowledge_nodes n JOIN knowledge_notes b ON b.user_id=n.user_id AND b.node_id=n.id WHERE n.user_id=$1 ORDER BY n.updated_at DESC,n.id`,
        [userId],
      )
    ).rows.map((n) => ({ ...n, updatedAt: n.updatedAt.toISOString() }));
    await db.query("COMMIT");
    return { domains: d, nodes: n, relations: r };
  } catch (e) {
    await db.query("ROLLBACK");
    throw e;
  } finally {
    db.release();
  }
}
export async function exportKnowledge(
  userId: string,
): Promise<KnowledgePackage> {
  const db = await pool.connect();
  try {
    await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const d = await domains(db, userId);
    const nodes = (await db.query(fullNode + " ORDER BY n.id", [userId])).rows
      .map(nodeRow)
      .map(portableNode);
    const r = await relations(db, userId);
    await db.query("COMMIT");
    return {
      format: "learning-center/knowledge",
      version: 1,
      exportedAt: new Date().toISOString(),
      domains: d.map(({ id, title, description }) => ({
        id,
        title,
        description,
      })),
      nodes,
      relations: r,
    };
  } catch (e) {
    await db.query("ROLLBACK");
    throw e;
  } finally {
    db.release();
  }
}
async function existingDomain(
  db: DB,
  userId: string,
  id: string,
): Promise<DomainRecord> {
  const r = await db.query(
    "SELECT id,title,description,revision FROM knowledge_domains WHERE user_id=$1 AND id=$2",
    [userId, id],
  );
  if (!r.rowCount) fail(404, "NOT_FOUND", "领域不存在，或不属于当前账号。");
  return r.rows[0];
}
function checkRevision(actual: number, expected: number) {
  if (actual !== expected)
    fail(
      409,
      "REVISION_CONFLICT",
      "另一处已经修改了这条内容。当前草稿仍在，请先下载草稿，再读取已保存版本。",
    );
}
async function createDomain(db: DB, userId: string, data: DomainData) {
  if (
    (
      await db.query(
        "SELECT 1 FROM knowledge_domains WHERE user_id=$1 AND id=$2",
        [userId, data.id],
      )
    ).rowCount
  )
    fail(409, "ID_CONFLICT", "领域 ID 已存在，未覆盖原内容。");
  await db.query(
    "INSERT INTO knowledge_domains(user_id,id,title,description) VALUES($1,$2,$3,$4)",
    [userId, data.id, data.title, data.description],
  );
}
async function putNode(
  db: DB,
  userId: string,
  data: NodeData,
  revision: number,
) {
  await existingDomain(db, userId, data.domainId);
  const collision = await db.query(
    "SELECT 1 FROM knowledge_notes WHERE user_id=$1 AND id=$2 AND node_id<>$3",
    [userId, data.note.id, data.id],
  );
  if (collision.rowCount)
    fail(409, "ID_CONFLICT", "笔记 ID 已被其他知识使用。");
  if (
    data.sources.length &&
    (
      await db.query(
        "SELECT 1 FROM knowledge_sources WHERE user_id=$1 AND id=ANY($2::uuid[]) AND node_id<>$3",
        [userId, data.sources.map((s) => s.id), data.id],
      )
    ).rowCount
  )
    fail(409, "ID_CONFLICT", "来源 ID 已被其他知识使用。");
  await db.query(
    `INSERT INTO knowledge_nodes(user_id,id,domain_id,title,summary,revision) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(user_id,id) DO UPDATE SET domain_id=EXCLUDED.domain_id,title=EXCLUDED.title,summary=EXCLUDED.summary,revision=EXCLUDED.revision,updated_at=now()`,
    [userId, data.id, data.domainId, data.title, data.summary, revision],
  );
  await db.query(
    `INSERT INTO knowledge_notes(user_id,id,node_id,content_format,format_version,body_source) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(user_id,node_id) DO UPDATE SET body_source=EXCLUDED.body_source,content_format=EXCLUDED.content_format,format_version=EXCLUDED.format_version`,
    [
      userId,
      data.note.id,
      data.id,
      data.note.format,
      data.note.formatVersion,
      data.note.body,
    ],
  );
  await db.query(
    "DELETE FROM knowledge_sources WHERE user_id=$1 AND node_id=$2",
    [userId, data.id],
  );
  for (const [position, s] of data.sources.entries())
    await db.query(
      "INSERT INTO knowledge_sources(user_id,id,node_id,title,url,locator,purpose,position) VALUES($1,$2,$3,$4,$5,$6,$7,$8)",
      [userId, s.id, data.id, s.title, s.url, s.locator, s.purpose, position],
    );
  await db.query(
    "INSERT INTO knowledge_revisions(user_id,node_id,revision,snapshot) VALUES($1,$2,$3,$4)",
    [userId, data.id, revision, JSON.stringify(data)],
  );
}
async function addRelation(db: DB, userId: string, input: Relation) {
  const r = normalized(input);
  const endpoints = await db.query(
    "SELECT id FROM knowledge_nodes WHERE user_id=$1 AND id=ANY($2::uuid[])",
    [userId, [r.fromId, r.toId]],
  );
  if (endpoints.rowCount !== 2)
    fail(400, "INVALID_RELATION", "关系两端必须是当前账号已经保存的不同知识。");
  if (
    (
      await db.query(
        "SELECT 1 FROM knowledge_relations WHERE user_id=$1 AND (id=$2 OR (from_id=$3 AND to_id=$4 AND kind=$5))",
        [userId, r.id, r.fromId, r.toId, r.kind],
      )
    ).rowCount
  )
    fail(409, "RELATION_EXISTS", "这条关系已存在，未重复添加。");
  await db.query(
    "INSERT INTO knowledge_relations(user_id,id,from_id,to_id,kind,reason) VALUES($1,$2,$3,$4,$5,$6)",
    [userId, r.id, r.fromId, r.toId, r.kind, r.reason],
  );
}
async function assertAcyclic(db: DB, userId: string) {
  const rows = (
    await db.query(
      "SELECT from_id,to_id FROM knowledge_relations WHERE user_id=$1 AND kind='prerequisite'",
      [userId],
    )
  ).rows;
  const edges = new Map<string, string[]>(),
    indegree = new Map<string, number>();
  for (const r of rows) {
    edges.set(r.from_id, [...(edges.get(r.from_id) || []), r.to_id]);
    indegree.set(r.from_id, indegree.get(r.from_id) || 0);
    indegree.set(r.to_id, (indegree.get(r.to_id) || 0) + 1);
  }
  const queue = [...indegree].filter(([, v]) => v === 0).map(([id]) => id);
  let seen = 0;
  for (let i = 0; i < queue.length; i++) {
    seen++;
    for (const next of edges.get(queue[i]) || []) {
      indegree.set(next, indegree.get(next)! - 1);
      if (indegree.get(next) === 0) queue.push(next);
    }
  }
  if (seen !== indegree.size)
    fail(
      400,
      "PREREQUISITE_CYCLE",
      "先修关系形成了循环，请检查学习顺序；普通相关关系可以成环。",
    );
}
async function apply(
  db: DB,
  userId: string,
  op: Operation,
): Promise<MutationResult> {
  switch (op.type) {
    case "domain.create":
      await createDomain(db, userId, op.data);
      return { id: op.data.id, revision: 1 };
    case "domain.update": {
      const old = await existingDomain(db, userId, op.data.id);
      checkRevision(old.revision, op.revision);
      await db.query(
        "UPDATE knowledge_domains SET title=$3,description=$4,revision=revision+1,updated_at=now() WHERE user_id=$1 AND id=$2",
        [userId, op.data.id, op.data.title, op.data.description],
      );
      return { id: op.data.id, revision: op.revision + 1 };
    }
    case "domain.delete": {
      const old = await existingDomain(db, userId, op.id);
      checkRevision(old.revision, op.revision);
      if (
        (
          await db.query(
            "SELECT 1 FROM knowledge_nodes WHERE user_id=$1 AND domain_id=$2 LIMIT 1",
            [userId, op.id],
          )
        ).rowCount
      )
        fail(
          409,
          "DOMAIN_NOT_EMPTY",
          "这个领域还有知识，请先移动或删除其中的知识。",
        );
      await db.query(
        "DELETE FROM knowledge_domains WHERE user_id=$1 AND id=$2",
        [userId, op.id],
      );
      return { id: op.id };
    }
    case "node.create":
      if (
        (
          await db.query(
            "SELECT 1 FROM knowledge_nodes WHERE user_id=$1 AND id=$2",
            [userId, op.data.id],
          )
        ).rowCount
      )
        fail(409, "ID_CONFLICT", "知识 ID 已存在，未覆盖原内容。");
      await putNode(db, userId, op.data, 1);
      return { id: op.data.id, revision: 1 };
    case "node.update": {
      const old = await getNode(db, userId, op.data.id);
      checkRevision(old.revision, op.revision);
      if (old.note.id !== op.data.note.id)
        fail(400, "INVALID_NOTE", "不能替换这条知识的笔记身份。");
      await putNode(db, userId, op.data, op.revision + 1);
      return { id: op.data.id, revision: op.revision + 1 };
    }
    case "node.delete": {
      const old = await getNode(db, userId, op.id);
      checkRevision(old.revision, op.revision);
      await db.query("DELETE FROM knowledge_nodes WHERE user_id=$1 AND id=$2", [
        userId,
        op.id,
      ]);
      return { id: op.id };
    }
    case "relation.create":
      await addRelation(db, userId, op.data);
      await assertAcyclic(db, userId);
      return { id: op.data.id };
    case "relation.delete":
      if (
        !(
          await db.query(
            "DELETE FROM knowledge_relations WHERE user_id=$1 AND id=$2 RETURNING id",
            [userId, op.id],
          )
        ).rowCount
      )
        fail(404, "NOT_FOUND", "关系不存在，或不属于当前账号。");
      return { id: op.id };
    case "import": {
      let added = 0,
        skipped = 0;
      for (const d of op.data.domains) {
        const row = (
          await db.query(
            "SELECT id,title,description FROM knowledge_domains WHERE user_id=$1 AND id=$2",
            [userId, d.id],
          )
        ).rows[0];
        if (row) {
          if (!same(row, d))
            fail(
              409,
              "IMPORT_CONFLICT",
              "导入包与已有领域内容冲突，整包未写入。",
            );
          skipped++;
        } else {
          await createDomain(db, userId, d);
          added++;
        }
      }
      for (const n of op.data.nodes) {
        const exists = (
          await db.query(
            "SELECT 1 FROM knowledge_nodes WHERE user_id=$1 AND id=$2",
            [userId, n.id],
          )
        ).rowCount;
        if (exists) {
          if (!same(portableNode(await getNode(db, userId, n.id)), n))
            fail(
              409,
              "IMPORT_CONFLICT",
              "导入包与已有知识内容冲突，整包未写入。",
            );
          skipped++;
        } else {
          await putNode(db, userId, n, 1);
          added++;
        }
      }
      const knownRelations = new Map(
        (await relations(db, userId)).map((r) => [r.id, r]),
      );
      for (const input of op.data.relations) {
        const r = normalized(input);
        const old = knownRelations.get(r.id);
        if (old) {
          if (!same(old, r))
            fail(
              409,
              "IMPORT_CONFLICT",
              "导入包与已有关系内容冲突，整包未写入。",
            );
          skipped++;
        } else {
          await addRelation(db, userId, r);
          knownRelations.set(r.id, r);
          added++;
        }
      }
      await assertAcyclic(db, userId);
      return { added, skipped };
    }
  }
}
export async function mutateKnowledge(
  userId: string,
  input: unknown,
): Promise<MutationResult> {
  const parsed = commandSchema.safeParse(input);
  if (!parsed.success)
    fail(
      400,
      "INVALID_INPUT",
      parsed.error.issues[0]?.message || "知识内容格式不正确。",
    );
  const digest = createHash("sha256")
    .update(JSON.stringify(parsed.data))
    .digest("hex");
  const { requestId, operation } = parsed.data;
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    if (
      !(
        await db.query('SELECT id FROM "user" WHERE id=$1 FOR UPDATE', [userId])
      ).rowCount
    )
      fail(401, "UNAUTHORIZED", "请重新登录。");
    const prior = (
      await db.query(
        "SELECT payload_hash,result FROM knowledge_writes WHERE user_id=$1 AND request_id=$2",
        [userId, requestId],
      )
    ).rows[0];
    if (prior) {
      if (prior.payload_hash !== digest)
        fail(
          409,
          "REQUEST_REUSED",
          "重复请求的内容不同，请保留草稿后重新读取。",
        );
      await db.query("COMMIT");
      return prior.result;
    }
    const result = await apply(db, userId, operation);
    await db.query(
      "INSERT INTO knowledge_writes(user_id,request_id,payload_hash,result) VALUES($1,$2,$3,$4)",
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
