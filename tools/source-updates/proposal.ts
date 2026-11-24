import { z } from "zod";
const hash = z.string().regex(/^[a-f0-9]{64}$/);
export const editableFields = [
  "title",
  "sourceVersion",
  "language",
  "access",
  "summary",
  "startingPoint",
  "prerequisites",
  "practice",
  "limits",
] as const;
export type EditableField = (typeof editableFields)[number];
const string = z.string().trim().min(1).max(1000);
const patchSchema = z
  .object(
    Object.fromEntries(
      editableFields.map((f) => [f, string.optional()]),
    ) as Record<EditableField, z.ZodOptional<typeof string>>,
  )
  .strict()
  .refine((p) => Object.keys(p).length > 0, "EMPTY_PATCH");
export const proposalSchema = z
  .object({
    format: z.literal(1),
    packageId: z.string(),
    packageHash: hash,
    changes: z
      .array(
        z
          .object({
            id: z.string(),
            evidenceHash: hash,
            reviewed: z.literal(true),
            note: z.string().trim().min(8).max(1000),
            patch: patchSchema,
          })
          .strict(),
      )
      .min(1)
      .max(12),
  })
  .strict();
export type Proposal = z.infer<typeof proposalSchema>;
