import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const {chromium}=createRequire(import.meta.url)(process.env.ANNOTAFLOW_PLAYWRIGHT_MODULE);
const base=process.argv[2],folder=path.resolve('backend/private_data/verification');
fs.mkdirSync(folder,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:process.env.ANNOTAFLOW_BROWSER_EXECUTABLE||undefined});
const context=await browser.newContext({viewport:{width:1366,height:960}});
await context.addCookies([{name:'sessionid',value:process.env.ANNOTAFLOW_ROUTING_SESSION,url:base}]);
const page=await context.newPage(),errors=[],writes=[];
page.setDefaultTimeout(20000);
page.on('pageerror',error=>errors.push(error.message));
page.on('request',r=>{if(r.url().endsWith('/decision'))writes.push(r.postDataJSON());});
const click=name=>page.locator(`[data-action="collaboration:${name}"]`).first().click();
const groups=page.locator('#hitl-workspace-slot .model-groups');
async function capture(name){
 await page.waitForTimeout(300);
 await page.screenshot({path:path.join(folder,name+'.png'),fullPage:true,animations:'disabled'});
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),name);
}
try{
 await page.goto(base+'/#annotation');
 await page.locator('[data-action="annotation:start"]').click();
 const form=page.locator('form[data-submit="annotation:start"]');
 await form.locator('[type=submit]').click();
 await form.locator('[name=inference_mode]').selectOption('local_first');
 await form.locator('[name=confidence_threshold]').fill('85');
 assert.ok(await form.locator('[name=model_id]').inputValue());
 await capture('routing-options');
 await form.locator('[type=submit]').click();
 await form.locator('[type=submit]').click();
 await capture('routing-confirm');
 await form.locator('[type=submit]').click();
 await groups.waitFor();
 assert.equal(writes.length,0);
 assert.equal(await page.locator('.yt-comment-text').count(),0);
 assert.match(await groups.innerText(),/85%/);
 for(const key of ['local_confident','agreement','disagreement','local_fallback']){
  assert.equal(await groups.locator(`[data-group="${key}"] strong`).innerText(),'1');
 }
 await capture('routing-results');
 await page.setViewportSize({width:360,height:900});
 await capture('routing-mobile');
 await page.setViewportSize({width:1366,height:960});
 await groups.locator('button[data-group="local_confident"]').click();
 await page.locator('.local-confidence').filter({hasText:'95.0%'}).waitFor();
 assert.equal(writes.length,0);
 await page.locator('[data-action="collaboration:useLocal"]').click();
 await page.locator('.yt-comment-text').filter({hasText:'Bình luận mẫu 2'}).waitFor();
 await click('groups');
 await page.locator('[role=dialog] button[data-group="agreement"]').click();
 await page.locator('[data-consensus]').waitFor();
 await page.keyboard.press('1');
 await page.locator('.yt-comment-text').filter({hasText:'Bình luận mẫu 2'}).waitFor();
 assert.equal(writes.length,2);
 await click('start');
 const next=page.locator('form[data-submit="collaboration:start"]');
 await next.locator('[type=submit]').click();
 await next.locator('[name=inference_mode]').selectOption('parallel');
 assert.ok(await next.locator('[name=confidence_threshold]').isDisabled());
 for(let step=0;step<3;step++)await next.locator('[type=submit]').click();
 await groups.waitFor();
 assert.equal(await groups.locator('[data-group="agreement"] strong').innerText(),'2');
 assert.equal(await groups.locator('[data-group="local_confident"]').count(),0);
 await capture('routing-parallel');
 const go=async id=>{
  await page.locator('#sidebar nav [href="#'+id+'"]').click();
  await page.locator('main[data-page="'+id+'"]:not(:has(.route-loading))').waitFor();
 };
 await go('overview');
 await page.locator('.studio-run').first().waitFor();
 await capture('studio-overview');
 await page.locator('#sidebar details:has([href="#comparison"]) summary').click();
 await go('comparison');
 await page.locator('.ratio').waitFor();
 await capture('studio-comparison');
 await go('exports');
 await page.locator('[data-action="exports:preview"]').click();
 await page.locator('#export-examples h3').waitFor();
 assert.match(await page.locator('#export-examples h3').innerText(),/2 \/ 4/);
 await capture('studio-exports');
 await go('datasets');
 await page.locator('[data-action="datasets:import"]').first().click();
 const importer=page.locator('.import-dialog form');
 await importer.locator('[name=text]').fill('Dòng mẫu\nDòng mẫu\nThêm một dòng');
 await importer.locator('[type=submit]').click();
 await importer.locator('.import-preview b').waitFor();
 assert.match(await importer.locator('.import-preview b').innerText(),/2 mới · 1 trùng/);
 await capture('studio-import');
 await page.locator('[data-tab=json]').click();
 await importer.locator('input[type=file]').setInputFiles({name:'example.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify([{text:'Dòng mới'},'Dòng mới',{}]))});
 await importer.locator('[type=submit]').click();
 await importer.locator('.import-preview b').waitFor();
 assert.match(await importer.locator('.import-preview b').innerText(),/1 mới · 1 trùng · 1 lỗi/);
 await page.keyboard.press('Escape');
 await go('overview');
 await page.locator('.home-metrics [data-status=reviewed]').click();
 await page.locator('.inline-comment').first().waitFor();
 assert.equal(await page.locator('.inline-comment').count(),2);
 await page.locator('.inline-comment').first().click();
 await page.locator('.comment-drawer').waitFor();
 await capture('studio-details');
 await page.keyboard.press('Escape');
 await go('overview');
 await page.setViewportSize({width:360,height:860});
 await capture('studio-overview-mobile');
 await page.setViewportSize({width:1366,height:960});
 // Exercise page boundaries with a synthetic list only, leaving saved decisions unchanged.
 await page.route(/\/studio\/collaboration\/runs\/\d+(\?.*)?$/,async route=>{
  const response=await route.fetch(),body=await response.json();
  body.rows=Array.from({length:51},(_,i)=>({...body.rows[0],id:10000+i,comment_id:10000+i,text:'Queue '+i}));
  await route.fulfill({response,json:body});
 });
 await page.locator('.studio-run [data-action="overview:resume"]').first().click();
 await groups.waitFor();
 await page.locator('.hitl-queue summary').first().click();
 assert.equal(await page.locator('.hitl-queue tbody tr').count(),50);
 await page.locator('.hitl-queue [data-page="1"]').click();
 assert.equal(await page.locator('.hitl-queue tbody tr').count(),1);
 assert.match(await page.locator('.hitl-queue tbody').innerText(),/Queue 50/);
 for(const route of ['projects','models','members','versions','project-settings','quality','evaluation','account','datasets']){
  await page.goto(base+'/#'+route);
  const main=page.locator('main[data-page="'+route+'"]:not(:has(.route-loading))');
  await main.waitFor();
  assert.equal(await main.locator('[data-action="ui:retryRoute"]').count(),0,route);
  await capture('studio-'+route);
  await page.setViewportSize({width:360,height:860});
  await capture('studio-'+route+'-mobile');
  await page.setViewportSize({width:1366,height:960});
 }
 assert.deepEqual(errors,[]);
}catch(error){
 await page.screenshot({path:path.join(folder,'routing-debug.png'),fullPage:true});
 console.error((await page.locator('body').innerText()).slice(-1150),errors);
 throw error;
}finally{await browser.close();}
