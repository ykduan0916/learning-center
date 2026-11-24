import type { PoolClient } from "pg";
import { pool } from "../db";
import { ProfileError } from "../errors";
import { readDocuments } from "./sources";
import {
  emptySelection,
  selectionSchema,
  type Selection,
  type SearchDocument,
  type SearchState,
  type Preview,
  type SearchResponse,
  type SearchResult,
} from "./schema";
import { allowed, chunks, hash, MODEL, lexical, cosine, excerpt } from "./text";
import {
  cloudAvailable,
  cloudEmbedding,
  type EmbeddingProvider,
} from "./provider";
const fail = (code: string, message: string, status = 409): never => {
  throw new ProfileError(status, code, message);
};
async function lock<T>(
  user: string,
  fn: (db: PoolClient) => Promise<T>,
): Promise<T> {
  const db = await pool.connect();
  let locked = false;
  try {
    locked = (
      await db.query(
        "SELECT pg_try_advisory_lock(hashtextextended('search:'||$1,0)) AS locked",
        [user],
      )
    ).rows[0].locked;
    if (!locked) fail("SEARCH_BUSY", "正在处理一次检索更新，请稍后重试。");
    return await fn(db);
  } finally {
    if (locked)
      await db.query(
        "SELECT pg_advisory_unlock(hashtextextended('search:'||$1,0))",
        [user],
      );
    db.release();
  }
}
async function preference(db: PoolClient, user: string) {
  const r = (
    await db.query(
      "SELECT revision,selection FROM search_preferences WHERE user_id=$1",
      [user],
    )
  ).rows[0];
  return r
    ? {
        revision: r.revision as number,
        selection: selectionSchema.parse(r.selection),
      }
    : { revision: 0, selection: emptySelection() };
}
async function vectors(db: PoolClient, user: string) {
  return (
    await db.query(
      "SELECT document_key,source_hash,chunk_index,input_hash,embedding FROM search_vectors WHERE user_id=$1 AND model=$2 ORDER BY document_key,chunk_index",
      [user, MODEL],
    )
  ).rows as {
    document_key: string;
    source_hash: string;
    chunk_index: number;
    input_hash: string;
    embedding: number[];
  }[];
}
function validVector(
  d: SearchDocument,
  row: Awaited<ReturnType<typeof vectors>>[number],
) {
  return (
    row.source_hash === d.hash &&
    row.chunk_index < chunks(d).length &&
    row.input_hash === hash(chunks(d)[row.chunk_index])
  );
}
function validateSelection(
  s: Selection,
  docs: SearchDocument[],
  domains: { id: string }[],
) {
  if (
    s.domains.some((id) => !domains.some((d) => d.id === id)) ||
    s.excluded.some((id) => !docs.some((d) => d.key === `note:${id}`)) ||
    s.routes.some((id) => !docs.some((d) => d.key === `route:${id}`)) ||
    s.outcomes.some((id) => !docs.some((d) => d.key === id))
  )
    fail("SCOPE_CHANGED", "选择的资料已变化或不可访问，请重新选择。");
}
async function catalog(db: PoolClient, user: string) {
  const docs = await readDocuments(db, user);
  const domains = (
    await db.query(
      "SELECT id,title FROM knowledge_domains WHERE user_id=$1 ORDER BY created_at,id",
      [user],
    )
  ).rows as { id: string; title: string }[];
  return { docs, domains };
}
async function state(db: PoolClient, user: string): Promise<SearchState> {
  const p = await preference(db, user),
    { docs, domains } = await catalog(db, user),
    v = await vectors(db, user);
  return {
    ...p,
    userId: user,
    selection: {
      ...p.selection,
      domains: p.selection.domains.filter((id) =>
        domains.some((d) => d.id === id),
      ),
      excluded: p.selection.excluded.filter((id) =>
        docs.some((d) => d.key === `note:${id}`),
      ),
      routes: p.selection.routes.filter((id) =>
        docs.some((d) => d.key === `route:${id}`),
      ),
      outcomes: p.selection.outcomes.filter((id) =>
        docs.some((d) => d.key === id),
      ),
    },
    domains,
    indexFingerprint: makePreview(p.revision, p.selection, docs).fingerprint,
    available: await cloudAvailable(),
    documents: docs.map((d) => {
      const { body, hash: _, ...summary } = d;
      const permitted = allowed(d, p.selection);
      return {
        ...summary,
        characters: [...body].length,
        allowed: permitted,
        indexed:
          permitted &&
          v.filter((r) => r.document_key === d.key && validVector(d, r))
            .length === chunks(d).length,
      };
    }),
  };
}
export async function readSearchState(user: string) {
  const db = await pool.connect();
  try {
    await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const result = await state(db, user);
    await db.query("COMMIT");
    return result;
  } catch (e) {
    await db.query("ROLLBACK");
    throw e;
  } finally {
    db.release();
  }
}
function makePreview(
  revision: number,
  s: Selection,
  docs: SearchDocument[],
): Preview {
  const selected = docs.filter((d) => allowed(d, s));
  return {
    revision,
    fingerprint: hash([s, selected.map((d) => [d.key, d.hash])]),
    documents: selected.map((d) => ({
      key: d.key,
      title: d.title,
      kind: d.kind,
      version: d.version,
      characters: [...d.body].length,
      chunks: chunks(d).length,
    })),
    totalChunks: selected.reduce((n, d) => n + chunks(d).length, 0),
  };
}
export const previewSelection = (user: string, s: Selection) =>
  lock(user, async (db) => {
    const p = await preference(db, user),
      { docs, domains } = await catalog(db, user);
    validateSelection(s, docs, domains);
    return makePreview(p.revision, s, docs);
  });
