import { pool } from "@/lib/db";
import { readFile } from "node:fs/promises";
export const dynamic = "force-dynamic";
export async function GET() {
  const headers = {
    "Cache-Control": "no-store",
    "X-Learning-Center": "local-v1",
  };
  try {
    await pool.query("SELECT 1");
    const testing = process.env.LEARNING_E2E === "1";
    const manifestPath = testing
      ? ".runtime-assets-test/manifest.json"
      : ".runtime-assets/manifest.json";
    const manifest = JSON.parse(
      await readFile(/*turbopackIgnore: true*/ manifestPath, "utf8"),
    );
    if (process.env.VERCEL === "1") {
      if (manifest.version !== "experiment-runtime-v1" || !manifest.digest) {
        throw Error("Runtime manifest not ready");
      }
      return Response.json(
        { service: "learning-center", ready: true, mode: "serverless" },
        { headers },
      );
    }
    const runtime = await fetch(
      `http://127.0.0.1:${testing ? 3228 : 3227}/health`,
      { signal: AbortSignal.timeout(2000), cache: "no-store" },
    );
    const state = await runtime.json();
    if (
      !runtime.ok ||
      runtime.headers.get("X-Learning-Runtime") !== "local-v1" ||
      state.service !== "learning-experiment" ||
      state.digest !== manifest.digest
    )
      throw Error("Runtime not ready");
    return Response.json(
      { service: "learning-center", ready: true },
      { headers },
    );
  } catch {
    return Response.json(
      { service: "learning-center", ready: false },
      { status: 503, headers },
    );
  }
}
