import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {PDFDocument} from 'pdf-lib';
import {chromium,webkit} from 'playwright';
import {testServer} from './test-server.mjs';
import {initial,validate} from '../src/model.js';
import {checkCatalog,checkQuestions} from '../src/official-model.js';

const subjects=['국어','영어','행정법','행정학'],assets=[],s=initial(),date=new Date().toISOString();
const hints={theme:true,bookPage:true,memo:true,count:true,answers:true,source:true,number:true,order:'theme'};
s.printSettings=hints;s.officialPapers=[];
function asset(bytes,type){
  const data=Buffer.from(bytes),hash=createHash('sha256').update(data).digest('hex');
  assets.push({hash,data:[...data],type});return hash;
}
for(const [i,subject] of subjects.entries()){
  const pdf=await PDFDocument.create(),paperId='PRB-'+String(i+1).padStart(16,'0'),exam='국가직 9급';
  const doc={id:'session-source-'+i,title:'2025 '+exam+' '+subject+' 실전 예시',year:'2025',exam,subject,form:'가',
    type:'기출문제지',session:'seed-'+i,count:10,countKnown:true,officialPaperId:paperId,created:date,detected:{}};
  const rows=[];let page;
  for(let n=1;n<=10;n++){
    const slot=(n-1)%5;if(!slot)page=pdf.addPage([595,842]);
    const y=45+slot*140;
    page.drawText('Subject '+i+' question '+n,{size:11,x:38,y:842-y-15});
    page.drawText('A   B   C   D',{size:10,x:38,y:842-y-36});
    const stem='가상 발문 '+i+'번 과목의 '+n+'번 문제입니다.';
    doc.detected[n]={text:stem,reviewed:true,regions:[{page:Math.ceil(n/5),x:.05,y:y/842,w:.42,h:.06}]};
    s.questions.push({id:doc.id+'#'+n,doc:doc.id,number:n,regions:[],secondary:[],theme:null,status:'미복습',memo:'숨겨야 할 힌트'});
    rows.push({number:n,id:paperId+'-Q'+n,parts:['',stem,'','가','나','다','라',''],answer:'2',status:'공개 정답',source:'가상',group:'',warnings:[]});
  }
  doc.hash=asset(await pdf.save(),'application/pdf');
  const contentHash=asset(JSON.stringify(rows),'application/json');
  const paper={id:paperId,examId:'EXM-2025-01',title:doc.title,year:doc.year,exam,sourceExam:exam,subjectCode:String(i+1),
    subjectName:subject,subject,form:'가',count:10,available:10,contentHash,pdfHash:doc.hash,answerHash:''};
  checkQuestions(paper,rows);s.officialPapers.push(paper);s.documents.push(doc);
  s.sessions.push({id:doc.session,doc:doc.id,date});
}
checkCatalog(s.officialPapers);validate(s);

