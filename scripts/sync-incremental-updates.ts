import { Pool } from "pg";
import {
  listDeltaPatches,
  purgeLegacyReviewNoise,
  syncIncrementalSources,
} from "../src/lib/content-pipeline/incremental";

const args = process.argv.slice(2);
const getArg = (prefix: string) =>
  args.find((a) => a.startsWith(prefix))?.slice(prefix.length);

const tier = (getArg("--tier=") as "core" | "all" | undefined) ?? "core";
const domainId = getArg("--domain=");
const sourceId = getArg("--source=");
const maxSources = Number(getArg("--max-sources=") || 12);
const maxItemsPerSource = Number(getArg("--max-items=") || 4);
const forceDue = args.includes("--force");
const purgeLegacyNoise = args.includes("--purge-legacy-noise");
const enableLlm = !args.includes("--no-llm");
const useCloud = args.includes("--cloud");

const connStr = useCloud
  ? process.env.CLOUD_DATABASE_URL
  : process.env.DATABASE_URL;

if (!connStr) {
  console.error(
    useCloud
      ? "缺少 CLOUD_DATABASE_URL，跳过云端增量同步。"
      : "缺少 DATABASE_URL，无法执行增量同步。",
  );
  process.exit(useCloud ? 0 : 1);
}

const pool = new Pool({ connectionString: connStr });
try {
  if (purgeLegacyNoise) {
    const purged = await purgeLegacyReviewNoise("d74-scheduled-cleanup", pool);
    console.log("Purged legacy review drafts:", JSON.stringify(purged));
  }
  const result = await syncIncrementalSources(pool, {
    tier,
    domainId,
    sourceId,
    maxSources,
    maxItemsPerSource,
    forceDue,
    enableLlm,
  });
  console.log(JSON.stringify(result, null, 2));
  const published = await listDeltaPatches(pool, 15);
  console.log(
    "Recent published high-signal evolutions:",
    JSON.stringify(
      published.map((d) => ({
        source: d.source_id,
        tier: d.authority_tier,
        kind: d.change_kind,
        title: d.title,
        synthesizer: d.synthesizer,
      })),
      null,
      2,
    ),
  );
} finally {
  await pool.end();
}
