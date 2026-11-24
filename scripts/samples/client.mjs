import { calculate } from "./model.mjs";

const {unit,assessment,dataset,strategies,browserScope = "standalone"} = JSON.parse(document.querySelector("#sample-data").textContent);
const cacheKey = `learning-center:teaching-sample:${browserScope === "standalone" ? "" : browserScope + ":"}${unit.id}@${unit.version}`;
const blank = () => ({format:"learning-center/sample-outcome",version:1,unitId:unit.id,unitVersion:unit.version,datasetId:dataset.id,datasetVersion:dataset.version,rubricId:assessment.id,rubricVersion:assessment.version,answers:{window:"training",fee:2,slippage:6},selectedEvidence:[],ratings:{},help:[],attempts:[],externalHelp:false,updatedAt:null,persistence:"browser-draft-not-account",evaluationType:"self-review-and-local-numeric-check",timestampSource:"browser-clock"});
let state=blank(),persistFailed=false;
try {
  const raw=JSON.parse(localStorage.getItem(cacheKey)??"null");
  if(raw?.format===state.format&&raw.unitId===unit.id&&raw.unitVersion===unit.version&&raw.datasetVersion===dataset.version&&raw.rubricVersion===assessment.version){
    // Allow only bounded fields used by this sample; never render stored strings as HTML.
    const keys=new Set([...document.querySelectorAll("[data-answer]")].map(e=>e.dataset.answer));
    for(const [k,v] of Object.entries(raw.answers??{})) if(keys.has(k)&&typeof v==="string") state.answers[k]=v.slice(0,10000);
    for(const k of ["fee","slippage"]) if(Number.isFinite(raw.answers?.[k])&&raw.answers[k]>=0&&raw.answers[k]<=12)state.answers[k]=raw.answers[k];
    state.selectedEvidence=Array.isArray(raw.selectedEvidence)?raw.selectedEvidence.filter(x=>/^E[1-6]$/.test(x)).slice(0,6):[];
    for(const c of assessment.criteria) if(["0","1","2"].includes(raw.ratings?.[c.id]))state.ratings[c.id]=raw.ratings[c.id];
    state.help=Array.isArray(raw.help)?raw.help.filter(x=>typeof x?.id==="string"&&typeof x?.time==="string").slice(0,30):[];
    state.attempts=Array.isArray(raw.attempts)?raw.attempts.filter(x=>x?.unitVersion===unit.version&&typeof x?.id==="string").slice(0,50):[];
    state.externalHelp=raw.externalHelp===true;state.updatedAt=typeof raw.updatedAt==="string"?raw.updatedAt:null;
  }
} catch {document.querySelector("#draft-status").textContent="未能读取旧浏览器稿；可继续填写并下载。";}

