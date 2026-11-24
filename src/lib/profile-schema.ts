import { z } from "zod";
const shortText = z.string().trim().max(1000);
const coreProfileSchema = z
  .object({
    entry: z.enum(["goal", "materials", "explore"]).nullable(),
    background: shortText,
    motives: z
      .array(z.enum(["work", "future", "interest", "organize", "unknown"]))
      .max(5)
      .refine((v) => new Set(v).size === v.length),
    goal: z
      .object({
        id: z.string().uuid().nullable(),
        topic: z.string().trim().max(200),
        outcome: shortText,
        familiarity: z.enum(["new", "read", "used", "deeper"]).nullable(),
      })
      .strict(),
    weeklyMinutes: z.number().int().min(0).max(10080).nullable(),
    sessionStyle: z.enum(["short", "focused", "flexible"]).nullable(),
    materials: z.enum(["own", "provided", "both"]).nullable(),
    conditions: shortText,
  })
  .strict();
export const profileSchema = coreProfileSchema
  .extend({
    workExperience: z
      .enum(["starting", "1-3", "3-5", "5-10", "10+"])
      .nullable(),
    learningMode: z.enum(["light", "structured", "organize"]).nullable(),
    learningIntent: shortText,
    onboardingStep: z.number().int().min(0).max(3),
    onboardingCompleted: z.boolean(),
  })
  .superRefine((p, ctx) => {
    if (p.learningMode !== null && p.learningIntent !== "")
      ctx.addIssue({
        code: "custom",
        path: ["learningIntent"],
        message: "选择使用方式或填写自己的想法。",
      });
    if (p.onboardingCompleted && p.onboardingStep !== 3)
      ctx.addIssue({
        code: "custom",
        path: ["onboardingStep"],
        message: "请先核对起点。",
      });
  });
export const writeSchema = z
  .object({
    revision: z.number().int().min(0),
    requestId: z.string().uuid(),
    profile: profileSchema,
  })
  .strict();
const exportFields = {
  format: z.literal("learning-center/profile"),
  exportedAt: z.string().datetime(),
};
export const exportSchema = z
  .discriminatedUnion("version", [
    z
      .object({
        ...exportFields,
        version: z.literal(2),
        profile: profileSchema,
      })
      .strict(),
    z
      .object({
        ...exportFields,
        version: z.literal(1),
        profile: coreProfileSchema.extend({
          entry: z.enum(["goal", "materials", "explore"]),
        }),
      })
      .strict(),
  ])
  .transform((data) =>
    data.version === 1
      ? {
          ...data,
          version: 2 as const,
          profile: {
            ...data.profile,
            workExperience: null,
            learningMode: null,
            learningIntent: "",
            onboardingStep: 3,
            onboardingCompleted: true,
          },
        }
      : data,
  );
export type LearnerProfile = z.infer<typeof profileSchema>;
export type ProfileRecord = {
  profile: LearnerProfile;
  revision: number;
  updatedAt: string | null;
};
export const emptyProfile: LearnerProfile = {
  entry: null,
  background: "",
  motives: [],
  goal: { id: null, topic: "", outcome: "", familiarity: null },
  weeklyMinutes: null,
  sessionStyle: null,
  materials: null,
  conditions: "",
  workExperience: null,
  learningMode: null,
  learningIntent: "",
  onboardingStep: 0,
  onboardingCompleted: false,
};