export const inspectSelection = (user: string, s: Selection, key: string) =>
  lock(user, async (db) => {
    const { docs, domains } = await catalog(db, user);
    validateSelection(s, docs, domains);
    const d = docs.find((d) => d.key === key && allowed(d, s));
    if (!d) return fail("NOT_FOUND", "所选资料不在本次范围内。", 404);
    return { title: d.title, version: d.version, texts: chunks(d) };
  });
export const authorizeSelection = (
  user: string,
  s: Selection,
  revision: number,
  fingerprint: string,
) =>
  lock(user, async (db) => {
    const p = await preference(db, user);
    if (p.revision !== revision) {
      if (p.revision === revision + 1 && hash(p.selection) === hash(s))
        return state(db, user);
      fail(
        "SCOPE_CONFLICT",
        "另一处已修改授权，请重新读取；本次没有扩大范围。",
      );
    }
    const { docs, domains } = await catalog(db, user);
    validateSelection(s, docs, domains);
    if (makePreview(revision, s, docs).fingerprint !== fingerprint)
      fail("PREVIEW_CHANGED", "资料在预览后已变化，请重新预览再确认。");
    await db.query("BEGIN");
    try {
      await db.query(
        "INSERT INTO search_preferences(user_id,revision,selection) VALUES($1,$2,$3) ON CONFLICT(user_id) DO UPDATE SET revision=EXCLUDED.revision,selection=EXCLUDED.selection,updated_at=now()",
        [user, revision + 1, JSON.stringify(s)],
      );
      const selected = docs.filter((d) => allowed(d, s)).map((d) => d.key);
      await db.query(
        "DELETE FROM search_vectors WHERE user_id=$1 AND NOT(document_key=ANY($2::text[]))",
        [user, selected],
      );
      await db.query("COMMIT");
    } catch (e) {
      await db.query("ROLLBACK");
      throw e;
    }
    return state(db, user);
  });
export const revokeSelection = (user: string, revision: number) =>
  lock(user, async (db) => {
    const p = await preference(db, user);
    if (p.revision !== revision)
      fail("SCOPE_CONFLICT", "授权已在另一处变化，请重新读取后关闭。");
    await db.query("BEGIN");
    try {
      await db.query(
        "INSERT INTO search_preferences(user_id,revision,selection) VALUES($1,$2,$3) ON CONFLICT(user_id) DO UPDATE SET revision=EXCLUDED.revision,selection=EXCLUDED.selection,updated_at=now()",
        [user, revision + 1, JSON.stringify(emptySelection())],
      );
      await db.query("DELETE FROM search_vectors WHERE user_id=$1", [user]);
      await db.query("COMMIT");
    } catch (e) {
      await db.query("ROLLBACK");
      throw e;
    }
    return state(db, user);
  });
export const refreshSearch = (
  user: string,
  revision: number,
  fingerprint: string,
  key?: string,
  provider: EmbeddingProvider = cloudEmbedding,
) =>
  lock(user, async (db) => {
    const p = await preference(db, user);
    if (p.revision !== revision)
      fail("SCOPE_CONFLICT", "授权已变化，更新已停止，请重新读取。");
    const { docs } = await catalog(db, user);
    if (makePreview(revision, p.selection, docs).fingerprint !== fingerprint)
      fail(
        "SOURCE_CHANGED",
        "资料在更新开始后已变化，已停止发送。请结束编辑后重新更新。",
      );
    const selected = docs.filter(
      (d) =>
        allowed(d, p.selection) && (!key || d.key === key || d.parent === key),
    );
    const old = await vectors(db, user);
    const pending = selected.flatMap((d) =>
      chunks(d)
        .map((text, i) => ({ d, text, i }))
        .filter(
          (c) =>
            !old.some(
              (r) =>
                r.document_key === d.key &&
                r.chunk_index === c.i &&
                validVector(d, r),
            ),
        ),
    );
    if (!pending.length) return { processed: 0, remaining: 0 };
    const batch = pending.slice(0, 10),
      embeddings = await provider(
        batch.map((c) => c.text),
        "document",
        db,
      );
    if (embeddings.length !== batch.length) throw Error("Invalid vector count");
    for (const e of embeddings) cosine(e, e);
    // Re-read before storing; a provider failure or stale result never creates a ready index.
    await db.query("BEGIN");
    try {
      await db.query('SELECT id FROM "user" WHERE id=$1 FOR UPDATE', [user]);
      const now = await readDocuments(db, user),
        still = await preference(db, user);
      if (still.revision !== revision)
        fail("SCOPE_CONFLICT", "授权已变化，返回结果未保存。");
      if (
        makePreview(revision, still.selection, now).fingerprint !== fingerprint
      )
        fail(
          "SOURCE_CHANGED",
          "资料在更新期间已变化，本批返回未保存。请结束编辑后重新更新。",
        );
      for (const [i, c] of batch.entries()) {
        if (
          !now.some(
            (d) =>
              d.key === c.d.key &&
              d.hash === c.d.hash &&
              allowed(d, still.selection),
          )
        )
          continue;
        await db.query(
          `INSERT INTO search_vectors(user_id,document_key,parent_key,source_hash,chunk_index,input_hash,model,embedding) VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(user_id,document_key,chunk_index) DO UPDATE SET parent_key=EXCLUDED.parent_key,source_hash=EXCLUDED.source_hash,input_hash=EXCLUDED.input_hash,model=EXCLUDED.model,embedding=EXCLUDED.embedding,created_at=now()`,
          [
            user,
            c.d.key,
            c.d.parent,
            c.d.hash,
            c.i,
            hash(c.text),
            MODEL,
            embeddings[i],
          ],
        );
      }
      await db.query("COMMIT");
    } catch (e) {
      await db.query("ROLLBACK");
      throw e;
    }
    return {
      processed: batch.length,
      remaining: Math.max(0, pending.length - batch.length),
    };
  });
