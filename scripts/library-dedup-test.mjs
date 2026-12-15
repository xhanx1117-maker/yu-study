// A duplicate can have a different question number. Keep the original selected
// source through changes in scope, including the saved worksheet's grading map.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {PDFDocument} from 'pdf-lib';
import {chromium,webkit} from 'playwright';
import {fixturePaper} from './bulk-fixture.mjs';
import {testServer} from './test-server.mjs';

const server=testServer({sourceModules:true}),engine=process.env.YU_TEST_ENGINE==='webkit'?webkit:chromium;
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const url='http://127.0.0.1:'+server.address().port+'/yu-study/';
let context;
try{
  context=await engine.launchPersistentContext('',{
    headless:true,isMobile:true,hasTouch:true,serviceWorkers:'block',reducedMotion:'reduce',acceptDownloads:true,
    viewport:{width:1194,height:834},...(engine===chromium?{executablePath:process.env.YU_BROWSER}:{})
  });
  const page=await context.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(18000);
  await page.goto(url+'proof.html');
  const newer='PRB-2026000000000001',older='PRB-2025000000000002';
  await page.evaluate(async({newer,older,bytes})=>{
    const {change,hash}=await import('/proof-src/db.js'),files=[],papers=[];
    const stem='다음 사례에서 활용한 주민참여 제도는?',example='주민이 직접 예산 사업을 제안하고 우선순위를 정했다.';
    const choices=['주민참여예산제','주민소환제','주민투표제','주민감사청구제'];
    const parts=(question=stem,scenario=example,options=choices)=>['',question,scenario,...options,''];
    for(const [id,year,rows,data] of [
      [newer,'2026',[parts('다음 사례를 가장 잘 설명하는 주민참여 제도는?'),parts(),
        parts(stem,example,[...choices.slice(0,3),'주민소송제'])],bytes[0]],
      [older,'2025',[parts(),parts(stem,'주민이 지방자치단체의 주요 정책을 투표로 결정했다.')],bytes[1]]
    ]){
      const questions=rows.map((parts,i)=>({id:id+'-Q'+(i+1),number:i+1,parts,answer:id===older&&i===1?'3':'1',
        source:'가상 정답',status:'공개 정답',warnings:[],group:''}));
      const pdf=new Blob([new Uint8Array(data)],{type:'application/pdf'}),json=new Blob([JSON.stringify(questions)],{type:'application/json'});
      const pdfHash=await hash(pdf),contentHash=await hash(json);
      files.push([pdfHash,pdf],[contentHash,json]);
      papers.push({id,examId:'EXM-'+year+'-01',year,subjectCode:'01',subjectName:'행정학개론',subject:'행정학',exam:'국가직 9급',
        title:year+' 가상 행정학',sourceExam:'가상',form:'가',count:rows.length,available:rows.length,pdfHash,contentHash,answerHash:''});
    }
    await change(s=>{
      s.officialPapers=papers;
      for(const p of papers){
        const id='exam-'+p.year,session=id+'-session',date=p.year+'-04-01',detected={};
        for(let n=1;n<=p.count;n++)detected[n]={reviewed:true,regions:[{page:1,x:.027,y:.065+(n-1)*.262,w:.45,h:.18}]};
        s.documents.push({id,session,date,year:p.year,title:p.title,filename:id+'.pdf',hash:p.pdfHash,officialPaperId:p.id,
          subject:p.subject,exam:'국가직',grade:'9급',type:'기출문제지',count:p.count,form:p.form,detected});
        s.sessions.push({id:session,doc:id,date});
      }
    },files);
  },{newer,older,bytes:[[...await fixturePaper(3)],[...await fixturePaper(2)]]});
  await page.goto(url);
  const el=s=>page.locator(s),tap=s=>el(s).tap();
  const keys=()=>el('[data-question-key]').evaluateAll(rows=>rows.map(row=>row.dataset.questionKey));
  const expected=['exam-2026#1','exam-2026#2','exam-2026#3','exam-2025#2'];
  const visible=[newer+'-Q1',newer+'-Q2',newer+'-Q3',older+'-Q2'],scoped=[older+'-Q1',older+'-Q2'];
  await tap('[data-menu="1"]');await tap('.library-filters>summary');
  await el('#lib-question').fill('주민참여');await tap('#library-question-form button[type=submit]');
  await el('.search-question').first().waitFor();
  assert.deepEqual(await keys(),visible);
  assert.match(await el('#library-result-count').textContent(),/일치 문항 4개.*중복 1개 제외/);
  if(engine===webkit&&process.env.YU_PROOF_DIR)await page.screenshot({path:path.join(process.env.YU_PROOF_DIR,'dup-webkit.png')});
  await tap('[data-search-view="papers"]');
  assert.deepEqual(await el('[data-hit-doc]').evaluateAll(bs=>bs.map(b=>b.dataset.hitDoc+'#'+b.dataset.hitNumber)),expected);
  await tap('[data-search-view="questions"]');
  // The title query filters an existing search in memory; the year tab reloads it.
  await el('#query').fill('2025');await el('[data-question-key="'+older+'-Q1"]').waitFor();
  assert.deepEqual(await keys(),scoped);
  await el('#query').fill('');await el('[data-question-key="'+newer+'-Q2"]').waitFor();
  assert.deepEqual(await keys(),visible);
  // A previously selected copy stays checked in a narrower scope. It can
  // also be deselected there and explicitly replaced with that year's copy.
  const check=id=>'[data-search-check="'+id+'"]';
  await tap(check(visible[1]));
  await tap('[data-lib-year="2025"]');await el(check(scoped[0])).waitFor();
  assert.ok(await el(check(scoped[0])).isChecked());
  await tap(check(scoped[0]));
  assert.equal(await el('[data-selected-count]').textContent(),'선택 0문항');
  await tap(check(scoped[0]));
  await tap('[data-lib-year=""]');await el(check(visible[0])).waitFor();
  assert.deepEqual(await keys(),[visible[0],visible[2],...scoped]);
  await tap('#clear-search-selection');
  assert.deepEqual(await keys(),visible);
  await tap('#select-search-results');
  assert.equal(await el('[data-search-check]:checked').count(),4);
  await tap('[data-lib-year="2025"]');await el('[data-question-key="'+older+'-Q1"]').waitFor();
  assert.deepEqual(await keys(),scoped);
  await tap('#select-search-results');
  assert.equal(await el('[data-selected-count]').textContent(),'선택 4문항');
  await tap('#search-selected-only');assert.deepEqual(await keys(),visible);
  await tap('#print-search-selection');await tap('#make-proof');
  await el('#proof-canvas canvas').waitFor();
  assert.match(await el('#print-status').innerText(),/4문항/);
  const printed=await page.evaluate(async()=>{
    const {openPdf,textContent}=await import('/proof-src/pdf.js');
    const file=await (await fetch(document.querySelector('#pdfpreview').href)).blob();
    const pdf=await openPdf(file),numbers=[];
    try{
      for(let i=1;i<=pdf.numPages;i++){
        const text=await textContent(await pdf.getPage(i));
        for(const t of text.items)if(/^\d+\.$/.test(t.str))numbers.push(t.str);
      }
    }finally{await pdf.destroy()}
    return numbers;
  });
  assert.deepEqual(printed,['1.','2.','3.','4.']);
  const downloading=page.waitForEvent('download');await tap('#pdfsave');
  const pdf=await PDFDocument.load(await readFile(await (await downloading).path()));
  assert.ok(Math.abs(pdf.getPage(0).getWidth()-595.28)<1);
  await page.waitForFunction(()=>document.querySelector('#proof-keep')?.disabled);
  const saved=await page.evaluate(async()=>{
    const {state}=await import('/proof-src/db.js'),s=await state();
    return {refs:s.worksheets.at(-1).refs.map(r=>r.doc+'#'+r.number),counts:s.officialPapers.map(p=>p.count)};
  });
  assert.deepEqual(saved.refs,expected);
  assert.deepEqual(saved.counts,[3,2]);assert.deepEqual(errors,[]);
  console.log(engine.name()+': library question deduplication, scoped selection and A4 source mapping passed');
}finally{await context?.close();await new Promise(resolve=>server.close(resolve))}
