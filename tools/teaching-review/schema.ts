import { z } from "zod";

export const units = ["quant-cost", "sales-discovery"] as const;
export const steps = {
  start: "目标与起点",
  understand: "讲解",
  practice: "练习与实验",
  transfer: "换个情境",
  outcome: "评价与成果",
  return: "保存与返回",
} as const;
export const categories = {
  content: "内容或数据错误",
  unclear: "讲不明白",
  shallow: "内容太基础",
  difficult: "内容太难",
  assessment: "评价有异议",
  operation: "操作问题",
  saving: "保存与恢复",
  suggestion: "范围建议",
} as const;
export const roles = {
  learner: "试学者",
  domain: "领域审核者",
  engineering: "工程检查者",
} as const;
export const statuses = {
  unverified: "待核实",
  confirmed: "已确认",
  working: "处理中",
  retest: "待复测",
  closed: "已关闭",
} as const;
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const text = z.string().trim().max(10000);
const short = z.string().trim().max(200);
export const refSchema = z
  .object({
    unitId: z.enum(units),
    unitVersion: short.min(1),
    snapshotHash: hash,
    sourceDigest: hash,
    assessmentVersion: short.min(1),
    datasetVersion: short.min(1),
  })
  .strict();
export type ReviewRef = z.infer<typeof refSchema>;
export const feedbackSchema = z
  .object({
    format: z.literal("learning-center/review-feedback"),
    version: z.literal(1),
    id: z.uuid(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
    ref: refSchema,
    readiness: z.enum(["draft", "ready"]),
    evidenceKind: z.enum(["participant-reported", "synthetic-test"]),
    reporter: z
      .object({
        role: z.enum(
          Object.keys(roles) as [
            keyof typeof roles,
            ...Array<keyof typeof roles>,
          ],
        ),
        alias: short,
        background: text,
      })
      .strict(),
    context: z
      .object({
        step: z.enum(
          Object.keys(steps) as [
            keyof typeof steps,
            ...Array<keyof typeof steps>,
          ],
        ),
        location: short,
        appBuild: short,
        goal: text,
        priorExposure: z.enum(["unknown", "new", "seen"]),
        openedReviewMaterial: z.boolean(),
        assistance: z.enum([
          "unknown",
          "none",
          "hint",
          "reference",
          "external",
          "host",
          "multiple",
        ]),
        assistanceNote: text,
        evidenceNote: text,
      })
      .strict(),
    finding: z
      .object({
        category: z.enum(
          Object.keys(categories) as [
            keyof typeof categories,
            ...Array<keyof typeof categories>,
          ],
        ),
        expected: text,
        actual: text,
        impact: z.enum(["unknown", "blocking", "major", "minor"]),
        takeaway: text,
        nextStep: text,
      })
      .strict(),
    handling: z
      .object({
        status: z.enum(
          Object.keys(statuses) as [
            keyof typeof statuses,
            ...Array<keyof typeof statuses>,
          ],
        ),
        owner: short,
        revision: short,
        retest: z
          .object({
            at: z.iso.datetime(),
            by: short.min(1),
            version: short.min(1),
            evidence: text.min(1),
            result: z.enum(["resolved", "unresolved", "not-reproduced"]),
          })
          .strict()
          .nullable(),
      })
      .strict(),
  })
  .strict()
  .superRefine((f, ctx) => {
    if (Date.parse(f.updatedAt) < Date.parse(f.createdAt))
      ctx.addIssue({ code: "custom", message: "修改时间早于创建时间。" });
    if (f.readiness === "ready") {
      for (const [label, value] of [
        ["记录人代号", f.reporter.alias],
        ["具体位置", f.context.location],
        ["原本期待", f.finding.expected],
        ["实际发生", f.finding.actual],
      ]) {
        if (!value)
          ctx.addIssue({
            code: "custom",
            message: `请填写${label}，也可以先下载草稿。`,
          });
      }
    }
    if (
      f.handling.status === "closed" &&
      (!f.handling.owner ||
        !f.handling.revision ||
        !f.handling.retest ||
        f.handling.retest.result === "unresolved")
    )
      ctx.addIssue({
        code: "custom",
        message: "关闭问题需保留处理人、修订版本和已解决或未复现的复测证据。",
      });
    if (
      f.handling.retest &&
      Date.parse(f.handling.retest.at) > Date.parse(f.updatedAt)
    )
      ctx.addIssue({
        code: "custom",
        message: "复测时间晚于本条记录的修改时间。",
      });
  });
export type Feedback = z.infer<typeof feedbackSchema>;
export function blankFeedback(
  ref: ReviewRef,
  appBuild: string,
  id: string,
  at: string,
): Feedback {
  return {
    format: "learning-center/review-feedback",
    version: 1,
    id,
    createdAt: at,
    updatedAt: at,
    ref,
    readiness: "draft",
    evidenceKind: "participant-reported",
    reporter: { role: "learner", alias: "", background: "" },
    context: {
      step: "start",
      location: "",
      appBuild,
      goal: "",
      priorExposure: "unknown",
      openedReviewMaterial: false,
      assistance: "unknown",
      assistanceNote: "",
      evidenceNote: "",
    },
    finding: {
      category: "unclear",
      expected: "",
      actual: "",
      impact: "unknown",
      takeaway: "",
      nextStep: "",
    },
    handling: { status: "unverified", owner: "", revision: "", retest: null },
  };
}
export function parseFeedback(value: unknown, refs: ReviewRef[]): Feedback {
  const record = feedbackSchema.parse(value);
  if (
    !refs.some((ref) =>
      Object.keys(ref).every(
        (key) =>
          ref[key as keyof ReviewRef] === record.ref[key as keyof ReviewRef],
      ),
    )
  )
    throw Error(
      "反馈属于另一份内容或版本。当前草稿保留；请用原审核包打开，不能把旧意见套到新版本。",
    );
  return record;
}
export function summarize(records: Feedback[]) {
  const byId = new Map<string, Feedback>();
  let duplicates = 0;
  const canonical = (value: unknown): string =>
    JSON.stringify(value, (_, v) =>
      v && typeof v === "object" && !Array.isArray(v)
        ? Object.fromEntries(
            Object.entries(v).sort(([a], [b]) => a.localeCompare(b)),
          )
        : v,
    );
  for (const record of records) {
    const previous = byId.get(record.id);
    if (previous && canonical(previous) !== canonical(record))
      throw Error(
        `记录 ${record.id} 有不同内容，需明确复核版本，不自动选最新或合并。`,
      );
    if (previous) duplicates++;
    else byId.set(record.id, record);
  }
  const unique = [...byId.values()];
  const participant = unique.filter(
    (r) => r.evidenceKind === "participant-reported",
  );
  return {
    records: unique.length,
    duplicates,
    synthetic: unique.length - participant.length,
    participantReported: participant.length,
    ready: participant.filter((r) => r.readiness === "ready").length,
    byRole: Object.fromEntries(
      Object.keys(roles).map((role) => [
        role,
        participant.filter((r) => r.reporter.role === role).length,
      ]),
    ),
    byStatus: Object.fromEntries(
      Object.keys(statuses).map((status) => [
        status,
        participant.filter((r) => r.handling.status === status).length,
      ]),
    ),
    unresolvedHighImpact: participant
      .filter(
        (r) =>
          ["major", "blocking"].includes(r.finding.impact) &&
          r.handling.status !== "closed",
      )
      .map((r) => ({
        id: r.id,
        unitId: r.ref.unitId,
        category: r.finding.category,
      })),
    limits: [
      "数量是反馈条数，不是人数。",
      "角色、身份与真实发生情况为填写者自报，工具未认证。",
      "字段齐全、问题关闭均不等于领域审核通过或已证明学习效果。",
    ],
  };
}
