import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import katex from "katex";
import type { PacketView } from "./packet";
import { steps, categories, roles } from "./schema";

const esc = (s: unknown) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const el = React.createElement;
function markdown(source: string) {
  return renderToStaticMarkup(
    el(
      Markdown,
      {
        remarkPlugins: [
          remarkGfm,
          [remarkMath, { singleDollarTextMath: false }],
        ],
        components: {
          h1: ({ children }) => el("h3", null, children),
          h2: ({ children }) => el("h4", null, children),
          h3: ({ children }) => el("h5", null, children),
          a: ({ href, children }) =>
            el(
              "a",
              { href, target: "_blank", rel: "noopener noreferrer" },
              children,
              "（新标签页）",
            ),
          img: ({ alt }) => el("span", null, alt || "图片未载入"),
          table: ({ children }) =>
            el(
              "div",
              {
                className: "table-scroll",
                tabIndex: 0,
                role: "region",
                "aria-label": "可横向滚动的表格",
              },
              el("table", null, children),
            ),
          code: ({ className, children }) => {
            if (
              className?.includes("math-inline") ||
              className?.includes("math-display")
            ) {
              const raw = String(children).trimEnd();
              if (raw.length > 4000) throw Error("审核材料公式过长。");
              return el("span", {
                className: className.includes("math-display")
                  ? "math-block"
                  : "math-inline",
                dangerouslySetInnerHTML: {
                  __html: katex.renderToString(raw, {
                    displayMode: className.includes("math-display"),
                    trust: false,
                    throwOnError: true,
                    maxExpand: 100,
                    maxSize: 10,
                  }),
                },
              });
            }
            return el("code", null, children);
          },
        },
      },
      source,
    ),
  );
}
const options = (entries: Record<string, string>) =>
  Object.entries(entries)
    .map(
      ([value, label]) =>
        `<option value="${esc(value)}">${esc(label)}</option>`,
    )
    .join("");
const field = (id: string, label: string, hint = "", rows = 3) =>
  `<label class="field" for="${id}"><span>${esc(label)}</span>${hint ? `<small>${esc(hint)}</small>` : ""}<textarea id="${id}" rows="${rows}" maxlength="10000"></textarea></label>`;
