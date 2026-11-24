import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
const base = new URL(process.env.BETTER_AUTH_URL);
if (base.origin !== "http://127.0.0.1:3210") throw Error("只允许打开本项目固定本机入口。");
const token = readFileSync(".runtime/setup-token", "utf8").trim();
if (!/^[a-f0-9]{64}$/.test(token)) throw Error("维护入口配置无效。");
const result = spawnSync("open", [`${base.origin}/mail-setup#${token}`], { stdio: "ignore" });
if (result.status !== 0) throw Error("无法打开本机浏览器。");
console.log("已打开本机发信维护页；请在网页中填写发件邮箱与授权码，不要发到聊天中。");
