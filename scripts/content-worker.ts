import { pool } from "../src/lib/db";
import { contentCycle } from "../src/lib/content-pipeline/worker";
import { syncIncrementalSources } from "../src/lib/content-pipeline/incremental";
import { writeFile, rename } from "node:fs/promises";
if (
  process.env.LEARNING_E2E === "1" ||
  !process.env.DATABASE_URL ||
  /^learning_(test|e2e|restore|upgrade)_/.test(
    new URL(process.env.DATABASE_URL).pathname.slice(1),
  )
)
  throw Error(
    "Background content processing is disabled for test environments",
  );
let status = "waiting";
let writing = Promise.resolve();
function heartbeat() {
  writing = writing
    .then(async () => {
      const path = ".runtime/content-worker-status.json";
      await writeFile(
        `${path}.${process.pid}.tmp`,
        JSON.stringify({ status, lastSeen: new Date().toISOString() }),
        { mode: 0o600 },
      );
      await rename(`${path}.${process.pid}.tmp`, path);
    })
    .catch(() => {
      console.error("知识更新运行状态未能保存。");
    });
  return writing;
}
const heartbeatTimer = setInterval(() => void heartbeat(), 15000);
async function tick() {
  status = "working";
  await heartbeat();
  try {
    const inc = await syncIncrementalSources(pool, {
      tier: "core",
      maxSources: 6,
      maxItemsPerSource: 4,
      forceDue: false,
      enableLlm: true,
    });
    if (inc.checkedSources || inc.createdPatches)
      console.log("增量权威来源更新", JSON.stringify({
        checkedSources: inc.checkedSources,
        newItems: inc.newItems,
        createdPatches: inc.createdPatches,
      }));
    const result = await contentCycle(pool);
    status = "waiting";
    if (result.checked || result.generated)
      console.log("公开内容更新", JSON.stringify(result));
  } catch (e) {
    status = "failed";
    console.error("公开内容处理未完成", e instanceof Error ? e.name : "Error");
  }
  await heartbeat();
}
try {
  do {
    await tick();
    if (process.argv.includes("--once")) break;
    await new Promise((resolve) => setTimeout(resolve, 30000));
  } while (true);
} finally {
  clearInterval(heartbeatTimer);
  status = "unavailable";
  await heartbeat();
  await pool.end();
}
