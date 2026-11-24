import { test } from "node:test";
import assert from "node:assert/strict";
import { ensureLocalDatabase, stopLocalDatabase } from "../scripts/local-database.mjs";
import { evaluateIdle, IDLE_LIMIT_MS } from "../scripts/idle-monitor.mjs";

const root = "/synthetic-learning-center",
  id = "1".repeat(64),
  hash = "2".repeat(64),
  imageId = `sha256:${"3".repeat(64)}`;
function fixture() {
  const config = {
    name: "learning-center",
    services: {
      db: {
        image: `postgres:17@sha256:${"4".repeat(64)}`,
        ports: [
          {
            host_ip: "127.0.0.1",
            target: 5432,
            published: "55432",
            protocol: "tcp",
          },
        ],
        volumes: [
          {
            type: "volume",
            source: "learning_data",
            target: "/var/lib/postgresql/data",
          },
        ],
        environment: {
          POSTGRES_USER: "synthetic",
          POSTGRES_PASSWORD: "synthetic-fixture-value",
          POSTGRES_DB: "synthetic",
        },
      },
    },
    volumes: { learning_data: { name: "learning-center_learning_data" } },
  };
  const container = {
    Id: id,
    Image: imageId,
    Config: {
      Image: config.services.db.image,
      Env: Object.entries(config.services.db.environment).map(
        ([k, v]) => `${k}=${v}`,
      ),
      Labels: {
        "com.docker.compose.project": "learning-center",
        "com.docker.compose.service": "db",
        "com.docker.compose.project.working_dir": root,
        "com.docker.compose.project.config_files": `${root}/compose.yaml`,
        "com.docker.compose.oneoff": "False",
        "com.docker.compose.config-hash": hash,
      },
    },
    Mounts: [
      {
        Type: "volume",
        Name: "learning-center_learning_data",
        Destination: "/var/lib/postgresql/data",
        RW: true,
      },
    ],
    HostConfig: {
      PortBindings: {
        "5432/tcp": [{ HostIp: "127.0.0.1", HostPort: "55432" }],
      },
    },
    State: {
      Status: "running",
      StartedAt: "2026-11-07T00:00:00Z",
      ExitCode: 0,
      Dead: false,
      OOMKilled: false,
      Paused: false,
      Restarting: false,
      Error: "",
      Health: { Status: "healthy" },
    },
  };
  return { config, container };
}
function transport(
  f = fixture(),
  options: {
    ids?: string;
    healthAfterStart?: string;
    mutateOnInspect?: () => void;
    exitCodeAfterStop?: number;
  } = {},
) {
  const calls: string[][] = [];
  const runDocker = (args: string[]) => {
    calls.push(args);
    assert.ok(
      !args.includes("up") &&
        !args.includes("create") &&
        !args.includes("restart") &&
        !args.includes("rm"),
      "不能调用创建/重建/重启命令",
    );
    if (args[0] === "compose") {
      if (args.includes("--format")) return JSON.stringify(f.config);
      if (args.includes("--hash")) return `db ${hash}\n`;
      if (args.includes("ps")) return options.ids ?? `${id}\n`;
    }
    if (args[0] === "image") return JSON.stringify([{ Id: imageId }]);
    if (args[0] === "inspect") {
      options.mutateOnInspect?.();
      return JSON.stringify([f.container]);
    }
    if (args[0] === "stop") {
      assert.deepEqual(args, ["stop", "--time", "30", id]);
      f.container.State.Status = "exited";
      f.container.State.ExitCode = options.exitCodeAfterStop ?? 0;
      delete (f.container.State as { Health?: unknown }).Health;
      return id;
    }
    if (args[0] === "start") {
      assert.deepEqual(args, ["start", id]);
      f.container.State.Status = "running";
      f.container.State.Health.Status = options.healthAfterStart ?? "healthy";
      f.container.State.StartedAt = "2026-11-07T01:00:00Z";
      return id;
    }
    throw Error("unexpected test command");
  };
  return {
    calls,
    runDocker,
    options: { root, runDocker, wait: async () => {}, attempts: 2 },
  };
}
test("日常数据库检查只读复用，容器与启动时间不变", async () => {
  const t = transport();
  const r = await ensureLocalDatabase(t.options);
  assert.equal(r.action, "reused");
  assert.equal(r.containerId, id);
  assert.equal(r.startedAt, "2026-11-07T00:00:00Z");
  assert.ok(!t.calls.some((c) => c[0] === "start"));
});
test("只启动已核验且正常停止的原容器，不创建替代实例", async () => {
  const f = fixture();
  f.container.State.Status = "exited";
  const t = transport(f);
  assert.equal((await ensureLocalDatabase(t.options)).action, "started");
  assert.equal(t.calls.filter((c) => c[0] === "start").length, 1);
});
test("容器缺失或多个实例时停止，不试图初始化", async () => {
  for (const ids of ["", `${id}\n${"5".repeat(64)}`]) {
    const t = transport(fixture(), { ids });
    await assert.rejects(ensureLocalDatabase(t.options), /缺失或存在歧义/);
    assert.ok(!t.calls.some((c) => c[0] === "start"));
  }
});
test("项目、配置指纹、镜像、卷、端口和凭证不一致时停止", async () => {
  const changes: Array<(f: ReturnType<typeof fixture>) => void> = [
    (f) => {
      f.container.Config.Labels["com.docker.compose.project.working_dir"] =
        "/another-project";
    },
    (f) => {
      f.container.Config.Labels["com.docker.compose.config-hash"] = "6".repeat(
        64,
      );
    },
    (f) => {
      f.container.Image = `sha256:${"7".repeat(64)}`;
    },
    (f) => {
      f.container.Mounts[0].Name = "another-volume";
    },
    (f) => {
      f.container.HostConfig.PortBindings["5432/tcp"][0].HostIp = "0.0.0.0";
    },
    (f) => {
      f.container.Config.Env[1] = "POSTGRES_PASSWORD=changed-fixture-value";
    },
    (f) => {
      f.config.services.db.ports[0].published = "55433";
    },
  ];
  for (const change of changes) {
    const f = fixture();
    f.container.State.Status = "exited";
    change(f);
    const t = transport(f);
    await assert.rejects(
      ensureLocalDatabase(t.options),
      (e) => e instanceof Error && !e.message.includes("fixture-value"),
    );
    assert.ok(!t.calls.some((c) => c[0] === "start"));
  }
});
test("异常状态不自动重启或恢复", async () => {
  for (const state of [
    { Status: "exited", ExitCode: 1 },
    { Status: "restarting" },
    { Status: "paused", Paused: true },
    { OOMKilled: true },
    { Health: { Status: "unhealthy" } },
  ]) {
    const f = fixture();
    Object.assign(f.container.State, state);
    const t = transport(f);
    await assert.rejects(ensureLocalDatabase(t.options), /异常|正常/);
    assert.ok(!t.calls.some((c) => c[0] === "start"));
  }
});
test("健康检查有界等待，失败后不重试启动", async () => {
  const f = fixture();
  f.container.State.Status = "exited";
  const t = transport(f, { healthAfterStart: "starting" });
  await assert.rejects(ensureLocalDatabase(t.options), /超时/);
  assert.equal(t.calls.filter((c) => c[0] === "start").length, 1);
});
test("等待期间实例发生变化会停止", async () => {
  const f = fixture();
  f.container.State.Health.Status = "starting";
  let n = 0;
  const t = transport(f, {
    mutateOnInspect: () => {
      if (++n > 1) f.container.State.StartedAt = "2026-11-07T02:00:00Z";
    },
  });
  await assert.rejects(ensureLocalDatabase(t.options), /实例发生变化/);
  assert.ok(!t.calls.some((c) => c[0] === "start"));
});
test("无法读取配置时失败信息不泄漏原始输出", async () => {
  await assert.rejects(
    ensureLocalDatabase({
      root,
      runDocker: () => "invalid synthetic-fixture-value",
    }),
    (e) => e instanceof Error && !e.message.includes("fixture-value"),
  );
});

