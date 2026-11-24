import { z } from "zod";
import type { PoolClient } from "pg";
import { pool } from "../db";
import { ProfileError } from "../errors";
import {
  hash,
  validateResponse,
  PROMPT_VERSION,
  type RecommendationContext,
} from "./context";
import { sources, selectedContext, goalScope, recentFeedback } from "./sources";
import { cloudRecommendation, type RecommendationProvider } from "./provider";
import { MODEL, PARAMETERS, RecommendationProviderError } from "./transport";
import type { Source, Batch, Status, Catalog } from "./types";
const ids = z
  .array(z.string().min(1).max(200))
  .min(2)
  .max(24)
  .refine((a) => new Set(a).size === a.length);
const uuid = z.string().uuid(),
  rev = z.number().int().positive();
export const commandSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("preview"), selection: ids }).strict(),
  z
    .object({
      action: z.literal("send"),
      requestId: uuid,
      selection: ids,
      packetHash: z.string().regex(/^[a-f0-9]{64}$/),
    })
    .strict(),
  z.object({ action: z.literal("status"), id: uuid }).strict(),
  z.object({ action: z.literal("cancel"), id: uuid }).strict(),
  z
    .object({
      action: z.literal("archive"),
      id: uuid,
      revision: rev,
      archived: z.boolean(),
    })
    .strict(),
  z
    .object({
      action: z.literal("feedback"),
      id: uuid,
      revision: rev,
      key: z.string().max(200),
      reason: z
        .enum(["basic", "hard", "learned", "irrelevant", "no_time"])
        .nullable(),
    })
    .strict(),
]);
type DB = Pick<PoolClient, "query">;
function fail(status: number, code: string, message: string): never {
  throw new ProfileError(status, code, message);
}
async function tx<T>(user: string, fn: (db: DB) => Promise<T>) {
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    if (
      !(await db.query('SELECT id FROM "user" WHERE id=$1 FOR UPDATE', [user]))
        .rowCount
    )
      fail(401, "UNAUTHORIZED", "请登录原账号继续。");
    const r = await fn(db);
    await db.query("COMMIT");
    return r;
  } catch (e) {
    await db.query("ROLLBACK");
    throw e;
  } finally {
    db.release();
  }
}
const parsed = (raw: unknown) => {
  const p = commandSchema.safeParse(raw);
  if (!p.success)
    fail(400, "INVALID_RECOMMENDATION", "输入不完整，请重新核对选材。");
  return p.data;
};
async function packet(db: DB, user: string, selection: string[]) {
  const all = await sources(db, user);
  try {
    return { context: selectedContext(all, selection), all };
  } catch {
    fail(
      409,
      "PREVIEW_CHANGED",
      "选中的目标、背景或材料已变化，请重新载入并预览；本次没有发送。",
    );
  }
}
async function reconcile(db: DB, user: string, all: Source[]) {
  const rows = (
    await db.query(
      "SELECT id,source_refs FROM recommendation_batches WHERE user_id=$1 AND answer IS NOT NULL",
      [user],
    )
  ).rows;
  for (const row of rows) {
    const refs = row.source_refs as RecommendationContext["references"];
    if (
      refs.some(
        (r) =>
          !all.some(
            (s) => s.key === r.key && s.version === r.version && s.eligible,
          ),
      )
    ) {
      await db.query(
        "UPDATE recommendation_batches SET answer=NULL,invalidation='source_changed',revision=revision+1 WHERE user_id=$1 AND id=$2",
        [user, row.id],
      );
    }
  }
}
async function batch(
  db: DB,
  user: string,
  id: string,
  all: Source[],
): Promise<Batch | null> {
  const row = (
    await db.query(
      "SELECT * FROM recommendation_batches WHERE user_id=$1 AND id=$2",
      [user, id],
    )
  ).rows[0];
  if (!row) return null;
  const refs = row.source_refs as RecommendationContext["references"];
  const feedback = (
    await db.query(
      "SELECT material_key AS key,reason FROM recommendation_feedback WHERE user_id=$1 AND batch_id=$2 AND reason IS NOT NULL",
      [user, id],
    )
  ).rows;
  return {
    id,
    revision: row.revision,
    archived: row.archived,
    createdAt: row.created_at.toISOString(),
    invalidated: row.answer === null,
    references: refs,
    answer: row.answer,
    feedback,
    materials: refs.flatMap((r) => {
      const s = all.find((x) => x.key === r.key && x.role === "material");
      return s && s.version === r.version
        ? [
            {
              alias: r.alias,
              key: r.key,
              title: s.title,
              href: s.href!,
              version: s.versionLabel,
            },
          ]
        : [];
    }),
  };
}
async function status(
  db: DB,
  user: string,
  id: string,
  all: Source[],
): Promise<Status> {
  const row = (
    await db.query(
      "SELECT state,code,expires_at FROM recommendation_requests WHERE user_id=$1 AND id=$2",
      [user, id],
    )
  ).rows[0];
  if (!row) fail(404, "NOT_FOUND", "没有找到这次请求，或不属于当前账号。");
  return {
    id,
    state:
      row.state === "pending" && row.expires_at.getTime() <= Date.now()
        ? "expired"
        : row.state,
    code: row.code,
    batch: await batch(db, user, id, all),
  };
}
export async function readRecommendations(
  user: string,
  offset = 0,
): Promise<Catalog> {
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > 100000)
    fail(400, "INVALID_OFFSET", "历史页码无效。");
  return tx(user, async (db) => {
    const all = await sources(db, user);
    await reconcile(db, user, all);
    const defaultGoal =
      all.find((s) => s.role === "goal" && s.key !== "goal:explore")?.key ||
      "goal:explore";
    for (const g of all.filter((s) => s.role === "goal")) {
      const scope = hash([[g.key, g.version]]);
      for (const f of await recentFeedback(db, user, scope)) {
        const s = all.find((s) => s.key === f.material_key);
        if (s && f.reason) (s.feedbackByGoal ??= {})[g.key] = f.reason;
      }
    }
    const rows = (
      await db.query(
        "SELECT id FROM recommendation_batches WHERE user_id=$1 ORDER BY created_at DESC,id DESC LIMIT 21 OFFSET $2",
        [user, offset],
      )
    ).rows;
    const history: Batch[] = [];
    for (const r of rows.slice(0, 20))
      history.push((await batch(db, user, r.id, all))!);
    const pending = (
      await db.query(
        "SELECT id FROM recommendation_requests WHERE user_id=$1 AND state='pending' AND expires_at>now()",
        [user],
      )
    ).rows[0];
    return {
      userId: user,
      sources: all,
      defaultGoal,
      history,
      hasMore: rows.length > 20,
      pending: pending ? await status(db, user, pending.id, all) : null,
    };
  });
}
export async function previewRecommendation(user: string, raw: unknown) {
  const c = parsed(raw);
  if (c.action !== "preview") fail(400, "INVALID_ACTION", "请先预览。");
  return tx(user, async (db) => ({
    context: (await packet(db, user, c.selection)).context,
  }));
}
export async function recommendationCommand(user: string, raw: unknown) {
  const c = parsed(raw);
  if (c.action === "send" || c.action === "preview")
    fail(400, "INVALID_ACTION", "请使用相应的预览或发送入口。");
  return tx(user, async (db) => {
    const all = await sources(db, user);
    await reconcile(db, user, all);
    if (c.action === "status") return status(db, user, c.id, all);
    if (c.action === "cancel") {
      await status(db, user, c.id, all);
      await db.query(
        "UPDATE recommendation_requests SET state='cancelled',code='CANCELLED',finished_at=now() WHERE user_id=$1 AND id=$2 AND state='pending'",
        [user, c.id],
      );
      return status(db, user, c.id, all);
    }
    const b = await batch(db, user, c.id, all);
    if (!b) fail(404, "NOT_FOUND", "这批推荐不存在，或不属于当前账号。");
    if (b.revision !== c.revision)
      fail(
        409,
        "REVISION_CONFLICT",
        "这批推荐已在另一处改变，请重新载入后操作。",
      );
    if (c.action === "archive")
      await db.query(
        "UPDATE recommendation_batches SET archived=$3,revision=revision+1 WHERE user_id=$1 AND id=$2",
        [user, c.id, c.archived],
      );
    else {
      if (b.archived || !b.answer)
        fail(
          409,
          "NOT_ACTIVE",
          "归档或依据失效的建议不能新增反馈；请先恢复或重新生成。",
        );
      const r = b.references.find((r) => r.key === c.key);
      if (!r || !b.answer.suggestions.some((s) => s.materialId === r.alias))
        fail(400, "INVALID_FEEDBACK", "反馈必须对应这批建议中的材料。");
      await db.query(
        "INSERT INTO recommendation_feedback(user_id,batch_id,material_key,reason) VALUES($1,$2,$3,$4) ON CONFLICT(user_id,batch_id,material_key) DO UPDATE SET reason=EXCLUDED.reason,updated_at=now()",
        [user, c.id, c.key, c.reason],
      );
      await db.query(
        "UPDATE recommendation_batches SET revision=revision+1 WHERE user_id=$1 AND id=$2",
        [user, c.id],
      );
    }
    return { batch: await batch(db, user, c.id, all) };
  });
}
export async function generateRecommendation(
  user: string,
  raw: unknown,
  provider: RecommendationProvider = cloudRecommendation,
): Promise<Status> {
  const c = parsed(raw);
  if (c.action !== "send") fail(400, "INVALID_ACTION", "请核对后发送。");
  const digest = hash({ selection: c.selection, packetHash: c.packetHash });
  const reserved = await tx(user, async (db) => {
    const old = (
      await db.query(
        "SELECT payload_hash FROM recommendation_requests WHERE user_id=$1 AND id=$2",
        [user, c.requestId],
      )
    ).rows[0];
    if (old) {
      if (old.payload_hash !== digest)
        fail(409, "REQUEST_REUSED", "相同请求不能改成不同内容，请查回原请求。");
      const all = await sources(db, user);
      await reconcile(db, user, all);
      return { existing: await status(db, user, c.requestId, all) };
    }
    const { context, all } = await packet(db, user, c.selection);
    if (context.packetHash !== c.packetHash)
      fail(409, "PREVIEW_CHANGED", "内容与预览不一致，请重新预览；没有发送。");
    await db.query(
      "UPDATE recommendation_requests SET state='expired',code='REQUEST_EXPIRED',finished_at=now() WHERE user_id=$1 AND state='pending' AND expires_at<=now()",
      [user],
    );
    if (
      (
        await db.query(
          "SELECT 1 FROM recommendation_requests WHERE user_id=$1 AND state='pending'",
          [user],
        )
      ).rowCount
    )
      fail(409, "RECOMMENDATION_BUSY", "还有一次请求未结束，请先查回或取消。");
    const dependencies = [
      ...new Set(
        all
          .filter((s) => c.selection.includes(s.key))
          .flatMap((s) => s.dependencies),
      ),
    ];
    await db.query(
      "INSERT INTO recommendation_requests(user_id,id,payload_hash,packet_hash,state,model,prompt_version,parameters,dependencies) VALUES($1,$2,$3,$4,'pending',$5,$6,$7,$8)",
      [
        user,
        c.requestId,
        digest,
        c.packetHash,
        MODEL,
        PROMPT_VERSION,
        JSON.stringify(PARAMETERS),
        dependencies,
      ],
    );
    return { context, dependencies };
  });
  if (reserved.existing) return reserved.existing;
  const context = reserved.context!;
  let result: Awaited<ReturnType<RecommendationProvider>> | undefined;
  try {
    result = await provider(context);
    if (result.finishReason !== "stop" || result.providerModel !== MODEL)
      throw new RecommendationProviderError("INCOMPLETE_ANSWER");
    let output;
    try {
      output = validateResponse(JSON.parse(result.content), context);
    } catch {
      throw new RecommendationProviderError("INVALID_ANSWER");
    }
    return await tx(user, async (db) => {
      const all = await sources(db, user);
      await reconcile(db, user, all);
      const current = await status(db, user, c.requestId, all);
      await db.query(
        "UPDATE recommendation_requests SET usage=$3 WHERE user_id=$1 AND id=$2",
        [user, c.requestId, JSON.stringify(result!.usage)],
      );
      if (current.state !== "pending") return current;
      if (selectedContext(all, c.selection).packetHash !== c.packetHash)
        throw new ProfileError(
          409,
          "SOURCE_CHANGED",
          "来源已变化，旧结果不会保存。",
        );
      await db.query(
        "INSERT INTO recommendation_batches(user_id,id,scope_hash,source_refs,dependencies,answer) VALUES($1,$2,$3,$4,$5,$6)",
        [
          user,
          c.requestId,
          goalScope(context),
          JSON.stringify(context.references),
          reserved.dependencies,
          JSON.stringify(output),
        ],
      );
      await db.query(
        "UPDATE recommendation_requests SET state='succeeded',finished_at=now() WHERE user_id=$1 AND id=$2",
        [user, c.requestId],
      );
      return status(db, user, c.requestId, all);
    });
  } catch (e) {
    const code =
      e instanceof ProfileError
        ? e.code
        : e instanceof RecommendationProviderError
          ? e.code
          : e instanceof Error && /timeout|abort/i.test(e.name)
            ? "MODEL_TIMEOUT"
            : "RECOMMENDATION_FAILED";
    return tx(user, async (db) => {
      await db.query(
        "UPDATE recommendation_requests SET state='failed',code=$3,usage=$4,finished_at=now() WHERE user_id=$1 AND id=$2 AND state='pending'",
        [user, c.requestId, code, result ? JSON.stringify(result.usage) : null],
      );
      const all = await sources(db, user);
      await reconcile(db, user, all);
      return status(db, user, c.requestId, all);
    });
  }
}
