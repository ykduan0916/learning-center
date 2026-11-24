import { spawnSync } from "node:child_process";
import { realpath } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const projectName = "learning-center";
const volumeName = "learning-center_learning_data";
const dataTarget = "/var/lib/postgresql/data";
/** @returns {never} */
function reject(message) {
  throw new Error(
    `${message} 未创建、重建或强制重启数据库，请先核对项目运行文档。`,
  );
}
function docker(args, { timeout = 10000 } = {}) {
  const result = spawnSync("docker", args, {
    encoding: "utf8",
    timeout,
    maxBuffer: 2 * 1024 * 1024,
  });
  // Compose configuration and inspect can contain secrets. Never echo either stream on failure.
  if (result.error || result.status !== 0) reject("数据库启动前检查未完成。");
  return result.stdout;
}
function parse(value) {
  try {
    return JSON.parse(value);
  } catch {
    reject("无法读取数据库配置或状态。");
  }
}

export function validateDatabase(config, hash, container, imageId, root) {
  const service = config?.services?.db;
  if (
    config?.name !== projectName ||
    !service ||
    !/^postgres:17@sha256:[a-f0-9]{64}$/.test(service.image || "")
  )
    reject("项目或数据库镜像配置不符合已确认范围。");
  if (
    service.ports?.length !== 1 ||
    service.ports[0].host_ip !== "127.0.0.1" ||
    String(service.ports[0].published) !== "55432" ||
    service.ports[0].target !== 5432 ||
    service.ports[0].protocol !== "tcp"
  )
    reject("数据库端口配置不一致。");
  if (
    service.volumes?.length !== 1 ||
    service.volumes[0].type !== "volume" ||
    service.volumes[0].source !== "learning_data" ||
    service.volumes[0].target !== dataTarget ||
    config.volumes?.learning_data?.name !== volumeName
  )
    reject("数据库持久卷配置不一致。");
  const labels = container?.Config?.Labels || {};
  if (
    !/^[a-f0-9]{64}$/.test(container?.Id || "") ||
    labels["com.docker.compose.project"] !== projectName ||
    labels["com.docker.compose.service"] !== "db" ||
    labels["com.docker.compose.project.working_dir"] !== root ||
    labels["com.docker.compose.project.config_files"] !==
      `${root}/compose.yaml` ||
    labels["com.docker.compose.oneoff"]?.toLowerCase() !== "false"
  )
    reject("数据库容器不属于当前项目。");
  if (
    !/^[a-f0-9]{64}$/.test(hash) ||
    labels["com.docker.compose.config-hash"] !== hash
  )
    reject("数据库配置指纹已变化。");
  if (
    !/^sha256:[a-f0-9]{64}$/.test(imageId || "") ||
    container.Config.Image !== service.image ||
    container.Image !== imageId
  )
    reject("既有数据库镜像与项目配置不一致。");
  const mounts = container.Mounts;
  if (
    mounts?.length !== 1 ||
    mounts[0].Type !== "volume" ||
    mounts[0].Name !== volumeName ||
    mounts[0].Destination !== dataTarget ||
    mounts[0].RW !== true
  )
    reject("既有数据库未使用预期持久卷。");
  const ports = container.HostConfig?.PortBindings;
  if (
    Object.keys(ports || {}).length !== 1 ||
    ports["5432/tcp"]?.length !== 1 ||
    ports["5432/tcp"][0].HostIp !== "127.0.0.1" ||
    ports["5432/tcp"][0].HostPort !== "55432"
  )
    reject("既有数据库本机端口不一致。");
  const env = new Map(
    (container.Config.Env || []).map((line) => {
      const split = line.indexOf("=");
      return [line.slice(0, split), line.slice(split + 1)];
    }),
  );
  for (const key of ["POSTGRES_USER", "POSTGRES_PASSWORD", "POSTGRES_DB"]) {
    if (
      !service.environment?.[key] ||
      env.get(key) !== String(service.environment[key])
    )
      reject("既有数据库连接配置与本项目不一致。");
  }
  const state = container.State;
  if (
    !state ||
    state.Dead ||
    state.OOMKilled ||
    state.Error ||
    state.Paused ||
    state.Restarting
  )
    reject("数据库容器状态异常。");
  if (
    !["running", "exited", "created"].includes(state.Status) ||
    (state.Status === "exited" && state.ExitCode !== 0)
  )
    reject("数据库并非正常运行或正常停止状态。");
  if (
    state.Status === "running" &&
    !["healthy", "starting"].includes(state.Health?.Status)
  )
    reject("数据库健康检查异常。");
}

