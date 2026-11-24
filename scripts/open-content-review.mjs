import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
const base = new URL(process.env.BETTER_AUTH_URL);
if (base.origin !== "http://127.0.0.1:3210")
  throw Error("只允许本项目固定入口");
const token = readFileSync(".runtime/setup-token", "utf8").trim();
if (!/^[a-f0-9]{64}$/.test(token)) throw Error("本机维护入口无效");
if (
  spawnSync("open", [`${base.origin}/updates#review=${token}`], {
    stdio: "ignore",
  }).status !== 0
)
  throw Error("浏览器未打开");
console.log(
  "已打开知识更新维护页。登录后核对讲解、引用、例子和练习，再明确发布。",
);
