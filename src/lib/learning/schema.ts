import { z } from "zod";
import { unitIds } from "./units";
import {
  codeDraftSchema,
  experimentPayloadSchema,
  type ExperimentRecord,
  type ExperimentDataset,
} from "../experiment/schema";

// Built-in IDs and registered publications share a safe identity format.
// Existence/publication is checked by loadLearningContent, not inferred from a slug.
export const unitIdSchema = z.union([
  z.enum(unitIds),
  z.string().regex(/^public-[a-z0-9-]{1,100}$/),
]);
export const pathReferenceSchema = z
  .object({ routeId: z.string().uuid(), version: z.number().int().positive() })
  .strict();
export type UnitId = z.infer<typeof unitIdSchema>;
export const stages = [
  "start",
  "understand",
  "practice",
  "transfer",
  "outcome",
] as const;
export const stageNames = ["起点", "理解", "练习", "换个情境", "留下成果"];
const answerKey = z.enum([
  "baseline",
  "prediction",
  "interpretation",
  "netX",
  "netY",
  "threshold",
  "timeJudgment",
  "reasoning",
  "evidence",
  "questions",
  "plan",
  "uncertainty",
]);
export const draftSchema = z
  .object({
    stage: z.enum(stages),
    answers: z.partialRecord(answerKey, z.string().max(10000)),
    parameters: z
      .object({
        window: z.enum(["training", "validation"]),
        fee: z.number().min(0).max(12),
        slippage: z.number().min(0).max(12),
      })
      .strict(),
    selectedEvidence: z
      .array(z.string().regex(/^E[1-6]$/))
      .max(6)
      .refine((a) => new Set(a).size === a.length),
    externalHelp: z.boolean(),
    nextStep: z.string().max(10000),
    code: codeDraftSchema.optional(),
  })
  .strict();
export type LearningDraft = z.infer<typeof draftSchema>;
export const blankDraft = (): LearningDraft => ({
  stage: "start",
  answers: {},
  parameters: { window: "training", fee: 2, slippage: 6 },
  selectedEvidence: [],
  externalHelp: false,
  nextStep: "",
});
const id = z.string().uuid(),
  revision = z.number().int().min(1);
const base = { id, revision };
export const learningOperationSchema = z.discriminatedUnion("type", [
  z
    .object({
      type: z.literal("start"),
      id,
      unitId: unitIdSchema,
      goalId: id.nullable(),
      goalFingerprint: z
        .string()
        .regex(/^[a-f0-9]{64}$/)
        .nullable()
        .optional(),
      acknowledgeInternal: z.literal(true),
      path: pathReferenceSchema.optional(),
    })
    .strict(),
  z.object({ type: z.literal("save"), ...base, draft: draftSchema }).strict(),
  z
    .object({
      type: z.literal("help"),
      ...base,
      helpId: z.string().min(1).max(80),
    })
    .strict(),
  z.object({ type: z.literal("run"), ...base, draft: draftSchema }).strict(),
  z
    .object({
      type: z.literal("save-code-run"),
      ...base,
      draft: draftSchema,
      report: experimentPayloadSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("submit"),
      ...base,
      stage: z.enum(["start", "practice", "transfer"]),
      draft: draftSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("self-review"),
      ...base,
      submissionId: id,
      criterionId: z.string().min(1).max(80),
      level: z.number().int().min(0).max(2),
      basis: z.string().trim().min(1).max(10000),
      supersedesId: id.nullable(),
    })
    .strict(),
  z
    .object({ type: z.literal("archive"), ...base, archived: z.boolean() })
    .strict(),
]);
export const learningCommandSchema = z
  .object({ requestId: id, operation: learningOperationSchema })
  .strict();
export type LearningOperation = z.infer<typeof learningOperationSchema>;
export type LearningCommand = z.infer<typeof learningCommandSchema>;

