import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { writeFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";
type DB = Pick<PoolClient, "query">;
export const ledgerSchema = z
  .object({
    format: z.literal("learning-center/memory-deletions"),
    version: z.literal(1),
    capturedAt: z.iso.datetime(),
    entries: z.array(
      z
        .object({
          userId: z.string().min(1),
          id: z.uuid(),
          deletedAt: z.iso.datetime(),
        })
        .strict(),
    ),
  })
  .strict();
export type DeletionLedger = z.infer<typeof ledgerSchema>;
export async function captureDeletionLedger(db: DB): Promise<DeletionLedger> {
  const exists = (
    await db.query("SELECT to_regclass('memory_deletions') AS name")
  ).rows[0].name;
  const rows = exists
    ? (
        await db.query(
          "SELECT user_id,id,deleted_at FROM memory_deletions ORDER BY sequence",
        )
      ).rows
    : [];
  return {
    format: "learning-center/memory-deletions",
    version: 1,
    capturedAt: new Date().toISOString(),
    entries: rows.map((r) => ({
      userId: r.user_id,
      id: r.id,
      deletedAt: r.deleted_at.toISOString(),
    })),
  };
}
export async function saveDeletionLedger(db: DB, file: string) {
  const ledger = await captureDeletionLedger(db);
  await mkdir(dirname(file), { recursive: true, mode: 0o700 });
  await writeFile(file, JSON.stringify(ledger), { mode: 0o600, flag: "wx" });
  return ledger;
}
/** Only call on an offline, isolated restore target before it serves any user traffic. */
export async function applyMemoryRestoreGuard(
  target: Pool,
  ledger: DeletionLedger | null,
) {
  const parsed = ledger === null ? null : ledgerSchema.parse(ledger),
    db = await target.connect();
  try {
    await db.query("BEGIN");
    if (
      !(await db.query("SELECT to_regclass('learning_memories') AS name"))
        .rows[0].name
    ) {
      await db.query("COMMIT");
      return { deleted: 0, pending: 0, mode: "no-memory-table" };
    }
    // The restored dump itself may already contain markers; always enforce those too.
    if (parsed) {
      for (const e of parsed.entries)
        await db.query(
          `INSERT INTO memory_deletions(user_id,id,deleted_at) SELECT $1,$2,$3 WHERE EXISTS(SELECT 1 FROM "user" WHERE id=$1) ON CONFLICT(user_id,id) DO NOTHING`,
          [e.userId, e.id, e.deletedAt],
        );
    }
    const deleted = await db.query(
      "DELETE FROM learning_memories m USING memory_deletions d WHERE m.user_id=d.user_id AND m.id=d.id",
    );
    let pending = 0;
    if (!parsed) {
      pending =
        (
          await db.query(
            "UPDATE learning_memories SET confirmation='pending',confirmed_at=NULL,revision=revision+1,updated_at=now() RETURNING id",
          )
        ).rowCount ?? 0;
      // Old receipts must not claim a now-invalid confirmation was just applied.
      await db.query("DELETE FROM memory_writes");
    }
    await db.query("COMMIT");
    return {
      deleted: deleted.rowCount ?? 0,
      pending,
      mode: parsed ? "ledger-replayed" : "missing-ledger-all-pending",
    };
  } catch (e) {
    await db.query("ROLLBACK");
    throw e;
  } finally {
    db.release();
  }
}
