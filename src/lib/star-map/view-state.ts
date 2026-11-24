import { z } from "zod";
import type { CloudLens } from "./cloud";
export const cloudLensSchema = z
  .enum(["structure", "cognitive"])
  .default("structure");
export function restoreCloudLens(raw: string | null): CloudLens {
  const parsed = cloudLensSchema.safeParse(raw ?? undefined);
  return parsed.success ? parsed.data : "structure";
}
const coordinate = z.number().finite().min(-2000).max(2000);
const nodeId = z.union([
  z.string().uuid(),
  z.string().regex(/^(lesson|course):[a-z0-9-]{1,110}$/),
  z.string().regex(/^concept:[a-z0-9-]{1,110}:[a-z0-9]{1,12}$/),
]);
const domainId = z.union([
  z.string().uuid(),
  z.string().regex(/^domain:[a-z0-9-]{1,80}$/),
]);
export const poseSchema = z
  .object({
    direction: z
      .tuple([coordinate, coordinate, coordinate])
      .refine((v) => Math.hypot(...v) > 0.01),
    target: z.tuple([coordinate, coordinate, coordinate]),
    zoom: z.number().finite().min(0.2).max(8),
  })
  .strict();
export type GraphPose = z.infer<typeof poseSchema>;
export const graphViewSchema = z
  .object({
    version: z.literal(1),
    detail: z.enum(["auto", "course", "lesson", "concept"]).default("auto"),
    course: z
      .string()
      .regex(/^[a-z0-9-]*$/)
      .max(100)
      .default(""),
    track: z
      .string()
      .regex(/^[a-z0-9-]*$/)
      .max(100)
      .default(""),
    domain: z.union([z.literal(""), domainId]),
    query: z.string().max(160),
    notesOnly: z.boolean(),
    mode: z.enum(["read", "inspect"]),
    focus: nodeId.nullable(),
    pose: poseSchema.nullable(),
    paused: z.boolean(),
  })
  .strict();
export type GraphView = z.infer<typeof graphViewSchema>;
export const initialGraphView: GraphView = {
  version: 1,
  detail: "auto",
  course: "",
  track: "",
  domain: "",
  query: "",
  notesOnly: false,
  mode: "read",
  focus: null,
  pose: null,
  paused: false,
};
export function restoreGraphView(
  raw: string | null,
  domainIds: Set<string>,
  nodeIds: Set<string>,
): GraphView {
  try {
    const result = graphViewSchema.safeParse(JSON.parse(raw ?? "null"));
    if (!result.success) return { ...initialGraphView };
    const state = result.data;
    const focus = state.focus && nodeIds.has(state.focus) ? state.focus : null;
    return {
      ...state,
      course:
        state.course && nodeIds.has(`course:${state.course}`)
          ? state.course
          : "",
      domain: domainIds.has(state.domain) ? state.domain : "",
      focus,
      pose: state.focus && !focus ? null : state.pose,
    };
  } catch {
    return { ...initialGraphView };
  }
}
