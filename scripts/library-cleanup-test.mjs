import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {chromium,webkit} from 'playwright';
import {testServer} from './test-server.mjs';

const engine=process.env.YU_TEST_ENGINE==='webkit'?webkit:chromium;
const server=testServer({sourceModules:true});
const exam='제1회 지방직공무원 시험(시도교육청)';
const digest=value=>createHash('sha256').update(value).digest('hex');
const data=[],papers=Array.from({length:37},(_,i)=>{
  const id='PRB-'+(i+1).toString(16).toUpperCase().padStart(16,'0');
  const rows=[{id:id+'-Q1',number:1,parts:['','연습 '+i,'','보기 가','보기 나','','',''],
    answer:'1',status:'공개 정답',source:'가상 정답',group:'',warnings:[]}];
  const json=JSON.stringify(rows),contentHash=digest(json),year=String(2026-i%10);
  data.push([contentHash,json]);
  return {id,exam,sourceExam:exam,subject:'행정법',subjectName:'행정법',subjectCode:'12',year,
    title:year+' 교육청 행정법 '+i,examId:'EXM-'+year+'-'+i,form:'',available:1,count:1,contentHash,pdfHash:'',answerHash:''};
});
const docs=[{id:'pdf',exam,title:'2019 지방직(시도교육청) 영어',subject:'영어'},
  {id:'psat',title:'7급 PSAT 언어논리',exam:'기타 유효 시험지',subject:'미분류'}]
  .map(d=>({...d,type:'기출문제지',year:'2019',count:1,hash:digest(d.id)}));
let context;
try{
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const base='http://127.0.0.1:'+server.address().port+'/yu-study/';
  context=await engine.launchPersistentContext('',{headless:true,hasTouch:true,isMobile:true,
    viewport:{width:834,height:1194},serviceWorkers:'block',reducedMotion:'reduce',
    ...(engine===chromium?{executablePath:process.env.YU_BROWSER}:{})});
  const page=await context.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(8000);
  await page.goto(base+'proof.html');
  await page.evaluate(async({docs,papers,data,exam})=>{
    const {change}=await import('/proof-src/db.js');
    await change(s=>{s.documents=docs;s.officialPapers=papers;s.examTypes.push(exam)},data.map(([key,json])=>[key,new Blob([json])]));
  },{docs,papers,data,exam});
  const saved=()=>page.evaluate(async()=>(await import('/proof-src/db.js')).state());
  const open=async()=>{await page.goto(base);await page.locator('[data-menu="1"]').tap();await page.locator('#library-results').waitFor()};
  const count=async n=>page.waitForFunction(n=>document.querySelectorAll('#library-results [data-card]').length===n,n);
  const press=id=>page.locator('#'+id).click();
  const accept=()=>page.once('dialog',d=>d.accept());
  await open();
  await page.locator('#lib-category').selectOption('교육청');await count(38);
  await press('library-edit');await count(38);
  assert.equal(await page.locator('[data-select]').count(),38);
  await press('select-results');
  assert.equal(await page.locator('#export-zip').isDisabled(),true);
  assert.equal(await page.locator('#trash-docs').isEnabled(),true);
  page.once('dialog',d=>d.dismiss());await press('trash-docs');await count(38);
  accept();await press('trash-docs');await count(1);
  assert.doesNotMatch(await page.locator('#lib-category').innerText(),/교육청/);
  assert.doesNotMatch(await page.locator('#exam').textContent(),/교육청|기타 유효/);
  await open();await count(1);await press('trash');await count(38);
  await press('trash-select-all');await press('restore-marked');await count(0);
  await open();await count(39);
  await page.locator('.library-management > summary').click();await press('library-cleanup');
  assert.match(await page.locator('.cleanup-actions strong').innerText(),/38개/);
  assert.doesNotMatch(await page.locator('.cleanup-list').textContent(),/PSAT/);
  accept();await page.locator('.cleanup-actions [data-move]').click();await count(1);
  await press('trash');await count(38);
  await page.locator('[data-purge-one="'+papers[0].id+'"]').click();
  await press('purge-files');await count(37);
  await open();await page.locator('[data-lib-sub="국어"]').tap();await count(1);
  assert.equal(await page.locator('[data-card="psat"]').count(),1);
  const result=await saved();
  assert.deepEqual(result.officialPapers,papers);
  assert.equal(result.sessions.length,0);assert.equal(result.documents.length,2);
  assert.ok(result.libraryCards.find(c=>c.id===papers[0].id).excluded);
  assert.deepEqual(errors,[]);
  console.log(engine.name(),'PASS 38 mixed cards, cancel, trash, restore, cleanup, reload, PSAT and safe bank exclusion');
}finally{await context?.close();server.close()}
