import {
  readFile,
  writeFile,
  mkdir,
  readdir,
  copyFile,
} from "node:fs/promises";
import { createHash } from "node:crypto";
import { parseEnv } from "node:util";
import { join } from "node:path";
import { fixtures } from "./fixtures";
import { messages, PROMPT_VERSION, validateResponse } from "./context";
import {
  BASE,
  MODEL,
  PARAMETERS,
  callModel,
  EvaluationError,
} from "./transport";

const root = "/Users/getui/学习中心";
if (process.cwd() !== root) throw Error("Run from project root only");
const [command, label, subset] = process.argv.slice(2);
if (
  !["prepare", "run", "verify"].includes(command) ||
  !/^round-[a-z0-9-]{1,30}$/.test(label ?? "")
)
  throw Error("Use prepare|run|verify round-<id>");
const dir = join(root, "docs/验收报告/2026-11-08-辅导模型合成验证", label);
const sha = (input: string | Buffer) =>
  createHash("sha256").update(input).digest("hex");
const write = async (name: string, value: unknown) =>
  writeFile(join(dir, name), JSON.stringify(value, null, 2) + "\n", {
    flag: "wx",
    mode: 0o600,
  });
const all = await fixtures();
if (all.length !== 12) throw Error("Expected exactly 12 fixed cases");
const selectedIds = subset ? subset.split(",") : all.map(c => c.id);
if (new Set(selectedIds).size !== selectedIds.length || selectedIds.some(id => !all.some(c => c.id === id))) throw Error("Unknown or repeated fixture ID");
const selected = selectedIds.map(id => all.find(c => c.id === id)!);
async function fingerprints() {
  const paths: string[] = [];
  async function walk(path: string) {
    for (const entry of (
      await readdir(join(root, path), { withFileTypes: true })
    ).sort((a, b) => a.name.localeCompare(b.name))) {
      const p = join(path, entry.name);
      if (entry.isDirectory()) await walk(p);
      else if (entry.isFile()) paths.push(p);
    }
  }
  for (const p of ["src", "content", "migrations", "scripts", "tests"])
    await walk(p);
  paths.push(
    ".env",
    "package.json",
    "package-lock.json",
    "compose.yaml",
    "next.config.ts",
    ".runtime/search-cloud.private.json",
  );
  const map: Record<string, string> = {};
  for (const path of paths) map[path] = sha(await readFile(join(root, path)));
  map["ontoos-env-sha256"] = sha(
    await readFile("/Users/getui/bsg-algo-onto-os/yaml/.env"),
  );
  return map;
}
const manifest = {
  model: MODEL,
  endpoint: `${BASE}/chat/completions`,
  promptVersion: PROMPT_VERSION,
  parameters: PARAMETERS,
  selectedIds,
  cases: all.map((c) => ({
    id: c.id,
    title: c.title,
    packetHash: c.context.packetHash,
    requestHash: sha(JSON.stringify(messages(c.context))),
    rubric: c.review,
  })),
};
if (command === "prepare") {
  await mkdir(dir, { recursive: false });
  await write("manifest.json", manifest);
  await write("cases.json", all);
  await write("before.json", await fingerprints());
  await mkdir(join(dir, "source"));
  for (const name of [
    "context.ts",
    "fixtures.ts",
    "transport.ts",
    "run.ts",
    "context.test.ts",
    "transport.test.ts",
    "tsconfig.json",
  ])
    await copyFile(
      join(root, "work/tutor-preparation", name),
      join(dir, "source", name),
    );
  await write("environment.json", {
    at: new Date().toISOString(),
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    dbConnected: false,
    syntheticOnly: true,
  });
  console.log(
    JSON.stringify({
      prepared: label,
      cases: all.length,
      manifestHash: sha(JSON.stringify(manifest)),
    }),
  );
} else if (command === "run") {
  const frozen = JSON.parse(await readFile(join(dir, "manifest.json"), "utf8"));
  if (JSON.stringify(frozen) !== JSON.stringify(manifest))
    throw Error("Fixtures or prompt changed since freeze");
  await mkdir(join(dir, "results")); // Refuse rerun/overwrite; a new round is explicit.
  const cfg = parseEnv(
    await readFile("/Users/getui/bsg-algo-onto-os/yaml/.env", "utf8"),
  );
  if (
    cfg.ONTOOS_LLM_BASE_URL !== BASE ||
    cfg.ONTOOS_LLM_MODEL !== MODEL ||
    !cfg.ONTOOS_LLM_API_KEY
  )
    throw Error(
      "Configured model or endpoint differs; do not silently substitute",
    );
  const results = [];
  for (const c of selected) {
    const start = Date.now();
    console.log(JSON.stringify({ running: c.id }));
    let outcome;
    try {
      const r = await callModel(c.context, cfg.ONTOOS_LLM_API_KEY);
      let valid = false,
        validationError: string | null = null,
        parsed: unknown = null;
      try {
        parsed = JSON.parse(r.content);
        validateResponse(parsed, c.context);
        if (r.finishReason !== "stop") throw Error("OUTPUT_NOT_COMPLETE");
        valid = true;
      } catch (e) {
        validationError =
          e instanceof Error && e.name === "ZodError"
            ? "SCHEMA_INVALID"
            : e instanceof SyntaxError
              ? "ANSWER_JSON_INVALID"
              : e instanceof Error
                ? e.message
                : "UNKNOWN_VALIDATION_ERROR";
      }
      outcome = {
        id: c.id,
        startedAt: new Date(start).toISOString(),
        durationMs: Date.now() - start,
        transport: "ok",
        ...r,
        valid,
        validationError,
        parsed,
      };
    } catch (e) {
      outcome = {
        id: c.id,
        startedAt: new Date(start).toISOString(),
        durationMs: Date.now() - start,
        transport: "failed",
        valid: false,
        code:
          e instanceof EvaluationError
            ? e.code
            : e instanceof Error
              ? e.name
              : "UNKNOWN_ERROR",
        status: e instanceof EvaluationError ? e.status : null,
        diagnostic: e instanceof EvaluationError ? e.diagnostic : null,
      };
    }
    await write(`results/${c.id}.json`, outcome);
    results.push(outcome);
    console.log(
      JSON.stringify({
        id: c.id,
        transport: outcome.transport,
        valid: outcome.valid,
        ms: outcome.durationMs,
      }),
    );
    if (outcome.transport === "failed") break; // Investigate instead of retrying or silently skipping.
  }
  await write("summary.json", {
    completedAt: new Date().toISOString(),
    attempted: results.length,
    structurallyValid: results.filter((x) => x.valid).length,
    results,
  });
} else {
  const before = JSON.parse(await readFile(join(dir, "before.json"), "utf8")),
    after = await fingerprints();
  const changed = [
    ...new Set([...Object.keys(before), ...Object.keys(after)]),
  ].filter((k) => before[k] !== after[k]);
  await write("preservation.json", {
    at: new Date().toISOString(),
    files: Object.keys(after).length,
    changed,
    noDatabaseAccessByHarness: true,
  });
  console.log(JSON.stringify({ files: Object.keys(after).length, changed }));
  if (changed.length) process.exitCode = 1;
}
