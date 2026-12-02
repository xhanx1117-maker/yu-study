import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import path from 'node:path';
import {fixturePaper} from './bulk-fixture.mjs';
import {testServer} from './test-server.mjs';

const {chromium,webkit}=createRequire(import.meta.url)('playwright');
const hash=x=>createHash('sha256').update(x).digest('hex');
const server=testServer({sourceModules:true}),engine=process.env.YU_TEST_ENGINE==='webkit'?webkit:chromium;
let context;
try{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  context=await engine.launchPersistentContext('',{headless:true,viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce',
    ...(engine===chromium?{executablePath:process.env.YU_BROWSER}:{})});
  const page=await context.newPage();page.setDefaultTimeout(18000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
  if(process.env.YU_TEST_SOURCE){
    const src=path.resolve(process.env.YU_TEST_SOURCE);
    await page.route(origin+'/yu-study/',route=>route.fulfill({path:path.join(src,'../index.html'),contentType:'text/html'}));
    await page.route(origin+'/yu-study/src/*',route=>{
      const name=path.basename(new URL(route.request().url()).pathname);
      return route.fulfill({path:path.join(src,name),contentType:name.endsWith('.css')?'text/css':'text/javascript'});
    });
  }
  const bytes=await fixturePaper(4),localBytes=await fixturePaper(5),paperId='PRB-1234567890ABCDEF';
  const questions=[['의미를 고르시오.','가상 조건 A'],['가상 조건 B가 성립하는가?','선지 B'],['가상 조건 C','선지 C'],['별도 질문','선지 D']]
    .map(([stem,option],i)=>({id:paperId+'-Q'+(i+1),number:i+1,parts:['',stem,'',option,'선지 2','선지 3','선지 4',''],answer:'1',source:'가상 정답',status:'공개 정답',warnings:[],group:''}));
  const p={id:paperId,examId:'EXM-2026-01',subjectCode:'01',subjectName:'행정학개론',subject:'행정학',year:'2026',exam:'국가직 9급',sourceExam:'가상',form:'가',count:4,available:4,title:'공식연습',pdfHash:hash(bytes),contentHash:hash(JSON.stringify(questions)),answerHash:''};
  await page.goto(origin+'/yu-study/proof.html');
  await page.evaluate(async({p,questions,bytes,localBytes,localHash})=>{
    const {change}=await import('/proof-src/db.js');
    await change(s=>{
      const meta={subject:p.subject,exam:'국가직',year:p.year,grade:'9급',date:'2026-04-01',type:'기출문제지',count:4,scanned:true};
      s.books.push({id:'book',subject:p.subject,title:'가상 교재',themes:['red','blue','other'].map(id=>({id,title:id}))});
      function document(id,changes={}){
        const d={...meta,id,session:id+'-session',hash:s.documents.length.toString(16).padStart(64,'0'),title:'가상 '+id,filename:id+'.pdf',...changes};
        s.documents.push(d);s.sessions.push({id:d.session,doc:d.id,date:'2020-01-01'});return d;
      }
      document('official',{hash:p.pdfHash,officialPaperId:p.id,title:p.title,form:p.form});s.officialPapers=[p];s.bankTags=[];
      for(const [i,theme] of ['red','blue','other','blue'].entries())s.bankTags.push({id:questions[i].id,paperId:p.id,subject:p.subject,number:i+1,theme,secondary:[],group:'',concept:'',difficulty:'',revision:'version-'+i,parents:[]});
      function local(id,changes={},theme='red'){
        const d=document(id,changes);
        s.questions.push({id:id+'#1',doc:id,number:1,theme,secondary:[],text:'가상 조건을 다룬 연습',regions:[],status:'미복습',memo:''});
        return d;
      }
      for(let i=0;i<60;i++)local('sample-'+String(i).padStart(2,'0'),{date:i%2?'2026-04-01':'2026-05-31',...(i===58?{hash:localHash,count:5}:{})},i%2?'red':'blue');
      local('wrong-grade',{grade:'7급'});local('too-early',{date:'2026-03-31'});local('too-late',{date:'2026-06-01'});
      local('no-date',{date:''});local('wrong-subject',{subject:'국어'});local('wrong-theme',{},'other');
      const split=local('different-questions',{},'other');
      s.questions.push({id:split.id+'#2',doc:split.id,number:2,theme:'red',secondary:[],text:'주제만 일치',regions:[],status:'미복습',memo:''});
    },[[p.pdfHash,new Blob([Uint8Array.from(bytes)],{type:'application/pdf'})],[localHash,new Blob([Uint8Array.from(localBytes)],{type:'application/pdf'})],[p.contentHash,new Blob([JSON.stringify(questions)],{type:'application/json'})]]);
  },{p,questions,bytes:[...bytes],localBytes:[...localBytes],localHash:hash(localBytes)});
  await page.goto(origin+'/yu-study/');
  const nav=n=>page.locator('[data-menu="'+n+'"]').click();
  await nav(1);await page.locator('[data-lib-sub="행정학"]').click();
  await page.locator('.library-filters>summary').click();
  await page.locator('#lib-grade').selectOption('9급');
  await page.locator('#lib-from').fill('2026-04-01');await page.locator('#lib-until').fill('2026-05-31');
  await page.locator('#lib-question').fill('가상 조건');
  await page.locator('#library-question-form details>summary').click();
  for(const theme of ['red','blue'])await page.locator('#library-question-form [value="'+theme+'"]').check();
  await page.locator('#library-question-form button[type="submit"]').click();
  const count=label=>page.waitForFunction(label=>document.querySelector('#library-result-count')?.textContent.split('  |  ').at(-1)===label,label);
  await count('61건 · 1 / 2쪽');
  const first=await page.locator('#library-results [data-card]').evaluateAll(nodes=>nodes.map(n=>n.dataset.card));
  await page.locator('#list-next').click();await count('61건 · 2 / 2쪽');
  const second=await page.locator('#library-results [data-card]').evaluateAll(nodes=>nodes.map(n=>n.dataset.card));
  assert.deepEqual([...first,...second].sort(),['official',...Array.from({length:60},(_,i)=>'sample-'+String(i).padStart(2,'0'))].sort());
  await page.evaluate(()=>window.scrollTo(0,1700));
  const y=await page.evaluate(()=>window.scrollY);assert.ok(y>1000,'fixture must scroll');
  await nav(2);await page.locator('#edit-notebook').waitFor();await nav(1);await count('61건 · 2 / 2쪽');
  assert.equal(await page.locator('#lib-grade').inputValue(),'9급');
  assert.equal(await page.locator('#lib-from').inputValue(),'2026-04-01');assert.equal(await page.locator('#lib-until').inputValue(),'2026-05-31');
  assert.equal(await page.locator('#lib-question').inputValue(),'가상 조건');
  const after=await page.evaluate(()=>window.scrollY);
  assert.equal(await page.locator('#lib-theme-count').textContent(),'2');
  await page.locator('#library-question-form details>summary').click();
  await page.locator('#library-question-form [value="red"]').waitFor();
  assert.deepEqual(await page.locator('#library-question-form input:checked').evaluateAll(nodes=>nodes.map(n=>n.value)),['red','blue']);
  const paper=page.locator('[data-doc="sample-58"]');await paper.scrollIntoViewIfNeeded();
  const beforeReader=await page.evaluate(()=>window.scrollY);await paper.click();
  await page.locator('.paper canvas').waitFor();await page.locator('#view-back').click();await count('61건 · 2 / 2쪽');
  const afterReader=await page.evaluate(()=>window.scrollY);
  assert.ok(Math.abs(beforeReader-afterReader)<=4,'reader returned to '+afterReader+' vs '+beforeReader);
  await page.locator('#query').fill('공식연습');await count('1건');
  assert.deepEqual(await page.locator('[data-hit-doc="official"]').evaluateAll(nodes=>nodes.map(n=>n.dataset.hitNumber)),['1','2']);
  await page.locator('[data-hit-doc="official"][data-hit-number="2"]').click();await page.locator('#res-number').waitFor();
  assert.equal(await page.locator('#res-number').inputValue(),'2');
  assert.ok((await page.locator('.question-read').innerText()).includes('가상 조건 B'));
  await page.locator('dialog form button').click();
  await page.locator('#clear-quick-library').click();await page.waitForFunction(()=>document.querySelector('#lib-question')?.value==='');
  assert.equal(await page.locator('#lib-grade').evaluate(el=>el.selectedIndex),0);
  assert.equal(await page.locator('#library-question-form input:checked').count(),0);
  assert.ok(Math.abs(after-y)<=4,'restored scroll '+after+' vs '+y);
  assert.deepEqual(errors,[]);
  console.log('Library grade, inclusive dates, option and stem search, multi-theme filtering, hit links, pagination, tab scroll restoration and reset passed.');
}finally{await context?.close();await new Promise(resolve=>server.close(resolve))}
