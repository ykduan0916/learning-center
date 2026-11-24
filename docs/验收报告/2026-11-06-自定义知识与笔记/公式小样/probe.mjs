import {writeFile} from 'node:fs/promises';
import {createElement as h} from '../../node_modules/react/index.js';
import {renderToStaticMarkup} from '../../node_modules/react-dom/server.node.js';
import Markdown from './node_modules/react-markdown/index.js';
import math from './node_modules/remark-math/index.js';
import gfm from './node_modules/remark-gfm/index.js';
import katex from './node_modules/katex/dist/katex.mjs';
import {init} from './node_modules/mathjax/node-main.mjs';
const formulas=[['分式',String.raw`\frac{a+b}{c}`],['矩阵',String.raw`\begin{bmatrix}1&2\\3&4\end{bmatrix}`],['概率',String.raw`P(A\mid B)=\frac{P(B\mid A)P(A)}{P(B)}`],['多行',String.raw`\begin{aligned}y&=wx+b\\L&=(y-\hat y)^2\end{aligned}`],['分段',String.raw`f(x)=\begin{cases}x^2&x\ge0\\-x&x<0\end{cases}`],['积分求和',String.raw`\int_0^1x\,dx=\frac12,\quad\sum_{i=1}^ni=\frac{n(n+1)}2`],['长公式',String.raw`R_{\mathrm{net}}=\sum_{t=1}^{T}\left(w_t r_t-c_t\lvert w_t-w_{t-1}\rvert\right)-\lambda\sum_{t=1}^{T}\max(0,d_t-\tau)^2`]];
const results=[];const rows=[];
const mj=await init({loader:{load:['input/tex','output/svg']},startup:{typeset:false},svg:{fontCache:'none'}});
for(const [title,tex] of formulas){
 const start=performance.now();const k=katex.renderToString(tex,{throwOnError:true,trust:false,maxExpand:100,maxSize:10,displayMode:true});const kt=performance.now()-start;
 const a=performance.now();const node=await mj.tex2svgPromise(tex,{display:true});const m=mj.startup.adaptor.outerHTML(node);const mt=performance.now()-a;
 results.push({title,katexMs:kt,mathjaxMs:mt,katexMathML:k.includes('<math'),mathjaxSvg:m.includes('<svg')});
 rows.push(`<section><h2>${title}</h2><div class="pair"><div><p>KaTeX 0.19.1</p><div class="formula">${k}</div></div><div><p>MathJax 4.1.3</p><div class="formula">${m}</div></div></div></section>`);
}
function code({className,children}) { if(className?.includes('math-')){try{return h('span',{className:className.includes('math-display')?'formula':'formula-inline',dangerouslySetInnerHTML:{__html:katex.renderToString(String(children).trim(),{displayMode:className.includes('math-display'),trust:false,throwOnError:true,maxExpand:100,maxSize:10})}})}catch {return h('span',{className:'formula-error'},'公式待修正：'+children)}} return h('code',{className},children);}
const sample=String.raw`# 笔记样本
金额 $100 与 $250 保持原文，百分比 8%。行内公式 $$a^2+b^2=c^2$$。

| 内容 | 说明 |
|---|---|
| 概念 | 一段自己的理解 |

\`\`\`sql
select count(*) from example;
\`\`\`

$$
\frac{1}{
$$

这段正文应在错误公式之后正常显示。

[危险链接](javascript:alert(1))

<script>alert('xss')</script>

![外部图片](https://example.invalid/track.png)
`.replaceAll('\\`','`');
const body=renderToStaticMarkup(h(Markdown,{remarkPlugins:[gfm,[math,{singleDollarTextMath:false}]],components:{code,img:({alt})=>h('span',null,`图片：${alt}`)}},sample));
if(!body.includes('$100')||!body.includes('$250')||body.includes('href="javascript:')||body.includes('<script>')||body.includes('<img'))throw Error('Markdown boundary failed');
const errors=[];
for(const tex of [String.raw`\frac{`,String.raw`\unsupported{a}`,String.raw`\def\a{\a}\a`]){try{katex.renderToString(tex,{trust:false,maxExpand:100,maxSize:10});errors.push(false)}catch{errors.push(true)}}
if(errors.some(x=>!x))throw Error('Formula error isolation failed');
const html=`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>正文与公式验证</title><link rel="stylesheet" href="node_modules/katex/dist/katex.min.css"><style>:root{color-scheme:dark}*{box-sizing:border-box}body{margin:0;background:#0f1824;color:#f2f5f9;font:16px/1.8 system-ui}main{max-width:1120px;margin:auto;padding:32px}h1{font-size:30px}section{padding:20px 0;border-bottom:1px solid #344458}.pair{display:grid;grid-template-columns:1fr 1fr;gap:28px}.pair>div{min-width:0;background:#192638;border-radius:12px;padding:16px}.formula{display:block;max-width:100%;overflow-x:auto;padding:12px 4px}.formula-inline{display:inline-block;max-width:100%;vertical-align:middle;overflow-x:auto;padding:0}.formula-error{display:block;color:#f5c6ab;overflow-wrap:anywhere}p{margin:8px 0}code,pre{white-space:pre-wrap;overflow-wrap:anywhere}table{border-collapse:collapse}td,th{padding:8px;border:1px solid #52627a}a{color:#b1d7dd}@media(max-width:700px){main{padding:16px}.pair{grid-template-columns:1fr}}</style><main><h1>正文与公式验证</h1><p>技术样本，不是正式课程或产品页面。</p>${rows.join('')}<section>${body}</section></main></html>`;
await writeFile(new URL('index.html',import.meta.url),html);
await writeFile(new URL('results.json',import.meta.url),JSON.stringify({formulas:results,currencyPreserved:true,scriptEscaped:true,unsafeLinkRemoved:true,externalImageNotLoaded:true,errorCases:errors},null,2));
console.log(JSON.stringify({samples:results.length,errorCases:errors.length,currencyPreserved:true,markdownSafe:true}));
