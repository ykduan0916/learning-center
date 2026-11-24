import { readFile, writeFile, mkdir, cp } from "node:fs/promises";
import { resolve } from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import katex from "katex";

const base = resolve("content/samples/v1");
const integrated = process.argv.includes("--integrated");
const out = resolve(integrated ? ".runtime/samples" : "work/teaching-samples/site");
await mkdir(out, { recursive: true });
const readJson = async (path) => JSON.parse(await readFile(resolve(base, path), "utf8"));
const escape = (s) => String(s).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
const sourceCatalog = await readJson("materials.json");
const el = React.createElement;
function markdown(source) {
  return renderToStaticMarkup(el(Markdown, {
    remarkPlugins: [remarkGfm, [remarkMath, {singleDollarTextMath: false}]],
    components: {
      a: ({href, children}) => el("a", {href, target: "_blank", rel: "noopener noreferrer"}, children, el("span", {className: "sr-only"}, "（新标签页）")),
      table: ({children}) => el("div", {className: "table-scroll", role: "region", tabIndex: 0, "aria-label": "可横向滚动的数据表"}, el("table", null, children)),
      pre: ({children}) => el("div", {className: "pre-block"}, children),
      code: ({className, children}) => {
        if (className?.includes("math-inline") || className?.includes("math-display")) {
          const raw = String(children).trimEnd();
          if (raw.length > 4000) throw Error("Sample formula exceeds limit");
          return el("span", {className: className.includes("math-display") ? "math-block" : "math-inline", dangerouslySetInnerHTML: {__html: katex.renderToString(raw, {displayMode: className.includes("math-display"), trust: false, throwOnError: true, maxExpand: 100, maxSize: 10})}});
        }
        return el("code", null, children);
      },
      img: ({alt}) => el("span", null, alt || "图片未加载"),
    },
  }, source));
}
const shell = (title, body, payload = null) => {
const html = `<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#0f1824"><title>${escape(title)} · 学习中心小样</title><link rel="icon" href="data:,"><link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/katex/katex.min.css"></head><body><a class="skip" href="#main">跳到正文</a><header class="site-header"><a class="brand" href="/">学习中心 <span>教学小样</span></a><span class="site-note">内部试读 · 尚未专业审核</span></header>${body}<footer class="site-footer">两个样本用于验证教学结构。不会写入正式账号，不产生掌握认证或奖励。</footer>${payload ? `<script id="sample-data" type="application/json">${JSON.stringify({...payload, browserScope: integrated ? "__SAMPLE_BROWSER_SCOPE__" : "standalone"}).replaceAll("<", "\\u003c")}</script><script type="module" src="/client.mjs"></script>` : ""}</body></html>`;
return integrated ? html.replaceAll('href="/', 'href="/samples/').replaceAll('src="/', 'src="/samples/').replace('<span class="site-note">', '<a href="/profile" class="back">回到个人起点</a><span class="site-note">') : html;
};
const textarea = (id, label, rows = 4) => `<label class="field" for="${id}"><span>${escape(label)}</span><textarea id="${id}" name="${id}" rows="${rows}" maxlength="10000" autocomplete="off" data-answer="${id}"></textarea></label>`;
const evidenceHtml = (rows, selectable = false) => `<div class="evidence-grid">${rows.map((r) => `<${selectable ? "label" : "article"} class="evidence"><div class="evidence-heading">${selectable ? `<input type="checkbox" name="selectedEvidence" value="${r.id}" data-evidence>` : ""}<strong>${r.id}</strong><span>${escape(r.kind)}</span></div><p>${escape(r.text)}</p><small>${escape(r.source)}</small></${selectable ? "label" : "article"}>`).join("")}</div>`;
const cards = [];
for (const id of ["quant-cost", "sales-discovery"]) {
  const unit = await readJson(`${id}/unit.json`), assessment = await readJson(`${id}/assessment.json`), dataset = await readJson(`${id}/dataset.json`);
  const quant = id === "quant-cost";
  const content = await readFile(resolve(base, id, unit.lesson), "utf8");
  const sections = content.replace(/^# .*\n/, "").split(/^## /m);
  const lesson = `<div class="prose">${markdown(sections[0])}${sections.slice(1).map((s, i) => {const split=s.indexOf("\n");return `<details class="lesson-section" ${i === 0 ? "open" : ""}><summary>${escape(s.slice(0,split))}</summary>${markdown(s.slice(split+1))}</details>`;}).join("")}</div>`;
  const materials = unit.materials.map((m) => sourceCatalog.materials.find((s) => s.id === m.id));
  const cases = quant ? null : await readJson(`${id}/case.json`);
  let strategies = [], information = [];
  if (quant) {
    const lines = (await readFile(resolve(base, id, "strategies.csv"), "utf8")).trim().split("\n").slice(1);
    strategies = lines.map((l) => {const [window,strategy,gross,turnover]=l.split(",");return {window,strategy,grossBps:Number(gross),tradedMultiple:Number(turnover)};});
    const times = (await readFile(resolve(base,id,"information.csv"),"utf8")).trim().split("\n").map((l)=>l.split(","));
    information = times.slice(1).map((r)=>Object.fromEntries(times[0].map((h,i)=>[h,r[i]])));
  }
  const start = `<div class="intro-grid"><div><h2>这次，带走一个能复查的判断</h2><ul class="goal-list">${unit.goals.map((g) => `<li>${escape(g.statement)}</li>`).join("")}</ul><p class="quiet">设计估计 ${unit.estimatedMinutes.min}—${unit.estimatedMinutes.max} 分钟，尚未试学。可以分几次完成。</p><details><summary>起点要求，或者先补一点</summary>${unit.prerequisites.map((p) => `<p>${escape(p.statement)}</p><p>${escape(p.checkPrompt)}</p><p class="quiet">${escape(p.ifUnknown)}</p>`).join("")}</details></div><div class="writing"><h3>先留一个现在的想法</h3><p>${escape(assessment.baselinePrompt)}</p>${textarea("baseline","你的判断（不确定也可以）",5)}<p class="quiet">可以跳过。未回答会保留为未知。</p><a class="primary" href="#understand">进入讲解</a></div></div>`;
  const practice = quant ? `<div class="workbench"><div class="visual"><h2>毛结果的领先，会留下多少？</h2><p class="quiet">两种方案使用同一资金基准；图中数值是整个窗口的累计比率。</p><div id="comparison" role="img" aria-label="方案毛结果与净结果比较"></div><div id="numeric-table" tabindex="0" role="region" aria-label="可横向滚动的成本结果表"></div><p id="comparison-summary" class="takeaway" role="status"></p></div><div class="controls"><label class="field" for="window"><span>研究窗口</span><select id="window" name="window" data-answer="window"><option value="training">训练窗口</option><option value="validation">另一个窗口</option></select></label><label class="field" for="prediction"><span>改变参数前，你预计谁领先？</span><select id="prediction" name="prediction" data-answer="prediction"><option value="">先保留未知</option value="A">方案 A</option><option value="B">方案 B</option><option value="tie">可能持平</option></select></label>${[["fee","费用",2],["slippage","平均不利滑点",6]].map(([key,label,value])=>`<div class="parameter"><label for="${key}">${label}（bps / 成交额）</label><div class="range-row"><input type="range" id="${key}" name="${key}" min="0" max="12" step="0.5" value="${value}" data-param="${key}" aria-describedby="parameter-help"><input type="number" id="${key}-number" name="${key}-number" aria-label="${label}数值（bps）" min="0" max="12" step="0.5" value="${value}" inputmode="decimal" autocomplete="off" data-param-number="${key}"></div></div>`).join("")}<p id="parameter-help" class="quiet">每项 0—12 bps；两项相加后，按累计买卖成交额计算。这里使用固定模型，不执行用户代码。</p><p id="parameter-error" class="error" role="status"></p></div></div>${textarea("interpretation","解释刚才的变化：哪个参数会改变你的结论？",3)}<details><summary>查看训练窗口的临界条件</summary><p>两方案的临界合计成本是 20/3，约 6.67 bps。低于它时 A 领先，高于它时 B 领先；仅适用于本次线性模型与数据。</p></details>` : `<h2>哪些线索，应该先核实？</h2><p>选择最影响你下一步的两条资料，并解释选择。不同选择可以合理，关键是证据支持的范围。</p>${evidenceHtml(cases.evidence,true)}<p id="evidence-count" class="quiet" role="status">尚未选择资料</p>${textarea("interpretation","它们支持什么、不能证明什么？下一步先问谁？",5)}<details data-help="practice-reference"><summary>对照一种判断思路</summary><p>E2 使“晚发主要因为拣选”需要进一步验证；E6 使“客户已决定采购”不成立。可以先核对各环节时间和决策条件，也可以为有依据的订单组设计小试验。选择别的资料也要说明怎样影响行动。</p></details>`;
  const timeTable = quant ? `<details><summary>查看四条信息的可得时点</summary><p class="quiet">全部为合成时间；空值是未知。表格可横向滚动。</p><div class="table-scroll" role="region" aria-label="信息可得时间表" tabindex="0"><table><thead><tr><th>片段</th><th>事件发生</th><th>公开可得</th><th>系统取得</th><th>决策</th></tr></thead><tbody>${information.map((r)=>`<tr><th>${r.id}</th>${["event_at","available_at","ingested_at","decision_at"].map((f)=>`<td>${r[f] ? escape(r[f].replace("T"," ").replace("+08:00","（UTC+8）")) : "未知"}</td>`).join("")}</tr>`).join("")}</tbody></table></div></details>` : evidenceHtml(cases.variant.evidence);
  const transfer = `<h2>${quant ? "换一组数据，还能解释吗？" : escape(cases.variant.title)}</h2><p class="task-prompt">${escape(assessment.transfer.prompt)}</p>${timeTable}<div class="answer-grid">${assessment.transfer.fields.map((f)=>f.type==="number"?`<label class="field" for="${f.id}"><span>${escape(f.label)}</span><input type="number" id="${f.id}" name="${f.id}" inputmode="decimal" step="any" autocomplete="off" data-answer="${f.id}"></label>`:textarea(f.id,f.label,4)).join("")}</div><label class="external-help"><input type="checkbox" name="externalHelp" data-external-help>这次也用了页面之外的帮助</label><div class="actions"><button class="primary" id="record-answer">${quant?"核对数值并记录这次作答":"记录这次作答"}</button><span id="answer-feedback" role="status"></span></div><p class="quiet">数值核对只验证固定模型里的计算；文字解释留待分项评议。</p><div class="hints"><h3>卡住时，再看提示</h3>${unit.activities[0].hints.map((h,i)=>`<details data-help="${h.id}"><summary>查看提示 ${i+1}</summary><p>${escape(h.text)}</p></details>`).join("")}<details data-help="transfer-reference"><summary>查看参考思路（会记录使用示范）</summary><p>${escape(assessment.transfer.reference)}</p><p class="quiet">这是可公开的自学变式；看过参考后修改，会保留帮助历史，不记为独立首答。</p></details></div><a class="secondary" href="#outcome">去整理本次成果</a>`;
  const outcome = `<div class="outcome-heading"><div><h2>给这次判断留一个落点</h2><p>按证据对照每一项。不设总分，也不根据自评宣布掌握。</p></div><button id="download" class="primary">下载本次成果</button></div><div class="rubric-list">${assessment.criteria.map((c)=>`<article class="rubric"><div><h3>${escape(c.label)}</h3><details><summary>展开评价锚点与补充方向</summary><ul>${c.anchors.map((a)=>`<li><strong>${["证据不足","部分支持","本任务支持"][a.level]}</strong>：${escape(a.description)}</li>`).join("")}</ul><p class="quiet">可以补：${escape(c.remediation)}</p></details></div><label class="field" for="rating-${c.id}"><span>你的自评</span><select id="rating-${c.id}" name="rating-${c.id}" data-rating="${c.id}"><option value="">尚未对照</option value="0">证据不足</option><option value="1">部分支持</option><option value="2">本任务支持</option></select></label></article>`).join("")}</div>${textarea("nextStep","下次从哪里继续？也可以写对评价的异议",3)}<p id="outcome-status" class="takeaway"></p><p class="quiet">下载文件包含原答、修订、已用提示、数据和评价版本。浏览器稿不是账号保存；正式教学的持久化在 M2 接入。</p><button id="reset" class="plain">清除本浏览器中的这个样本草稿</button>`;
  const sources = `<details class="source-notes"><summary>材料、数据版本与核验状态</summary><p>${escape(dataset.provenance)}。${escape(dataset.purpose)}</p><p>数据版本 ${dataset.version}；正文与评价 1.0.0；专业审核和真实试学尚未进行。</p><ul>${materials.map((m)=>`<li><a href="${escape(m.url)}" target="_blank" rel="noopener noreferrer">${escape(m.title)}<span class="sr-only">（新标签页）</span></a><p>${escape(m.teachingUse)}</p><small>定位：${escape(m.locator)}。2026-11-06 查阅相关正文，不复制原课程。</small></li>`).join("")}</ul><div class="actions"><a href="/packages/${id}/lesson.md" download>下载讲解原文</a><a href="/packages/${id}/dataset.json" download>下载数据说明</a>${dataset.files.map((f)=>`<a href="/packages/${id}/${f.path}" download>下载 ${f.path}</a>`).join("")}</div></details>`;
  const body = `<main id="main" tabindex="-1"><div class="lesson-heading"><a class="back" href="/">返回两个样本</a><h1>${escape(unit.title)}</h1><p>${escape(unit.subtitle)}</p></div><div class="study-toolbar"><nav class="step-nav" aria-label="学习步骤">${unit.steps.map((s,i)=>`<a href="#${s.id}" data-step="${s.id}" ${i===0?'aria-current="step"':""}><span class="step-no" aria-hidden="true">${i+1}</span>${escape(s.title)}</a>`).join("")}</nav><p id="draft-status" role="status">尚未填写本次草稿</p></div><div class="stage-shell">${[["start",start],["understand",lesson+`<a class="primary" href="#practice">去做一次练习</a>`],["practice",practice+`<a class="secondary next-link" href="#transfer">换个情境检验</a>`],["transfer",transfer],["outcome",outcome]].map(([key,html])=>`<section class="stage" data-panel="${key}" tabindex="-1" ${key!=="start"?"hidden":""}>${html}</section>`).join("")}</div>${sources}<noscript>请开启 JavaScript 操作交互，或下载讲解原文阅读。</noscript></main>`;
  await writeFile(resolve(out,`${id}.html`),shell(unit.title,body,{unit,assessment,dataset,strategies,information}));
  cards.push(`<a class="sample-tile ${quant?"quant":"sales"}" href="/${id}.html"><div class="tile-visual" aria-hidden="true">${quant?`<div class="mini-chart"><span>毛结果</span><i class="long"></i><span>成本以后</span><i class="short"></i></div>`:`<div class="mini-evidence"><span>客户说法</span><span>待验证</span><span>下一步</span></div>`}</div><p class="domain">${escape(unit.domain)}</p><h2>${escape(unit.title)}</h2><p>${escape(unit.subtitle)}</p><span class="tile-action">打开这个样本</span></a>`);
}
await writeFile(resolve(out,"index.html"),shell("把学习变成一次判断",`<main id="main" tabindex="-1"><div class="index-heading"><p class="quiet">本次制作的两种学习活动</p><h1>带着一个问题，<br>留下自己的判断。</h1><p>一个改变参数，一个辨别证据。试着读、做、解释，再看能带走什么。</p></div><div class="sample-grid">${cards.join("")}</div><p class="preview-note">内部内容小样。可分步阅读、作答、下载成果；本地草稿不进入正式账号。</p></main>`));
await cp(resolve("scripts/samples/preview.css"),resolve(out,"style.css"));
await cp(resolve("scripts/samples/client.mjs"),resolve(out,"client.mjs"));
await cp(resolve("scripts/samples/model.mjs"),resolve(out,"model.mjs"));
await cp(resolve("node_modules/katex/dist"),resolve(out,"katex"),{recursive:true});
await cp(base,resolve(out,"packages"),{recursive:true});
console.log("Built 3 sample pages from versioned content; browser drafts only.");
