import { readFile } from "node:fs/promises";
import type { LearningSnapshot, UnitId } from "./schema";

// New reading content gets a new snapshot identity. The original files and
// snapshots stay immutable; assessment, dataset and assistance versions stay put.
const revisions: Record<UnitId, string> = {
  "entity-identity": "1.1.0",
  "agent-boundary": "1.1.0",
  "data-grain": "1.1.0",
  "plan-cardinality": "1.1.0",
  "point-in-time": "1.1.0",
  "valuation-cashflow": "1.1.0",
  "demand-evidence": "1.1.0",
  "marketing-incrementality": "1.1.0",
  "research-question": "1.1.0",
  "negotiation-interests": "1.1.0",
  "quant-cost": "1.1.0",
  "sales-discovery": "1.1.0",
};
export const currentLessonVersion = (id: UnitId) => revisions[id];
export async function withCurrentLesson(snapshot: LearningSnapshot) {
  const version = revisions[snapshot.unit.id];
  const lesson = await readFile(
    `content/lessons/${version}/${snapshot.unit.id}.md`,
    "utf8",
  );
  if (!lesson.trim().startsWith("# "))
    throw Error("Teaching revision is missing its lesson");
  return { ...snapshot, unit: { ...snapshot.unit, version }, lesson };
}
