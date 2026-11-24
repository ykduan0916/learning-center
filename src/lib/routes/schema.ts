import { z } from "zod";
import { goalSchema } from "../memory/schema";
import { unitIds } from "../learning/units";
import {courseEntrySchema} from "../curriculum/entry";

const id = z.uuid(),
  short = z.string().trim().max(200),
  text = z.string().max(4000);
const httpUrl = z
  .string()
  .max(2000)
  .refine((value) => {
    if (!value) return true;
    try {
      const u = new URL(value);
      return (
        ["http:", "https:"].includes(u.protocol) && !u.username && !u.password
      );
    } catch {
      return false;
    }
  }, "链接须为不含账号密码的 HTTP(S) 地址");
export const materialSchema = z
  .object({
    id,
    title: short,
    author: short,
    language: z.string().max(80),
    cost: z.string().max(200),
    equipment: z.string().max(300),
    source: z.discriminatedUnion("type", [
      z
        .object({
          type: z.literal("note"),
          nodeId: id,
          noteId: id,
          revision: z.number().int().positive(),
        })
        .strict(),
      z
        .object({
          type: z.literal("external"),
          url: httpUrl,
          version: z.string().max(120),
          checkedAt: z.iso.datetime().nullable(),
          content: z.enum(["full", "partial", "metadata", "missing"]),
          access: z.enum(["available", "restricted", "unavailable", "unknown"]),
          constraintsMet: z.boolean().nullable(),
        })
        .strict(),
    ]),
  })
  .strict();
export const stepSchema = z
  .object({
    learningTarget: z
      .object({
        unitId: z.union([
          z.enum(unitIds),
          z.string().regex(/^public-[a-z0-9-]{1,100}$/),
        ]),
        unitVersion: z.string().min(1).max(120),
        stage: z.enum(["start", "practice"]),
      })
      .strict()
      .optional(),
    id,
    stageId: id,
    title: short,
    included: z.boolean(),
    purpose: z.enum(["learn", "check"]),
    activity: z.enum([
      "reading",
      "explanation",
      "analysis",
      "scenario",
      "design",
      "work",
    ]),
    goalIds: z.array(id).max(50),
    materials: z
      .array(
        z
          .object({
            materialId: id,
            role: z.enum(["main", "supplement", "alternative"]),
            locator: z.string().max(300),
            purpose: z.string().max(500),
          })
          .strict(),
      )
      .max(40),
    action: text,
    output: text,
    assessment: z
      .object({
        method: z.enum(["self", "human"]),
        criteria: z
          .array(
            z
              .object({
                id,
                dimension: short,
                description: z.string().max(1000),
              })
              .strict(),
          )
          .max(20),
      })
      .strict(),
    environment: z
      .object({
        status: z.enum(["not_needed", "available", "pending"]),
        description: z.string().max(1000),
      })
      .strict(),
    estimate: z
      .object({
        min: z.number().int().min(0).max(10080).nullable(),
        max: z.number().int().min(0).max(10080).nullable(),
        basis: z.string().max(500),
      })
      .strict(),
  })
  .strict();
export const routePlanSchema = z
  .object({
    guidance: z
      .object({
        templateId: z.string().min(1).max(80),
        templateVersion: z.string().min(1).max(80),
        entry: courseEntrySchema.optional(),
        contentFingerprint:z.string().regex(/^[a-f0-9]{64}$/).optional(),
        skippedLessonIds: z.array(z.string().max(120)).max(100).optional(),
      })
      .strict()
      .optional(),
    id,
    title: short,
    topic: z.string().trim().max(500),
    outcome: z.string().max(2000),
    goalBinding: goalSchema.nullable(),
    startingPoint: text,
    prerequisites: z
      .array(
        z
          .object({
            id,
            title: short,
            status: z.enum(["unknown", "self_report", "evidence"]),
            evidenceMaterialId: id.nullable(),
            locator: z.string().max(300),
            skipReason: z.string().max(500),
          })
          .strict(),
      )
      .max(30),
    goals: z
      .array(z.object({ id, title: short, required: z.boolean() }).strict())
      .max(50),
    stages: z
      .array(
        z.object({ id, title: short, outcome: z.string().max(1000) }).strict(),
      )
      .max(30),
    materials: z.array(materialSchema).max(200),
    steps: z.array(stepSchema).max(200),
    relations: z
      .array(
        z
          .object({
            id,
            from: id,
            to: id,
            kind: z.enum([
              "necessary",
              "recommended",
              "related",
              "application",
              "alternative",
            ]),
            basis: z.string().max(1000),
            verification: z.enum(["unverified", "source_checked"]),
            priorEvidence: z
              .object({ materialId: id, locator: z.string().max(300) })
              .strict()
              .optional(),
          })
          .strict(),
      )
      .max(500),
    choices: z
      .array(
        z
          .object({
            id,
            title: short,
            condition: z.string().max(500),
            stepIds: z.array(id).min(2).max(20),
            selectedStepId: id.nullable(),
          })
          .strict(),
      )
      .max(30),
    orderingBasis: text,
    materialsBasis: text,
    revisionReason: z.string().max(1000),
  })
  .strict();