/** Shared read-only discovery: exactly one compose container of this project, validated against D27. */
async function discover(runDocker, root) {
  root ||= await realpath(fileURLToPath(new URL("../", import.meta.url)));
  const compose = [
    "compose",
    "--project-directory",
    root,
    "--env-file",
    `${root}/.env`,
    "-f",
    `${root}/compose.yaml`,
    "--project-name",
    projectName,
  ];
  const config = parse(runDocker([...compose, "config", "--format", "json"]));
  const hashLine = runDocker([...compose, "config", "--hash", "db"]).trim();
  const hash = /^db ([a-f0-9]{64})$/.exec(hashLine)?.[1];
  if (!hash) reject("无法核对数据库配置指纹。");
  const ids = runDocker([...compose, "ps", "--all", "--quiet", "db"])
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (ids.length !== 1 || !/^[a-f0-9]{12,64}$/.test(ids[0]))
    reject("既有项目数据库容器缺失或存在歧义。");
  const inspect = () => {
    const records = parse(runDocker(["inspect", ids[0]]));
    if (!Array.isArray(records) || records.length !== 1)
      reject("无法唯一核对数据库容器。");
    return records[0];
  };
  let container = inspect();
  const images = parse(
    runDocker(["image", "inspect", config?.services?.db?.image || "invalid"]),
  );
  const imageId = images?.length === 1 ? images[0].Id : null;
  validateDatabase(config, hash, container, imageId, root);
  return { config, hash, ids, inspect, imageId, root, container };
}

// A replaceable command transport permits destructive/absent states to be tested without touching the personal database.
/**
 * @param {{ runDocker?: (args: string[]) => string, root?: string, wait?: (ms: number) => Promise<void>, attempts?: number }} [options]
 * @returns {Promise<{ action: string, containerId: string, startedAt: string }>}
 */
export async function ensureLocalDatabase({
  runDocker = docker,
  root,
  wait = (ms) => new Promise((r) => setTimeout(r, ms)),
  attempts = 30,
} = {}) {
  const found = await discover(runDocker, root);
  const { config, hash, inspect, imageId } = found;
  root = found.root;
  let container = found.container;
  const originalId = container.Id,
    originalStartedAt = container.State.StartedAt;
  let action = "reused";
  if (container.State.Status !== "running") {
    // Bound to the inspected immutable container ID. docker start cannot create or replace it.
    runDocker(["start", originalId]);
    action = "started";
  }
  for (let n = 0; n < attempts; n++) {
    if (action === "started" || n > 0) container = inspect();
    validateDatabase(config, hash, container, imageId, root);
    if (
      container.Id !== originalId ||
      (action === "reused" && container.State.StartedAt !== originalStartedAt)
    )
      reject("核对期间数据库实例发生变化。");
    if (
      container.State.Status === "running" &&
      container.State.Health?.Status === "healthy"
    )
      return {
        action,
        containerId: originalId,
        startedAt: container.State.StartedAt,
      };
    if (container.State.Status !== "running") reject("数据库未保持运行。");
    if (n < attempts - 1) await wait(1000);
  }
  reject("等待数据库就绪超时。");
}

/**
 * D54: gracefully stop the verified project database container. Never removes, recreates or touches the volume.
 * @param {{ runDocker?: (args: string[], options?: { timeout?: number }) => string, root?: string, wait?: (ms: number) => Promise<void>, attempts?: number }} [options]
 * @returns {Promise<{ action: "stopped" | "already-stopped", containerId: string }>}
 */
export async function stopLocalDatabase({
  runDocker = docker,
  root,
  wait = (ms) => new Promise((r) => setTimeout(r, ms)),
  attempts = 20,
} = {}) {
  const found = await discover(runDocker, root);
  const { config, hash, inspect, imageId, container } = found;
  const id = container.Id;
  if (container.State.Status !== "running")
    return { action: "already-stopped", containerId: id };
  // Postgres image STOPSIGNAL is SIGINT (fast shutdown); allow 30s before docker escalates.
  runDocker(["stop", "--time", "30", id], { timeout: 60000 });
  for (let n = 0; n < attempts; n++) {
    const now = inspect();
    if (now.Id !== id) reject("核对期间数据库实例发生变化。");
    if (now.State.Status === "exited") {
      if (now.State.ExitCode !== 0)
        reject("数据库停止时返回异常退出码，请检查数据库日志。");
      validateDatabase(config, hash, now, imageId, found.root);
      return { action: "stopped", containerId: id };
    }
    if (n < attempts - 1) await wait(1000);
  }
  reject("等待数据库停止超时。");
}
