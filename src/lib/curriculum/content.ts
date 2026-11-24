import { readFile } from "node:fs/promises";
import { z } from "zod";
import { snapshotSchema, type LearningSnapshot } from "../learning/schema";
import { curriculum, lessonLocation } from "./catalog";
export const entryCheckSchema = z.object({
  question: z.string(),
  options: z.array(z.string()).length(3),
  correctIndex: z.number().int().min(0).max(2),
  explanation: z.string(),
});
export const coursePackageSchema = z.object({
  snapshot: snapshotSchema,
  entryCheck: entryCheckSchema,
  concepts: z.array(z.string()).min(2),
  review: z.object({
    status: z.literal("editor-reviewed"),
    note: z.string(),
    reviewedAt: z.string(),
    sourceHashes: z.record(z.string(), z.string()),
    sourceUrls: z.record(z.string(), z.string()),
    contractHash: z.string(),
  }),
});
export type CoursePackage = z.infer<typeof coursePackageSchema>;
const coursePackageMemoryCache = new Map<
  string,
  { raw: string; pack: CoursePackage }
>();

export async function readCoursePackage(
  id: string,
): Promise<CoursePackage | null> {
  if (!lessonLocation(id)) return null;
  try {
    const raw = await readFile(`content/curriculum/v1/lessons/${id}.json`, "utf8");
    const cached = coursePackageMemoryCache.get(id);
    if (cached && cached.raw === raw) {
      return cached.pack;
    }
    const pack = coursePackageSchema.parse(JSON.parse(raw));
    if (pack.snapshot.unit.id !== id) throw Error("COURSE_CONTENT_ID_MISMATCH");
    coursePackageMemoryCache.set(id, { raw, pack });
    return pack;
  } catch (e) {
    if (e && typeof e === "object" && "code" in e && e.code === "ENOENT")
      return null;
    throw e;
  }
}
export async function curriculumSnapshots(): Promise<LearningSnapshot[]> {
  const packs = await Promise.all(
    curriculum.courses.flatMap((c) =>
      c.lessons.map((l) => readCoursePackage(l.id)),
    ),
  );
  return packs.flatMap((p) => (p ? [p.snapshot] : []));
}
