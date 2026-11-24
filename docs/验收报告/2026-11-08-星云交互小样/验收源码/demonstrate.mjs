import {chromium,expect} from '@playwright/test';
import {mkdir,writeFile,rename} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
const report=resolve('docs/验收报告/2026-11-08-星云交互小样',`spatial-gestures-${new Date().toISOString().replace(/[:.]/g,'-')}`);
await mkdir(report,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
const context=await browser.newContext({viewport:{width:1440,height:940},recordVideo:{dir:report,size:{width:1440,height:940}}});
const page=await context.newPage();const url=pathToFileURL(resolve('work/star-nebula/spatial/知识空间图谱.html')).href;
const results=[];const probe=p=>p.evaluate(()=>window.__starProbe());const dist=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
try{
 await page.goto(url);await page.waitForFunction(()=>window.__starProbe?.().draws>0);await page.waitForTimeout(800);
 const label=page.locator('.star-label:not([hidden])').filter({hasText:'本体与知识建模'});const rect=await label.boundingBox();expect(rect).not.toBeNull();const before=await probe(page);
 const x=rect.x+rect.width/2,y=rect.y+rect.height/2;
 await page.mouse.move(x,y);await page.mouse.down();for(let i=1;i<=90;i++){await page.mouse.move(x+i*2.9,y+i*.5);await page.waitForTimeout(24);}await page.mouse.up();await page.waitForTimeout(500);
 const after=await probe(page);expect(dist(before.camera,after.camera)).toBeGreaterThan(100);expect(after.selected).toBeNull();results.push({name:'drag starts on knowledge label and rotates without selection',before:before.camera,after:after.camera});await page.screenshot({path:join(report,'rotated-from-label.png')});
 const stage=await page.locator('.universe').boundingBox();const sx=stage.x+stage.width*.6,sy=stage.y+stage.height*.5;
 await page.mouse.move(sx,sy);await page.mouse.down();for(let i=1;i<=70;i++){await page.mouse.move(sx-i*2.8,sy-i*.4);await page.waitForTimeout(24);}await page.mouse.up();await page.waitForTimeout(600);
 await page.locator('#home').click();await expect.poll(async()=>(await probe(page)).tween).toBe(false);await page.waitForTimeout(500);
 await page.locator('#list-button').click();await page.locator('#list-dialog').getByRole('button',{name:'本体与知识建模',exact:false}).click();await expect(page.locator('#detail-title')).toHaveText('本体与知识建模');await page.waitForTimeout(1600);await page.screenshot({path:join(report,'focused-knowledge.png')});
 const video=page.video();await context.close();const original=await video.path();await rename(original,join(report,'真实旋转与点选.webm'));
 const mobile=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,reducedMotion:'reduce'});await mobile.goto(url);await mobile.waitForFunction(()=>window.__starProbe?.().draws>0);const cdp=await mobile.context().newCDPSession(mobile);
 const mBefore=await probe(mobile);await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{id:1,x:95,y:465}]});for(let i=1;i<=12;i++)await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{id:1,x:95+i*8,y:465+i*2}]});await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await mobile.waitForTimeout(50);const mAfter=await probe(mobile);expect(dist(mBefore.camera,mAfter.camera)).toBeGreaterThan(50);expect(mAfter.selected).toBeNull();results.push({name:'one-finger touch orbit',before:mBefore.camera,after:mAfter.camera});
 await mobile.locator('#home').tap();await expect.poll(async()=>(await probe(mobile)).tween).toBe(false);const zBefore=await probe(mobile);
 await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{id:1,x:125,y:495},{id:2,x:265,y:495}]});for(let i=1;i<=10;i++)await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{id:1,x:125-i*4,y:495},{id:2,x:265+i*4,y:495}]});await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await mobile.waitForTimeout(50);const zAfter=await probe(mobile);expect(dist(zAfter.camera,zAfter.target)).toBeLessThan(dist(zBefore.camera,zBefore.target));expect(zAfter.selected).toBeNull();results.push({name:'two-finger pinch, no accidental selection',beforeDistance:dist(zBefore.camera,zBefore.target),afterDistance:dist(zAfter.camera,zAfter.target)});
 await mobile.screenshot({path:join(report,'touch-pinch.png')});
 await writeFile(join(report,'result.json'),JSON.stringify({at:new Date().toISOString(),browser:await browser.version(),results,video:'真实旋转与点选.webm',mobile:'Chrome touch simulation, not real hardware'},null,2));console.log(JSON.stringify({report,passed:true}));
}catch(error){await writeFile(join(report,'failure.json'),JSON.stringify({error:String(error),results},null,2));throw error;}finally{await browser.close();}
