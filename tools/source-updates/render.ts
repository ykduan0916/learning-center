import { build } from "esbuild";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { compare, digest } from "./evidence";
import { type CheckPackage } from "./package";
export async function renderReview(pack: CheckPackage) {
  const script = (
    await build({
      entryPoints: ["tools/source-updates/client.ts"],
      bundle: true,
      write: false,
      minify: true,
      platform: "browser",
      target: "es2022",
    })
  ).outputFiles[0].text;
  const css = await readFile("tools/source-updates/review.css", "utf8");
  const data = JSON.stringify({
    pack,
    comparisons: pack.observations.map((x) =>
      compare(x.current, x.previous || undefined),
    ),
    evidenceHashes: pack.observations.map((x) => digest(x.current)),
  }).replaceAll("<", "\\u003c");
  const scriptHash = createHash("sha256").update(script).digest("base64");
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'sha256-${scriptHash}'; base-uri 'none'; form-action 'none'; object-src 'none'"><title>公开材料核验 · 学习中心</title><style>${css}</style></head><body><a class="skip" href="#detail">跳到当前材料</a><header><a class="brand" href="http://127.0.0.1:3210/recommend">学习中心<span>公开材料核验</span></a><div class="actions"><label class="button">打开草案<input type="file" id="import" accept="application/json,.json"></label><button id="download" class="primary">下载修订草案</button></div></header><div id="notice" role="status" aria-live="polite">查看采集结果，核对原来源后整理修订；下载不会发布。</div><div class="workspace"><aside><h1>这批材料</h1><p id="batch"></p><div class="filter-field"><label for="filter">筛选检查结果</label><select id="filter"><option value="all">全部材料</option><option value="changed">观察到差异</option><option value="unverified">本次未核验</option><option value="initial">首次核验</option><option value="unchanged">采集文本一致</option></select></div><nav id="materials" aria-label="材料目录"></nav><div class="mobile-picker"><label for="picker">选择材料</label><select id="picker"></select></div><p class="aside-note">只检查已登记的 12 个原地址。页面差异需要人工判断，不代表知识已经改变。</p></aside><main id="detail" tabindex="-1"></main></div><footer>审核包保留短摘录与摘要，未保存网页全文。草案仅在当前窗口中，离开前请下载保存。</footer><script id="data" type="application/json">${data}</script><script>${script}</script></body></html>`;
}
