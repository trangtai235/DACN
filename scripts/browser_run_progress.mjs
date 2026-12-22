import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const {chromium}=createRequire(import.meta.url)(process.env.ANNOTAFLOW_PLAYWRIGHT_MODULE);
const base=process.argv[2],folder=path.resolve('backend/private_data/verification');
fs.mkdirSync(folder,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:process.env.ANNOTAFLOW_BROWSER_EXECUTABLE||undefined});
const context=await browser.newContext({viewport:{width:1366,height:900}});
await context.addCookies([{name:'sessionid',value:process.env.ANNOTAFLOW_STUDY_SESSION,url:base}]);
const page=await context.newPage(),errors=[],writes=[];
page.setDefaultTimeout(15000);
page.on('pageerror',err=>errors.push(err.message));
page.on('request',r=>{if(r.method()==='POST')writes.push(new URL(r.url()).pathname);});
page.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+new URL(r.url()).pathname);});
const action=name=>page.locator(`[data-action="collaboration:${name}"]`);
const status=page.locator('#run-progress');
async function capture(name){
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),name);
 await page.screenshot({path:path.join(folder,name+'.png'),fullPage:true,animations:'disabled'});
}
async function retry(){
 await action('retryMissing').click();
 const dialog=page.locator('form[data-submit="collaboration:retryMissing"]');
 assert.match(await dialog.innerText(),/phát sinh phí/);
 await dialog.locator('button[type=submit]').click();
 await dialog.waitFor({state:'detached'});
}
try{
 let lost=true;
 await page.route('**/runs/*/progress*',async route=>{
  if(lost){lost=false;return route.abort();}
  return route.continue();
 });
 await page.goto(base+'/#human-review');
 await action('reconnect').waitFor();
 assert.equal(await page.locator('.yt-comment-text').count(),0);
 await action('reconnect').click();
 await status.locator('.is-waiting').waitFor();
 assert.equal(await status.locator('.run-meter progress').getAttribute('max'),'3');
 await capture('run-waiting');
 await status.locator('.hitl-model-detail summary').waitFor();
 assert.doesNotMatch(await status.innerText(),/HTTP 429/);
 await status.locator('.hitl-model-detail summary').click();
 await status.getByText(/HTTP 429/).waitFor();
 assert.equal(await page.locator('.yt-comment-text').count(),0);
 assert.equal(await status.locator('.run-delay').count(),1);
 assert.ok(await action('retryMissing').isDisabled());
 assert.ok(await action('reviewManual').isEnabled());
 assert.equal(await status.locator('a[href="#models"]').count(),1);
 assert.equal(await action('reviewManual').count(),1);
 assert.equal(writes.length,0);
 await capture('run-failed');
 await page.setViewportSize({width:360,height:900});
 await capture('run-failed-mobile');
 await page.setViewportSize({width:1366,height:900});
 await status.locator('.run-delay').waitFor({state:'detached'});
 assert.ok(await action('retryMissing').isEnabled());
 assert.equal(writes.length,0);
 await retry();
 await action('reviewReady').waitFor();
 await capture('run-partial');
 await action('reviewReady').click();
 for(const i of [1,2]){
  await page.locator('.yt-comment-text').filter({hasText:'Kiểm thử '+i}).waitFor();
  await action('useApi').click();
 }
 await action('retryMissing').waitFor();
 assert.equal(await action('reviewReady').count(),0);
 assert.equal(await page.locator('.yt-comment-text').count(),0);
 assert.match(await action('retryMissing').innerText(),/\(1\)/);
 await retry();
 await page.locator('.yt-comment-text').filter({hasText:'Kiểm thử 0'}).waitFor();
 assert.equal(await page.locator('#hitl-progress progress').getAttribute('value'),'2');
 assert.equal(writes.filter(url=>url.endsWith('/retry')).length,2);
 await action('start').click();
 const create=page.locator('form[data-submit="collaboration:start"]');
 for(let step=0;step<4;step++)await create.locator('button[type=submit]').click();
 await action('background').click();
 await page.waitForURL('**/#overview');
 const shortcut=page.locator('#run-watch button');
 await shortcut.filter({hasText:'Sẵn sàng duyệt'}).waitFor();
 assert.equal(new URL(page.url()).hash,'#overview');
 await shortcut.click();
 await page.locator('.yt-comment-text').waitFor();
 assert.equal(await shortcut.count(),0);
 assert.deepEqual(errors,[]);
}catch(error){
 await capture('run-failure-debug');
 console.error(await page.locator('main').innerText().catch(()=>''),errors);
 throw error;
}finally{await browser.close();}
