import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
if (existsSync(".env")) throw new Error(".env 已存在；不会覆盖连接配置。");
const password = randomBytes(32).toString("hex");
writeFileSync(
  ".env",
  `POSTGRES_USER=learning_center\nPOSTGRES_DB=learning_center\nPOSTGRES_PASSWORD=${password}\nDATABASE_URL=postgresql://learning_center:${password}@127.0.0.1:55432/learning_center\nBETTER_AUTH_SECRET=${randomBytes(48).toString("hex")}\nBETTER_AUTH_URL=http://127.0.0.1:3210\n`,
  { mode: 0o600, flag: "wx" },
);
mkdirSync(".runtime", { recursive: true, mode: 0o700 });
writeFileSync(".runtime/setup-token", randomBytes(32).toString("hex"), {
  mode: 0o600,
  flag: "wx",
});
console.log("已生成本项目本机配置和受控开户凭证；未输出密钥。");
