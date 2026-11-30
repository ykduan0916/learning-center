import { z } from "zod";
import { learningUser } from "@/lib/learning/request";
import { checkOrigin, readJson, errorResponse } from "@/lib/http";
import { ProfileError } from "@/lib/errors";
import {
  updateCatalog,
  readDraft,
  requestRefresh,
  publishDraft,
  reviseDraft,
  createEditorialRevision,
} from "@/lib/content-pipeline/store";
import { compileLesson } from "@/lib/content-pipeline/compile";
import { digest, teachingDraftSchema } from "@/lib/content-pipeline/schema";
import { requireContentMaintainer } from "@/lib/content-pipeline/maintenance";
import { sourceVersions } from "@/lib/content-pipeline/versions";
import { isAdminUser } from "@/lib/account/admin";
import {
  latestActiveFeedCheckAt,
  reviewDeltaPatch,
  setUserDeltaDecision,
  syncIncrementalSources,
} from "@/lib/content-pipeline/incremental";
import { pool } from "@/lib/db";

export const maxDuration = 60;
const LEARNER_SYNC_COOLDOWN_MS = 6 * 60 * 60 * 1000;
const headers = { "Cache-Control": "private, no-store", Vary: "Cookie" };
export async function GET(request: Request) {
  try {
    const user = await learningUser(request);
    const params = new URL(request.url).searchParams,
      id = params.get("id");
    if (params.has("source"))
      return Response.json(await sourceVersions(params.get("source")!), {
        headers,
      });
    if (!id)
      return Response.json(
        await updateCatalog(pool, {
          userId: user.id,
          includeReviewDeltas: isAdminUser(user),
        }),
        { headers },
      );
    const data = await readDraft(id);
    if (!data)
      throw new ProfileError(404, "DRAFT_NOT_FOUND", "这份内容不存在。");
    const referenced = new Set([
      ...data.draft.sections.flatMap((s) => s.references),
      ...data.draft.example.references,
      ...data.draft.counterexample.references,
      ...data.draft.practice.references,
      ...data.draft.transfer.references,
    ]);
    return Response.json(
      {
        id: data.id,
        lessonId: data.lessonId,
        status: data.status,
        draft: data.draft,
        digest: digest(data.draft),
        lesson: compileLesson(
          data.draft,
          data.document,
          data.lessonId,
          `preview-${id.slice(0, 20)}`,
          data.status === "published",
          data.sources,
        ).lesson,
        source: {
          title: data.document.title,
          url: data.document.url,
          at: data.document.fetchedAt,
          version: data.document.bodyHash,
          warnings: data.document.warnings,
          blocks: data.sources.flatMap(s=>s.blocks.filter(b=>referenced.has(b.id)).map(b=>({...b,sourceTitle:s.title,sourceUrl:s.url}))),
        },
        course:data.context.assignment??null,
        sources:data.sources.map(s=>({id:s.sourceId,title:s.title,url:s.url,version:s.bodyHash,at:s.fetchedAt})),
        sourceChanged: data.sourceChanged,
        sourceStatus: data.sourceStatus,
        omittedBlocks: data.context.omittedBlocks,
        reviewNote: data.reviewNote,
      },
      { headers },
    );
  } catch (e) {
    return errorResponse(e);
  }
}
const command = z.discriminatedUnion("action", [
  z
    .object({ action: z.literal("refresh"), sourceId: z.string().nullable() })
    .strict(),
  z
    .object({
      action: z.literal("sync-incremental"),
      tier: z.enum(["core", "all"]).optional(),
      domainId: z.string().min(1).max(60).optional(),
      sourceId: z.string().min(1).max(60).optional(),
      maxSources: z.number().int().min(1).max(12).optional(),
      enableLlm: z.boolean().optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal("user-delta-decision"),
      deltaId: z.string().regex(/^[a-f0-9]{64}$/),
      decision: z.enum(["adopted", "dismissed", "clear"]),
      saveToKnowledge: z.boolean().optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal("review-delta"),
      id: z.string().regex(/^[a-f0-9]{64}$/),
      decision: z.enum(["published", "dismissed"]),
      note: z.string().min(4).max(1000),
    })
    .strict(),
  z
    .object({
      action: z.literal("create-revision"),
      id: z.string().regex(/^[a-f0-9]{64}$/),
      digest: z.string().regex(/^[a-f0-9]{64}$/),
    })
    .strict(),
  z
    .object({
      action: z.literal("revise"),
      id: z.string().regex(/^[a-f0-9]{64}$/),
      digest: z.string().regex(/^[a-f0-9]{64}$/),
      draft: teachingDraftSchema,
      note: z.string().min(12).max(2000),
    })
    .strict(),
  z
    .object({
      action: z.literal("publish"),
      id: z.string().regex(/^[a-f0-9]{64}$/),
      digest: z.string().regex(/^[a-f0-9]{64}$/),
      note: z.string().min(12).max(2000),
      checks: z
        .object({
          explanation: z.literal(true),
          sources: z.literal(true),
          examples: z.literal(true),
          assessment: z.literal(true),
          limits: z.literal(true),
        })
        .strict(),
    })
    .strict(),
]);
export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const user = await learningUser(request),
      parsed = command.safeParse(await readJson(request, 262144));
    if (!parsed.success)
      throw new ProfileError(
        400,
        "INVALID_REVIEW",
        "请检查请求，并完成全部核对项目。",
      );
    if (parsed.data.action === "refresh")
      return Response.json(await requestRefresh(parsed.data.sourceId), {
        headers,
      });
    if (parsed.data.action === "user-delta-decision") {
      return Response.json(
        await setUserDeltaDecision(
          user.id,
          parsed.data.deltaId,
          parsed.data.decision,
          parsed.data.saveToKnowledge ?? false,
          pool,
        ),
        { headers },
      );
    }
    if (parsed.data.action === "sync-incremental") {
      if (process.env.LEARNING_E2E === "1") {
        return Response.json(
          {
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
          { headers },
        );
      }
      if (!isAdminUser(user) && !parsed.data.sourceId) {
        const lastChecked = await latestActiveFeedCheckAt(
          pool,
          parsed.data.domainId,
        );
        if (lastChecked) {
          const elapsed = Date.now() - Date.parse(lastChecked);
          if (elapsed >= 0 && elapsed < LEARNER_SYNC_COOLDOWN_MS) {
            return Response.json(
              {
                busy: false,
                cooldownActive: true,
                lastCheckedAt: lastChecked,
                nextAllowedAt: new Date(
                  Date.parse(lastChecked) + LEARNER_SYNC_COOLDOWN_MS,
                ).toISOString(),
                checkedSources: 0,
                unchangedSources: 0,
                failedSources: 0,
                newItems: 0,
                createdPatches: 0,
                filteredNoise: 0,
                details: [],
              },
              { headers },
            );
          }
        }
      }
      const result = await syncIncrementalSources(pool, {
        tier: parsed.data.tier ?? "core",
        domainId: parsed.data.domainId,
        sourceId: parsed.data.sourceId,
        maxSources: parsed.data.maxSources ?? 6,
        maxItemsPerSource: 4,
        forceDue: true,
        enableLlm: parsed.data.enableLlm ?? true,
      });
      return Response.json(result, { headers });
    }
    await requireContentMaintainer(request, user.email);
    if (parsed.data.action === "review-delta")
      return Response.json(
        await reviewDeltaPatch(
          parsed.data.id,
          parsed.data.decision,
          parsed.data.note,
          user.id,
        ),
        { headers },
      );
    if (parsed.data.action === "create-revision")
      return Response.json(
        await createEditorialRevision(
          parsed.data.id,
          parsed.data.digest,
          user.id,
        ),
        { headers },
      );
    if (parsed.data.action === "revise")
      return Response.json(
        await reviseDraft(
          parsed.data.id,
          parsed.data.digest,
          parsed.data.draft,
          parsed.data.note,
          user.id,
        ),
        { headers },
      );
    return Response.json(
      await publishDraft(
        parsed.data.id,
        parsed.data.digest,
        parsed.data.note,
        undefined,
        user.id,
      ),
      { headers },
    );
  } catch (e) {
    return errorResponse(e);
  }
}
