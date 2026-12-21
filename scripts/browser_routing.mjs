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
 await form.locator('[name=inference_mode]').selectOption('local_first');
 await form.locator('[name=confidence_threshold]').fill('85');
 assert.ok(await form.locator('[name=model_id]').inputValue());
 await capture('routing-options');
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
 await next.locator('[name=inference_mode]').selectOption('parallel');
 assert.ok(await next.locator('[name=confidence_threshold]').isDisabled());
 await next.locator('[type=submit]').click();
 await groups.waitFor();
 assert.equal(await groups.locator('[data-group="agreement"] strong').innerText(),'2');
 assert.equal(await groups.locator('[data-group="local_confident"]').count(),0);
 await capture('routing-parallel');
 assert.deepEqual(errors,[]);
}catch(error){
 await page.screenshot({path:path.join(folder,'routing-debug.png'),fullPage:true});
 console.error((await page.locator('body').innerText()).slice(-1150),errors);
 throw error;
}finally{await browser.close();}