export const sourceUnitSchema = z.object({
  id: unitIdSchema,
  version: z.string(),
  title: z.string(),
  subtitle: z.string(),
  domain: z.string(),
  status: z.literal("internal-draft"),
  author: z.string(),
  goals: z.array(
    z.object({ id: z.string(), statement: z.string(), evidence: z.string() }),
  ),
  prerequisites: z.array(
    z.object({
      id: z.string(),
      statement: z.string(),
      checkPrompt: z.string(),
      ifUnknown: z.string(),
    }),
  ),
  estimatedMinutes: z.object({
    min: z.number(),
    max: z.number(),
    basis: z.string(),
  }),
  materials: z.array(z.object({ id: z.string(), version: z.string() })),
  activities: z
    .array(
      z.object({
        id: z.string(),
        version: z.string(),
        type: z.enum(["data-analysis", "scenario-judgment"]),
        instructions: z.string(),
        hints: z.array(
          z.object({
            id: z.string(),
            text: z.string(),
            kind: z.enum(["hint", "reference"]).optional(),
          }),
        ),
        evaluation: z.object({ id: z.string(), version: z.string() }),
      }),
    )
    .length(1),
});
export const assessmentSchema = z.object({
  id: z.string(),
  version: z.string(),
  baselinePrompt: z.string(),
  transfer: z.object({
    id: z.string(),
    version: z.string(),
    prompt: z.string(),
    fields: z.array(
      z.object({
        id: answerKey,
        label: z.string(),
        type: z.enum(["number", "text"]),
        expected: z.number().optional(),
        tolerance: z.number().nonnegative().optional(),
      }),
    ),
    reference: z.string(),
    assistancePolicy: z.string(),
  }),
  criteria: z.array(
    z.object({
      id: z.string(),
      label: z.string(),
      anchors: z.array(
        z.object({
          level: z.number().int().min(0).max(2),
          description: z.string(),
        }),
      ),
      remediation: z.string(),
      goalIds: z.array(z.string()),
    }),
  ),
  judgment: z.string(),
});
export const materialSchema = z.object({
  id: z.string(),
  version: z.string(),
  title: z.string(),
  author: z.string(),
  url: z.string().url(),
  locator: z.string(),
  teachingUse: z.string(),
  access: z.string(),
  checkedAt: z.string(),
});
export const datasetSchema = z.object({
  id: z.string(),
  version: z.string(),
  title: z.string(),
  provenance: z.string(),
  purpose: z.string(),
  grain: z.string(),
  coverage: z.string(),
  timeSemantics: z.string(),
  limitations: z.array(z.string()),
  fields: z.array(
    z.object({
      name: z.string(),
      type: z.string(),
      unit: z.string(),
      meaning: z.string(),
      missing: z.string(),
    }),
  ),
  files: z.array(
    z.object({
      path: z.string(),
      sha256: z.string().regex(/^[a-f0-9]{64}$/),
      format: z.string(),
      rows: z.number(),
    }),
  ),
});
const evidenceSchema = z.object({
  id: z.string(),
  source: z.string(),
  kind: z.string(),
  text: z.string(),
});
export const caseSchema = z.object({
  id: z.string(),
  version: z.string(),
  provenance: z.string(),
  evidence: z.array(evidenceSchema),
  variant: z.object({ title: z.string(), evidence: z.array(evidenceSchema) }),
});
export const snapshotSchema = z.object({
  unit: sourceUnitSchema,
  assessment: assessmentSchema,
  dataset: datasetSchema,
  lesson: z.string(),
  materials: z.array(materialSchema),
  files: z.record(z.string(), z.string()),
  rulesVersion: z.literal("fixed-learning-v1"),
});
export type LearningSnapshot = z.infer<typeof snapshotSchema>;
export type PublicContent = Omit<
  LearningSnapshot,
  "unit" | "assessment" | "files"
> & {
  unit: Omit<LearningSnapshot["unit"], "activities"> & {
    activities: Omit<LearningSnapshot["unit"]["activities"][number], "hints">[];
  };
  assessment: Omit<LearningSnapshot["assessment"], "transfer"> & {
    transfer: Omit<
      LearningSnapshot["assessment"]["transfer"],
      "reference" | "fields"
    > & {
      fields: {
        id: z.infer<typeof answerKey>;
        label: string;
        type: "number" | "text";
      }[];
    };
  };
  helps: { id: string; label: string }[];
  caseData: z.infer<typeof caseSchema> | null;
  strategies: {
    window: string;
    strategy: string;
    grossBps: number;
    tradedMultiple: number;
  }[];
  information: Record<string, string>[];
  experimentDataset: ExperimentDataset | null;
};
export type HelpRecord = {
  id: string;
  helpId: string;
  content: string;
  kind: "hint" | "reference";
  createdAt: string;
};
export type Calculation = {
  parameters: LearningDraft["parameters"];
  rows: {
    strategy: string;
    grossBps: number;
    tradedMultiple: number;
    costBps: number;
    netBps: number;
  }[];
  rulesVersion: string;
};
export type RunRecord = { id: string; createdAt: string; result: Calculation };
export type Submission = {
  id: string;
  stage: "start" | "practice" | "transfer";
  createdAt: string;
  draft: LearningDraft;
  numericChecks: { field: string; correct: boolean }[];
  calculation: Calculation | null;
  assistance: {
    helpIds: string[];
    externalHelp: boolean;
    previousSubmissions: number;
    scope: string;
    tutorUses?: {
      id: string;
      sessionId: string;
      intent: "explain" | "hint" | "review" | "demonstrate";
    }[];
  };
  explanationReview: "not_reviewed";
};
export type SelfReview = {
  id: string;
  submissionId: string;
  criterionId: string;
  level: number;
  basis: string;
  supersedesId: string | null;
  createdAt: string;
  kind: "self_review";
};
export type LearningEntry = {
  learningSummary?: {
    subtitle: string;
    domain: string;
    outcomes: string[];
    preview: string;
    minutes: { min: number; max: number };
  };
  path?: z.infer<typeof pathReferenceSchema> | null;
  submittedStages?: ("start" | "practice" | "transfer")[];
  id: string;
  unitId: UnitId;
  unitVersion: string;
  title: string;
  revision: number;
  archived: boolean;
  stage: LearningDraft["stage"];
  createdAt: string;
  updatedAt: string;
  submissions: number;
  resumeNote: string;
  resumeNoteTruncated: boolean;
  goalLabel: string | null;
  goalLabelTruncated: boolean;
};
export type GoalReference = {
  id: string;
  topic: string;
  outcome: string;
  fingerprint: string;
};
export type LearningDetail = LearningEntry & {
  content: PublicContent;
  snapshotHash: string;
  goal: GoalReference | null;
  draft: LearningDraft;
  help: HelpRecord[];
  runs: RunRecord[];
  codeRuns: ExperimentRecord[];
  submissionsList: Submission[];
  selfReviews: SelfReview[];
  previousSubmissions: number;
  previousHelpIds: string[];
  tutorCount: number;
};
export type LearningCatalog = {
  entries: LearningEntry[];
  units: {
    id: UnitId;
    version: string;
    title: string;
    subtitle: string;
    domain: string;
    goals: string[];
  }[];
  currentGoal: GoalReference | null;
};
export type LearningResult = {
  id: string;
  revision: number;
  archived: boolean;
  recordId?: string;
};
