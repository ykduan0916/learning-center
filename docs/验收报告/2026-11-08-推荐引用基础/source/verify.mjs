import { createHash } from "node:crypto";
import { readFile, writeFile, mkdir, copyFile } from "node:fs/promises";
import { sourceFingerprint } from "../../scripts/build-stamp.mjs";

const base = "work/recommendation-foundation";
const report = "docs/验收报告/2026-11-08-推荐引用基础";
const before = JSON.parse(await readFile(`${base}/before.private.json`, "utf8"));
const hash = data => createHash("sha256").update(data).digest("hex");
const source = await sourceFingerprint();
const live = JSON.parse(await readFile(".next/learning-source.json", "utf8"));
if (source !== before.source || live.fingerprint !== before.live.fingerprint)
  throw Error("正式源码/构建变化，先核对，不能写成不变。");
for (const [path, expected] of Object.entries(before.hashes))
  if (hash(await readFile(path)) !== expected) throw Error("配置发生变化，先核对。");
const log = await readFile(`${report}/tests-final.log`, "utf8");
if (!log.includes("pass 12") || !log.includes("fail 0"))
  throw Error("12项最终测试尚未全部通过。");
if ((await readFile(`${report}/typecheck-final.log`, "utf8")).trim())
  throw Error("类型检查输出需要核对。");
await mkdir(`${report}/source`, { recursive: true });
const hashes = {};
for (const name of ["references.ts", "references.test.ts", "tsconfig.json", "verify.mjs"]) {
  const file = `${base}/${name}`;
  hashes[name] = hash(await readFile(file));
  await copyFile(file, `${report}/source/${name}`, 1);
}
await writeFile(`${report}/verification.json`, JSON.stringify({
  at: new Date().toISOString(), node: process.version, platform: process.platform,
  architecture: process.arch, sourceHashes: hashes, officialSourceFingerprint: source,
  officialBuildUnchanged: true, officialSourceUnchanged: true, configHashesMatched: true,
  tests: { passed: 12, failed: 0, log: "tests-final.log" },
  verificationScope: "isolated pure-function contract; no UI/database/provider integration",
}, null, 2), { flag: "wx" });
console.log("12项最终检查及类型通过；正式源码、构建和两项目配置摘要保持不变。");