const format=new Intl.NumberFormat("zh-CN",{maximumFractionDigits:2});
const percent=(bps)=>`${format.format(bps/100)}%`;
function persist(){
  state.updatedAt=new Date().toISOString();
  try {localStorage.setItem(cacheKey,JSON.stringify(state));persistFailed=false;document.querySelector("#draft-status").textContent="已存到此浏览器 · 未写入账号";}
  catch{persistFailed=true;document.querySelector("#draft-status").textContent="浏览器保存失败，当前内容仍在；请下载成果。";}
  updateOutcome();
}
function updateOutcome(){
  document.querySelector("#outcome-status").textContent=`本次记录了 ${state.attempts.length} 份作答、${state.help.length} 次提示/示范，${Object.keys(state.ratings).filter(k=>state.ratings[k]!=="").length} 项自评。文字判断尚未经过人工评议。`;
}
function bind(){
  for(const node of document.querySelectorAll("[data-answer]")){
    node.value=String(state.answers[node.dataset.answer]??"");
    node.addEventListener("input",()=>{state.answers[node.dataset.answer]=node.value;node.removeAttribute("aria-invalid");persist();if(node.id==="window")draw();});
  }
  for(const node of document.querySelectorAll("[data-rating]")){
    node.value=state.ratings[node.dataset.rating]??"";
    node.addEventListener("change",()=>{state.ratings[node.dataset.rating]=node.value;persist();});
  }
  for(const node of document.querySelectorAll("[data-evidence]")){
    node.checked=state.selectedEvidence.includes(node.value);
    node.addEventListener("change",()=>{state.selectedEvidence=[...document.querySelectorAll("[data-evidence]:checked")].map(e=>e.value);evidenceCount();persist();});
  }
  const external=document.querySelector("[data-external-help]");external.checked=state.externalHelp;
  external.addEventListener("change",()=>{state.externalHelp=external.checked;persist();});
  for(const detail of document.querySelectorAll("[data-help]")) detail.addEventListener("toggle",()=>{
    if(detail.open&&!state.help.some(x=>x.id===detail.dataset.help)){
      state.help.push({id:detail.dataset.help,task:detail.dataset.help.startsWith("practice")?unit.id+"-practice":assessment.transfer.id,time:new Date().toISOString()});persist();
    }
  });
  for(const range of document.querySelectorAll("[data-param]")){
    const name=range.dataset.param,number=document.querySelector(`[data-param-number="${name}"]`);
    range.value=number.value=state.answers[name];
    const change=(source)=>{
      const value=Number(source.value);
      if(source.value===""||!Number.isFinite(value)||value<0||value>12){source.setAttribute("aria-invalid","true");document.querySelector("#parameter-error").textContent="请输入 0—12 bps；图中暂保留上次有效参数。";return;}
      range.value=number.value=String(value);source.removeAttribute("aria-invalid");document.querySelector("#parameter-error").textContent="";state.answers[name]=value;persist();draw();
    };
    range.addEventListener("input",()=>change(range));number.addEventListener("input",()=>change(number));
  }
}
function evidenceCount(){const n=document.querySelector("#evidence-count");if(n)n.textContent=state.selectedEvidence.length?`已选 ${state.selectedEvidence.join("、")}。请解释它们如何改变下一步。`:"尚未选择资料";}
function draw(){
  const host=document.querySelector("#comparison");if(!host)return;
  const window=state.answers.window==="validation"?"validation":"training";
  const rows=strategies.filter(r=>r.window===window).map(r=>({...r,...calculate(r.grossBps,r.tradedMultiple,state.answers.fee,state.answers.slippage)}));
  const points=rows.flatMap(r=>[{label:`${r.strategy} 毛`,value:r.grossBps,color:"#b1d7dd"},{label:`${r.strategy} 净`,value:r.netBps,color:"#d9bc86"}]);
  const min=Math.min(0,...points.map(p=>p.value)),max=Math.max(1,...points.map(p=>p.value));
  const compact=(host.clientWidth||Math.min(innerWidth-72,650))<400;
  const scale=v=>(compact?70:112)+(v-min)/(max-min)*(compact?200:330),zero=scale(0);
  const ns="http://www.w3.org/2000/svg",svg=document.createElementNS(ns,"svg");svg.setAttribute("viewBox",`0 0 ${compact?380:590} 240`);svg.setAttribute("data-compact",String(compact));svg.setAttribute("aria-hidden","true");
  const add=(tag,attrs,content)=>{const e=document.createElementNS(ns,tag);for(const[k,v]of Object.entries(attrs))e.setAttribute(k,String(v));if(content!==undefined)e.textContent=content;svg.append(e);return e;};
  add("line",{x1:zero,x2:zero,y1:12,y2:224,stroke:"#708a9c","stroke-width":1});
  points.forEach((p,i)=>{const y=24+i*51,x=scale(p.value);add("text",{x:5,y:y+20},p.label);add("rect",{x:Math.min(zero,x),y,width:Math.max(.5,Math.abs(x-zero)),height:27,rx:3,fill:p.color,class:"bar"});add("text",{x:compact?282:460,y:y+20,class:"value"},percent(p.value));});
  host.replaceChildren(svg);host.setAttribute("aria-label",`${window==="training"?"训练":"另一个"}窗口，${rows.map(r=>`${r.strategy} 毛结果 ${percent(r.grossBps)}，净结果 ${percent(r.netBps)}`).join("；")}`);
  const table=document.createElement("table"),thead=document.createElement("thead"),tr=document.createElement("tr");
  for(const text of["方案","成交额 / 资金","成本 / 资金","净结果"]){const th=document.createElement("th");th.scope="col";th.textContent=text;tr.append(th);}thead.append(tr);table.append(thead);
  const tbody=document.createElement("tbody");for(const r of rows){const tr=document.createElement("tr");for(const text of[r.strategy,`${format.format(r.tradedMultiple)} 倍`,`${format.format(r.costBps)} bps`,`${format.format(r.netBps)} bps`]){const td=document.createElement("td");td.textContent=text;tr.append(td);}tbody.append(tr);}table.append(tbody);document.querySelector("#numeric-table").replaceChildren(table);
  const delta=rows[0].netBps-rows[1].netBps;
  document.querySelector("#comparison-summary").textContent=`合计成本 ${format.format(state.answers.fee+state.answers.slippage)} bps 时，${Math.abs(delta)<1e-8?"两方案净结果相等":`方案 ${delta>0?rows[0].strategy:rows[1].strategy} 的净结果领先 ${format.format(Math.abs(delta))} bps`}。这只比较当前数据与成本假设。`;
}
function navigate(focus=false){
  // A skip link is document navigation, not a change to the learning step.
  if(location.hash==="#main")return;
  let id=location.hash.slice(1);if(!unit.steps.some(s=>s.id===id))id="start";
  for(const panel of document.querySelectorAll("[data-panel]")){
    panel.hidden=panel.dataset.panel!==id;
    if(!panel.hidden){panel.classList.remove("arriving");requestAnimationFrame(()=>panel.classList.add("arriving"));if(focus){panel.focus({preventScroll:true});document.querySelector(".study-toolbar").scrollIntoView({block:"start",behavior:"instant"});}}
  }
  for(const link of document.querySelectorAll("[data-step]")) if(link.dataset.step===id)link.setAttribute("aria-current","step");else link.removeAttribute("aria-current");
  if(id==="practice")draw();
}
document.querySelector("#record-answer").addEventListener("click",()=>{
  const fields=assessment.transfer.fields,feedback=document.querySelector("#answer-feedback");
  const missing=fields.find(f=>String(state.answers[f.id]??"").trim()===""||(f.type==="number"&&!Number.isFinite(Number(state.answers[f.id]))));
  if(missing){const input=document.getElementById(missing.id);input.setAttribute("aria-invalid","true");input.focus();feedback.textContent=`请先填写“${missing.label}”。草稿仍保留。`;return;}
  if(state.attempts.length>=50){feedback.textContent="已保留 50 次作答，请先下载；不会覆盖旧作答。";return;}
  const result=fields.filter(f=>f.type==="number").map(f=>({field:f.id,correct:Math.abs(Number(state.answers[f.id])-f.expected)<=f.tolerance}));
  state.attempts.push({id:crypto.randomUUID(),time:new Date().toISOString(),unitVersion:unit.version,taskId:assessment.transfer.id,taskVersion:assessment.transfer.version,datasetVersion:dataset.version,rubricVersion:assessment.version,answers:structuredClone(state.answers),selectedEvidence:[...state.selectedEvidence],help:structuredClone(state.help),externalHelp:state.externalHelp,numericCheck:result,checkProvenance:"browser-rule-not-trusted-assessment",explanationReview:"not-reviewed"});
  persist();
  feedback.textContent=result.length?`已记录第 ${state.attempts.length} 次作答，${result.filter(r=>r.correct).length}/${result.length} 项数值相符。${result.some(r=>!r.correct)?"先检查成本分母和单位；可修改后再记录。":"文字解释仍需按标准对照。"}`:`已记录第 ${state.attempts.length} 次作答。请到“留下成果”按证据对照标准，开放判断尚未人工评议。`;
});
document.querySelector("#download").addEventListener("click",()=>{
  const artifact={...state,exportedAt:new Date().toISOString(),note:"内部小样自学成果；客户端记录及自评不构成能力认证。未连接正式账号/数据库。"};
  const url=URL.createObjectURL(new Blob([JSON.stringify(artifact,null,2)],{type:"application/json"}));const link=document.createElement("a");link.href=url;link.download=`${unit.id}-成果-${new Date().toISOString().slice(0,10)}.json`;link.click();setTimeout(()=>URL.revokeObjectURL(url),15000);
});
document.querySelector("#reset").addEventListener("click",()=>{
  if(!confirm("清除这个样本在此浏览器中的草稿、作答和提示记录？已下载的文件和正式账号不受影响。"))return;
  try{localStorage.removeItem(cacheKey);}catch{document.querySelector("#draft-status").textContent="未能清除浏览器稿；请检查浏览器存储设置。";return;}
  persistFailed=false;location.replace(location.pathname+"#start");location.reload();
});
window.addEventListener("hashchange",()=>navigate(true));
let resizeFrame;
window.addEventListener("resize",()=>{cancelAnimationFrame(resizeFrame);resizeFrame=requestAnimationFrame(draw);});
window.addEventListener("beforeunload",e=>{if(persistFailed){e.preventDefault();e.returnValue="";}});
bind();evidenceCount();updateOutcome();draw();navigate();
if(state.updatedAt)document.querySelector("#draft-status").textContent="已恢复此浏览器草稿 · 未写入账号";
