import { spawnSync } from "node:child_process";

/** D54：Docker 不可用时启动既有 Colima（不改配置），有界等待。 */
export function ensureDockerRuntime() {
  const up = () =>
    spawnSync("docker", ["info", "--format", "{{.ServerVersion}}"], {
      stdio: "ignore",
      timeout: 15000,
    }).status === 0;
  if (up()) return;
  const colima = spawnSync("colima", ["status"], { stdio: "ignore", timeout: 15000 });
  if (colima.error?.code === "ENOENT")
    throw Error("Docker 未运行，也未找到 Colima；请先启动 Docker 运行环境。");
  console.log("Docker 未运行，正在启动 Colima（约需半分钟到一分钟）……");
  const r = spawnSync("colima", ["start"], { stdio: "inherit", timeout: 300000 });
  if (r.status !== 0 || !up())
    throw Error("Colima 未能启动，数据库未启动；请稍后重试或手动检查 Colima。");
}
