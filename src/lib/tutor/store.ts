import { createHash } from "node:crypto";
import type { PoolClient } from "pg";
import { z } from "zod";
import { pool } from "../db";
import { ProfileError } from "../errors";
import { snapshotSchema, stages } from "../learning/schema";
import { supportsTutor } from "../learning/units";
import {
  buildContext,
  sourceCatalog,
  requestSchema,
  validateResponse,
  PROMPT_VERSION,
} from "./context";
import { cloudTutor, type TutorProvider } from "./provider";
import { MODEL, PARAMETERS, TutorProviderError } from "./transport";
import type { TutorRecord, TutorStatus, TutorCommand } from "./types";

type DB = Pick<PoolClient, "query">;
const hash = (v: unknown) =>
  createHash("sha256").update(JSON.stringify(v)).digest("hex");
function fail(status: number, code: string, message: string): never {
  throw new ProfileError(status, code, message);
}
export const tutorCommandSchema = z.discriminatedUnion("type", [
  z
    .object({
      type: z.literal("preview"),
      revision: z.number().int().positive(),
      input: requestSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("send"),
      requestId: z.string().uuid(),
      revision: z.number().int().positive(),
      packetHash: z.string().regex(/^[a-f0-9]{64}$/),
      input: requestSchema,
    })
    .strict(),
  z
    .object({ type: z.literal("cancel"), requestId: z.string().uuid() })
    .strict(),
]);
async function tx<T>(userId: string | null, fn: (db: DB) => Promise<T>) {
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
      fail(401, "UNAUTHORIZED", "请登录原账号继续。");
    const result = await fn(db);
    await db.query("COMMIT");
    return result;
  } catch (e) {
    await db.query("ROLLBACK");
    throw e;
  } finally {
    db.release();
  }
}
async function session(
  db: DB,
  user: string,
  id: string,
  requireSupported = true,
) {
  const row = (
    await db.query(
      "SELECT s.revision,s.archived,s.snapshot_id,t.content FROM learning_sessions s JOIN teaching_snapshots t ON t.id=s.snapshot_id WHERE s.user_id=$1 AND s.id=$2",
      [user, id],
    )
  ).rows[0];
  if (!row) fail(404, "NOT_FOUND", "这条学习记录不存在，或不属于当前账号。");
  if (requireSupported && !supportsTutor(row.content?.unit?.id))
    fail(
      409,
      "TUTOR_SCOPE",
      "此主题目前提供站内讲解与提示，尚未接入云端辅导。",
    );
  return {
    revision: row.revision as number,
    archived: row.archived as boolean,
    snapshot: snapshotSchema.parse(row.content),
  };
}
function writable(
  row: { revision: number; archived: boolean },
  revision: number,
) {
  if (row.archived)
    fail(
      409,
      "SESSION_ARCHIVED",
      "学习记录已归档，不能继续生成；已有问答仍可回看。",
    );
  if (row.revision !== revision)
    fail(
      409,
      "REVISION_CONFLICT",
      "学习记录已更新，请读取最新记录后重新核对发送内容；本次输入保留。",
    );
}
async function context(
  db: DB,
  user: string,
  id: string,
  input: unknown,
  revision: number,
) {
  const row = await session(db, user, id);
  writable(row, revision);
  const helps = (
    await db.query(
      "SELECT help_id FROM learning_help WHERE user_id=$1 AND session_id=$2 ORDER BY help_id",
      [user, id],
    )
  ).rows.map((r) => r.help_id as string);
  try {
    return buildContext(row.snapshot, input, helps);
  } catch {
    fail(
      400,
      "INVALID_TUTOR_CONTEXT",
      "问题、主动思路、选区或材料版本不符，请重新核对预览；没有发送。",
    );
  }
}
export async function tutorCatalog(
  user: string,
  id: string,
  rawStage: unknown,
) {
  const parsed = z.enum(stages).safeParse(rawStage);
  if (!parsed.success) fail(400, "INVALID_STAGE", "请重新选择当前学习步骤。");
  return tx(null, async (db) => {
    const row = await session(db, user, id);
    const helps = (
      await db.query(
        "SELECT help_id FROM learning_help WHERE user_id=$1 AND session_id=$2 ORDER BY help_id",
        [user, id],
      )
    ).rows.map((r) => r.help_id as string);
    const sources = sourceCatalog(row.snapshot, parsed.data, helps);
    const count = (
      await db.query(
        "SELECT count(*)::int n FROM tutor_answers WHERE user_id=$1 AND session_id=$2",
        [user, id],
      )
    ).rows[0].n;
    const pending = (
      await db.query(
        "SELECT id FROM tutor_requests WHERE user_id=$1 AND session_id=$2 AND state='pending' AND expires_at>now()",
        [user, id],
      )
    ).rows[0];
    return {
      pendingRequest: pending ? await status(db, user, id, pending.id) : null,
      sources,
      defaultSourceIds: sources.filter((s) => s.id !== "task").map((s) => s.id),
      revision: row.revision,
      archived: row.archived,
      snapshotHash: hash(row.snapshot),
      count,
    };
  });
}
export async function previewTutor(user: string, id: string, raw: unknown) {
  const parsed = tutorCommandSchema.safeParse(raw);
  if (!parsed.success || parsed.data.type !== "preview")
    fail(
      400,
      "INVALID_TUTOR_INPUT",
      "请完整填写问题；检查思路时需要主动附上思路。",
    );
  const cmd = parsed.data;
  return tx(null, async (db) => ({
    context: await context(db, user, id, cmd.input, cmd.revision),
    revision: cmd.revision,
  }));
}
function record(row: Record<string, any>): TutorRecord {
  return {
    id: row.id,
    createdAt: row.created_at.toISOString(),
    input: row.input,
    usedHelpIds: row.used_help_ids,
    answer: row.answer,
    model: row.model,
    promptVersion: row.prompt_version,
    packetHash: row.packet_hash,
    snapshotHash: row.snapshot_id,
    revision: row.saved_revision,
  };
}
async function answer(db: DB, user: string, id: string, requestId: string) {
  const row = (
    await db.query(
      "SELECT * FROM tutor_answers WHERE user_id=$1 AND session_id=$2 AND id=$3",
      [user, id, requestId],
    )
  ).rows[0];
  return row ? record(row) : undefined;
}
async function status(
  db: DB,
  user: string,
  id: string,
  requestId: string,
): Promise<TutorStatus> {
  const row = (
    await db.query(
      "SELECT * FROM tutor_requests WHERE user_id=$1 AND session_id=$2 AND id=$3",
      [user, id, requestId],
    )
  ).rows[0];
  if (!row)
    fail(404, "REQUEST_NOT_FOUND", "没有找到这次请求，请保留输入并重新核对。");
  const state =
    row.state === "pending" && row.expires_at.getTime() <= Date.now()
      ? "expired"
      : row.state;
  return {
    id: row.id,
    state,
    code: state === "expired" ? "REQUEST_EXPIRED" : row.code,
    createdAt: row.created_at.toISOString(),
    expiresAt: row.expires_at.toISOString(),
    ...(state === "succeeded"
      ? { record: await answer(db, user, id, requestId) }
      : {}),
  };
}
export async function tutorStatus(user: string, id: string, requestId: string) {
  return tx(null, async (db) => {
    await session(db, user, id);
    return status(db, user, id, requestId);
  });
}
export async function tutorHistory(user: string, id: string, offset = 0) {
  if (!Number.isSafeInteger(offset) || offset < 0)
    fail(400, "INVALID_PAGE", "页码不正确。");
  return tx(null, async (db) => {
    await session(db, user, id);
    const rows = (
      await db.query(
        "SELECT * FROM tutor_answers WHERE user_id=$1 AND session_id=$2 ORDER BY created_at DESC,id DESC LIMIT 21 OFFSET $3",
        [user, id, offset],
      )
    ).rows;
    return {
      records: rows.slice(0, 20).map(record),
      nextOffset: rows.length > 20 ? offset + 20 : null,
    };
  });
}
export async function readTutorRecord(
  user: string,
  id: string,
  requestId: string,
) {
  return tx(null, async (db) => {
    const row = await session(db, user, id),
      saved = await answer(db, user, id, requestId);
    if (!saved)
      fail(404, "NOT_FOUND", "这条辅导记录不存在，或不属于当前账号。");
    const packet = buildContext(row.snapshot, saved.input, saved.usedHelpIds);
    if (packet.packetHash !== saved.packetHash)
      fail(
        409,
        "SAVED_CONTEXT_CHANGED",
        "无法核对保存时的依据，请联系维护者；原记录仍保留。",
      );
    return { record: saved, context: packet };
  });
}
export async function exportTutorRecords(user: string, id: string) {
  return tx(null, async (db) => {
    await session(db, user, id, false);
    return (
      await db.query(
        "SELECT * FROM tutor_answers WHERE user_id=$1 AND session_id=$2 ORDER BY created_at,id",
        [user, id],
      )
    ).rows.map(record);
  });
}
export async function cancelTutor(user: string, id: string, requestId: string) {
  return tx(user, async (db) => {
    const row = await session(db, user, id);
    // Cancellation may arrive before a delayed send. Block that ID without private text.
    await db.query(
      "INSERT INTO tutor_requests(user_id,id,session_id,revision,payload_hash,packet_hash,state,code,model,prompt_version,parameters,finished_at) VALUES($1,$2,$3,$4,$5,$5,'cancelled','CANCELLED',$6,$7,$8,now()) ON CONFLICT(user_id,id) DO NOTHING",
      [
        user,
        requestId,
        id,
        row.revision,
        "0".repeat(64),
        MODEL,
        PROMPT_VERSION,
        JSON.stringify(PARAMETERS),
      ],
    );
    await db.query(
      "UPDATE tutor_requests SET state='cancelled',code='CANCELLED',finished_at=now() WHERE user_id=$1 AND session_id=$2 AND id=$3 AND state='pending'",
      [user, id, requestId],
    );
    return status(db, user, id, requestId);
  });
}
export async function generateTutor(
  user: string,
  id: string,
  raw: unknown,
  provider: TutorProvider = cloudTutor,
) {
  const parsed = tutorCommandSchema.safeParse(raw);
  if (!parsed.success || parsed.data.type !== "send")
    fail(400, "INVALID_TUTOR_INPUT", "发送内容不完整，请重新核对预览。");
  const cmd: TutorCommand = parsed.data,
    payloadHash = hash({
      revision: cmd.revision,
      input: cmd.input,
      packetHash: cmd.packetHash,
    });
  const reserved = await tx(user, async (db) => {
    await session(db, user, id);
    const previous = (
      await db.query(
        "SELECT payload_hash,session_id FROM tutor_requests WHERE user_id=$1 AND id=$2",
        [user, cmd.requestId],
      )
    ).rows[0];
    if (previous) {
      if (previous.payload_hash !== payloadHash || previous.session_id !== id)
        fail(
          409,
          "REQUEST_REUSED",
          "同一请求不能改换问题，请查回原请求后重新发送。",
        );
      return { existing: await status(db, user, id, cmd.requestId) };
    }
    const packet = await context(db, user, id, cmd.input, cmd.revision);
    if (packet.packetHash !== cmd.packetHash)
      fail(
        409,
        "PREVIEW_CHANGED",
        "发送内容与预览不一致，请重新核对；没有调用模型。",
      );
    await db.query(
      "UPDATE tutor_requests SET state='expired',code='REQUEST_EXPIRED',finished_at=now() WHERE user_id=$1 AND session_id=$2 AND state='pending' AND expires_at<=now()",
      [user, id],
    );
    if (
      (
        await db.query(
          "SELECT 1 FROM tutor_requests WHERE user_id=$1 AND session_id=$2 AND state='pending'",
          [user, id],
        )
      ).rowCount
    )
      fail(
        409,
        "TUTOR_BUSY",
        "这条学习记录还有一次辅导未结束，请先查回或取消那次请求。",
      );
    await db.query(
      "INSERT INTO tutor_requests(user_id,id,session_id,revision,payload_hash,packet_hash,state,model,prompt_version,parameters) VALUES($1,$2,$3,$4,$5,$6,'pending',$7,$8,$9)",
      [
        user,
        cmd.requestId,
        id,
        cmd.revision,
        payloadHash,
        packet.packetHash,
        MODEL,
        PROMPT_VERSION,
        JSON.stringify(PARAMETERS),
      ],
    );
    return { packet };
  });
  if (reserved.existing) return reserved.existing;
  const packet = reserved.packet!;
  let result: Awaited<ReturnType<TutorProvider>> | undefined;
  try {
    result = await provider(packet);
    if (result.finishReason !== "stop")
      throw new TutorProviderError("INCOMPLETE_ANSWER");
    if (result.providerModel !== MODEL)
      throw new TutorProviderError("MODEL_MISMATCH");
    let output;
    try {
      output = validateResponse(JSON.parse(result.content), packet);
    } catch {
      throw new TutorProviderError("INVALID_ANSWER");
    }
    return await tx(user, async (db) => {
      const state = await status(db, user, id, cmd.requestId);
      await db.query(
        "UPDATE tutor_requests SET usage=$3 WHERE user_id=$1 AND id=$2",
        [user, cmd.requestId, JSON.stringify(result!.usage)],
      );
      if (state.state !== "pending") return state;
      const row = await session(db, user, id);
      writable(row, cmd.revision);
      // No learning draft is overwritten. Snapshot/input are bound to the preview.
      await db.query(
        "INSERT INTO tutor_answers(user_id,session_id,id,snapshot_id,saved_revision,intent,input,used_help_ids,answer,packet_hash,model,prompt_version) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)",
        [
          user,
          id,
          cmd.requestId,
          packet.unit.snapshotHash,
          cmd.revision + 1,
          cmd.input.intent,
          JSON.stringify(cmd.input),
          JSON.stringify(packet.usedHelpIds),
          JSON.stringify(output),
          packet.packetHash,
          MODEL,
          PROMPT_VERSION,
        ],
      );
      await db.query(
        "UPDATE learning_sessions SET revision=revision+1,updated_at=now() WHERE user_id=$1 AND id=$2",
        [user, id],
      );
      await db.query(
        "UPDATE tutor_requests SET state='succeeded',finished_at=now() WHERE user_id=$1 AND id=$2",
        [user, cmd.requestId],
      );
      return status(db, user, id, cmd.requestId);
    });
  } catch (e) {
    const code =
      e instanceof ProfileError
        ? e.code
        : e instanceof TutorProviderError
          ? e.code
          : e instanceof Error && /timeout|abort/i.test(e.name)
            ? "MODEL_TIMEOUT"
            : "TUTOR_UNAVAILABLE";
    // A failed save cannot turn a returned answer into a successful visible answer.
    // If this write also fails, the existing pending receipt times out; lookup never recalls the model.
    return tx(user, async (db) => {
      await db.query(
        "UPDATE tutor_requests SET state='failed',code=$3,finished_at=now(),usage=$4 WHERE user_id=$1 AND id=$2 AND state='pending'",
        [
          user,
          cmd.requestId,
          code,
          result ? JSON.stringify(result.usage) : null,
        ],
      );
      return status(db, user, id, cmd.requestId);
    });
  }
}