export function renderPacket(
  packet: PacketView,
  css: string,
  script: string,
  scriptHashHex: string,
) {
  const safePayload = JSON.stringify({
    id: packet.id,
    appBuild: packet.appBuild,
    units: packet.units.map((u) => ({ ref: u.ref, title: u.title })),
  }).replaceAll("<", "\\u003c");
  const materials = packet.units
    .map(
      (
        u,
      ) => `<section data-material="${u.ref.unitId}" ${u === packet.units[0] ? "" : "hidden"}>
    <h2>${esc(u.title)}</h2><p class="muted">正文 ${esc(u.ref.unitVersion)} / 数据 ${esc(u.ref.datasetVersion)} / 评价 ${esc(u.ref.assessmentVersion)}。均为内部样本，领域审核未完成。</p>
    <details><summary>目标、活动与评价的对应</summary><div class="table-scroll" tabindex="0" role="region" aria-label="目标与评价对应表"><table><thead><tr><th>目标</th><th>需要的证据</th><th>学习活动</th><th>评价项</th></tr></thead><tbody>${u.goals.map((g) => `<tr><td><strong>${esc(g.id)}</strong><p>${esc(g.statement)}</p></td><td>${esc(g.evidence)}</td><td>${esc(g.activities.join("、"))}</td><td>${esc(g.criteria.join("、"))}</td></tr>`).join("")}</tbody></table></div><p class="muted">对应关系存在不等于教学内容充分，仍需逐项审阅。</p></details>
    <details><summary>讲解原文</summary><article class="prose">${markdown(u.snapshot.lesson)}</article></details>
    <details><summary>数据口径与来源</summary><p>${esc(u.snapshot.dataset.provenance)}</p><p>${esc(u.snapshot.dataset.purpose)}</p><p>${esc(u.snapshot.dataset.timeSemantics)}</p><ul>${u.snapshot.dataset.limitations.map((l) => `<li>${esc(l)}</li>`).join("")}</ul><ul>${u.snapshot.materials.map((m) => `<li><a href="${esc(m.url)}" target="_blank" rel="noopener noreferrer">${esc(m.title)}（新标签页）</a><p>${esc(m.teachingUse)}</p><small>${esc(m.locator)}；查阅记录 ${esc(m.checkedAt)}</small></li>`).join("")}</ul><div class="downloads">${["unit.json", "lesson.md", "dataset.json", "assessment.json", ...u.snapshot.dataset.files.map((f) => f.path)].map((p) => `<a href="./sources/${u.ref.unitId}/${esc(p)}" download>下载 ${esc(p)}</a>`).join("")}</div></details>
    <details><summary>评议说明与参考思路</summary><article class="prose">${markdown(u.reviewGuide)}</article><p>${esc(u.snapshot.assessment.transfer.reference)}</p></details>
    <details><summary>版本指纹</summary><p>正式学习内容快照摘要：</p><code class="hash">${u.ref.snapshotHash}</code><p>本包生成时记录的应用构建：${esc(packet.appBuild)}。不自动读取你的账号或当前尝试。</p></details>
  </section>`,
    )
    .join("");
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="theme-color" content="#0f1824"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${Buffer.from(scriptHashHex, "hex").toString("base64")}' ; style-src 'unsafe-inline'; font-src 'self' data:; img-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'"><title>试学记录 · 学习中心</title><link rel="icon" href="data:,"><style>${css}</style></head><body>
  <a class="skip" href="#main">跳到记录</a>
  <header class="header"><a href="http://127.0.0.1:3210/learn" target="_blank" rel="noopener noreferrer" class="brand">学习中心 <span>打开学习工作区 ↗</span></a><span class="local-label">本地反馈文件</span></header>
  <main id="main" tabindex="-1"><div class="intro"><div><h1>把卡住的地方留下来</h1><p>哪一步讲不清，哪次判断有收获。带着具体位置回来，帮我们把下一版做得更好。</p></div><p class="note">学习仍在原账号保存。<br>这里填写的反馈需主动下载，不会发送或写入账号。</p></div>
  <div class="workspace"><aside><nav class="unit-nav" aria-label="选择试学单元">${packet.units.map((u, i) => `<button type="button" data-unit="${u.ref.unitId}" ${i === 0 ? 'aria-current="true"' : ""}><span>${esc(u.domain)}</span><strong>${esc(u.title)}</strong><small>内部样本 ${esc(u.ref.unitVersion)}</small></button>`).join("")}</nav><div class="wayfinding"><h2>先学，再记录</h2><ol><li>在工作区完成一段学习</li><li>记下具体位置与原本期待</li><li>下载文件，保留原始反馈</li></ol><p>不必一次填完。换单元会保留当前页内的草稿；关闭前请分别下载。</p></div></aside>
  <div class="editor"><div class="editor-head"><h2 id="selected-title">${esc(packet.units[0].title)}</h2><button id="import-button" class="plain" type="button">打开已有反馈</button><input type="file" id="import-file" accept="application/json,.json" hidden></div>
  <p id="status" role="status" class="status">尚未填写。只在当前页面暂存。</p><p id="error" role="alert" class="error" hidden></p>
  <form id="feedback-form" novalidate><div class="fields two"><label class="field" for="step"><span>发生在哪一步</span><select id="step">${options(steps)}</select></label><label class="field" for="category"><span>这条反馈主要是</span><select id="category">${options(categories)}</select></label></div>
  <label class="field" for="location"><span>具体位置</span><small>段落、题目、参数或操作名称，例如“练习中的费用和滑点”。</small><input id="location" maxlength="200"></label>
  <div class="fields two">${field("expected", "你原本期待", "希望看懂、判断或完成什么？", 4)}${field("actual", "实际发生", "具体卡在哪里，或出现了什么不同？", 4)}</div>
  <div class="fields two"><label class="field" for="alias"><span>记录人代号</span><small>用你能认出的名字即可，不需要邮箱。</small><input id="alias" maxlength="200"></label><label class="field" for="role"><span>这次以什么身份记录</span><small>这里记录你的自述，不认证身份。</small><select id="role">${options(roles)}</select></label></div>
  <details id="context-details"><summary>补充背景、帮助与证据</summary><div class="fields two"><label class="field" for="priorExposure"><span>以前见过这个单元吗</span><select id="priorExposure">${options({ unknown: "暂不确定", new: "第一次看到", seen: "以前看过题目或内容" })}</select></label><label class="field" for="assistance"><span>这次用了什么帮助</span><select id="assistance">${options({ unknown: "尚未记录", none: "自述未使用帮助", hint: "页面提示", reference: "参考思路或示范", external: "外部资料或工具", host: "他人提示", multiple: "多种帮助（下方说明）" })}</select></label></div>${field("assistanceNote", "帮助的具体内容", "包括外部资料或他人提示。")}${field("goal", "你想通过这次学习做到什么")}${field("background", "与这次学习相关的已有基础")}${field("evidenceNote", "复现步骤或作品引用", "只填写你愿意提供的片段或记录代号。不会自动附上全部作答。")}</details>
  <details><summary>收获、影响与下一步</summary><label class="field" for="impact"><span>对这次学习的影响</span><select id="impact">${options({ unknown: "暂不确定", blocking: "无法继续或成果丢失", major: "明显影响理解或判断", minor: "仍能继续，但需要改进" })}</select></label>${field("takeaway", "现在能讲清什么，什么仍不确定")}${field("nextStep", "下次回来想继续什么")}</details>
  <p id="exposure" class="muted">尚未在本表打开含参考的审核材料。</p><p id="import-meta" class="muted" hidden></p>
  <div class="actions"><button type="button" id="download-ready" class="primary">下载完整反馈</button><button type="button" id="download-draft" class="secondary">先下载草稿</button></div><p class="download-note">下载后请确认文件已保留。打开文件继续填写，更新后会下载另一份；原文件不会被改写。“完整”只指必填信息齐全。</p></form>
  </div></div>
  <details id="review-materials" class="review-materials"><summary><span>领域审核材料</span><small>包含参考思路，独立作答前请先不打开</small></summary><p class="review-warning">打开会记入本表的参考接触情况；正式账号中的帮助记录保持不变。这里是待审核材料，工具不认证审核者身份，也不自动发布课程。</p>${materials}</details>
  <footer>本包生成于 ${esc(new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Shanghai" }).format(new Date(packet.generatedAt)))}（北京时间）。真人试学、领域审核与工程检查分别记录。</footer></main>
  <script id="packet-data" type="application/json">${safePayload}</script><script>${script}</script><noscript>填写与下载反馈需要JavaScript；原始材料在同目录sources中。</noscript></body></html>`;
}
