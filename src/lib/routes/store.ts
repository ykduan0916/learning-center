import { createHash } from "node:crypto";
import type { PoolClient } from "pg";
import { pool } from "../db";
import { ProfileError } from "../profiles";
import { inspectRoute } from "./inspect";
import { planFromPathway, readPathway } from "../pathways/catalog";
import {
  routeCommandSchema,
  routePackageSchema,
  routePlanSchema,
  validateRouteReferences,
  type RoutePlan,
  type RouteContext,
  type RoutePackage,
  type RouteEntry,
  type RouteCatalog,
  type RouteDetail,
  type RouteResult,
  type ImportPreview,
} from "./schema";
type DB = Pick<PoolClient, "query">;
type Identity = {
  id: string;
  revision: number;
  deleted: boolean;
  max_version: number;
};
const hash = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
function fail(status: number, code: string, message: string): never {
  throw new ProfileError(status, code, message);
}
async function transaction<T>(
  fn: (db: DB) => Promise<T>,
  userId?: string,
): Promise<T> {
  const db = await pool.connect();
  try {
    await db.query(
      userId ? "BEGIN" : "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY",
    );
    if (
      userId &&
      !(
        await db.query('SELECT id FROM "user" WHERE id=$1 FOR UPDATE', [userId])
      ).rowCount
    )
      fail(401, "UNAUTHORIZED", "请重新登录。");
    const value = await fn(db);
    await db.query("COMMIT");
    return value;
  } catch (e) {
    await db.query("ROLLBACK");
    throw e;
  } finally {
    db.release();
  }
}
async function context(db: DB, userId: string): Promise<RouteContext> {
  const g = (
    await db.query(
      "SELECT g.id,g.topic,g.outcome FROM learner_profiles p JOIN learning_goals g ON g.user_id=p.user_id AND g.id=p.current_goal_id WHERE p.user_id=$1",
      [userId],
    )
  ).rows[0];
  const notes = (
    await db.query(
      'SELECT n.id AS "nodeId",n.title,n.revision,b.id AS "noteId" FROM knowledge_nodes n JOIN knowledge_notes b ON b.user_id=n.user_id AND b.node_id=n.id WHERE n.user_id=$1 ORDER BY n.title,n.id',
      [userId],
    )
  ).rows;
  return {
    currentGoal:
      g && (g.topic || g.outcome)
        ? { ...g, fingerprint: hash([g.topic, g.outcome]) }
        : null,
    notes,
  };
}
async function identities(db: DB, userId: string): Promise<Identity[]> {
  return (
    await db.query(
      "SELECT id,revision,deleted,max_version FROM learning_routes WHERE user_id=$1 ORDER BY id",
      [userId],
    )
  ).rows;
}
export async function planAt(
  db: DB,
  userId: string,
  id: string,
  version: number,
): Promise<RoutePlan> {
  const row = (
    await db.query(
      "SELECT definition FROM route_plans WHERE user_id=$1 AND route_id=$2 AND version=$3",
      [userId, id, version],
    )
  ).rows[0];
  if (!row) fail(404, "NOT_FOUND", "路线或版本不存在，或不属于当前账号。");
  const steps = (
    await db.query(
      "SELECT id,stage_id,definition FROM route_steps WHERE user_id=$1 AND route_id=$2 AND version=$3 ORDER BY position",
      [userId, id, version],
    )
  ).rows.map((r) => ({ ...r.definition, id: r.id, stageId: r.stage_id }));
  const relations = (
    await db.query(
      "SELECT * FROM route_relations WHERE user_id=$1 AND route_id=$2 AND version=$3 ORDER BY position",
      [userId, id, version],
    )
  ).rows.map((r) => ({
    id: r.id,
    from: r.from_id,
    to: r.to_id,
    kind: r.kind,
    basis: r.basis,
    verification: r.verification,
    ...(r.prior_evidence ? { priorEvidence: r.prior_evidence } : {}),
  }));
  return routePlanSchema.parse({ ...row.definition, id, steps, relations });
}
async function putPlan(
  db: DB,
  userId: string,
  plan: RoutePlan,
  version: number,
  confirmedAt: string | null,
) {
  const { id, steps, relations, ...definition } = plan;
  // Only draft version 0 is replaceable. Confirmed versions use INSERT exclusively.
  if (version === 0)
    await db.query(
      "DELETE FROM route_plans WHERE user_id=$1 AND route_id=$2 AND version=0",
      [userId, id],
    );
  await db.query(
    "INSERT INTO route_plans(user_id,route_id,version,definition,confirmed_at) VALUES($1,$2,$3,$4,$5)",
    [userId, id, version, JSON.stringify(definition), confirmedAt],
  );
  for (const [position, step] of steps.entries()) {
    const { id: stepId, stageId, ...data } = step;
    await db.query(
      "INSERT INTO route_steps(user_id,route_id,version,id,stage_id,position,definition) VALUES($1,$2,$3,$4,$5,$6,$7)",
      [userId, id, version, stepId, stageId, position, JSON.stringify(data)],
    );
  }
  for (const [position, e] of relations.entries())
    await db.query(
      "INSERT INTO route_relations(user_id,route_id,version,id,position,from_id,to_id,kind,basis,verification,prior_evidence) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)",
      [
        userId,
        id,
        version,
        e.id,
        position,
        e.from,
        e.to,
        e.kind,
        e.basis,
        e.verification,
        e.priorEvidence ? JSON.stringify(e.priorEvidence) : null,
      ],
    );
}
async function entry(db: DB, userId: string, id: string): Promise<RouteEntry> {
  const rows = (
    await db.query(
      "SELECT version,confirmed_at FROM route_plans WHERE user_id=$1 AND route_id=$2 AND version>0 ORDER BY version",
      [userId, id],
    )
  ).rows;
  const versions: RouteEntry["versions"] = [];
  for (const r of rows)
    versions.push({
      version: r.version,
      confirmedAt: r.confirmed_at.toISOString(),
      plan: await planAt(db, userId, id, r.version),
    });
  return { draft: await planAt(db, userId, id, 0), versions };
}
export function readRoutes(userId: string): Promise<RouteCatalog> {
  return transaction(async (db) => ({
    context: await context(db, userId),
    deletedIds: (await identities(db, userId))
      .filter((r) => r.deleted)
      .map((r) => r.id),
    routes: (
      await db.query(
        `SELECT r.id,r.revision,r.updated_at,p.definition,
      (SELECT count(*)::int FROM route_plans v WHERE v.user_id=r.user_id AND v.route_id=r.id AND v.version>0) AS version_count,
      (SELECT max(version) FROM route_plans v WHERE v.user_id=r.user_id AND v.route_id=r.id AND v.version>0) AS latest_version
      FROM learning_routes r JOIN route_plans p ON p.user_id=r.user_id AND p.route_id=r.id AND p.version=0
      WHERE r.user_id=$1 AND NOT r.deleted ORDER BY r.updated_at DESC,r.id`,
        [userId],
      )
    ).rows.map((r) => ({
      id: r.id,
      revision: r.revision,
      title: r.definition.title,
      topic: r.definition.topic,
      outcome: r.definition.outcome,
      updatedAt: r.updated_at.toISOString(),
      versionCount: r.version_count,
      latestVersion: r.latest_version,
      goalBinding: r.definition.goalBinding ?? null,
      ...(r.definition.guidance ? { guidance: r.definition.guidance } : {}),
    })),
  }));
}
export function readRoute(
  userId: string,
  id: string,
  version = 0,
): Promise<RouteDetail> {
  return transaction(async (db) => {
    const identity = (await identities(db, userId)).find(
      (r) => r.id === id && !r.deleted,
    );
    if (!identity) fail(404, "NOT_FOUND", "路线不存在或不属于当前账号。");
    const ctx = await context(db, userId),
      plan = await planAt(db, userId, id, version);
    return {
      plan,
      revision: identity.revision,
      version,
      context: ctx,
      inspection: inspectRoute(plan, ctx),
      versions: (
        await db.query(
          "SELECT version,confirmed_at,definition->>'revisionReason' AS reason FROM route_plans WHERE user_id=$1 AND route_id=$2 AND version>0 ORDER BY version DESC",
          [userId, id],
        )
      ).rows.map((r) => ({
        version: r.version,
        confirmedAt: r.confirmed_at.toISOString(),
        reason: r.reason,
      })),
    };
  });
}
export function exportRoutes(userId: string): Promise<RoutePackage> {
  return transaction(async (db) => {
    const routes: RouteEntry[] = [];
    for (const r of (await identities(db, userId)).filter((r) => !r.deleted))
      routes.push(await entry(db, userId, r.id));
    const parsed = routePackageSchema.safeParse({
      format: "learning-center/routes",
      version: 1,
      exportedAt: new Date().toISOString(),
      routes,
    });
    if (
      !parsed.success ||
      Buffer.byteLength(JSON.stringify(parsed.data)) > 9 * 1024 * 1024
    )
      fail(
        413,
        "EXPORT_LIMIT",
        "当前路线总量超过单文件上限，请先联系维护者分批导出；数据未改动。",
      );
    return parsed.data;
  });
}
function parsePackage(input: unknown) {
  const p = routePackageSchema.safeParse(input);
  if (!p.success)
    fail(
      400,
      "INVALID_PACKAGE",
      "路线文件格式、规模或内部引用不正确，整包未导入。",
    );
  return p.data;
}
async function preview(
  db: DB,
  userId: string,
  pkg: RoutePackage,
): Promise<ImportPreview> {
  const rows = await identities(db, userId),
    ctx = await context(db, userId),
    items: ImportPreview["items"] = [];
  for (const e of pkg.routes) {
    const old = rows.find((r) => r.id === e.draft.id);
    if (
      old &&
      !old.deleted &&
      hash(await entry(db, userId, old.id)) !== hash(e)
    )
      fail(
        409,
        "ID_CONFLICT",
        "文件与当前同ID路线不同，整包未导入，不覆盖现有计划。",
      );
    const known = (
      await db.query(
        "SELECT version,content_hash FROM route_version_fingerprints WHERE user_id=$1 AND route_id=$2",
        [userId, e.draft.id],
      )
    ).rows;
    for (const v of e.versions) {
      const match = known.find((x) => x.version === v.version);
      if (match && match.content_hash !== hash(v))
        fail(409, "VERSION_CONFLICT", "文件改写了已有固定版本，整包未导入。");
    }
    items.push({
      id: e.draft.id,
      title: e.draft.title,
      action: old ? (old.deleted ? "restore" : "skip") : "add",
      gaps: inspectRoute(e.draft, ctx).gaps.length,
    });
  }
  // Confirm against the same account state the user just inspected, including deletion/recreation.
  return {
    items,
    stateToken: hash([
      pkg,
      pkg.routes.map((e) => rows.find((r) => r.id === e.draft.id) ?? null),
      ctx,
    ]),
  };
}
export async function previewRoutesImport(userId: string, input: unknown) {
  const pkg = parsePackage(input);
  return transaction((db) => preview(db, userId, pkg));
}
function validateSources(
  plan: RoutePlan,
  old: RoutePlan | null,
  ctx: RouteContext,
) {
  for (const m of plan.materials) {
    if (m.source.type !== "note") continue;
    const source = m.source;
    if (
      old?.materials.some(
        (p) => p.id === m.id && hash(p.source) === hash(source),
      )
    )
      continue;
    const note = ctx.notes.find(
      (n) => n.nodeId === source.nodeId && n.noteId === source.noteId,
    );
    if (!note)
      fail(
        404,
        "SOURCE_NOT_FOUND",
        "新引用的笔记不存在或不属于当前账号；草稿保留。",
      );
    if (note.revision !== source.revision)
      fail(409, "SOURCE_CHANGED", "笔记已更新，请核对后选用最新修订。");
  }
  if (
    plan.goalBinding &&
    hash(plan.goalBinding) !== hash(old?.goalBinding ?? null) &&
    hash(plan.goalBinding) !== hash(ctx.currentGoal)
  )
    fail(409, "GOAL_CHANGED", "画像目标已变化，请重新核对关联。");
}
export async function mutateRoute(
  userId: string,
  input: unknown,
): Promise<RouteResult> {
  const parsed = routeCommandSchema.safeParse(input);
  if (!parsed.success)
    fail(400, "INVALID_INPUT", "路线请求格式不正确，未保存。");
  const { requestId, operation: op } = parsed.data;
  if (op.type === "save")
    try {
      validateRouteReferences(op.plan);
    } catch {
      fail(400, "INVALID_REFERENCES", "路线内部引用不完整，草稿仍保留。");
    }
  return transaction(async (db) => {
    const digest = hash(parsed.data),
      rows = await identities(db, userId);
    const prior = (
      await db.query(
        "SELECT payload_hash,result,affected FROM route_writes WHERE user_id=$1 AND request_id=$2",
        [userId, requestId],
      )
    ).rows[0];
    if (prior) {
      if (prior.payload_hash !== digest)
        fail(409, "REQUEST_REUSED", "同一保存请求包含不同内容，请重新核对。");
      if (
        prior.affected.some(
          (a: { id: string; revision: number }) =>
            rows.find((r) => r.id === a.id)?.revision !== a.revision,
        )
      )
        fail(
          409,
          "REQUEST_OUTDATED",
          "路线在上次操作后又发生变化，请读回当前版本；旧请求未重放。",
        );
      return prior.result;
    }
    let result: RouteResult,
      affected: { id: string; revision: number }[] = [];
    if (op.type === "adopt") {
      await db.query("SELECT pg_advisory_xact_lock_shared(717052)");
      if (rows.some((r) => r.id === op.id))
        fail(
          409,
          "ALREADY_EXISTS",
          "此路线标识已使用，请重新读取；不会恢复已删除路线。",
        );
      const ctx = await context(db, userId),
        path = await readPathway(op.templateId);
      if (!path || path.version !== op.templateVersion || (path.course && path.contentFingerprint!==op.contentFingerprint))
        fail(409, "PATH_CHANGED", "候选路线已更新，请重新打开核对后确认。");
      if (
        op.goalId &&
        (!ctx.currentGoal ||
          ctx.currentGoal.id !== op.goalId ||
          ctx.currentGoal.fingerprint !== op.goalFingerprint)
      )
        fail(409, "GOAL_CHANGED", "总目标已变化，请重新核对后确认路线。");
      if(path.course && Object.keys(op.entry?.answers??{}).some(id=>![...(path.prerequisites?.flatMap(p=>p.lessons)??[]),...path.lessons].some(l=>l.id===id)))fail(400,"INVALID_DIAGNOSTIC","起点答案包含其他课程内容，请重新核对。");
      const reused = (
        await db.query(
          "SELECT r.id,r.revision,r.max_version FROM learning_routes r JOIN route_plans p ON p.user_id=r.user_id AND p.route_id=r.id AND p.version=r.max_version WHERE r.user_id=$1 AND NOT r.deleted AND p.definition->'guidance'->>'templateId'=$2 AND p.definition->'guidance'->>'templateVersion'=$3 AND p.definition->'goalBinding' IS NOT DISTINCT FROM $4::jsonb AND p.definition->'guidance'->'entry' IS NOT DISTINCT FROM $5::jsonb AND p.definition->'guidance'->>'contentFingerprint' IS NOT DISTINCT FROM $6::text ORDER BY r.updated_at DESC LIMIT 1",
          [
            userId,
            op.templateId,
            op.templateVersion,
            JSON.stringify(op.goalId ? ctx.currentGoal : null),
            path.course ? JSON.stringify(op.entry ?? {level:"foundation",answers:{}}) : null,
            path.contentFingerprint??null,
          ],
        )
      ).rows[0];
      if (reused) {
        const result = {
          id: reused.id,
          revision: reused.revision,
          version: reused.max_version,
        };
        await db.query(
          "INSERT INTO route_writes(user_id,request_id,payload_hash,result,affected) VALUES($1,$2,$3,$4,$5)",
          [
            userId,
            requestId,
            digest,
            JSON.stringify(result),
            JSON.stringify([{ id: reused.id, revision: reused.revision }]),
          ],
        );
        return result;
      }
      if (rows.filter((r) => !r.deleted).length >= 100)
        fail(422, "ROUTE_LIMIT", "当前路线已达100条，请先整理已有路线。");
      const plan = await planFromPathway(
          op.templateId,
          op.id,
          op.goalId ? ctx.currentGoal : null,
          op.entry,
        ),
        confirmedAt = new Date().toISOString();
      validateRouteReferences(plan);
      if (inspectRoute(plan, ctx).readiness !== "structure_ready")
        fail(
          409,
          "ROUTE_GAPS",
          "候选路线存在结构缺口，未替你保存；请联系维护者核对。",
        );
      await db.query(
        "INSERT INTO learning_routes(user_id,id,revision,max_version) VALUES($1,$2,1,1)",
        [userId, op.id],
      );
      await putPlan(db, userId, plan, 0, null);
      await putPlan(db, userId, plan, 1, confirmedAt);
      await db.query(
        "INSERT INTO route_version_fingerprints(user_id,route_id,version,content_hash) VALUES($1,$2,1,$3)",
        [userId, op.id, hash({ version: 1, confirmedAt, plan })],
      );
      result = { id: op.id, revision: 1, version: 1 };
      affected = [{ id: op.id, revision: 1 }];
    } else if (op.type === "import") {
      const checked = await preview(db, userId, op.package);
      if (checked.stateToken !== op.stateToken)
        fail(
          409,
          "IMPORT_CHANGED",
          "导入预览后路线状态已变化，请重新预览并确认。",
        );
      const restores = checked.items
        .filter((i) => i.action === "restore")
        .map((i) => i.id)
        .sort();
      if (
        JSON.stringify([...new Set(op.restoreDeletedIds)].sort()) !==
        JSON.stringify(restores)
      )
        fail(
          409,
          "RESTORE_CONFIRM_REQUIRED",
          "文件含曾删除路线，需要明确确认恢复后再导入。",
        );
      let added = 0,
        restored = 0,
        skipped = 0;
      for (const e of op.package.routes) {
        const old = rows.find((r) => r.id === e.draft.id);
        if (old && !old.deleted) {
          skipped++;
          affected.push({ id: old.id, revision: old.revision });
          continue;
        }
        const revision = (old?.revision ?? 0) + 1,
          maxVersion = Math.max(
            old?.max_version ?? 0,
            0,
            ...e.versions.map((v) => v.version),
          );
        await db.query(
          "INSERT INTO learning_routes(user_id,id,revision,max_version) VALUES($1,$2,$3,$4) ON CONFLICT(user_id,id) DO UPDATE SET revision=EXCLUDED.revision,max_version=EXCLUDED.max_version,deleted=false,updated_at=now()",
          [userId, e.draft.id, revision, maxVersion],
        );
        await putPlan(db, userId, e.draft, 0, null);
        for (const v of e.versions) {
          await putPlan(db, userId, v.plan, v.version, v.confirmedAt);
          await db.query(
            "INSERT INTO route_version_fingerprints(user_id,route_id,version,content_hash) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING",
            [userId, e.draft.id, v.version, hash(v)],
          );
        }
        affected.push({ id: e.draft.id, revision });
        if (old) restored++;
        else added++;
      }
      result = { added, restored, skipped };
    } else {
      const id = op.type === "save" ? op.plan.id : op.id,
        old = rows.find((r) => r.id === id);
      if (old?.deleted)
        fail(
          410,
          "DELETED_ROUTE",
          "路线已删除，旧草稿不能自动恢复；如需恢复请主动导入旧路线文件。",
        );
      if (!old && (op.type !== "save" || op.revision !== 0))
        fail(404, "NOT_FOUND", "路线不存在或不属于当前账号。");
      if ((old?.revision ?? 0) !== op.revision)
        fail(
          409,
          "REVISION_CONFLICT",
          "另一处已更新路线，请下载草稿后读回当前版本；未覆盖。",
        );
      const revision = op.revision + 1;
      if (op.type === "save") {
        validateSources(
          op.plan,
          old ? await planAt(db, userId, id, 0) : null,
          await context(db, userId),
        );
        await db.query(
          "INSERT INTO learning_routes(user_id,id,revision) VALUES($1,$2,$3) ON CONFLICT(user_id,id) DO UPDATE SET revision=EXCLUDED.revision,updated_at=now()",
          [userId, id, revision],
        );
        await putPlan(db, userId, op.plan, 0, null);
        result = { id, revision };
      } else if (op.type === "delete") {
        await db.query(
          "DELETE FROM route_plans WHERE user_id=$1 AND route_id=$2",
          [userId, id],
        );
        await db.query(
          "UPDATE learning_routes SET deleted=true,revision=$3,updated_at=now() WHERE user_id=$1 AND id=$2",
          [userId, id, revision],
        );
        result = { id, revision, deleted: true };
      } else {
        const plan = await planAt(db, userId, id, 0),
          inspected = inspectRoute(plan, await context(db, userId));
        if (inspected.readiness !== "structure_ready")
          fail(
            409,
            "ROUTE_GAPS",
            "仍有阻断缺口，请先查看路线检查；草稿已保留。",
          );
        if (old!.max_version > 0 && !plan.revisionReason.trim())
          fail(400, "REASON_REQUIRED", "新版本需要说明修改原因。");
        const version = old!.max_version + 1,
          confirmedAt = new Date().toISOString();
        await putPlan(db, userId, plan, version, confirmedAt);
        await db.query(
          "INSERT INTO route_version_fingerprints(user_id,route_id,version,content_hash) VALUES($1,$2,$3,$4)",
          [userId, id, version, hash({ version, confirmedAt, plan })],
        );
        await db.query(
          "UPDATE learning_routes SET revision=$3,max_version=$4,updated_at=now() WHERE user_id=$1 AND id=$2",
          [userId, id, revision, version],
        );
        result = { id, revision, version };
      }
      affected = [{ id, revision }];
    }
    await db.query(
      "INSERT INTO route_writes(user_id,request_id,payload_hash,result,affected) VALUES($1,$2,$3,$4,$5)",
      [
        userId,
        requestId,
        digest,
        JSON.stringify(result),
        JSON.stringify(affected),
      ],
    );
    return result;
  }, userId);
}
