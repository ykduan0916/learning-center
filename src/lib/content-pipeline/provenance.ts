import type { PoolClient } from "pg";
import type { GenerationContext } from "./schema";
import { registeredSources, definitionHash } from "./registry";
type DB = Pick<PoolClient, "query">;
export type SourceState = {
  source_id: string;
  status: string;
  snapshot_id: string | null;
  body_hash: string | null;
  url: string | null;
  definition_hash: string;
};
export async function readSourceStates(
  db: DB,
  ids?: string[],
  lock = false,
): Promise<SourceState[]> {
  return (
    await db.query(
      `SELECT st.source_id,st.status,st.snapshot_id,st.definition_hash,s.document->>'bodyHash' AS body_hash,s.document->>'url' AS url FROM content_source_state st LEFT JOIN content_source_snapshots s ON s.id=st.snapshot_id WHERE ($1::text[] IS NULL OR st.source_id=ANY($1)) ORDER BY st.source_id ${lock ? "FOR UPDATE OF st" : ""}`,
      [ids ?? null],
    )
  ).rows;
}
export function contextSourceState(
  context: GenerationContext,
  states: SourceState[],
) {
  const expected = context.sources ?? [
    {
      sourceId: context.sourceId,
      bodyHash: context.documentHash,
      url: context.url,
    },
  ];
  const checks = expected.map((source) => {
    const current = states.find((s) => s.source_id === source.sourceId),
      definition = registeredSources.find((s) => s.id === source.sourceId);
    return {
      id: source.sourceId,
      changed:
        !current ||
        !definition ||
        current.body_hash !== source.bodyHash ||
        current.url !== source.url ||
        definition.url !== source.url ||
        current.definition_hash !== definitionHash(definition),
      status: current?.status ?? "pending",
    };
  });
  return {
    changed: checks.some((c) => c.changed),
    status:
      checks.find((c) => !["ready", "unchanged"].includes(c.status))?.status ??
      "ready",
    checks,
  };
}
export async function verifyContextSources(
  db: DB,
  context: GenerationContext,
  lock = false,
) {
  return contextSourceState(
    context,
    await readSourceStates(
      db,
      context.sources?.map((s) => s.sourceId) ?? [context.sourceId],
      lock,
    ),
  );
}
