import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { isAdminUser } from "@/lib/account/admin";
import { checkOrigin, errorResponse, readJson } from "@/lib/http";
import { pool } from "@/lib/db";
import { evolutionModeSchema } from "@/lib/content-pipeline/registry";
import {
  listSourcesGovernance,
  purgeLegacyReviewNoise,
  syncIncrementalSources,
  updateSourceGovernance,
} from "@/lib/content-pipeline/incremental";

export const maxDuration = 60;
const noStore = { "Cache-Control": "no-store" };

async function requireAdmin(request: Request) {
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session) {
    return {
      error: NextResponse.json(
        { error: "UNAUTHORIZED", message: "请先登录管理员账号。" },
        { status: 401, headers: noStore },
      ),
    };
  }
  if (!isAdminUser(session.user)) {
    return {
      error: NextResponse.json(
        { error: "ADMIN_REQUIRED", message: "仅系统管理员可治理权威知识来源。" },
        { status: 403, headers: noStore },
      ),
    };
  }
  return { user: session.user };
}

export async function GET(request: Request) {
  try {
    const authRes = await requireAdmin(request);
    if ("error" in authRes) return authRes.error;
    const params = new URL(request.url).searchParams;
    const domainId = params.get("domain") || undefined;
    const search = params.get("q") || undefined;
    const onlyActive = params.get("onlyActive") === "1";
    const result = await listSourcesGovernance(pool, {
      domainId,
      search,
      onlyActive,
    });
    return NextResponse.json(result, { headers: noStore });
  } catch (err) {
    return errorResponse(err);
  }
}

const patchSchema = z
  .object({
    sourceId: z.string().regex(/^[a-z0-9-]{1,60}$/),
    enabled: z.boolean().optional(),
    evolutionMode: evolutionModeSchema.optional(),
    reviewNote: z.string().max(1000).optional(),
  })
  .strict();

export async function PATCH(request: Request) {
  try {
    checkOrigin(request);
    const authRes = await requireAdmin(request);
    if ("error" in authRes) return authRes.error;
    const parsed = patchSchema.safeParse(await readJson(request, 16384));
    if (!parsed.success) {
      return NextResponse.json(
        { error: "INVALID_PAYLOAD", message: "来源策略参数无效。" },
        { status: 400, headers: noStore },
      );
    }
    const updated = await updateSourceGovernance(
      parsed.data.sourceId,
      {
        enabled: parsed.data.enabled,
        evolutionMode: parsed.data.evolutionMode,
        reviewNote: parsed.data.reviewNote,
      },
      authRes.user.id,
      pool,
    );
    return NextResponse.json({ ok: true, item: updated }, { headers: noStore });
  } catch (err) {
    return errorResponse(err);
  }
}

const postSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("purge-legacy-noise") }).strict(),
  z
    .object({
      action: z.literal("scan-domain"),
      domainId: z.string().min(1).max(60).optional(),
      sourceId: z.string().regex(/^[a-z0-9-]{1,60}$/).optional(),
      maxSources: z.number().int().min(1).max(12).optional(),
    })
    .strict(),
]);

export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const authRes = await requireAdmin(request);
    if ("error" in authRes) return authRes.error;
    const parsed = postSchema.safeParse(await readJson(request, 16384));
    if (!parsed.success) {
      return NextResponse.json(
        { error: "INVALID_ACTION", message: "管理操作参数无效。" },
        { status: 400, headers: noStore },
      );
    }
    if (parsed.data.action === "purge-legacy-noise") {
      const res = await purgeLegacyReviewNoise(authRes.user.id, pool);
      return NextResponse.json({ ok: true, ...res }, { headers: noStore });
    }
    if (process.env.LEARNING_E2E === "1") {
      return NextResponse.json(
        {
          ok: true,
          busy: false,
          checkedSources: 0,
          unchangedSources: 0,
          failedSources: 0,
          newItems: 0,
          createdPatches: 0,
          filteredNoise: 0,
          details: [],
          e2eSkipped: true,
        },
        { headers: noStore },
      );
    }
    const result = await syncIncrementalSources(pool, {
      tier: parsed.data.domainId ? "all" : "core",
      domainId: parsed.data.domainId,
      sourceId: parsed.data.sourceId,
      maxSources: parsed.data.maxSources ?? 6,
      maxItemsPerSource: 4,
      forceDue: true,
      enableLlm: true,
    });
    return NextResponse.json({ ok: true, ...result }, { headers: noStore });
  } catch (err) {
    return errorResponse(err);
  }
}