export const querySearch = (
  user: string,
  query: string,
  mode: "local" | "cloud",
  revision: number,
  provider: EmbeddingProvider = cloudEmbedding,
) =>
  lock(user, async (db) => {
    const p = await preference(db, user),
      { docs } = await catalog(db, user),
      current = docs.filter((d) => !d.archived);
    const toResult = (
      d: SearchDocument,
      match: "literal" | "semantic",
      chunk?: number,
    ): SearchResult => ({
      key: d.key,
      kind: d.kind,
      title: d.title,
      excerpt: excerpt(d, query, chunk),
      href: d.href,
      position: d.position,
      version: d.version,
      match,
    });
    const literal = lexical(query, current).slice(0, 20);
    const response: SearchResponse = {
      results: literal.map((r) => toResult(r.d, "literal")),
      suggestions: [],
      message: "",
      semantic: "off",
      pending: 0,
    };
    if (mode === "local") return response;
    if (!/[\p{L}\p{N}]/u.test(query)) {
      response.message = "请输入至少一个文字或数字；此次未发送搜索词。";
      response.semantic = "unavailable";
      return response;
    }
    if (!p.selection.queries || p.revision !== revision) {
      response.semantic = "unavailable";
      response.message =
        "搜索词外发尚未开启，或授权已经变化。以下仅为本地关键词结果。";
      return response;
    }
    const permitted = current.filter((d) => allowed(d, p.selection)),
      v = await vectors(db, user);
    response.pending = permitted.filter(
      (d) =>
        v.filter((r) => r.document_key === d.key && validVector(d, r))
          .length !== chunks(d).length,
    ).length;
    if (
      !permitted.some(
        (d) =>
          v.filter((r) => r.document_key === d.key && validVector(d, r))
            .length === chunks(d).length,
      )
    ) {
      response.semantic = "unavailable";
      response.message =
        "还没有可用的云端索引，请先更新授权资料。此次未发送搜索词。";
      return response;
    }
    try {
      const [q] = await provider([query], "query", db);
      cosine(q, q);
      const fresh = (await readDocuments(db, user)).filter((d) => !d.archived),
        freshVectors = await vectors(db, user);
      response.results = lexical(query, fresh)
        .slice(0, 20)
        .map((r) => toResult(r.d, "literal"));
      const ready = fresh.filter(
        (d) =>
          allowed(d, p.selection) &&
          freshVectors.filter(
            (r) => r.document_key === d.key && validVector(d, r),
          ).length === chunks(d).length,
      );
      const candidates = freshVectors
        .flatMap((row) => {
          const d = ready.find((d) => d.key === row.document_key);
          return d && validVector(d, row)
            ? [{ d, chunk: row.chunk_index, score: cosine(q, row.embedding) }]
            : [];
        })
        .sort((a, b) => b.score - a.score || a.d.key.localeCompare(b.d.key));
      const seen = new Set(response.results.map((r) => r.key));
      for (const c of candidates) {
        if (c.score < 0.3 || seen.has(c.d.key)) continue;
        seen.add(c.d.key);
        response.suggestions.push(toResult(c.d, "semantic", c.chunk));
        if (response.suggestions.length === 6) break;
      }
      response.semantic = "ready";
      response.message =
        "语义线索按意思相近排序，需要打开原文核对；它不代表资料一定回答了问题。";
    } catch (e) {
      response.results = lexical(
        query,
        (await readDocuments(db, user)).filter((d) => !d.archived),
      )
        .slice(0, 20)
        .map((r) => toResult(r.d, "literal"));
      response.semantic = "unavailable";
      response.message =
        e instanceof ProfileError
          ? e.message
          : "语义搜索暂时不可用，以下保留本地关键词结果。";
    }
    return response;
  });
