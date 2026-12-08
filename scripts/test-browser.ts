import { Pool } from "pg";
import { randomUUID, randomBytes } from "node:crypto";
import { writeFile, unlink } from "node:fs/promises";
import { spawn, spawnSync } from "node:child_process";
import { migrate } from "./migrate";
import { backup } from "./backup.mjs";
import { assertTestDatabase } from "../tests/database-cleanup";
const original = process.env.DATABASE_URL!;
const contentUpdatesOnly = process.argv.includes("--content-updates-only");
const restartDatabase = process.argv.includes("--restart-db");
const knowledgeOnly = process.argv.includes("--knowledge-only");
const memoryOnly = process.argv.includes("--memory-only");
const profileOnly = process.argv.includes("--profile-only");
const pathwaysOnly = process.argv.includes("--pathways-only");
const registrationOnly = process.argv.includes("--registration-only");
const passwordResetOnly = process.argv.includes("--password-reset-only");
const routesOnly = process.argv.includes("--routes-only");
const learningOnly = process.argv.includes("--learning-only");
const searchOnly = process.argv.includes("--search-only");
const experimentOnly = process.argv.includes("--experiment-only");
const tutorOnly = process.argv.includes("--tutor-only");
const recommendationOnly = process.argv.includes("--recommendation-only");
const starMapOnly = process.argv.includes("--star-map-only");
const publicStarMapOnly = process.argv.includes("--public-star-map-only");
const curriculumOnly = process.argv.includes("--curriculum-only");
const shellOnly = process.argv.includes("--shell-only");
const redesignOnly = process.argv.includes("--redesign-only");
const uiPhaseAOnly = process.argv.includes("--ui-phase-a-only");
const homeAvatarAdminOnly = process.argv.includes("--home-avatar-admin-only");
const flagshipLabsOnly = process.argv.includes("--flagship-labs-only");
const tutorBotOnly = process.argv.includes("--tutor-bot-only");
const d75Only = process.argv.includes("--d75-only");
const d76Only = process.argv.includes("--d76-only");
const d77Only = process.argv.includes("--d77-only");
const d78Only = process.argv.includes("--d78-only");
const d80Only = process.argv.includes("--d80-only");
const d81Only = process.argv.includes("--d81-only");
const d82Only = process.argv.includes("--d82-only");
const d83Only = process.argv.includes("--d83-only");
const d84Only = process.argv.includes("--d84-only");
const d85Only = process.argv.includes("--d85-only");
const d86Only = process.argv.includes("--d86-only");
const d87Only = process.argv.includes("--d87-only");
const d88Only = process.argv.includes("--d88-only");
const d89Only = process.argv.includes("--d89-only");
const suites = d89Only
  ? ["d89-living-island.spec.ts", "d88-world-map.spec.ts"]
  : d88Only
  ? ["d88-world-map.spec.ts"]
  : d87Only
  ? ["d87-lesson-guidance.spec.ts"]
  : d86Only
  ? ["d86-product-research.spec.ts"]
  : d85Only
  ? ["d85-law.spec.ts"]
  : d84Only
  ? ["d84-industrial.spec.ts"]
  : d83Only
  ? ["d83-research.spec.ts"]
  : d82Only
  ? ["d82-economics.spec.ts"]
  : d81Only
  ? ["d81-finance.spec.ts"]
  : d80Only
  ? ["d80-quantitative.spec.ts"]
  : d78Only
  ? ["d78-cloud-native.spec.ts"]
  : d77Only
  ? ["d77-data-analysis.spec.ts"]
  : d76Only
  ? ["d76-software-databases.spec.ts"]
  : d75Only
  ? ["d75-dual-domain-upgrade.spec.ts"]
  : tutorBotOnly
  ? ["tutor-bot.spec.ts"]
  : flagshipLabsOnly
  ? ["flagship-labs.spec.ts"]
  : homeAvatarAdminOnly
  ? ["home-starmap-avatar-admin.spec.ts"]
  : uiPhaseAOnly
  ? ["ui-rebuild-phase-a.spec.ts"]
  : redesignOnly
    ? ["redesign-phase1.spec.ts"]
    : shellOnly
      ? ["shell.spec.ts"]
      : passwordResetOnly
        ? ["password-reset.spec.ts"]
        : curriculumOnly
          ? ["curriculum.spec.ts"]
          : contentUpdatesOnly
  ? ["content-updates.spec.ts"]
  : pathwaysOnly
    ? ["pathways.spec.ts"]
    : registrationOnly
      ? ["registration.spec.ts"]
      : starMapOnly
        ? ["star-map.spec.ts"]
        : publicStarMapOnly
          ? ["public-star-map.spec.ts"]
          : recommendationOnly
          ? ["recommendation.spec.ts"]
          : tutorOnly
            ? ["tutor.spec.ts"]
            : searchOnly
              ? ["search.spec.ts"]
              : experimentOnly
                ? ["experiment.spec.ts"]
                : learningOnly
                  ? ["learning.spec.ts"]
                  : routesOnly
                    ? ["routes.spec.ts"]
                    : profileOnly
                      ? ["profile.spec.ts"]
                      : memoryOnly
                        ? ["memory.spec.ts"]
                        : knowledgeOnly
                          ? ["knowledge.spec.ts"]
                          : [
                              "curriculum.spec.ts",
                              "pathways.spec.ts",
                              "profile.spec.ts",
                              "registration.spec.ts",
                              "password-reset.spec.ts",
                              "knowledge.spec.ts",
                              "memory.spec.ts",
                              "routes.spec.ts",
                              "learning.spec.ts",
                              "experiment.spec.ts",
                              "search.spec.ts",
                              "tutor.spec.ts",
                              "recommendation.spec.ts",
                              "star-map.spec.ts",
                              "content-updates.spec.ts",
                            ];
