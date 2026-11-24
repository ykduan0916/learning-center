import { z } from "zod";
export const experimentLanguageSchema = z.enum(["sql", "python"]);
export const environmentIds = {
  sql: "duckdb-wasm-1.32.0-eh-v1",
  python: "pyodide-314.0.7-stdlib-v1",
} as const;
export const codeDraftSchema = z
  .object({
    language: experimentLanguageSchema,
    sql: z.string().max(20000),
    python: z.string().max(20000),
  })
  .strict();
const tableOutput = z
  .object({
    kind: z.literal("table"),
    fields: z.array(z.string().max(1000)).max(100),
    rows: z.array(z.array(z.string().max(60000).nullable()).max(100)).max(100),
    truncated: z.boolean(),
  })
  .strict()
  .refine((v) => v.rows.every((row) => row.length === v.fields.length));
const textOutput = z
  .object({
    kind: z.literal("text"),
    text: z.string().max(60000),
    truncated: z.boolean(),
  })
  .strict();
export const experimentOutputSchema = z
  .union([tableOutput, textOutput])
  .refine(
    (v) => new TextEncoder().encode(JSON.stringify(v)).byteLength <= 65536,
    "输出超过64KiB",
  );
export const experimentPayloadSchema = z
  .object({
    executionId: z.string().uuid(),
    language: experimentLanguageSchema,
    environmentId: z.enum([environmentIds.sql, environmentIds.python]),
    code: z.string().min(1).max(20000),
    datasetHash: z.string().regex(/^[a-f0-9]{64}$/),
    status: z.enum(["completed", "failed", "stopped", "timed_out"]),
    output: experimentOutputSchema.nullable(),
    message: z.string().max(4000),
    elapsedMs: z.number().finite().min(0).max(60000),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (environmentIds[v.language] !== v.environmentId)
      ctx.addIssue({ code: "custom", message: "运行环境与语言不符" });
    if (v.status === "completed" ? !v.output : v.output !== null)
      ctx.addIssue({ code: "custom", message: "输出与结束状态不符" });
    if (v.output && v.output.kind !== (v.language === "sql" ? "table" : "text"))
      ctx.addIssue({ code: "custom", message: "输出类型与语言不符" });
  });
export type CodeDraft = z.infer<typeof codeDraftSchema>;
export type ExperimentPayload = z.infer<typeof experimentPayloadSchema>;
export type ExperimentOutput = z.infer<typeof experimentOutputSchema>;
export type ExperimentDataset = {
  id: string;
  version: string;
  filename: "strategies.csv";
  sha256: string;
  csv: string;
};
export type ExperimentRecord = {
  id: string;
  executionId: string;
  createdAt: string;
  report: ExperimentPayload;
  dataset: Omit<ExperimentDataset, "csv">;
  provenance: "client_reported";
  codeHash: string;
};
