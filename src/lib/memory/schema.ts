import { z } from "zod";
const id = z.uuid();
export const categories = {
  blocker: "卡点",
  explanation: "有效解释",
  question: "未完成问题",
  next_step: "下一步",
  preference: "主题偏好",
} as const;
const category = z.enum([
  "blocker",
  "explanation",
  "question",
  "next_step",
  "preference",
]);
export const goalSchema = z
  .object({
    id,
    topic: z.string().max(500),
    outcome: z.string().max(2000),
    fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .strict();
const sourceBase = { id, recordedAt: z.iso.datetime() };
export const sourceSchema = z.discriminatedUnion("type", [
  z.object({ ...sourceBase, type: z.literal("user_statement") }).strict(),
  z
    .object({
      ...sourceBase,
      type: z.literal("note_reference"),
      nodeId: id,
      noteId: id,
      revision: z.number().int().positive(),
      locator: z.string().max(200),
    })
    .strict(),
]);
export const contentSchema = z
  .object({
    id,
    category,
    body: z.string().trim().min(1).max(4000),
    topic: z.string().trim().min(1).max(120),
    goalBinding: goalSchema.nullable(),
    source: sourceSchema,
    nature: z.enum(["self_report", "hypothesis"]),
    confirmation: z.enum(["pending", "confirmed"]),
    lifecycle: z.enum(["active", "inactive"]),
  })
  .strict();
export type MemoryContent = z.infer<typeof contentSchema>;
export type GoalBinding = z.infer<typeof goalSchema>;
export type MemorySource = z.infer<typeof sourceSchema>;
export type ReviewReason =
  "goal_changed" | "goal_missing" | "source_changed" | "source_missing";
export type MemoryRecord = MemoryContent & {
  revision: number;
  createdAt: string;
  updatedAt: string;
  confirmedAt: string | null;
  reviewReasons: ReviewReason[];
  currentGoal: GoalBinding | null;
  currentSource: { title: string; revision: number; noteId: string } | null;
  effective: boolean;
};
export type MemoryCatalog = {
  deletedIds: string[];
  records: MemoryRecord[];
  goal: GoalBinding | null;
  notes: { id: string; title: string; noteId: string; revision: number }[];
};
const sourceChoice = z.discriminatedUnion("type", [
  z.object({ type: z.literal("keep") }).strict(),
  z.object({ type: z.literal("user_statement") }).strict(),
  z
    .object({
      type: z.literal("note_reference"),
      nodeId: id,
      noteId: id,
      revision: z.number().int().positive(),
      locator: z.string().max(200),
    })
    .strict(),
]);
const goalChoice = z.discriminatedUnion("type", [
  z.object({ type: z.literal("keep") }).strict(),
  z.object({ type: z.literal("none") }).strict(),
  z
    .object({
      type: z.literal("current"),
      id,
      fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
    })
    .strict(),
]);
export const editSchema = contentSchema
  .omit({ source: true, goalBinding: true })
  .extend({ source: sourceChoice, goal: goalChoice })
  .strict();
export const draftEditSchema = editSchema.extend({
  body: z.string().max(4000),
  topic: z.string().max(120),
});
export type MemoryEdit = z.infer<typeof editSchema>;
export const packageSchema = z
  .object({
    format: z.literal("learning-center/memory"),
    version: z.literal(1),
    originScope: z.string().regex(/^[a-f0-9]{64}$/),
    exportedAt: z.iso.datetime(),
    records: z.array(contentSchema).max(1000),
  })
  .strict()
  .superRefine((v, c) => {
    if (new Set(v.records.map((r) => r.id)).size !== v.records.length)
      c.addIssue({ code: "custom", message: "重复记忆 ID" });
  });
export type MemoryPackage = z.infer<typeof packageSchema>;
export const operationSchema = z.discriminatedUnion("type", [
  z
    .object({
      type: z.literal("save"),
      revision: z.number().int().nonnegative(),
      data: editSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("delete"),
      id,
      revision: z.number().int().positive(),
    })
    .strict(),
  z.object({ type: z.literal("import"), package: packageSchema }).strict(),
]);
export const commandSchema = z
  .object({ requestId: id, operation: operationSchema })
  .strict();
export type MemoryOperation = z.infer<typeof operationSchema>;
export type MemoryCommand = z.infer<typeof commandSchema>;
export type MemoryResult = {
  id?: string;
  revision?: number;
  deleted?: boolean;
  added?: number;
  skipped?: number;
};
export const contextSchema = z.union([
  z.object({ topic: z.string().trim().min(1).max(120) }).strict(),
  z
    .object({ goalId: id, fingerprint: z.string().regex(/^[a-f0-9]{64}$/) })
    .strict(),
]);
