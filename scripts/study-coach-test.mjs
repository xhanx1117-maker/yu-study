import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium,webkit} from 'playwright';
import {PDFDocument} from 'pdf-lib';
import {testServer} from './test-server.mjs';

const server=testServer({sourceModules:true});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const engine=process.env.YU_TEST_ENGINE==='webkit'?webkit:chromium;
let context;
try{
  context=await engine.launchPersistentContext('',{headless:true,hasTouch:true,reducedMotion:'reduce',acceptDownloads:true,
    viewport:{width:390,height:844},...(engine===chromium?{executablePath:process.env.YU_BROWSER}:{})});
  const page=await context.newPage();page.setDefaultTimeout(14000);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:'+server.address().port+'/yu-study/proof.html');
  const fixture=await PDFDocument.create(),p=fixture.addPage([595,842]);
  p.drawText('1. Original question',{x:20,y:740});p.drawText('A. One   B. Two',{x:20,y:710});
  await page.evaluate(async bytes=>{
    const {state,change,hash}=await import('/proof-src/db.js'),{mountHistory}=await import('/proof-src/dashboard-detail.js');
    const {saveGrade}=await import('/proof-src/paper-grading.js');
    const file=new Blob([new Uint8Array(bytes)],{type:'application/pdf'}),id='study-coach',q=id+'#1',at=new Date().toISOString();
    const doc={id,title:'가상 코치 시험',type:'문제지',count:2,countKnown:true,form:'가',scanned:true,hash:await hash(file),subject:'행정학',year:'2026',heldYear:'2026',session:'full1'};
    const archiveFile=new Blob([file,' archive original'],{type:'application/pdf'});
    const old={...doc,id:'old-paper',hash:await hash(archiveFile),title:'2014 국가직 9급',year:'2014',heldYear:'2014'};
    const oldRef=JSON.stringify([old.hash,old.subject,old.year,'',old.form,old.count]);
    window.oldRecommendationRef=oldRef;
    await change(s=>{
      s.documents.push(doc,old);s.sessions.push({id:'full1',doc:id,date:at},{id:'full2',doc:id,date:at});
      saveGrade(s,doc,'full1',[1],{finish:true});saveGrade(s,doc,'full2',[1],{finish:true,edits:{1:{state:'오답',choice:2,reason:'단순 실수',note:''}}});
      Object.assign(s.questions[0],{text:'1. Original question\nA. One   B. Two',solution:{text:'기존 해설 원고',answer:'1'},regions:[{page:1,x:0,y:.03,w:1,h:.4}],reviewed:true});
      s.studyNotes=[{id:'older-plan',kind:'reviewPlan',title:'이전 계획',body:'기존 할 일',questionIds:[q],created:at,sources:[]},
        {id:'old-recommendation',kind:'reviewPlan',title:'2014 시험 추천 기록',body:'과거 추천',questionIds:[],sources:[],created:at,coach:{type:'paper',paperRef:oldRef,day:at.slice(0,10)}}];
    },[[doc.hash,file],[old.hash,archiveFile]]);
    document.body.innerHTML='<main id="app"></main><p id="notice" hidden></p><dialog id="modal"><div class="modal-backdrop"></div><div class="modal-panel"><form method="dialog"><button>닫기</button></form><section></section></div></dialog>';
    await mountHistory(document.querySelector('main'),await state(),{active:()=>true,openReader:id=>{window.exam=id}});
  },[...await fixture.save()]);
  const coach=()=>page.locator('#history-coach').click();
  const close=()=>page.locator('dialog form button').click();
  const feedback=page.locator('dialog [role=status]').last();
  await coach();await page.getByText('날짜 미지정 복습 계획 1개').waitFor();const exported=page.waitForEvent('download');await page.locator('[data-export=json]').click();
  const report=JSON.parse(await readFile(await (await exported).path(),'utf8'));
  assert.deepEqual(report.availablePapers.map(p=>p.heldYear),[2026]);
  assert.equal(await page.getByText('2014 시험 추천 기록').count(),0);
  const subjectPlan=report.personalStudy.priorities.find(r=>r.subject==='행정학');
  assert.equal(subjectPlan.review[0].repeated,1);
  assert.equal(subjectPlan.review[0].recordedReasons['단순 실수'],1);
  assert.deepEqual(report.personalStudy.nextCandidates,[]);
  const [item]=report.questions;
  assert.equal(item.wrongCount,2);assert.equal(item.answer,'1');assert.ok(item.originalText.includes('Original question'));
  assert.equal(item.explanations[0].body,'기존 해설 원고');assert.equal(report.attempts.length,2);
  assert.equal(item.attempts.filter(e=>e.chosenOption).length,1);
  const txt=page.waitForEvent('download');await page.locator('[data-export=txt]').click();
  assert.match(await readFile(await (await txt).path(),'utf8'),/yu-study-coach-plan/);
  const task={day:report.today,type:'review',title:'선지 다시 읽기',instruction:'각 선지의 근거를 적습니다.',questionIds:[item.id]};
  const json=JSON.stringify({format:'yu-study-coach-plan',version:1,tasks:[task,{...task,title:'추천 회차 열기',type:'paper',paperRef:report.availablePapers[0].ref}]});
  const input=page.locator('[data-plan]'),save=page.locator('[data-import]');
  const oldRef=await page.evaluate(()=>window.oldRecommendationRef);
  await input.fill(JSON.stringify({format:'yu-study-coach-plan',version:1,tasks:[{...task,type:'paper',paperRef:oldRef}]}));
  await save.click();await feedback.getByText(/추천 시험지/).waitFor();
  await input.fill(json.replaceAll(item.id,'unknown'));await save.click();await feedback.getByText(/오답 문항 ID/).waitFor();
  const chooser=page.waitForEvent('filechooser');await page.locator('[data-pick]').click();
  await (await chooser).setFiles({name:'plan.json',mimeType:'application/json',buffer:Buffer.from(json)});
  await page.waitForFunction(()=>document.querySelector('[data-plan]').value.includes('yu-study-coach-plan'));
  await save.click();await feedback.getByText(/2개 저장/).waitFor();
  const first=page.locator('[data-done]').first();await first.check();
  await page.waitForFunction(async()=>(await (await import('/proof-src/db.js')).state()).studyNotes.some(n=>n.coach?.completedAt));
  await input.fill(json);await save.click();await feedback.getByText(/기존 2개/).waitFor();assert.ok(await first.isChecked());
  await page.locator('[data-note]').first().click();await page.locator('#res-number').waitFor();await close();
  await coach();await page.locator('[data-wrong]').first().click();await page.locator('#detail-crops canvas').first().waitFor();await close();
  await page.setViewportSize({width:820,height:1180});await coach();
  await page.locator('[data-print]').first().click();await page.locator('#make-proof').click();await page.locator('#pdfsave').waitFor();
  const pdfEvent=page.waitForEvent('download');await page.locator('#pdfsave').click();assert.ok((await PDFDocument.load(await readFile(await (await pdfEvent).path()))).getPageCount()>=1);
  await close();await coach();await page.locator('[data-paper]').click();
  await page.waitForFunction(()=>window.exam==='study-coach');
  const saved=await page.evaluate(async()=>{
    const {state,hash,get}=await import('/proof-src/db.js'),s=await state();
    const {validate}=await import('/proof-src/model.js');validate(s);
    return [s.studyNotes.filter(n=>n.id!=='old-recommendation').length,s.events.length===2&&s.studyNotes.some(n=>n.id==='old-recommendation'),s.questions[0].solution.text,await hash(await get('files',s.documents[0].hash))===s.documents[0].hash];
  });
  assert.deepEqual(saved,[3,true,'기존 해설 원고',true]);assert.deepEqual(errors,[]);
  console.log(engine.name()+' coach history, JSON/TXT, file import, deduplication, checklist, explanations, A4, paper and archive validation passed.');
}finally{await context?.close();server.close()}
