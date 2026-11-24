import { z } from "zod";
import { readFile } from "node:fs/promises";
const value = z.string().min(1).max(1000);
export const publicCatalogSchema = z
  .object({
    version: z.literal(1),
    checkedAt: z.iso.date(),
    reviewStatus: value,
    materials: z
      .array(
        z
          .object({
            id: z.string().regex(/^[a-z0-9-]+$/),
            domain: value,
            title: value,
            publisher: value,
            url: z.url().refine((s) => s.startsWith("https://")),
            sourceVersion: value,
            language: value,
            access: value,
            coverage: z.enum(["editorial_card", "metadata_only"]),
            summary: value,
            startingPoint: value,
            prerequisites: value,
            practice: value,
            limits: value,
            checkedAt: z.iso.date().optional(),
          })
          .strict(),
      )
      .max(100),
  })
  .strict();

export type PublicCatalog = z.infer<typeof publicCatalogSchema>;
export type PublicMaterial = PublicCatalog["materials"][number];
export async function loadPublicCatalog(
  path = "content/recommendation/materials-v1.json",
) {
  return publicCatalogSchema.parse(
    JSON.parse(await readFile(/*turbopackIgnore: true*/ path, "utf8")),
  );
}
