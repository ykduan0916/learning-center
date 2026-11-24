// Only the E2E runner supplies the isolated database/environment; no backup or DB lifecycle here.
import { spawn } from "node:child_process";
import { startExperimentServer } from "./experiment-server.mjs";
if (
  process.env.LEARNING_E2E !== "1" ||
  !/^learning_e2e_[a-f0-9]{32}$/.test(
    new URL(process.env.DATABASE_URL).pathname.slice(1),
  )
)
  throw Error("拒绝在非隔离E2E环境启动测试应用。");
const runtime = await startExperimentServer({ test: true });
const child = spawn(
  process.execPath,
  [
    "node_modules/next/dist/bin/next",
    "start",
    "--hostname",
    "127.0.0.1",
    "--port",
    "3211",
  ],
  { stdio: "inherit", env: process.env },
);
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => {
    child.kill(signal);
    void runtime.close();
  });
child.on("exit", (code) => {
  void runtime.close().then(() => {
    process.exitCode = code ?? 1;
  });
});
child.on("error", () => {
  void runtime.close().then(() => {
    process.exitCode = 1;
  });
});