const server=testServer({sourceModules:true}),isWebKit=process.env.YU_TEST_ENGINE==='webkit';
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
const origin='http://127.0.0.1:'+server.address().port;let context,page;
try{
  context=await (isWebKit?webkit:chromium).launchPersistentContext('',{serviceWorkers:'block',headless:true,
    acceptDownloads:true,hasTouch:true,viewport:{width:834,height:1194},...(!isWebKit&&{executablePath:process.env.YU_BROWSER})});
  page=await context.newPage();page.setDefaultTimeout(30000);
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto(origin+'/seed.html');
  await page.evaluate(async({s,assets})=>{
    const db=await import('/proof-src/db.js');
    await db.change(()=>s,assets.map(a=>[a.hash,new Blob([Uint8Array.from(a.data)],{type:a.type})]),true);
  },{s,assets});
  const current=()=>page.evaluate(async()=>(await import('/proof-src/db.js')).state());
  await page.goto(origin+'/yu-study/');
  const session=page.locator('#session-workspace'),shelf=page.locator('#round-workspace');
  await page.locator('#home-mock').click();
  await page.locator('[data-workspace="session"][aria-pressed=true]').waitFor();
  assert.equal(await session.locator('select[name=per]').inputValue(),'20');
  await session.locator('select[name=per]').selectOption('25');
  assert.equal(await session.locator('[data-total]').innerText(),'총 100문항');
  await session.locator('select[name=per]').selectOption('20');
  await session.locator('button[type=submit]').click();
  await session.getByText('10문항 부족',{exact:true}).first().waitFor();
  assert.equal(await session.locator('[data-print-session]').count(),0);
  await session.getByRole('button',{name:'과목당 10문항으로 구성'}).click();
  await session.locator('[data-print-session]').waitFor();
  assert.match(await session.innerText(),/총 40문항/);
  for(const width of [390,834]){
    await page.setViewportSize({width,height:width===390?844:1194});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }
  await session.locator('[data-print-session]').click();await page.locator('#make-proof').waitFor();
  for(const key of ['theme','bookPage','memo','count','answers','source','number'])
    assert.equal(await page.locator('#modal [data-option="'+key+'"]').count(),0);
  await page.locator('#make-proof').click();await page.locator('#modal section[aria-busy="false"] #pdfsave').waitFor();
  const downloading=page.waitForEvent('download');await page.locator('#pdfsave').click();
  assert.match((await downloading).suggestedFilename(),/\.pdf$/i);
  await page.waitForFunction(async()=>(await (await import('/proof-src/db.js')).state()).worksheets?.length===1);
  const saved=await current(),refs=saved.worksheets[0].refs;
  assert.equal(refs.length,40);assert.equal(new Set(refs.map(r=>r.doc+'#'+r.number)).size,40);
  assert.deepEqual(refs.map(r=>r.doc),s.documents.flatMap(d=>Array(10).fill(d.id)));
  assert.deepEqual(saved.printSettings,hints);
  await page.locator('#modal form button').first().click();await session.locator('[data-session-shelf]').click();
  await shelf.locator('[data-round="0"]').click();await shelf.locator('[data-grade]').click();
  await page.locator('#modal[open] [data-mark-group]').first().waitFor();
  assert.equal(await page.locator('[data-mark-group]').count(),4);
  for(const serial of [1,11,21,31])await page.locator('[data-serial="'+serial+'"]').click();
  assert.match(await page.locator('#sheet-checked').innerText(),/오답 4개 선택 · 저장 전/);
  page.once('dialog',d=>d.dismiss());
  await page.locator('#modal form button').first().click();
  assert.equal(await page.locator('#modal[open] [data-serial][aria-pressed=true]').count(),4);
  page.once('dialog',d=>d.accept());await page.locator('#sheet-confirm').click();
  await page.locator('#sheet-score').filter({hasText:'90점'}).waitFor();
  await page.locator('[data-serial="7"]').click();
  page.once('dialog',d=>d.dismiss());
  await page.locator('#sheet-attempt').selectOption('new');
  assert.equal(await page.locator('[data-serial][aria-pressed=true]').count(),5);
  await page.locator('[data-serial="7"]').click();
  await page.reload();await page.locator('#home-mock').click();
  await shelf.locator('[data-round="0"]').click();await shelf.locator('[data-miss="21"]').click();
  assert.equal(await shelf.locator('[data-number]').inputValue(),'20');
  assert.equal(await shelf.locator('.exam-report').getByText('9 / 10 정답',{exact:true}).count(),4);
  const final=await current();
  assert.deepEqual(final.events.map(e=>e.q).sort(),[0,10,20,30].map(i=>refs[i].doc+'#'+refs[i].number).sort());
  assert.deepEqual(final.printSettings,hints);
  assert.deepEqual(errors,[]);
  console.log('PASS four paper sections, safe shortage, hidden hints, auto-storage, grading, reopen and wrong-answer navigation');
} catch(error){
  if(page)console.error(await page.locator('#notice,#session-workspace [role=status],#print-status').allTextContents());
  throw error;
} finally {await context?.close();await new Promise(ok=>server.close(ok))}
