import { spawn } from "node:child_process";
import { openSync, unlinkSync } from "node:fs";
import { readFile, stat, writeFile } from "node:fs/promises";
import { backup } from "./backup.mjs";
import { startExperimentServer } from "./experiment-server.mjs";
import { CHECK_EVERY_MS, evaluateIdle } from "./idle-monitor.mjs";
const production = process.argv[2] === "production";
const experiment = await startExperimentServer();
// D54：停止脚本据此核对进程归属；退出时移除。
if (production) {
  await writeFile(
    ".runtime/app.pid",
    JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }),
    { mode: 0o600 },
  );
  process.on("exit", () => {
    try {
      unlinkSync(".runtime/app.pid");
    } catch {}
  });
}
let backing = false;
async function scheduledBackup() {
  if (backing) return;
  backing = true;
  try {
    let last = 0;
    try {
      last =
        Date.parse(
          JSON.parse(await readFile(".runtime/backup-status.json", "utf8"))
            .lastSuccess,
        ) || 0;
    } catch {}
    if (Date.now() - last < 86400000) return;
    await backup({ reason: "daily" });
    await writeFile(
      ".runtime/backup-status.json",
      JSON.stringify({ lastSuccess: new Date().toISOString(), error: null }),
      { mode: 0o600 },
    );
    console.log("每日备份完成。");
  } catch {
    console.error("每日备份失败；学习数据未被改动，请检查数据库和备份目录。");
  } finally {
    backing = false;
  }
}
await scheduledBackup();
const interval = setInterval(() => void scheduledBackup(), 60 * 60 * 1000);
const child = spawn(
  process.execPath,
  [
    "node_modules/next/dist/bin/next",
    production ? "start" : "dev",
    "--hostname",
    "127.0.0.1",
    "--port",
    "3210",
  ],
  { stdio: "inherit", env: process.env },
);
// Shares the app lifecycle; no system startup task or independent public port.
const contentWorker = spawn(
  process.execPath,
  ["--import", "tsx", "scripts/content-worker.ts"],
  {
    stdio: "inherit",
    env: process.env,
  },
);
contentWorker.on("error", () =>
  console.error("知识更新服务未启动，主应用继续运行；请检查更新页面状态。"),
);
// D54：仅一键启动的正式服务启用空闲停止。页面每60秒写入 .runtime/presence。
let idleTimer = null;
if (production && process.env.LEARNING_IDLE_STOP === "1") {
  let state = { baseline: Date.now(), lastTick: Date.now() };
  idleTimer = setInterval(async () => {
    const lastSeen = await stat(".runtime/presence")
      .then((s) => s.mtimeMs)
      .catch(() => null);
    const r = evaluateIdle(state, { now: Date.now(), lastSeen, backing });
    state = r.state;
    if (r.reason === "woke") console.log("检测到休眠唤醒，空闲计时重新开始。");
    if (!r.stop) return;
    clearInterval(idleTimer);
    console.log("连续20分钟没有页面在用，开始自动停止学习中心与数据库。");
    const log = openSync(".runtime/app.log", "a", 0o600);
    spawn(process.execPath, ["scripts/local-stop.mjs", "--idle"], {
      detached: true,
      stdio: ["ignore", log, log],
    }).unref();
  }, CHECK_EVERY_MS);
}
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => {
    clearInterval(interval);
    if (idleTimer) clearInterval(idleTimer);
    child.kill(signal);
    contentWorker.kill(signal);
    void experiment.close();
  });
child.on("exit", (code) => {
  contentWorker.kill("SIGTERM");
  clearInterval(interval);
  if (idleTimer) clearInterval(idleTimer);
  void experiment.close().then(() => {
    process.exitCode = code ?? 1;
  });
});
child.on("error", () => {
  contentWorker.kill("SIGTERM");
  clearInterval(interval);
  if (idleTimer) clearInterval(idleTimer);
  void experiment.close().then(() => {
    process.exitCode = 1;
  });
});