export type RoutePlan = z.infer<typeof routePlanSchema>;
export type RouteStep = z.infer<typeof stepSchema>;
export type RouteMaterial = z.infer<typeof materialSchema>;
export type RouteContext = {
  currentGoal: z.infer<typeof goalSchema> | null;
  notes: { nodeId: string; noteId: string; revision: number; title: string }[];
};
export type RouteGap = {
  code: string;
  level: "blocking" | "review";
  message: string;
  nextAction: string;
  stepId?: string;
  materialId?: string;
  goalId?: string;
};
export type RouteInspection = {
  readiness: "incomplete" | "structure_ready";
  maturity: "private_exploration";
  gaps: RouteGap[];
  selectedStepIds: string[];
  estimate: { min: number; max: number; complete: boolean };
};

export const routeEntrySchema = z
  .object({
    draft: routePlanSchema,
    versions: z
      .array(
        z
          .object({
            version: z.number().int().positive(),
            confirmedAt: z.iso.datetime(),
            plan: routePlanSchema,
          })
          .strict(),
      )
      .max(200),
  })
  .strict();
export const routePackageSchema = z
  .object({
    format: z.literal("learning-center/routes"),
    version: z.literal(1),
    exportedAt: z.iso.datetime(),
    routes: z.array(routeEntrySchema).max(100),
  })
  .strict()
  .superRefine((p, ctx) => {
    let plans = 0,
      steps = 0;
    if (new Set(p.routes.map((r) => r.draft.id)).size !== p.routes.length)
      ctx.addIssue({ code: "custom", message: "路线ID重复" });
    for (const r of p.routes) {
      if (new Set(r.versions.map((v) => v.version)).size !== r.versions.length)
        ctx.addIssue({ code: "custom", message: "版本编号重复" });
      for (const plan of [r.draft, ...r.versions.map((v) => v.plan)]) {
        plans++;
        steps += plan.steps.length;
        if (plan.id !== r.draft.id)
          ctx.addIssue({ code: "custom", message: "版本不属于同一路线" });
        try {
          validateRouteReferences(plan);
        } catch {
          ctx.addIssue({ code: "custom", message: "路线内部引用不完整" });
        }
      }
    }
    if (plans > 300 || steps > 10000)
      ctx.addIssue({ code: "custom", message: "路线包超过导入规模限制" });
  });
export const routeCommandSchema = z
  .object({
    requestId: id,
    operation: z.discriminatedUnion("type", [
      z
        .object({
          type: z.literal("adopt"),
          id,
          templateId: z.string().max(80),
          templateVersion: z.enum(["1.0.0", "1.1.0", "2.0.0"]),
          entry: courseEntrySchema.optional(),
          contentFingerprint:z.string().regex(/^[a-f0-9]{64}$/).optional(),
          goalId: id.nullable(),
          goalFingerprint: z
            .string()
            .regex(/^[a-f0-9]{64}$/)
            .nullable(),
          acknowledgeExploration: z.literal(true),
        })
        .strict(),
      z
        .object({
          type: z.literal("save"),
          revision: z.number().int().min(0),
          plan: routePlanSchema,
        })
        .strict(),
      z
        .object({
          type: z.literal("confirm"),
          id,
          revision: z.number().int().positive(),
          acknowledgeExploration: z.literal(true),
        })
        .strict(),
      z
        .object({
          type: z.literal("delete"),
          id,
          revision: z.number().int().positive(),
        })
        .strict(),
      z
        .object({
          type: z.literal("import"),
          package: routePackageSchema,
          stateToken: z.string().regex(/^[a-f0-9]{64}$/),
          restoreDeletedIds: z.array(id).max(100),
        })
        .strict(),
    ]),
  })
  .strict();
