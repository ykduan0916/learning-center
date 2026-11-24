import { spawnSync } from "node:child_process";
const result = spawnSync("open", [`${process.env.BETTER_AUTH_URL}/register`], { stdio: "ignore" });
if (result.status !== 0) throw Error("无法打开浏览器。");
console.log("已打开网页注册入口；也可以直接从登录页进入，无需运行命令。");
