// D54：停止学习中心。先停本项目应用，再正常关闭项目数据库容器，最后在无其他容器运行时停止 Colima。
// 任一步核验不通过即停止并说明；不强杀陌生进程，不删除容器或数据卷。
import { spawnSync } from "node:child_process";
import { open, readFile, realpath, stat, unlink } from "node:fs/promises";
import net from "node:net";
import { fileURLToPath } from "node:url";
import { stopLocalDatabase } from "./local-database.mjs";

const root = await realpath(fileURLToPath(new URL("../", import.meta.url)));
process.chdir(root);
const idle = process.argv.includes("--idle");
const say = (m) => console.log(`${idle ? "[空闲停止] " : ""}${m}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function sh(cmd, args, timeout = 10000) {
  const r = spawnSync(cmd, args, { encoding: "utf8", timeout });
  return { ok: !r.error && r.status === 0, out: (r.stdout || "").trim(), missing: r.error?.code === "ENOENT" };
}
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const portBusy = () =>
  new Promise((resolve) => {
    const s = net.connect({ host: "127.0.0.1", port: 3210 });
    s.setTimeout(1000);
    s.once("connect", () => (s.destroy(), resolve(true)));
    s.once("error", () => resolve(false));
    s.once("timeout", () => (s.destroy(), resolve(false)));
  });

/** 进程确属本项目的正式应用：命令为 run-app.mjs production，工作目录为项目根。 */
function ownApp(pid) {
  const cmd = sh("ps", ["-o", "command=", "-p", String(pid)]).out;
  const cwd = sh("lsof", ["-a", "-p", String(pid), "-d", "cwd", "-Fn"]).out.split("\n").find((l) => l.startsWith("n"))?.slice(1);
  return /scripts\/run-app\.mjs production\b/.test(cmd) && cwd === root;
}

async function stopApp() {
  let record = null;
  try {
    record = JSON.parse(await readFile(".runtime/app.pid", "utf8"));
  } catch {}
  if (record && Number.isInteger(record.pid) && alive(record.pid)) {
    if (!ownApp(record.pid)) throw Error(".runtime/app.pid 中的进程不是本项目应用，未结束任何进程。请先核对。");
    process.kill(record.pid, "SIGTERM");
    say("正在停止学习中心应用（等待备份等收尾）……");
    for (let i = 0; i < 180 && alive(record.pid); i++) await sleep(500);
    if (alive(record.pid)) throw Error("应用 90 秒内未结束，数据库保持运行。请查看 .runtime/app.log。");
    say("应用已停止。");
  } else if (record) {
    await unlink(".runtime/app.pid").catch(() => {});
  }
  for (let i = 0; i < 20 && (await portBusy()); i++) await sleep(500);
  if (await portBusy())
    throw Error("3210 仍被占用，且不是本项目记录的应用进程；未结束该进程，数据库保持运行。");
}

let lock = null;
try {
  if (await stat(".runtime/start.lock").catch(() => null))
    throw Error("启动流程正在进行（.runtime/start.lock），本次不停止。");
  try {
    lock = await open(".runtime/stop.lock", "wx", 0o600);
    await lock.writeFile(String(process.pid));
  } catch {
    throw Error("另一个停止流程尚未结束（.runtime/stop.lock）。");
  }
  await stopApp();

  const docker = sh("docker", ["info", "--format", "{{.ServerVersion}}"], 15000);
  if (!docker.ok) {
    say("Docker 未运行，数据库已处于停止状态。");
  } else {
    const db = await stopLocalDatabase();
    say(db.action === "stopped" ? "项目数据库已正常关闭（容器与数据保留）。" : "项目数据库原本就已停止。");
    const others = sh("docker", ["ps", "-q"]).out.split(/\s+/).filter(Boolean);
    const colima = sh("colima", ["status"], 15000);
    if (colima.missing) say("未检测到 Colima，保留 Docker 运行环境。");
    else if (others.length) say(`Colima 中还有 ${others.length} 个其他容器在运行，保留 Colima。`);
    else if (colima.ok) {
      say("正在停止 Colima 虚拟机……");
      const r = spawnSync("colima", ["stop"], { stdio: "inherit", timeout: 180000 });
      if (r.status !== 0) throw Error("数据库已关闭，但 Colima 未能停止；可稍后再试。");
      say("Colima 已停止。");
    }
  }
  say("学习中心已全部停止。下次双击“启动学习中心”即可恢复，数据都在。");
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  if (lock) {
    await lock.close();
    await unlink(".runtime/stop.lock").catch(() => {});
  }
}