process.env.LEARNING_ACCEPTANCE_DIR ||=
  "docs/验收报告/2026-11-06-自定义知识与笔记";
if (
  restartDatabase &&
  spawnSync("lsof", ["-nP", "-iTCP:3210", "-sTCP:LISTEN"]).status === 0
)
  throw Error(
    "个人试用服务正在运行，拒绝重启数据库。请先保留数据并结束个人服务。",
  );
let admin = new Pool({ connectionString: original });
const name = `learning_e2e_${randomUUID().replaceAll("-", "")}`;
const run = (args: string[]) =>
  new Promise<void>((resolve, reject) => {
    const child = spawn(process.execPath, args, {
      stdio: "inherit",
      env: process.env,
    });
    child.on("error", reject);
    child.on("exit", (code) =>
      code === 0 ? resolve() : reject(Error(`检查退出码 ${code}`)),
    );
  });
try {
  await admin.query(`CREATE DATABASE "${name}"`);
  const url = new URL(original);
  url.pathname = `/${name}`;
  process.env.DATABASE_URL = url.toString();
  process.env.POSTGRES_DB = name;
  process.env.BETTER_AUTH_URL = "http://127.0.0.1:3211";
  process.env.LEARNING_E2E = "1";
  process.env.E2E_PASSWORD = `Learning-${randomUUID()}`;
  await writeFile(".runtime/e2e-token", randomBytes(32).toString("hex"), {
    mode: 0o600,
  });
  const db = new Pool({ connectionString: url.toString() });
  try {
    await assertTestDatabase(db, name);
    await migrate(db);
  } finally {
    await db.end();
  }
  for (const suite of suites)
    await run(["node_modules/@playwright/test/cli.js", "test", suite]);
  await admin.end();
  admin = new Pool({ connectionString: original });
  if (restartDatabase) {
    const restart = spawnSync("docker", ["compose", "restart", "db"], {
      stdio: "inherit",
    });
    if (restart.status !== 0) throw Error("数据库重启未完成。");
    let ready = false;
    for (let i = 0; i < 30; i++) {
      const probe = new Pool({
        connectionString: process.env.DATABASE_URL,
        connectionTimeoutMillis: 1000,
      });
      try {
        await probe.query("SELECT 1");
        ready = true;
        break;
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 1000));
      } finally {
        await probe.end();
      }
    }
    if (!ready) throw Error("数据库重启后未就绪。");
  } else {
    console.log("未重启个人数据库服务；继续验证隔离测试应用重启后的读回。");
  }
  process.env.E2E_PHASE = "reopen";
  for (const suite of suites)
    await run(["node_modules/@playwright/test/cli.js", "test", suite]);
  const file = await backup({ reason: "synthetic-e2e", prune: false });
  await run([
    "node_modules/tsx/dist/cli.mjs",
    "scripts/verify-restore.ts",
    file,
  ]);
  console.log("浏览器验收与含画像、知识、笔记、来源及关系的独立恢复通过。");
} finally {
  await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
  await admin.end();
  await unlink(".runtime/e2e-token").catch(() => {});
  await unlink(`.runtime/${name}-mail.jsonl`).catch(() => {});
}
