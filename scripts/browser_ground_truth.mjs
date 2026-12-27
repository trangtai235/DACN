import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';

const {chromium}=createRequire(import.meta.url)(process.env.ANNOTAFLOW_PLAYWRIGHT_MODULE);
const browser=await chromium.launch({headless:true,executablePath:process.env.ANNOTAFLOW_BROWSER_EXECUTABLE||undefined});
const {sessions,source,mode}=JSON.parse(process.env.GT_FIXTURE),base=process.argv[2];
const errors=[],pages=[],folder=path.resolve('private_data/verification');
fs.mkdirSync(folder,{recursive:true});
const click=(p,name)=>p.locator('[data-action="ground-truth:'+name+'"]').click();
const form=(p,name)=>p.locator('[data-submit="ground-truth:'+name+'"]');
async function submit(p,name){
 const response=p.waitForResponse(r=>r.request().method()==='POST'&&r.url().includes('/ground-truth/'));
 await form(p,name).locator('[type=submit]').click();
 const r=await response;
 assert.ok(r.ok(),await r.text());
}
async function capture(p,name){
 await p.screenshot({path:path.join(folder,'ground-'+mode+'-'+name+'.png'),fullPage:true,animations:'disabled'});
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),name);
}
async function review(){
 for(const [,session] of sessions){
  const ctx=await browser.newContext({viewport:{width:1366,height:960}});
  await ctx.addCookies([{name:'sessionid',value:session,url:base}]);
  const page=await ctx.newPage();
  pages.push(page);
  page.setDefaultTimeout(9000);
  page.on('pageerror',e=>errors.push(e.message));
 }
 const [manager,a,b]=pages;
 await manager.goto(base+'/#ground-truth');
 await click(manager,'create');
 await manager.fill('[name=name]','Kiểm tra bình luận YouTube');
 await manager.selectOption('[name=source]',String(source));
 await submit(manager,'create');
 if(mode==='shortage'||mode==='two-readers'){
  await manager.locator('.gt-shortage').waitFor();
  assert.match(await manager.locator('.gt-shortage').innerText(),/Còn thiếu 1 người|Still need 1 more/);
  assert.equal(await form(manager,'assign').count(),0);
  assert.match(await manager.locator('.gt-candidates').innerText(),/Manager/);
  if(mode==='two-readers'){
   assert.match(await manager.locator('.gt-shortage').innerText(),/người khác để phân xử|separate adjudicator/);
  }
  await capture(manager,'members');
  await manager.setViewportSize({width:375,height:860});
  await capture(manager,'mobile');
  return;
 }
 await form(manager,'assign').waitFor();
 if(mode==='exposed'){
  assert.equal(await manager.locator('[name=reader_a] option[value="'+sessions[0][0]+'"]').count(),0);
 }
 for(const [role,index] of [['reader_a',1],['reader_b',2],['judge',0]]){
  await manager.selectOption('[name='+role+']',String(sessions[index][0]));
 }
 assert.equal(await manager.locator('[data-judge-warning]').isVisible(),mode==='exposed');
 assert.equal(await manager.locator('[name=reader_b] option[value="'+sessions[1][0]+'"]').isDisabled(),true);
 await capture(manager,'assign');
 await submit(manager,'assign');
 await form(manager,'assign').waitFor({state:'detached'});
 for(const p of [a,b,manager]){
  await p.goto(base+'/#ground-truth');
  await p.reload();
  if(p===a)await p.setViewportSize({width:375,height:860});
  for(let i=0;i<2;i++){
   const f=form(p,'vote');
   await f.locator('.gt-text').filter({hasText:'Phản hồi '+i}).waitFor();
   assert.doesNotMatch(await f.innerText(),/API fixture|Local fixture/);
   if(!i)await capture(p,p===a?'mobile':p===b?'reader':'judge');
   await f.locator('[name=label][value='+(p===a&&i===0?'TOXIC':'NON_TOXIC')+']').check();
   const declaration=p===manager&&mode==='exposed'?'acknowledge_prior_exposure':'independent';
   await f.locator('[name='+declaration+']').check();
   if(p===manager)await f.locator('textarea').fill('Kiểm tra nội dung');
   await submit(p,'vote');
  }
  await form(p,'vote').waitFor({state:'detached'});
 }
 await click(manager,'lock');await submit(manager,'lock');
 await form(manager,'compare').locator('[type=submit]').click();
 await manager.locator('#gt-results').waitFor();
 assert.equal(await manager.locator('.gt-report [data-judge-notice]').count(),mode==='exposed'?1:0);
 await capture(manager,'results');
 await manager.locator('.gt-page details summary').first().click();
 await manager.locator('[data-filter="cell:Local:0:1"]').click();
 assert.equal(await manager.locator('#gt-rows tbody tr').count(),2);
 await manager.selectOption('[name=gt-filter]','api');
 assert.equal(await manager.locator('#gt-rows tbody tr').count(),2);
 const download=manager.waitForEvent('download');
 await click(manager,'export');
 assert.match((await download).suggestedFilename(),/\.xlsx$/);
 await manager.setViewportSize({width:375,height:900});
 await capture(manager,'mobile-results');
 assert.deepEqual(errors,[]);
}
try{
 await review();
}catch(e){
 for(const [i,p] of pages.entries()){
  if(p.url()==='about:blank')continue;
  console.error(i,(await p.locator('body').innerText()).slice(-650),errors);
  await p.screenshot({path:path.join(folder,'ground-debug-'+i+'.png'),fullPage:true});
 }
 throw e;
}finally{await browser.close();}
