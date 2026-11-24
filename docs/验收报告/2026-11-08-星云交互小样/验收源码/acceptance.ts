import {chromium,expect,type Page} from '@playwright/test';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {resolve,join} from 'node:path';
const root=resolve('work/star-nebula/spatial');
const report=resolve('docs/验收报告/2026-11-08-星云交互小样',`spatial-${new Date().toISOString().replace(/[:.]/g,'-')}`);
await mkdir(report,{recursive:true});
const url=pathToFileURL(join(root,'知识空间图谱.html')).href;
const browser=await chromium.launch({channel:'chrome',headless:true});
const errors:string[]=[],network:string[]=[],checks:{name:string;result:unknown}[]=[];
async function newPage(width=1440,height=940,motion:'reduce'|'no-preference'='no-preference',touch=false){
 const p=await browser.newPage({viewport:{width,height},reducedMotion:motion,hasTouch:touch,deviceScaleFactor:1});p.setDefaultTimeout(10000);
 p.on('pageerror',e=>errors.push(e.message));p.on('request',r=>{if(/^https?:/.test(r.url()))network.push(r.url());});
 await p.goto(url);await p.waitForFunction(()=>Boolean((window as any).__starProbe?.().draws));return p;
}
const probe=(p:Page)=>p.evaluate(()=>(window as any).__starProbe());
async function settle(p:Page){await expect.poll(async()=>(await probe(p)).tween).toBe(false);}
async function shot(p:Page,name:string){await settle(p);await p.screenshot({path:join(report,`${name}.png`)});}
async function fit(p:Page){return p.evaluate(()=>{
 const visible=(e:Element)=>{const s=getComputedStyle(e);return s.display!=='none'&&s.visibility!=='hidden'&&e.getBoundingClientRect().width>0;};
 const nodes=[...document.querySelectorAll<HTMLElement>('.star-label:not([hidden]),.domain-label:not([hidden])')].filter(visible).map(e=>({title:e.innerText,r:e.getBoundingClientRect()}));
 const collisions=[];for(let i=0;i<nodes.length;i++)for(let j=i+1;j<nodes.length;j++){const a=nodes[i].r,b=nodes[j].r;if(a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top)collisions.push([nodes[i].title,nodes[j].title]);}
 const fixed=[...document.querySelectorAll<HTMLElement>('.intro,.search,.domain-nav,.relation-legend,.bottom-left,.view-switch,.scene-tools,.gesture-hint,.demo-note')].filter(visible);const chromeCollisions=[];
 for(const n of nodes)for(const el of fixed){const a=n.r,b=el.getBoundingClientRect();if(a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top)chromeCollisions.push([n.title,el.className]);}
 const state=(window as any).__starProbe(),stage=document.querySelector('.universe')!.getBoundingClientRect();
 const blockedCores=state.positions.filter((p:any)=>state.visible.includes(p.id)&&p.visible).flatMap((p:any)=>{const el=document.elementFromPoint(stage.left+p.x,stage.top+p.y)?.closest<HTMLElement>('[data-star]');return el&&el.dataset.star!==p.id?[{id:p.id,coveredBy:el.dataset.star}]:[];});
 const nav=document.querySelector('.domain-nav')!.getBoundingClientRect(),intro=document.querySelector('.intro')!.getBoundingClientRect(),legend=document.querySelector('.relation-legend')!.getBoundingClientRect();
 const chromeClear=innerWidth<=760||(intro.bottom<nav.top&&nav.bottom<legend.top);
 return {width:innerWidth,height:innerHeight,overflow:document.documentElement.scrollWidth>innerWidth,labels:nodes.length,collisions,chromeCollisions,blockedCores,chromeClear,chrome:{introBottom:intro.bottom,navTop:nav.top,navBottom:nav.bottom,legendTop:legend.top}};
});}
const record=(name:string,result:unknown=true)=>checks.push({name,result});
const distance=(a:number[],b:number[])=>Math.hypot(...a.map((x,i)=>x-b[i]));
const percentile=(a:number[],q:number)=>[...a].sort((x,y)=>x-y)[Math.floor((a.length-1)*q)];
try{
 const page=await newPage();const initial=await probe(page);
 await expect(page.locator('#scene-count')).toHaveText('72 个知识点 · 111 条关系');expect(initial.renderer).toBe('three-webgl2');expect(initial.drawCalls).toBeGreaterThan(0);expect(initial.triangles).toBeGreaterThan(0);expect(initial.nodeDepthRange[1]-initial.nodeDepthRange[0]).toBeGreaterThan(100);
 record('real WebGL scene, 72 nodes and 111 typed relations, decorative particles excluded',{renderer:initial.renderer,drawCalls:initial.drawCalls,triangles:initial.triangles,zRange:initial.nodeDepthRange,decorativeParticles:initial.decorativeParticles});await shot(page,'desktop-overview');
 await page.locator('[data-domain="finance"]').click();await settle(page);expect((await probe(page)).visible).toHaveLength(9);await shot(page,'finance-focus');record('domain focus');
 await page.getByRole('button',{name:'回到全景',exact:true}).click();await settle(page);
 await page.locator('#search-input').fill('交易成本');await expect(page.locator('#scene-count')).toContainText('1 个知识点');
 await page.getByRole('button',{name:'交易成本与策略收益，有积累，查看知识详情',exact:true}).click();await expect(page.locator('#detail-title')).toHaveText('交易成本与策略收益');
 await page.getByRole('button',{name:'我的积累',exact:true}).click();await page.locator('#evidence summary').filter({hasText:'交易成本敏感性分析'}).click();await expect(page.locator('#evidence details[open]')).toContainText('演示成果');await shot(page,'saved-evidence');record('search, detail and evidence expansion');
 await page.getByRole('button',{name:'知识联系',exact:true}).click();await page.getByRole('button',{name:'回测中的信息泄漏',exact:true}).click();await expect(page.locator('#detail-title')).toHaveText('回测中的信息泄漏');expect((await probe(page)).visible).toContain('finance-4');await expect(page.locator('#relations')).toContainText('先修 ←');await expect(page.locator('#relations')).toContainText('专业依赖与材料覆盖仍需审核');await shot(page,'graph-neighbors');record('relation navigation, direction, rationale and cross-filter visibility');
 await page.keyboard.press('Escape');await expect(page.locator('#knowledge-dialog')).not.toBeVisible();record('Escape closes modal');
 await page.getByRole('button',{name:'回到全景',exact:true}).click();await page.getByRole('button',{name:'我的积累 12',exact:true}).click();expect((await probe(page)).visible).toHaveLength(12);await shot(page,'personal-accumulation');record('personal accumulation filter, no mastery score');
 await page.locator('#list-button').click();await expect(page.locator('.list-row')).toHaveCount(12);await page.keyboard.press('Escape');record('equivalent filtered list');
 await page.locator('#search-input').fill('没有这个词XYZ');await expect(page.locator('#empty')).toBeVisible();await shot(page,'empty-search');await page.locator('#reset-search').click();record('empty result and reset');
 await page.locator('#motion').click();await settle(page);await expect.poll(async()=>(await probe(page)).running).toBe(false);const paused=await probe(page);await page.waitForTimeout(220);expect((await probe(page)).draws).toBe(paused.draws);record('pause stops rendering');
 const stage=await page.locator('.universe').boundingBox();if(!stage)throw Error('No stage');const start=await probe(page);
 await page.mouse.move(stage.x+stage.width*.52,stage.y+stage.height*.55);await page.mouse.down();await page.mouse.move(stage.x+stage.width*.52+260,stage.y+stage.height*.55+80,{steps:35});await page.mouse.up();await page.waitForTimeout(60);const dragged=await probe(page);
 expect(distance(dragged.camera,start.camera)).toBeGreaterThan(100);expect(dragged.selected).toBeNull();
 const pair=(s:any,a:string,b:string)=>{const p=s.positions.find((p:any)=>p.id===a),q=s.positions.find((p:any)=>p.id===b);return Math.hypot(p.x-q.x,p.y-q.y);};
 const beforeRatio=pair(start,'ai-0','finance-0')/pair(start,'sales-0','design-0'),afterRatio=pair(dragged,'ai-0','finance-0')/pair(dragged,'sales-0','design-0');expect(Math.abs(beforeRatio-afterRatio)).toBeGreaterThan(.03);
 await shot(page,'orbit-rotated');record('real pointer orbit changes camera and relative projected structure, no accidental selection',{beforeCamera:start.camera,afterCamera:dragged.camera,beforeRatio,afterRatio});
 const beforeZoom=distance(dragged.camera,dragged.target);await page.mouse.wheel(0,-110);await page.waitForTimeout(100);const zoomed=await probe(page);expect(distance(zoomed.camera,zoomed.target)).toBeLessThan(beforeZoom);record('wheel zoom still works when paused');
 await page.locator('#home').click();await settle(page);const state=await probe(page),point=state.positions.find((p:any)=>p.id==='ai-1');await page.mouse.click(stage.x+point.x,stage.y+point.y);await expect(page.locator('#detail-title')).toHaveText('本体与知识建模');await page.keyboard.press('Escape');record('actual projected star-core hit');
 const viewportResults=[];
 for(const [w,h] of [[1440,940],[1024,768],[761,820],[760,820],[390,844],[320,740],[1280,600]]){
  const p=await newPage(w,h,'reduce');const geometry=await fit(p);await shot(p,`viewport-${w}-${h}`);expect(geometry.overflow).toBe(false);expect(geometry.collisions).toEqual([]);expect(geometry.chromeCollisions).toEqual([]);expect(geometry.blockedCores).toEqual([]);expect(geometry.chromeClear).toBe(true);viewportResults.push(geometry);
  await p.locator('#list-button').click();await p.locator('#list-dialog').getByRole('button',{name:'商务谈判的论证结构',exact:false}).click();await expect(p.locator('#detail-title')).toHaveText('商务谈判的论证结构');await shot(p,`detail-${w}-${h}`);
  const box=await p.locator('#knowledge-dialog').boundingBox();expect(box!.x).toBeGreaterThanOrEqual(0);expect(box!.x+box!.width).toBeLessThanOrEqual(w+1);expect(box!.y+box!.height).toBeLessThanOrEqual(h+1);await p.close();
 }
 record('seven viewport overview and long-title detail geometry',viewportResults);
 const keyboard=await newPage(1440,940,'reduce');await keyboard.keyboard.press('Tab');await expect(keyboard.getByRole('link',{name:'跳到知识列表'})).toBeFocused();await keyboard.keyboard.press('Enter');await expect(keyboard.locator('#list-button')).toBeFocused();await keyboard.keyboard.press('Enter');await expect(keyboard.locator('#list-dialog')).toBeVisible();await keyboard.keyboard.press('Tab');await keyboard.keyboard.press('Enter');await expect(keyboard.locator('#knowledge-dialog')).toBeVisible();await shot(keyboard,'keyboard-detail');record('keyboard skip, list and selection');
 await keyboard.keyboard.press('Escape');const kBefore=await probe(keyboard);await keyboard.locator('#zoom-in').click();await settle(keyboard);await expect.poll(async()=>(await probe(keyboard)).running).toBe(false);const kAfter=await probe(keyboard);expect(distance(kAfter.camera,kAfter.target)).toBeLessThan(distance(kBefore.camera,kBefore.target));await keyboard.waitForTimeout(250);expect((await probe(keyboard)).clock).toBe(0);expect((await probe(keyboard)).draws).toBe(kAfter.draws);record('reduced motion stops ambient changes and keeps controls');
 const mobile=await newPage(390,844,'reduce',true);await mobile.locator('#list-button').tap();await mobile.locator('#list-dialog').getByRole('button',{name:'需求访谈与问题核验',exact:false}).tap();await expect(mobile.locator('#detail-title')).toHaveText('需求访谈与问题核验');await mobile.getByRole('button',{name:'我的积累',exact:true}).tap();await mobile.locator('#evidence summary').first().tap();await shot(mobile,'touch-evidence');record('touch list, node and expanded evidence');
 const fallback=await browser.newPage({viewport:{width:390,height:844}});await fallback.addInitScript(()=>{const original=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(type:string,...args:any[]){if(type==='webgl'||type==='webgl2')return null;return (original as any).call(this,type,...args);} as any;});await fallback.goto(url);await expect(fallback.locator('#canvas-fallback')).toBeVisible();await fallback.locator('#list-button').click();await expect(fallback.locator('.list-row')).toHaveCount(72);await fallback.locator('.list-row').first().click();await expect(fallback.locator('#detail-title')).toHaveText('实体身份与对齐');await shot(fallback,'webgl-unavailable');record('WebGL unavailable preserves list and details');
 const loss=await newPage(1024,768,'reduce');await loss.evaluate(()=>{const gl=document.querySelector<HTMLCanvasElement>('#sky')!.getContext('webgl2')!;gl.getExtension('WEBGL_lose_context')!.loseContext();});await expect(loss.locator('#canvas-fallback')).toBeVisible();await expect.poll(async()=>(await probe(loss)).running).toBe(false);await loss.locator('#list-button').click();await expect(loss.locator('.list-row')).toHaveCount(72);record('actual WebGL context loss falls back to list');
 const slow=await newPage(390,844);const cdp=await slow.context().newCDPSession(slow);await cdp.send('Emulation.setCPUThrottlingRate',{rate:4});const intervals=await slow.evaluate(()=>new Promise<number[]>(resolve=>{const a:number[]=[];let prior=performance.now();function f(t:number){a.push(t-prior);prior=t;if(a.length===90)resolve(a);else requestAnimationFrame(f);}requestAnimationFrame(f);}));const slowState=await probe(slow);record('desktop and 4x CPU Chrome simulation performance',{desktopDrawP95:percentile((await probe(page)).drawMs,.95),slowDrawP95:percentile(slowState.drawMs,.95),slowFrameIntervalP95:percentile(intervals,.95),notARealMobileDevice:true});
 await page.locator('#motion').click();await page.waitForTimeout(80);await page.evaluate(()=>Object.defineProperty(document,'hidden',{configurable:true,get:()=>true}));await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));const hidden=await probe(page);await page.waitForTimeout(120);expect((await probe(page)).draws).toBe(hidden.draws);record('visibility handler suspends frames (simulated hidden document)');
 expect(errors).toEqual([]);expect(network).toEqual([]);record('no page errors or external HTTP requests',{errors,network});
 await writeFile(join(report,'result.json'),JSON.stringify({at:new Date().toISOString(),browser:await browser.version(),htmlHash:createHash('sha256').update(await readFile(join(root,'知识空间图谱.html'))).digest('hex'),checks},null,2),{flag:'wx'});console.log(JSON.stringify({report,checks:checks.length,passed:true}));
}catch(error){await writeFile(join(report,'failure.json'),JSON.stringify({error:String(error),checks,errors,network},null,2));console.error(JSON.stringify({report,error:String(error)}));throw error;}finally{await browser.close();}
