import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import path from 'node:path';

const require=createRequire(import.meta.url);
const {chromium}=require('playwright');
const {PDFDocument}=require('pdf-lib');
const pdf=await PDFDocument.create(),page=pdf.addPage([500,670]);
page.drawText('Practice  /  01',{x:30,y:615,size:20});
for(let i=1;i<=4;i++)page.drawText(i+'.    A       B       C       D',{x:30,y:610-80*i,size:14});
const bytes=[...await pdf.save()],hash=createHash('sha256').update(Buffer.from(bytes)).digest('hex');
const origin='https://review.invalid';
const browser=await chromium.launch({executablePath:process.env.YU_BROWSER});
const errors=[];
try{
  const ctx=await browser.newContext({viewport:{width:834,height:1194},hasTouch:true,locale:'ko-KR',serviceWorkers:'block',reducedMotion:'reduce'});
  await ctx.route('**/*',route=>{
    const {origin:host,pathname:file}=new URL(route.request().url());
    if(host!==origin)return route.abort();
    if(file==='/')return route.fulfill({contentType:'text/html',body:readFileSync('index.html')});
    // The algorithm and its persistence are tested separately. Control only
    // the contract response, including delays, without patching the readers.
    if(file==='/src/answer-review.js')return route.fulfill({contentType:'text/javascript',
      body:'export const loadAnswerReview=input=>window.loadChanges(input)'});
    if(/^\/src\/[\w-]+\.(js|css)$/.test(file))return route.fulfill({path:'.'+file,contentType:file.endsWith('css')?'text/css':'text/javascript'});
    if(/^\/vendor\/pdf(\.worker)?\.min\.mjs$/.test(file))return route.fulfill({
      path:require.resolve('pdfjs-dist/legacy/build/'+path.basename(file)),contentType:'text/javascript'});
    if(file.startsWith('/vendor/standard_fonts/'))return route.fulfill({path:require.resolve('pdfjs-dist/standard_fonts/'+path.basename(file))});
    if(/^\/brand-[\w-]+\.png$/.test(file))return route.fulfill({path:'public'+file});
    return route.fulfill({status:404,body:''});
  });
  await ctx.addInitScript(()=>{
    window.webkit={messageHandlers:{yuPad:{postMessage:async()=>{}}}};
    window.yuDevice={platform:'iPad',build:10};
  });
  const p=await ctx.newPage();
  p.setDefaultTimeout(6000);
  p.on('pageerror',e=>errors.push(e.stack||e.message));
  p.on('console',m=>{if(m.type()==='error'&&!m.text().includes('Failed to load resource'))errors.push([m.text(),m.location()])});
  const $=sel=>p.locator(sel),changes=$('.answer-changes:visible');
  const shot=async name=>{
    if(process.env.YU_REVIEW_PROOF)await p.screenshot({path:path.join(process.env.YU_REVIEW_PROOF,name+'.png'),animations:'disabled'});
  };
  await p.goto(origin);
  await p.getByText('자료실',{exact:true}).first().waitFor();
  await p.evaluate(async({hash,bytes})=>{
    const {initial}=await import('/src/model.js'),{transaction}=await import('/src/db.js');
    const archive=initial(),date='2026-01-07T09:00:00.000Z';
    const paper=(id,subject,count)=>({id,subject,type:'모의고사',title:'연습 자료 · '+subject,hash,count,scanned:true,session:id+'-1',created:date});
    const law=paper('law','행정법',4),kor=paper('kor','국어',20),eng=paper('eng','영어',20);
    kor.hash='b'.repeat(64);eng.hash='c'.repeat(64);
    archive.documents=[law,kor,eng];
    const grade={confirmed:true,total:4,wrong:[2],details:{1:{choice:2,state:'정답'},2:{choice:4,state:'오답'},
      3:{choice:2,state:'정답'},4:{choice:1,state:'정답'}},revision:'r1',updated:date};
    archive.sessions=[{doc:'law',id:'law-1',date,grading:grade},{doc:'law',id:'law-2',date},
      {doc:'kor',id:'kor-1',date},{doc:'eng',id:'eng-1',date}];
    const refs=[kor,eng].flatMap(d=>Array.from({length:20},(_,i)=>({doc:d.id,number:(i+14)%20+1})));
    const attempt=(id,gradedSubject,wrong=[],board=true)=>({id,gradedSubject,wrong,board,confirmed:true,created:date,
      revision:id+'-grade',details:{},uncertain:[],boardPicks:{}});
    const en=attempt('e1','영어',[21]),ko=attempt('k1','국어');
    ko.boardPicks[1]={choice:2,keys:[2]};
    en.details[21]={choice:3,reason:''};en.boardPicks={21:{choice:3,keys:[1]},22:{choice:2,keys:[2]}};
    const sheet={id:'pair',hash,refs,title:'국어·영어 연습 묶음',numbering:'subjects-3-v1',created:date,
      attempts:[ko,en,attempt('old','영어'),attempt('hand','영어',[],false),attempt('later','영어',[21]),attempt('missing','영어',[21])]};
    archive.worksheets=[sheet];
    archive.questions=[['law',2],['eng',15],['eng',16]].map(([doc,number])=>({id:doc+'#'+number,doc,number,
      regions:[],text:'가상 원문 '+number+'번',solution:{answer:doc==='law'||number===16?'2':'1',text:'가상 해설 '+number+'번'}}));
    await transaction(['files','meta'],'readwrite',({files,meta})=>{
      files.put(new Blob([new Uint8Array(bytes)],{type:'application/pdf'}),hash);meta.put(archive,'archive');
    });
    const row=(doc,serial,local,sourceNumber,subject,first,final,outcome)=>({
      doc,serial,local,sourceNumber,subject,number:local,label:(doc==='law'?'':subject+' ')+local+'번',first,final,outcome
    });
    window.example=row('eng',21,1,15,'영어',1,3,'lost');
    window.requests=[];
    window.loadChanges=async({attempt,subject,sheet,doc,archive})=>{
      const id=attempt.id;
      window.requests.push([id,subject,sheet?.id,doc?.id,!!archive]);
      if(id==='later')await new Promise(resolve=>{window.release=resolve});
      if(id==='missing')throw Error('missing');
      const rows=id==='law-1'?[row('law',1,1,1,'행정법',3,2,'gained'),row('law',2,2,2,'행정법',2,4,'lost')]:
        id==='e1'||id==='later'?[window.example,row('eng',22,2,16,'영어',3,2,'gained')]:
        id==='k1'?[row('kor',1,1,15,'국어',4,2,'gained')]:[];
      return {rows};
    };
    const {openSheet}=await import('/src/worksheet-ui.js');
    window.sheet=id=>openSheet('pair',undefined,id);
  },{hash,bytes});
  await p.getByText('자료실',{exact:true}).first().click();
  await $('#library-results').getByText('연습 자료 · 행정법',{exact:true}).click();
  const checkLayout=async()=>{
    assert.ok(await changes.evaluate(box=>box.scrollWidth<=box.clientWidth+1&&
      [...box.querySelectorAll('button')].every(b=>b.offsetHeight>=44&&b.scrollWidth<=b.clientWidth+1)));
  };
  const rows=changes.locator('button');
  await changes.waitFor();assert.equal(await rows.count(),2);
  assert.match(await rows.first().innerText(),/③ → ②\s*바꿔 맞힘/);
  assert.match(await rows.last().innerText(),/② → ④\s*바꿔 틀림/);
  assert.match(await $('#paper-score').innerText(),/75점/);
  await checkLayout();await shot('original');
  await rows.first().focus();await p.keyboard.press('Enter');
  await $('#res-number').waitFor();assert.equal(await $('#res-number').inputValue(),'1');
  await $('#modal [data-review-back]').click();await $('#modal').waitFor({state:'hidden'});
  await rows.last().tap();await $('#res-number').waitFor();
  assert.equal(await $('#res-number').inputValue(),'2');
  await $('#modal [data-review-back]').click();await $('#modal').waitFor({state:'hidden'});
  await $('[data-n="2"]').first().click();assert.equal(await changes.count(),0);
  // A locked original can still open the native reading dock during a paper edit.
  await p.evaluate(async()=>{
    const {createPadReview}=await import('/src/ipad-review.js');
    const {state}=await import('/src/db.js'),archive=await state();
    const doc=archive.documents.find(d=>d.id==='law');
    const view=createPadReview('edit');
    window.editedPreview=()=>view.open(2,async()=>({archive,
      row:{doc,number:2,text:'가상 원문',notes:[],topics:[],answer:{answer:'2'}},
      mark:{choice:4,wrong:true,keys:[2]},answerChange:{...window.example,doc:'law',serial:2,local:2,
        sourceNumber:2,subject:'행정법',label:'2번',number:2,first:2,final:4}}),'law-1');
    window.closePreview=()=>view.hide();
    await window.editedPreview();
  });
  assert.equal(await $('.pad-reading .answer-change-note').count(),0);
  await p.evaluate(()=>window.closePreview());
  await $('[data-n="2"]').first().click();await changes.waitFor();
  await p.evaluate(()=>window.editedPreview());
  assert.match(await $('.pad-reading .answer-change-note').innerText(),/② → ④/);
  await p.evaluate(()=>window.closePreview());
  await $('#view-back').click();await $('#bring').waitFor();
  await p.evaluate(()=>window.sheet('e1'));
  await changes.waitFor();assert.match(await rows.first().innerText(),/영어 1번\s*① → ③\s*바꿔 틀림/);
  assert.match(await $('#sheet-score').innerText(),/95점/);
  assert.equal(await $('.sheet-grading.paper-summary .answer-changes').count(),1);
  await checkLayout();await shot('sheet');
  await rows.first().focus();await p.keyboard.press('Enter');
  const sel=$('#modal [data-review-number]');
  await sel.waitFor();assert.equal(await sel.inputValue(),'21');assert.equal(await sel.locator('option').count(),20);
  await $('#modal .lesson-source').filter({hasText:'원문 15번'}).waitFor();
  await shot('explanation');
  await $('#modal [data-review-back]').click();await changes.waitFor();
  assert.equal(await $('#sheet-attempt').inputValue(),'e1');
  assert.ok(await rows.first().evaluate(b=>document.activeElement===b));
  await p.setViewportSize({width:320,height:680});await checkLayout();
  await p.setViewportSize({width:360,height:740});await checkLayout();await shot('mobile');
  await rows.last().tap();await sel.waitFor();assert.equal(await sel.inputValue(),'22');
  await $('#modal .lesson-source').filter({hasText:'원문 16번'}).waitFor();
  await $('#modal [data-review-back]').click();
  await $('#sheet-attempt').selectOption('later');await p.waitForFunction(()=>!!window.release);
  await $('[data-grade-subject="국어"]').click();
  await changes.filter({hasText:'국어 1번'}).waitFor();
  await p.evaluate(()=>window.release());assert.equal(await rows.count(),1);
  assert.match(await changes.innerText(),/국어 1번/);assert.doesNotMatch(await changes.innerText(),/영어/);
  for(const id of ['old','hand','missing','new']){
    await p.evaluate(id=>window.sheet(id),id);
    assert.equal(await changes.count(),0,id);
  }
  await p.evaluate(()=>window.sheet('e1'));await changes.waitFor();
  await p.evaluate(()=>document.querySelector('[data-serial="22"]').click());
  assert.equal(await changes.count(),0,'edited');
  const requests=await p.evaluate(()=>window.requests);
  assert.ok(requests.some(([id,subject,sheet,,archive])=>id==='e1'&&subject==='영어'&&sheet==='pair'&&archive));
  assert.ok(!requests.some(([id])=>id==='hand'||id==='new'));
  assert.ok(requests.some(([id])=>id==='old')&&requests.some(([id])=>id==='missing'));
  await p.evaluate(async()=>{
    const {createPadReview}=await import('/src/ipad-review.js');
    const view=createPadReview('test');
    const {state}=await import('/src/db.js'),archive=await state(),doc=archive.documents.find(d=>d.id==='eng');
    window.explain=(n,change,keys=[1])=>view.open(n,async()=>({archive,
      row:{doc,number:14+n,text:'가상 영어 문항',notes:[],topics:[],answer:{answer:'1'}},
      mark:{choice:3,wrong:true,keys},answerChange:change?window.example:undefined}),'e1');
    await window.explain(1,true);
  });
  const note=$('.pad-reading .answer-change-note');
  await note.waitFor();assert.match(await note.innerText(),/영어 1번 답 변경\s*① → ③\s*바꿔 틀림/);
  await shot('pad');
  await p.evaluate(()=>window.explain(2,true));assert.equal(await note.count(),0,'wrong local number');
  await p.evaluate(()=>window.explain(1,true,[]));assert.equal(await note.count(),0,'no grading keys');
  await p.evaluate(()=>window.explain(1,false));assert.equal(await note.count(),0,'missing evidence');
  await p.evaluate(async()=>{
    const {answerChanges}=await import('/src/answer-review-ui.js');
    const {state}=await import('/src/db.js'),archive=await state(),sheet=archive.worksheets[0];
    const anchor=document.createElement('div');document.body.append(anchor);
    const a=sheet.attempts.find(a=>a.id==='e1');
    const noLeak=async(attempt,row)=>{
      window.loadChanges=async()=>({rows:[row]});
      const update=answerChanges(anchor,{archive,sheet,attempt,subject:'영어'},()=>{});
      update(true);await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      if(anchor.nextElementSibling?.classList.contains('answer-changes'))throw Error('Unverified change');
      update(false);
    };
    await noLeak({...a,confirmed:false},window.example);
    await noLeak(a,{...window.example,doc:'kor'});
    await noLeak(a,{...window.example,sourceNumber:16});
    await noLeak(a,{...window.example,outcome:'gained'});
    await noLeak(a,{...window.example,first:3});
    anchor.remove();
  });
  assert.deepEqual(errors,[]);
  console.log('PASS original, generated, graded subject/serial, edit, stale load, keyboard/touch, narrow view, iPad explanation');
}finally{await browser.close()}
