import assert from 'node:assert/strict';
import {chromium,webkit} from 'playwright';
import {fixture} from './workbook-fixture.mjs';
import {testServer} from './test-server.mjs';
const server=testServer({sourceModules:true});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
const engine=process.env.YU_TEST_ENGINE==='webkit'?webkit:chromium;
const browser=await engine.launchPersistentContext('',{hasTouch:true,isMobile:true,viewport:{width:390,height:844},reducedMotion:'reduce',headless:true,...(engine===chromium?{executablePath:process.env.YU_BROWSER}:{})});
try{
const page=await browser.newPage();
const errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(20000);
await page.goto(origin+'/yu-study/proof.html');
const ko=await page.evaluate(()=>{const c=document.createElement('canvas');c.getContext('2d').fillRect(2,2,45,25);return c.toDataURL().split(',')[1]});
const {archive,files}=await fixture(Buffer.from(ko,'base64'));
archive.studyNotes=[];
const refs={};
// Missing, clipped, wrong page, shared only, swapped and partially blank captures.
for(const q of archive.questions.filter(q=>['law','korean'].includes(q.doc))){
 const d=archive.documents.find(d=>d.id===q.doc),n=q.number;
 const orig=structuredClone(d.detected[n].regions);
 refs[q.id]={regions:orig,hash:d.hash};
 archive.studyNotes.push({id:'nt-'+q.id,revision:'rev-'+q.id,parents:[],kind:'explanation',sources:['https://example.org'],created:'2026-12-12T00:00:00Z',personalExplanation:true,sourceFileHash:d.hash,originalRegions:orig,questionIds:[q.id],title:'원칙 '+n,body:'제7조 적용\n문제지 출처: cyber.go.kr/key\n개인 학습 해설 · ChatGPT',answer:'2',options:[{number:2,ox:'X',reason:'판례 2013두9287'}]});
 if(q.doc==='korean'){q.regions=q.regions.slice(1); continue}
 if(n===2)q.regions=[];
 if(n===3)q.regions=[{...orig[0],h:.03}];
 if(n===4)q.regions=[{...orig[0],page:99}];
 if(n===5)q.regions=[{...orig[0],shared:true}];
 if(n===6)q.regions=[refs['law#1'].regions[0]];
 if(n===7)q.regions=[...orig,{page:1,x:0,y:0,w:.01,h:.01}];
 delete d.detected[n];
}
await page.evaluate(async({archive,files})=>{
 const {change}=await import('/proof-src/db.js');await change(()=>archive,files.map(f=>[f.hash,new Blob([Uint8Array.from(f.bytes)],{type:'application/pdf'})]),true);
},{archive,files});
await page.goto(origin+'/yu-study/');
await page.getByRole('button',{name:'오답노트',exact:true}).tap();
for(const [width,height] of [[390,844],[834,1194],[1194,834]]){
 await page.setViewportSize({width,height});
 for(const id of ['law#1','law#2','law#3','law#4','law#5','law#6','law#7','korean#1']){
   if(!await page.locator('[data-detail="'+id+'"]').count())await page.locator('[data-subject="'+(id.startsWith('law')?'행정법':'국어')+'"]').tap();
   await page.locator('[data-detail="'+id+'"]').tap();
   await page.locator('#detail-reading .reading-note').first().waitFor();
   const ref=refs[id];
   await page.waitForFunction(n=>document.querySelectorAll('#detail-crops canvas').length===n,ref.regions.length);
   const result=await page.evaluate(async({regions,hash})=>{
     const {get}=await import('/proof-src/db.js'),{openPdf,paint}=await import('/proof-src/pdf.js');
     const pdf=await openPdf(await get('files',hash)),root=document.getElementById('detail-crops');
     const actual=[...root.querySelectorAll('canvas')];
     for(const [i,r] of regions.entries()){
       const c=document.createElement('canvas'); await paint(pdf,r.page,c,1100,r);
       if(c.toDataURL()!==actual[i]?.toDataURL())return 'wrong crop '+i;
     }
     await pdf.destroy();
     return actual.length===regions.length&&actual.every(c=>c.getBoundingClientRect().right<=innerWidth+1);
   },ref);
   assert.equal(result,true,id+' '+result);
   assert.equal(await page.locator('#detail-reading .reading-original').count(),0);
   const txt=await page.locator('#detail-reading').innerText();
   assert.doesNotMatch(txt,/출처|ChatGPT|개인 학습 해설|cyber/); assert.match(txt,/제7조 적용/);assert.match(txt,/2013두9287/);
   await page.locator('dialog form button').click();await page.locator('#modal').waitFor({state:'hidden'});
 }
 console.log('PASS',width,height,'8 questions: pixel match, no duplicates, notices hidden, shared passage and continuation');
}
assert.deepEqual(errors,[]);
}finally{await browser.close();server.close()}
