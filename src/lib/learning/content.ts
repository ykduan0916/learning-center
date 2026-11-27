import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { z } from "zod";
import { ProfileError } from "../errors";
import { publicUnitIds, unitIds } from "./units";
import {
  publishedLesson,
  publishedLessons,
} from "../content-pipeline/published";
import { readCoursePackage, curriculumSnapshots } from "../curriculum/content";
import { withCurrentLesson } from "./lesson-revisions";
import { getUnitExperimentDataset } from "../experiment/datasets";
import {
  unitIdSchema,
  sourceUnitSchema,
  assessmentSchema,
  datasetSchema,
  materialSchema,
  caseSchema,
  snapshotSchema,
  type LearningSnapshot,
  type PublicContent,
  type LearningDraft,
  type Calculation,
} from "./schema";
export const contentHash = (s: LearningSnapshot) =>
  createHash("sha256").update(JSON.stringify(s)).digest("hex");
export async function loadLearningContent(
  input: string,
): Promise<LearningSnapshot> {
  const parsed = unitIdSchema.safeParse(input);
  if (!parsed.success)
    throw new ProfileError(404, "UNIT_NOT_FOUND", "没有找到这个学习单元。");
  if (!unitIds.some((id) => id === parsed.data)) {
    const published = await publishedLesson(parsed.data) ?? (await readCoursePackage(parsed.data))?.snapshot;
    if (!published)
      throw new ProfileError(
        404,
        "UNIT_NOT_FOUND",
        "没有找到已发布的学习单元。",
      );
    publicContent(published);
    return published;
  }
  if (publicUnitIds.some((id) => id === parsed.data)) {
    const snapshot = snapshotSchema.parse(
      JSON.parse(
        await readFile(`content/library/v1/${parsed.data}.json`, "utf8"),
      ),
    );
    if (snapshot.unit.id !== parsed.data)
      throw Error("Teaching unit identity mismatch");
    publicContent(snapshot);
    return withCurrentLesson(snapshot);
  }
  const root = `content/samples/v1/${parsed.data}`;
  const json = async (path: string) => JSON.parse(await readFile(path, "utf8"));
  const [unit, assessment, dataset, lesson, catalog] = await Promise.all([
    json(`${root}/unit.json`).then((v) => sourceUnitSchema.parse(v)),
    json(`${root}/assessment.json`).then((v) => assessmentSchema.parse(v)),
    json(`${root}/dataset.json`).then((v) => datasetSchema.parse(v)),
    readFile(`${root}/lesson.md`, "utf8"),
    json("content/samples/v1/materials.json").then((v) =>
      z.object({ materials: z.array(materialSchema) }).parse(v),
    ),
  ]);
  const files: Record<string, string> = {};
  for (const file of dataset.files) {
    if (!["strategies.csv", "information.csv", "case.json"].includes(file.path))
      throw Error("Unsupported teaching data file");
    const text = await readFile(`${root}/${file.path}`, "utf8");
    if (createHash("sha256").update(text).digest("hex") !== file.sha256)
      throw Error("Teaching data checksum mismatch");
    files[file.path] = text;
  }
  const materials = unit.materials.map((ref) => {
    const material = catalog.materials.find(
      (m) => m.id === ref.id && m.version === ref.version,
    );
    if (!material) throw Error("Teaching material version missing");
    return material;
  });
  if (
    unit.activities[0].evaluation.id !== assessment.id ||
    unit.activities[0].evaluation.version !== assessment.version
  )
    throw Error("Assessment version mismatch");
  const snapshot = snapshotSchema.parse({
    unit,
    assessment,
    dataset,
    lesson,
    materials,
    files,
    rulesVersion: "fixed-learning-v1",
  });
  publicContent(snapshot); // Validate the parsed input data before registering a version.
  return withCurrentLesson(snapshot);
}
export async function availableLearningContent() {
  const all = [...(await Promise.all(unitIds.map(loadLearningContent))), ...(await curriculumSnapshots()), ...(await publishedLessons())];
  return [...new Map(all.map(s=>[s.unit.id,s])).values()];
}
function csv(text: string) {
  const rows = text
      .trim()
      .split(/\r?\n/)
      .map((r) => r.split(",")),
    headers = rows.shift()!;
  return rows.map((row) =>
    Object.fromEntries(headers.map((h, i) => [h, row[i] ?? ""])),
  );
}
export function publicContent(s: LearningSnapshot): PublicContent {
  const { files, unit, assessment, ...publicFields } = s;
  const { activities, ...unitFields } = unit;
  const { transfer, ...assessmentFields } = assessment;
  const { reference: _, fields, ...transferFields } = transfer;
  const strategies = files["strategies.csv"]
    ? csv(files["strategies.csv"]).map((r) => ({
        window: r.window,
        strategy: r.strategy,
        grossBps: Number(r.gross_pnl_bps),
        tradedMultiple: Number(r.traded_notional_multiple),
      }))
    : [];
  if (
    strategies.some(
      (r) =>
        ![r.grossBps, r.tradedMultiple].every(Number.isFinite) ||
        r.tradedMultiple < 0,
    )
  )
    throw Error("Invalid fixed data");
  return {
    ...publicFields,
    unit: {
      ...unitFields,
      activities: activities.map(({ hints: _, ...a }) => a),
    },
    assessment: {
      ...assessmentFields,
      transfer: {
        ...transferFields,
        fields: fields.map(({ id, label, type }) => ({ id, label, type })),
      },
    },
    helps: [
      ...activities[0].hints.map((h, i) => ({
        id: h.id,
        label:
          h.kind === "reference" ? "查看练习参考思路" : `查看提示 ${i + 1}`,
      })),
      { id: "transfer-reference", label: "查看参考思路" },
    ],
    strategies,
    experimentDataset:
      unit.id === "quant-cost" && files["strategies.csv"]
        ? {
            id: s.dataset.id,
            version: s.dataset.version,
            filename: "strategies.csv",
            sha256: createHash("sha256")
              .update(files["strategies.csv"])
              .digest("hex"),
            csv: files["strategies.csv"],
          }
        : getUnitExperimentDataset(unit.id),
    information: files["information.csv"] ? csv(files["information.csv"]) : [],
    caseData: files["case.json"]
      ? caseSchema.parse(JSON.parse(files["case.json"]))
      : null,
  };
}
export function revealHelp(s: LearningSnapshot, id: string) {
  if (id === "transfer-reference")
    return {
      content: s.assessment.transfer.reference,
      kind: "reference" as const,
    };
  const found = s.unit.activities[0].hints.find((h) => h.id === id);
  if (!found)
    throw new ProfileError(400, "UNKNOWN_HELP", "这个提示不属于当前活动版本。");
  return { content: found.text, kind: found.kind ?? ("hint" as const) };
}
export function calculateSaved(
  s: LearningSnapshot,
  p: LearningDraft["parameters"],
): Calculation {
  if (s.unit.id !== "quant-cost")
    throw new ProfileError(
      400,
      "NO_CALCULATION",
      "这个单元使用情境判断，不运行数值实验。",
    );
  const rows = publicContent(s)
    .strategies.filter((r) => r.window === p.window)
    .map(({ strategy, grossBps, tradedMultiple }) => ({
      strategy,
      grossBps,
      tradedMultiple,
      costBps: tradedMultiple * (p.fee + p.slippage),
      netBps: grossBps - tradedMultiple * (p.fee + p.slippage),
    }));
  if (rows.length !== 2) throw Error("Missing calculation input");
  return { parameters: p, rows, rulesVersion: s.rulesVersion };
}
export function validateDraft(s: LearningSnapshot, d: LearningDraft) {
  const hasCodeDataset =
    s.unit.id === "quant-cost" || Boolean(getUnitExperimentDataset(s.unit.id));
  if (!hasCodeDataset && d.code)
    throw new ProfileError(400, "NO_CODE_ACTIVITY", "这个单元不包含代码实验。");
  const allowed = new Set([
    "baseline",
    "prediction",
    "interpretation",
    ...s.assessment.transfer.fields.map((f) => f.id),
  ]);
  if (Object.keys(d.answers).some((k) => !allowed.has(k)))
    throw new ProfileError(400, "INVALID_ANSWERS", "作答字段与当前单元不符。");
  if (s.unit.id !== "sales-discovery" && d.selectedEvidence.length)
    throw new ProfileError(400, "INVALID_EVIDENCE", "资料编号与当前单元不符。");
}
export function evaluateSubmission(
  s: LearningSnapshot,
  stage: "start" | "practice" | "transfer",
  d: LearningDraft,
) {
  validateDraft(s, d);
  const required =
    stage === "start"
      ? [{ id: "baseline" as const, label: "现在的想法", type: "text" }]
      : stage === "practice"
        ? [{ id: "interpretation" as const, label: "判断的解释", type: "text" }]
        : s.assessment.transfer.fields;
  for (const f of required) {
    const value = d.answers[f.id];
    if (
      !value?.trim() ||
      (f.type === "number" && !Number.isFinite(Number(value)))
    )
      throw new ProfileError(
        400,
        "INCOMPLETE_ANSWER",
        `请先填写“${f.label}”，当前草稿仍保留。`,
      );
  }
  if (
    stage === "practice" &&
    s.unit.id === "sales-discovery" &&
    d.selectedEvidence.length !== 2
  )
    throw new ProfileError(
      400,
      "EVIDENCE_COUNT",
      "请选出两条资料，再记录判断。",
    );
  return stage !== "transfer"
    ? []
    : s.assessment.transfer.fields
        .filter((f) => f.type === "number")
        .map((f) => {
          if (f.expected === undefined || f.tolerance === undefined)
            throw Error("Numeric rule missing");
          return {
            field: f.id,
            correct:
              Math.abs(Number(d.answers[f.id]) - f.expected) <= f.tolerance,
          };
        });
}
