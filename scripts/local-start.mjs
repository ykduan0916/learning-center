import { spawn, spawnSync } from "node:child_process";
import { mkdir, open, readFile, stat, unlink } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import net from "node:net";
import { sourceFingerprint } from "./build-stamp.mjs";
import { ensureLocalDatabase } from "./local-database.mjs";
import { ensureDockerRuntime } from "./docker-runtime.mjs";
process.chdir(fileURLToPath(new URL("../", import.meta.url)));
const address = "http://127.0.0.1:3210";
const occupied = () =>
  new Promise((resolve) => {
    const socket = net.connect({ host: "127.0.0.1", port: 3210 });
    socket.setTimeout(1000);
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("error", () => resolve(false));
    socket.once("timeout", () => {
      socket.destroy();
      resolve(false);
    });
  });
async function ready() {
  try {
    const r = await fetch(address + "/api/local-status", {
      signal: AbortSignal.timeout(2000),
      redirect: "error",
    });
    return (
      r.ok &&
      r.headers.get("x-learning-center") === "local-v1" &&
      (await r.json()).ready === true
    );
  } catch {
    return false;
  }
}
function show() {
  console.log(`学习中心：${address}`);
  if (!process.argv.includes("--no-open"))
    spawnSync("open", [address], { stdio: "ignore" });
}
function run(cmd, args) {
  const r = spawnSync(cmd, args, { stdio: "inherit" });
  if (r.status !== 0) throw Error("启动前检查未通过，未换端口或修改连接配置。");
}
let launchLock = null;
try {
  await mkdir(".runtime", { recursive: true, mode: 0o700 });
  try {
    launchLock = await open(".runtime/start.lock", "wx", 0o600);
    await launchLock.writeFile(String(process.pid));
  } catch {
    throw Error(
      "另一个启动流程尚未结束（.runtime/start.lock）。先等待该流程完成；未另开端口或终止已有进程。",
    );
  }
  if (await occupied()) {
    if (await ready()) {
      show();
      await launchLock.close();
      await unlink(".runtime/start.lock");
      launchLock = null;
      process.exit(0);
    }
    throw Error(
      "3210 已被占用或服务尚未就绪；未关闭已有进程，也不会换端口。请先核对现有服务。",
    );
  }
  await stat(".env");
  await stat("node_modules/next/dist/bin/next");
  if (await stat(".runtime/stop.lock").catch(() => null))
    throw Error("停止流程正在进行（.runtime/stop.lock），请等它结束后再启动。");
  ensureDockerRuntime();
  const database = await ensureLocalDatabase();
  console.log(
    database.action === "reused"
      ? "已复用项目数据库，未重启。"
      : "已启动原有项目数据库容器，未重新创建。",
  );
  // Read-only schema check: one-click start never silently applies migrations.
  run(process.execPath, [
    "--env-file=.env",
    "--import",
    "tsx",
    "scripts/check-migrations.ts",
  ]);
  await mkdir(".runtime", { recursive: true, mode: 0o700 });
  const build = await stat(".next/BUILD_ID").catch(() => null);
  const stamp = await readFile(".next/learning-source.json", "utf8")
    .then(JSON.parse)
    .catch(() => null);
  if (!build || stamp?.fingerprint !== (await sourceFingerprint()))
    run("npm", ["run", "build"]);
  const log = await open(".runtime/app.log", "a", 0o600);
  const child = spawn(
    process.execPath,
    ["--env-file=.env", "scripts/run-app.mjs", "production"],
    {
      cwd: resolve("."),
      env: { ...process.env, LEARNING_IDLE_STOP: "1" },
      stdio: ["ignore", log.fd, log.fd],
      detached: true,
    },
  );
  let failure = false;
  child.on("error", () => {
    failure = true;
  });
  child.unref();
  await log.close();
  for (let i = 0; i < 60 && !failure; i++) {
    if (await ready()) {
      show();
      await launchLock.close();
      await unlink(".runtime/start.lock");
      launchLock = null;
      process.exit(0);
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw Error(
    "服务未就绪，请查看项目私有 .runtime/app.log；未更改端口。已启动的进程没有被强行结束。",
  );
} catch (error) {
  console.error(
    error.code === "ENOENT"
      ? "缺少本项目配置、依赖或构建工具，请按本机运行文档准备。"
      : error.message,
  );
  process.exitCode = 1;
} finally {
  if (launchLock) {
    await launchLock.close();
    await unlink(".runtime/start.lock");
  }
}