test("D54 停止：只对核验过的原容器执行 docker stop，不删除或重建", async () => {
  const t = transport();
  const r = await stopLocalDatabase(t.options);
  assert.equal(r.action, "stopped");
  assert.equal(r.containerId, id);
  assert.equal(t.calls.filter((c) => c[0] === "stop").length, 1);
  assert.ok(!t.calls.some((c) => ["rm", "down", "kill"].includes(c[0]) || c.includes("down")));
});
test("D54 停止：已停止时不再操作", async () => {
  const f = fixture();
  f.container.State.Status = "exited";
  const t = transport(f);
  assert.equal((await stopLocalDatabase(t.options)).action, "already-stopped");
  assert.ok(!t.calls.some((c) => c[0] === "stop"));
});
test("D54 停止：容器不属于本项目或状态异常时拒绝，不执行停止", async () => {
  for (const change of [
    (f: ReturnType<typeof fixture>) => {
      f.container.Config.Labels["com.docker.compose.project.working_dir"] = "/another-project";
    },
    (f: ReturnType<typeof fixture>) => {
      f.container.State.Health.Status = "unhealthy";
    },
  ]) {
    const f = fixture();
    change(f);
    const t = transport(f);
    await assert.rejects(stopLocalDatabase(t.options));
    assert.ok(!t.calls.some((c) => c[0] === "stop"));
  }
});
test("D54 停止：数据库非零退出码时报告异常", async () => {
  const t = transport(fixture(), { exitCodeAfterStop: 137 });
  await assert.rejects(stopLocalDatabase(t.options), /异常退出码/);
});

