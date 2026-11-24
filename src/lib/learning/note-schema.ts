import { z } from "zod";
export const noteItemSchema = z
  .object({
    kind: z.enum(["submission", "calculation", "code"]),
    id: z.string().uuid(),
    sourceId: z.string().uuid(),
  })
  .strict();
export const learningNoteCommandSchema = z
  .object({
    requestId: z.string().uuid(),
    nodeId: z.string().uuid(),
    noteId: z.string().uuid(),
    domainId: z.string().uuid(),
    title: z.string().trim().min(1, "请填写笔记标题。").max(160),
    formatVersion: z.literal(1),
    items: z
      .array(noteItemSchema)
      .min(1, "请至少选择一条已保存成果。")
      .max(12)
      .refine(
        (items) =>
          new Set(items.map((i) => `${i.kind}:${i.id}`)).size === items.length,
        "选择的成果重复。",
      )
      .refine(
        (items) => new Set(items.map((i) => i.sourceId)).size === items.length,
        "来源ID重复。",
      ),
  })
  .strict();
export const learningNoteRequestSchema = z
  .object({
    mode: z.enum(["preview", "create"]),
    command: learningNoteCommandSchema,
  })
  .strict();
export type LearningNoteCommand = z.infer<typeof learningNoteCommandSchema>;
export type LearningNoteItem = z.infer<typeof noteItemSchema>;
