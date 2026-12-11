import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {chromium,webkit} from 'playwright';
import {testServer} from './test-server.mjs';
const server=testServer({sourceModules:true});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const root='http://127.0.0.1:'+server.address().port+'/yu-study/';
const engine=process.env.YU_TEST_ENGINE==='webkit'?webkit:chromium;
const digest=value=>createHash('sha256').update(value).digest('hex');
const cases=[['national','국가직 9급'],['local','지방직 9급'],['seoul','서울시'],['court','법원직 9급'],['court2','법원행정고등고시'],['bar','변호사시험']];
const data=cases.map(([id,exam])=>({id,exam,grade:'9급',year:'2026',subject:'행정법',type:'기출문제지',title:'검증 자료 '+id,filename:id+'.pdf',count:2,countKnown:true,hash:digest(id),size:id.length,session:id+'-session',...(id==='court2'?{deleted:true}:{})}));
let context;
try{
 context=await engine.launchPersistentContext('',{headless:true,viewport:{width:820,height:1180},...(engine===chromium?{executablePath:process.env.YU_BROWSER}:{})});
 const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));const safeKinds=['documents','questions','sessions','events','reviews'];
 await page.goto(root+'proof.html');
 const before=await page.evaluate(async data=>{
   const {change,state}=await import('/proof-src/db.js');
   await change(s=>{
     s.documents=data;
     s.examTypes=data.map(d=>d.exam);
     for(const d of data){
       s.sessions.push({id:d.session,doc:d.id,date:'2026-12-10',solvedAt:'2026-12-10'});
       s.questions.push({id:d.id+'#1',doc:d.id,number:1,regions:[],theme:null,secondary:[]});
       s.events.push({id:d.id+'-event',q:d.id+'#1',session:d.session,number:1,date:'2026-12-10'});
     }
   },data.map(d=>[d.hash,new Blob([d.id],{type:'application/pdf'})]),true);
   return state();
 },data);
 await page.goto(root);await page.locator('[data-menu="1"]').click();
 const cat=page.locator('#lib-category');
 for(const [label,id] of [['국가직','national'],['서울시','seoul'],['지방직','local']]){
   await cat.selectOption(label);
   const ids=await page.locator('#library-results [data-card]').evaluateAll(els=>els.map(e=>e.dataset.card));
   assert.deepEqual(ids,[id]);
 }
 const labels=await cat.locator('option').allTextContents();
 assert.ok(!labels.includes('법원')&&!labels.includes('국가·지방·서울시'));
 await cat.selectOption({label:'전체 범주'});
 assert.equal(await page.locator('[data-card="court"], [data-card="court2"]').count(),0);
 assert.equal(await page.locator('[data-card="bar"]').count(),1);
 await page.locator('.library-management > summary').click();
 const entry=page.locator('#purge-court-papers');
 assert.match(await entry.innerText(),/\(2\)/);
 await entry.click();
 await page.getByRole('heading',{name:'법원 시험지 영구 삭제'}).waitFor();
 assert.match(await page.locator('#modal').innerText(),/법원 시험지 영구 삭제[\s\S]*풀이 2회/);
 await page.locator('#stop-purge').click();
 assert.equal(await page.evaluate(async()=> (await (await import('/proof-src/db.js')).state()).documents.length),6);
 await entry.click();
 page.once('dialog',d=>d.accept());
 await page.locator('#purge-files').click();
 await entry.waitFor({state:'detached'});
 const result=await page.evaluate(async data=>{
   const {state,get}=await import('/proof-src/db.js');
   return {s:await state(),bytes:await Promise.all(data.map(d=>get('files',d.hash).then(Boolean)))};
 },data);
 const court=x=>['court','court2'].includes(x.id)||['court','court2'].includes(x.doc)||['court#1','court2#1'].includes(x.q);
 for(const k of safeKinds)assert.deepEqual(result.s[k],before[k].filter(x=>!court(x)),k);
 assert.deepEqual(result.bytes,[true,true,true,false,false,true]);
 assert.deepEqual(errors,[]);
 console.log('PASS: three isolated filters, court-only irreversible erase, cancel and unaffected bytes/history.');
}finally{await context?.close();server.close()}
