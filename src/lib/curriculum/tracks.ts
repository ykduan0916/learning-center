import { z } from "zod";
import raw from "../../../content/curriculum/v1/tracks.json" with { type: "json" };
import { curriculum, type Course } from "./catalog";
import { contentDomains } from "../content-pipeline/domains";

const slug = z.string().regex(/^[a-z][a-z0-9-]+$/);
export const curriculumTracks = z
  .object({
    version: z.string(),
    tracks: z.array(
      z.object({
        id: slug,
        domainId: slug,
        title: z.string().min(1),
        courseIds: z.array(slug),
        scope: z.string().min(1),
      }),
    ),
  })
  .parse(raw).tracks;
export type CurriculumTrack = (typeof curriculumTracks)[number];
export const tracksInDomain = (domain: string) =>
  curriculumTracks.filter((t) => t.domainId === domain);
export const trackById = (id: string) =>
  curriculumTracks.find((t) => t.id === id);
export const courseTrack = (course: Course) =>
  course.trackId ? trackById(course.trackId) : undefined;
export function validateTracks() {
  const ids = new Set(curriculumTracks.map((t) => t.id));
  if (ids.size !== curriculumTracks.length) throw Error("DUPLICATE_TRACK");
  const assigned = new Set<string>();
  for (const t of curriculumTracks) {
    if (!contentDomains.some((d) => d.id === t.domainId))
      throw Error("UNKNOWN_TRACK_DOMAIN");
    for (const id of t.courseIds) {
      const c = curriculum.courses.find((c) => c.id === id);
      if (
        !c ||
        c.domainId !== t.domainId ||
        c.trackId !== t.id ||
        assigned.has(id)
      )
        throw Error("TRACK_COURSE_MISMATCH");
      assigned.add(id);
    }
  }
  if (assigned.size !== curriculum.courses.length)
    throw Error("UNASSIGNED_COURSE");
  return {
    tracks: ids.size,
    withCourses: curriculumTracks.filter((t) => t.courseIds.length).length,
  };
}
validateTracks();