export type RoutePackage = z.infer<typeof routePackageSchema>;
export type RouteEntry = z.infer<typeof routeEntrySchema>;
export type RouteOperation = z.infer<typeof routeCommandSchema>["operation"];
export type RouteCommand = z.infer<typeof routeCommandSchema>;
export type RouteSummary = {
  guidance?: RoutePlan["guidance"];
  goalBinding?: RoutePlan["goalBinding"];
  id: string;
  title: string;
  topic: string;
  outcome: string;
  revision: number;
  updatedAt: string;
  versionCount: number;
  latestVersion: number | null;
};
export type RouteCatalog = {
  routes: RouteSummary[];
  context: RouteContext;
  deletedIds: string[];
};
export type RouteDetail = {
  plan: RoutePlan;
  revision: number;
  version: number;
  inspection: RouteInspection;
  context: RouteContext;
  versions: { version: number; confirmedAt: string; reason: string }[];
};
export type RouteResult = {
  id?: string;
  revision?: number;
  version?: number;
  deleted?: boolean;
  added?: number;
  restored?: number;
  skipped?: number;
};
export type ImportPreview = {
  stateToken: string;
  items: {
    id: string;
    title: string;
    action: "add" | "restore" | "skip";
    gaps: number;
  }[];
};

export function emptyRoute(idValue: string): RoutePlan {
  return {
    id: idValue,
    title: "",
    topic: "",
    outcome: "",
    goalBinding: null,
    startingPoint: "",
    prerequisites: [],
    goals: [],
    stages: [],
    materials: [],
    steps: [],
    relations: [],
    choices: [],
    orderingBasis: "",
    materialsBasis: "",
    revisionReason: "",
  };
}

// Internal plan references must be coherent even in a draft. Missing source notes are a visible gap instead.
export function validateRouteReferences(plan: RoutePlan): void {
  const unique = (values: string[], label: string) => {
    if (new Set(values).size !== values.length)
      throw Error(`${label}存在重复标识`);
  };
  for (const key of [
    "goals",
    "stages",
    "materials",
    "steps",
    "relations",
    "choices",
    "prerequisites",
  ] as const)
    unique(
      plan[key].map((x) => x.id),
      key,
    );
  const goals = new Set(plan.goals.map((x) => x.id)),
    stages = new Set(plan.stages.map((x) => x.id)),
    materials = new Set(plan.materials.map((x) => x.id)),
    steps = new Set(plan.steps.map((x) => x.id));
  for (const step of plan.steps) {
    if (!stages.has(step.stageId)) throw Error("步骤引用了不存在的阶段");
    if (step.goalIds.some((x) => !goals.has(x)))
      throw Error("步骤引用了不存在的目标");
    if (step.materials.some((x) => !materials.has(x.materialId)))
      throw Error("步骤引用了不存在的材料");
    unique(step.goalIds, "步骤目标");
    unique(
      step.materials.map((x) => x.materialId),
      "步骤材料",
    );
    unique(
      step.assessment.criteria.map((x) => x.id),
      "评价维度",
    );
  }
  unique(
    plan.relations.map((x) => `${x.kind}:${x.from}:${x.to}`),
    "关系",
  );
  for (const edge of plan.relations) {
    if (edge.from === edge.to || !steps.has(edge.from) || !steps.has(edge.to))
      throw Error("关系端点不存在或指向自身");
    if (edge.priorEvidence && !materials.has(edge.priorEvidence.materialId))
      throw Error("先修证据引用了不存在的材料");
  }
  const grouped = new Set<string>();
  for (const choice of plan.choices) {
    unique(choice.stepIds, "替代组");
    if (choice.stepIds.some((x) => !steps.has(x) || grouped.has(x)))
      throw Error("替代步骤不存在或同时属于多个组");
    if (
      choice.selectedStepId &&
      !choice.stepIds.includes(choice.selectedStepId)
    )
      throw Error("选择的步骤不属于替代组");
    choice.stepIds.forEach((x) => grouped.add(x));
  }
  for (const p of plan.prerequisites)
    if (p.evidenceMaterialId && !materials.has(p.evidenceMaterialId))
      throw Error("起点证据引用了不存在的材料");
}