const minute = 60_000;
test("D54 空闲：有页面在用时不停止，满20分钟无页面才停止", () => {
  const start = 1_000_000;
  let state = { baseline: start, lastTick: start };
  let now = start;
  let r;
  for (let i = 0; i < 19; i++) {
    now += minute;
    r = evaluateIdle(state, { now, lastSeen: now - 30_000, backing: false });
    state = r.state;
    assert.equal(r.stop, false);
  }
  const lastSeen = now - 30_000;
  for (let i = 0; i < 19; i++) {
    now += minute;
    r = evaluateIdle(state, { now, lastSeen, backing: false });
    state = r.state;
    assert.equal(r.stop, false, `第${i + 1}分钟不应停止`);
  }
  now += 2 * minute;
  r = evaluateIdle(state, { now: now - minute, lastSeen, backing: false });
  state = r.state;
  r = evaluateIdle(state, { now, lastSeen, backing: false });
  assert.equal(now - lastSeen >= IDLE_LIMIT_MS, true);
  assert.equal(r.stop, true);
  assert.equal(r.reason, "idle");
});
test("D54 空闲：从未打开页面时按服务启动时间计时", () => {
  const start = 5_000_000;
  let state = { baseline: start, lastTick: start };
  let r = { stop: false, state, reason: "" };
  for (let t = start + minute; t <= start + 20 * minute; t += minute) {
    r = evaluateIdle(state, { now: t, lastSeen: null, backing: false });
    state = r.state;
  }
  assert.equal(r.stop, true);
});
test("D54 空闲：备份进行中推迟停止", () => {
  const start = 0;
  const state = { baseline: start, lastTick: 25 * minute };
  const r = evaluateIdle(state, { now: 26 * minute, lastSeen: null, backing: true });
  assert.equal(r.stop, false);
  assert.equal(r.reason, "backing");
});
test("D54 空闲：休眠唤醒后重新计时，不立即停止", () => {
  const state = { baseline: 0, lastTick: 2 * minute };
  const r = evaluateIdle(state, { now: 120 * minute, lastSeen: 1 * minute, backing: false });
  assert.equal(r.stop, false);
  assert.equal(r.reason, "woke");
  const r2 = evaluateIdle(r.state, { now: 121 * minute, lastSeen: 1 * minute, backing: false });
  assert.equal(r2.stop, false);
});
test("D54 空闲：时间戳来自未来时不延长在用时间", () => {
  const state = { baseline: 0, lastTick: 20 * minute };
  const r = evaluateIdle(state, { now: 21 * minute, lastSeen: 999 * minute, backing: false });
  assert.equal(r.stop, true);
});
