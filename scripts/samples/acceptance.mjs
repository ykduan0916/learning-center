import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
const report=resolve("docs/验收报告/2026-11-06-记忆路线规格与教学样本");
await mkdir(report,{recursive:true});
const {url}=JSON.parse(await readFile("work/teaching-samples/server.json","utf8"));
const browser=await chromium.launch({channel:"chrome",headless:true});
const context=await browser.newContext({viewport:{width:1440,height:1000},acceptDownloads:true});
const page=await context.newPage(),errors=[],requests=[],checks=[],layouts=[];
page.setDefaultTimeout(10000);
page.on("pageerror",e=>errors.push(e.message));
page.on("console",m=>{if(m.type()==="error")errors.push(m.text());});
page.on("request",r=>requests.push(r.url()));
const shot=async name=>page.screenshot({path:resolve(report,name+".png"),fullPage:false});
const step=async name=>{await page.getByRole("navigation",{name:"学习步骤"}).getByRole("link",{name}).click();await page.waitForTimeout(230);};
try {
  await page.goto(url);await shot("01-样本入口-桌面");
  await page.locator('a[href="/quant-cost.html"]').click();
  await page.getByLabel("你的判断（不确定也可以）").fill("先看成本分母和成交额，不能只比较毛结果。");
  await step("理解");
  await page.getByText("成本不是从毛收益里减一个费率",{exact:true}).click();
  await page.getByText("成本不是从毛收益里减一个费率",{exact:true}).scrollIntoViewIfNeeded();await shot("02-量化-公式与说明");
  assert(await page.locator(".katex").count()>0);
  await step("练习");await shot("03-量化-成本8-桌面");
  assert.match(await page.locator("#comparison-summary").innerText(),/方案 B.*120 bps/);
  await page.getByRole("spinbutton",{name:"平均不利滑点数值（bps）"}).fill("3");
  assert.match(await page.locator("#comparison-summary").innerText(),/方案 A.*150 bps/);
  await page.getByRole("spinbutton",{name:"费用数值（bps）"}).fill("-1");assert.match(await page.locator("#parameter-error").innerText(),/0—12/);
  await page.getByRole("spinbutton",{name:"费用数值（bps）"}).fill("2");
  await page.getByRole("spinbutton",{name:"平均不利滑点数值（bps）"}).fill("6");
  await page.getByLabel("研究窗口").selectOption("validation");
  assert.match(await page.locator("#numeric-table").innerText(),/-140 bps/);await shot("04-量化-另一窗口负结果");
  await page.getByLabel("研究窗口").selectOption("training");
  await page.getByLabel("解释刚才的变化：哪个参数会改变你的结论？").fill("成交额越大，合计成本改变的影响越大。8 bps 时 B 的净结果更高，但不能当成未来收益保证。");
  await step("换个情境");
  await page.getByRole("button",{name:"核对数值并记录这次作答"}).click();assert.equal(await page.locator(":focus").getAttribute("id"),"netX");await shot("05-量化-缺项反馈");
  await page.getByLabel("X 的净结果（bps）").fill("900");await page.getByLabel("Y 的净结果（bps）").fill("600");await page.getByLabel("两者相等时的合计成本（bps）").fill("2");
  await page.getByLabel("I1— I4 哪些可用、不可用或未知？为什么？").fill("I1 可用；I2 公开晚；I3 取得晚；I4 未知。仅按此系统当时可得判断。");
  await page.getByLabel("解释排序、分母和结论边界").fill("固定资金基准，成交额已含买卖。成本模型简化，还缺真实可成交性与风险数据。");
  await page.getByRole("button",{name:"核对数值并记录这次作答"}).click();assert.match(await page.locator("#answer-feedback").innerText(),/2\/3/);
  await page.getByText("查看提示 1",{exact:true}).click();
  await page.getByText("查看参考思路（会记录使用示范）",{exact:true}).click();await page.waitForTimeout(100);
  await page.getByLabel("X 的净结果（bps）").fill("100");await page.getByRole("button",{name:"核对数值并记录这次作答"}).click();assert.match(await page.locator("#answer-feedback").innerText(),/3\/3/);
  await step("留下成果");
  await page.locator("#rating-Q1").selectOption("2");await page.locator("#rating-Q3").selectOption("1");
  await page.getByLabel("下次从哪里继续？也可以写对评价的异议").fill("下次继续核验真实研究里数据的公开与取得时间。".repeat(60));
  await page.reload();assert.equal(await page.locator("#rating-Q1").inputValue(),"2");assert.match(await page.locator("#outcome-status").innerText(),/2 份作答、2 次提示/);
  const download=page.waitForEvent("download");await page.getByRole("button",{name:"下载本次成果"}).click();await (await download).saveAs(resolve(report,"quant-outcome-synthetic.json"));
  const q=JSON.parse(await readFile(resolve(report,"quant-outcome-synthetic.json"),"utf8"));assert.equal(q.attempts[0].answers.netX,"900");assert.equal(q.attempts[0].help.length,0);assert.equal(q.attempts[1].answers.netX,"100");assert.equal(q.attempts[1].help.length,2);assert.equal(q.persistence,"browser-draft-not-account");
  checks.push("quant: baseline, KaTeX, cost ranking reversal, negative result, invalid parameter, missing answer focus, wrong/correct numeric checks, first answer and assistance history, browser reload, export");
  await page.goto(url+"/sales-discovery.html");
  await page.getByLabel("你的判断（不确定也可以）").fill("报价时间不能直接证明预算和采购决定。");await step("练习");
  await page.locator('input[data-evidence][value="E2"]').check();await page.locator('input[data-evidence][value="E6"]').check();
  await page.getByLabel("它们支持什么、不能证明什么？下一步先问谁？").fill("E2 要求核验阻点，不能证明设备能解决全部晚发；E6 表示预算未定，先让财务和业务方确认决策条件。");await shot("06-销售-证据选择");
  await step("换个情境");
  const answers={evidence:"V2 只记录 12/40 的原因，交期解释不能扩展到其余 28 份。V1 是要求，不是原因已经核实。",questions:"先问销售原因缺失怎样产生；再向客户业务负责人核实交期的价值；向供应链确认两种交付方案的成本和边界。不同答案决定补数据还是小范围试验。",plan:"限定已确认受交期影响的客户，比较原交期与加急方案，观察按时交付、毛利和新增成本；如果毛利恶化且客户无价值认可，停止扩大。",uncertainty:"如果补齐的原因多数不是交期，应重做优先级；若客户确有紧急需求且接受限定费用，可先试小范围方案。"};
  for(const[key,value]of Object.entries(answers))await page.locator(`#${key}`).fill(value);
  await page.getByRole("button",{name:"记录这次作答",exact:true}).click();assert.match(await page.locator("#answer-feedback").innerText(),/尚未人工评议/);
  await page.getByText("查看参考思路（会记录使用示范）",{exact:true}).click();await page.waitForTimeout(100);
  await page.getByRole("button",{name:"记录这次作答",exact:true}).click();await step("留下成果");
  await page.locator("#rating-S1").selectOption("2");await page.getByText("展开评价锚点与补充方向",{exact:true}).first().click();await shot("07-销售-开放评价");
  const salesDownload=page.waitForEvent("download");await page.getByRole("button",{name:"下载本次成果"}).click();await (await salesDownload).saveAs(resolve(report,"sales-outcome-synthetic.json"));
  const s=JSON.parse(await readFile(resolve(report,"sales-outcome-synthetic.json"),"utf8"));assert.deepEqual(s.selectedEvidence,["E2","E6"]);assert.deepEqual(s.attempts[0].numericCheck,[]);assert.equal(s.attempts[1].help.length,1);
  await page.reload();assert.equal(await page.locator("#rating-S1").inputValue(),"2");await step("练习");assert(await page.locator('input[value="E2"]').isChecked());
  checks.push("sales: original evidence selection, independent open response, assistance retained, self-review distinctly labeled, browser reload, export with no automatic open-answer score");
  const viewports=[{width:1440,height:1000},{width:1024,height:768},{width:850,height:700},{width:849,height:700},{width:768,height:480},{width:600,height:700},{width:599,height:700},{width:390,height:844},{width:320,height:568}];
  for(const id of["quant-cost","sales-discovery"])for(const vp of viewports){
    await page.setViewportSize(vp);await page.goto(url+`/${id}.html#practice`);await page.waitForTimeout(220);
    for(const label of["起点","理解","练习","换个情境","留下成果"]){
      await step(label);
      if(label==="理解"){await page.locator('[data-panel="understand"] details').evaluateAll(nodes=>nodes.forEach(n=>n.open=true));}
      if(label==="换个情境"){await page.locator('[data-panel="transfer"] details').evaluateAll(nodes=>nodes.forEach(n=>n.open=true));}
      if(label==="留下成果"){await page.locator('[data-panel="outcome"] details').evaluateAll(nodes=>nodes.forEach(n=>n.open=true));}
      const measurement=await page.evaluate(()=>{const active=[...document.querySelectorAll('[data-panel]')].find(x=>!x.hidden);return{documentWidth:document.documentElement.scrollWidth,viewportWidth:innerWidth,controls:[...active.querySelectorAll('input,textarea,select,button')].filter(x=>x.getBoundingClientRect().width>0).map(x=>({name:x.id||x.name,left:x.getBoundingClientRect().left,right:x.getBoundingClientRect().right}))};});
      assert(measurement.documentWidth<=vp.width+1,`horizontal overflow ${id} ${vp.width} ${label}`);
      for(const control of measurement.controls)assert(control.left>=-1&&control.right<=vp.width+1,`control clipped: ${id} ${control.name}`);
      if(id==="quant-cost"&&label==="练习"){
        const textSize=await page.locator("#comparison svg").evaluate(svg=>Math.min(...[...svg.querySelectorAll("text")].map(t=>parseFloat(getComputedStyle(t).fontSize)*svg.clientWidth/svg.viewBox.baseVal.width)));
        assert(textSize>=12,`chart text too small: ${vp.width} ${textSize}`);measurement.chartTextPixels=textSize;
      }
      if(label==="留下成果")for(const select of await page.locator('[data-panel="outcome"] select').all())assert((await select.boundingBox()).height<70,"expanded rubric stretched select");
      layouts.push({sample:id,...vp,step:label,...measurement});
      if((vp.width===320&&label==="练习")||(vp.width===390&&label==="换个情境")||(vp.width===768&&label==="留下成果"))await shot(`${id}-${vp.width}x${vp.height}-${label}`);
    }
  }
  await page.setViewportSize({width:1024,height:768});await page.goto(url+"/quant-cost.html#start");await page.keyboard.press("Tab");
  assert.equal(await page.locator(":focus").innerText(),"跳到正文");await page.keyboard.press("Enter");await page.waitForFunction(()=>document.activeElement?.id==="main");await page.keyboard.press("Tab");
  const focused=await page.locator(":focus").evaluate(el=>({tag:el.tagName,outline:getComputedStyle(el).outlineStyle,width:getComputedStyle(el).outlineWidth}));assert.notEqual(focused.outline,"none");assert.notEqual(focused.width,"0px");await shot("08-键盘焦点");
  await page.emulateMedia({reducedMotion:"no-preference"});await page.evaluate(()=>{location.hash="practice";});await page.waitForTimeout(40);
  const normal=await page.locator('[data-panel="practice"]').evaluate(el=>({name:getComputedStyle(el).animationName,animations:el.getAnimations().length,opacity:getComputedStyle(el).opacity}));
  await page.emulateMedia({reducedMotion:"reduce"});await step("换个情境");
  const reduced=await page.locator('[data-panel="transfer"]').evaluate(el=>({name:getComputedStyle(el).animationName,animations:el.getAnimations().length}));assert.equal(reduced.name,"none");assert.equal(reduced.animations,0);checks.push("keyboard skip link and visible focus; ordinary transition and reduced-motion inspected");
  await step("留下成果");page.once("dialog",d=>d.accept());await page.getByRole("button",{name:"清除本浏览器中的这个样本草稿"}).click();await page.waitForLoadState("load");await page.waitForTimeout(150);
  assert.equal(await page.locator("#baseline").inputValue(),"");
  await page.goto(url+"/sales-discovery.html#outcome");assert.equal(await page.locator("#rating-S1").inputValue(),"2");checks.push("confirmed clear removes only current sample; the other sample draft remains");
  assert.equal(errors.length,0,errors.join("\n"));assert(requests.every(r=>r.startsWith(url)||r.startsWith("data:")),"unexpected external request");
  await writeFile(resolve(report,"browser-results.json"),JSON.stringify({status:"passed",executedAt:new Date().toISOString(),browser:browser.version(),url,checks,layouts,motion:{normal,reduced},pageErrors:errors,externalRequests:0,limits:["headless desktop Chrome with viewport emulation, not physical devices","no screen-reader study","local draft/export only, not account persistence","not expert or learner acceptance"]},null,2));
  console.log(JSON.stringify({status:"passed",checks,layoutCount:layouts.length,browser:browser.version(),motion:{normal,reduced}},null,2));
} catch(error){
  await page.screenshot({path:resolve(report,"failure.png"),fullPage:true}).catch(()=>{});
  await writeFile(resolve(report,"browser-failure.json"),JSON.stringify({time:new Date().toISOString(),message:error.message,pageUrl:page.url(),errors},null,2));
  throw error;
} finally{await browser.close();}
