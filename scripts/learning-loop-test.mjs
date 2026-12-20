import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {chromium,webkit} from 'playwright';
import {PDFDocument} from 'pdf-lib';
import {testServer} from './test-server.mjs';
import {practiceFixture} from './practice-fixture.mjs';
import {validate} from '../src/model.js';

const server=testServer({sourceModules:true});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
const url='http://127.0.0.1:'+server.address().port+'/yu-study/';
const wk=process.env.YU_TEST_ENGINE==='webkit',dir=process.env.YU_LOOP_PROOF;
const prefix=dir&&dir+'/'+(wk?'webkit-':'chromium-');
let context,page;
try{
  context=await (wk?webkit:chromium).launchPersistentContext('',{headless:true,acceptDownloads:true,serviceWorkers:'block',
    viewport:{width:834,height:1194},isMobile:true,hasTouch:true,reducedMotion:'reduce',...(!wk?{executablePath:process.env.YU_BROWSER}:{})});
  page=await context.newPage();page.setDefaultTimeout(18000);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const el=q=>page.locator(q),click=q=>el(q).click();
  const screen=async name=>{if(prefix)await page.screenshot({path:prefix+name+'.png'})};
  const current=()=>page.evaluate(async()=>await (await import('/proof-src/db.js')).state());
  const waitText=(selector,text)=>el(selector).filter({hasText:text}).first().waitFor();
  const download=async selector=>{
    const wait=page.waitForEvent('download');await click(selector);
    return readFile(await (await wait).path());
  };
  const openHistory=async()=>{
    await click('[data-menu="3"]');await el('.learning-loop').waitFor({state:'attached'});
    if(!await el('.learning-loop').evaluate(d=>d.open))await click('.learning-loop>summary');
    await el('.loop-content').waitFor();
  };
  const tab=name=>click('[data-loop-tab="'+name+'"]');
  const widthCheck=async width=>{
    await page.setViewportSize({width,height:width>900?834:976});
    await page.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok))));
    const layout=await page.evaluate(()=>[...document.querySelectorAll('html,.learning-loop,.loop-content,.loop-body,.loop-row,.loop-filters,.quick-marks,.sheet-grading,.training-topics,.final-checks')]
      .filter(n=>n.clientWidth&&n.scrollWidth>n.clientWidth+2).map(n=>[n.className||n.tagName,n.clientWidth,n.scrollWidth]));
    assert.deepEqual(layout,[],'Overflow at '+width+'px '+JSON.stringify(layout));
  };
  await page.goto(url+'proof.html');
  const sets=await Promise.all([practiceFixture(1),practiceFixture(2)]);
  for(const set of sets)for(const item of set.papers){
    item.paper.b5Version=1;
    for(const q of item.paper.questions)q.b5=item.paper.subject==='국어'?['L06','A04']:['G01'];
    item.paperHash=createHash('sha256').update(JSON.stringify(item.paper)).digest('hex');
  }
  await page.evaluate(async sets=>{
    const {importPractice}=await import('/proof-src/practice-import.js');
    const {change}=await import('/proof-src/db.js');
    const {saveGrade}=await import('/proof-src/paper-grading.js');
    for(const data of sets)await importPractice(data,['국어','영어']);
    await change(s=>{
      for(const d of s.documents.filter(t=>t.practicePaper.round===1)){
        const id='round1-'+d.subject,ko=d.subject==='국어';
        s.sessions.push({doc:d.id,id,date:new Date().toISOString()});
        saveGrade(s,d,id,ko?[1,3,4,7,8,10,14,15,16,20,21]:[2,3,4,5],{finish:true,minutes:ko?48:39,uncertain:ko?[2]:[]});
      }
    });
  },sets);
  await page.goto(url,{waitUntil:'domcontentloaded'});
  await page.evaluate(()=>Object.defineProperty(navigator,'canShare',{configurable:true,value:()=>false}));
  await openHistory();
  await waitText('.pace-grid','창작 실전 동형');assert.match(await el('.pace-grid').innerText(),/48분/);
  await click('.loop-goals>summary');await el('[data-target="국어"]').fill('43');await click('[data-set-targets]');
  await waitText('.loop-goals>summary','국어 43분');
  assert.equal((await current()).paceTargets.국어,43);
  for(const width of [320,390,1194,834])await widthCheck(width);
  await el('.learning-loop').scrollIntoViewIfNeeded();await screen('score');
  await el('[data-loop=size]').selectOption('10');
  await el('[data-loop=kind]').selectOption('national');await waitText('.loop-body','확정 채점이 없어요');
  await el('[data-loop=kind]').selectOption('creative');
  await tab('mastery');await waitText('.mastery-list','논리 06 전제 보충 · 풀이법 17쪽');
  assert.equal(await el('.mastery-list details').count(),2);
  await el('.mastery-list summary').filter({hasText:'논리 06'}).click();
  for(const width of [320,390,834])await widthCheck(width);
  await screen('mastery');
  await click('[data-focus-type]:visible');await el('[data-train-build]').waitFor();
  assert.equal(await el('[data-practice-ok]').isChecked(),false);
  await click('[data-train-build]');await waitText('.loop-body [role=status]','0문항을 찾았어요');
  assert.equal(await el('[data-train-print]').isVisible(),false);
  await el('[data-train-count]').fill('5');await el('[data-practice-ok]').check();
  await click('[data-train-build]');await waitText('[data-train-print]','5문항');
  for(const width of [320,390,1194,834])await widthCheck(width);
  await screen('training');
  await click('[data-train-print]');await el('#make-proof').waitFor();
  assert.equal(await el('#print-korean-drill').count(),0,'Korean practice excerpts keep their original crops');
  await click('#make-proof');
  await el('#proof-canvas canvas').waitFor();await page.waitForFunction(()=>document.querySelector('#modal section')?.getAttribute('aria-busy')==='false');
  const file=await download('#pdfsave');assert.ok((await PDFDocument.load(file)).getPageCount()>0);
  await click('#proof-keep[data-grade-sheet]');
  await el('#sheet-confirm').waitFor();
  assert.equal(await el('#sheet-korean-drill').count(),0);
  await click('#sheet-key-toggle');await el('.sheet-key').first().waitFor();
  assert.equal(await el('.sheet-key').count(),5);
  await click('[data-serial="1"]');await click('.sheet-grading .quick-marks>summary');
  await click('[data-cause="논리 추론 실패"]');await click('[data-picked="3"]');
  await click('.sheet-grading [data-grade-mode="uncertain"]');await click('[data-serial="2"]');
  await click('[data-quick="2"]');await click('[data-cause="추측 정답"]');
  await click('.sheet-timing>summary');await el('[data-minutes="국어"]').fill('9');
  for(const width of [390,834,1194])await widthCheck(width);
  await screen('marks');
  page.once('dialog',d=>d.accept());await click('#sheet-confirm');
  await page.waitForFunction(async()=>{const s=await (await import('/proof-src/db.js')).state();return s.worksheets?.[0]?.attempts?.[0]?.confirmed});
  const graded=await current();validate(graded);
  const w=graded.worksheets[0],a=w.attempts[0];
  assert.equal(w.training,'국어');assert.equal(w.refs.length,5);
  assert.ok(w.refs.every(r=>graded.documents.find(d=>d.id===r.doc).practicePaper.round===2));
  assert.equal(a.details[1].choice,3);assert.equal(a.details[2].reason,'추측 정답');assert.equal(a.minutes.국어,9);
  assert.equal(graded.events.length,16);assert.equal(graded.questions.at(-1).theme,'b5-L06');
  console.log('PASS typed import, targets, scores, unseen training, PDF, answers and grading');
  await page.goto(url+'proof.html');await page.goto(url,{waitUntil:'domcontentloaded'});
  await page.evaluate(()=>Object.defineProperty(navigator,'canShare',{configurable:true,value:()=>false}));
  await openHistory();await waitText('.pace-grid','취약 유형 집중');
  assert.equal(await el('.pace-grid article').count(),3);
  await tab('final');await el('[data-final-build]').waitFor();
  await el('[data-final-window]').selectOption('30');
  await waitText('.final-count','18문항');
  for(const width of [320,390,1194,834])await widthCheck(width);
  await el('.learning-loop').scrollIntoViewIfNeeded();await screen('final');
  for(const [format,dimensions] of [['b5',[182,257]],['ruled',[182,257]],['a4',[210,297]]]){
    await el('[data-final-format]').selectOption(format);await click('[data-final-build]');
    const bytes=await download('[data-final-share]'),pdf=await PDFDocument.load(bytes);
    if(prefix)await (await import('node:fs/promises')).writeFile(prefix+'final-'+format+'.pdf',bytes);
    assert.equal(pdf.getPageCount(),2);assert.ok(bytes.length>12000);
    for(const p of pdf.getPages()){
      assert.deepEqual([p.getWidth(),p.getHeight()].map(n=>Math.round(n*25.4/72)),dimensions);
      assert.equal(p.getRotation().angle,0);
    }
  }
  await el('[data-final-window]').selectOption('1');
  assert.match(await el('.final-count').innerText(),/10문항/);
  assert.equal(await el('[data-final-share]').isVisible(),false);
  await click('#history-coach');
  await waitText('[data-audit]','일치');
  const coach=JSON.parse(await download('[data-export="json"]'));
  assert.equal(coach.learning.attempts.length,3);assert.equal(coach.audit.active,16);
  const drill=coach.learning.attempts.find(r=>r.kind==='drill');
  assert.equal(drill.entries[0].choice,3);assert.equal(drill.entries[1].confidence,'uncertain');
  assert.equal(drill.minutes,9);assert.equal(coach.questions.find(q=>q.paperId===w.refs[0].doc).attempts[0].chosenOption,3);
  await click('#modal form button');
  await click('#history-export');await el('#study-format').selectOption('JSON');
  const log=JSON.parse(await download('#study-export'));
  assert.deepEqual(log.learning.attempts,coach.learning.attempts);assert.deepEqual(log.audit,coach.audit);
  await click('#modal form button');
  await click('[data-menu="2"]');await waitText('.theme-line','풀이법 17쪽');
  await click('[data-menu="3"]');await click('#history-review');await el('[data-result="이해 완료"]').first().waitFor();
  await el('[data-result="이해 완료"]').first().click();
  await page.waitForFunction(async()=>{const s=await (await import('/proof-src/db.js')).state();return s.reviews.some(r=>r.status==='이해 완료')});
  assert.equal((await current()).events.length,16);
  await page.goto(url+'proof.html');await page.goto(url,{waitUntil:'domcontentloaded'});
  await openHistory();await tab('scores');
  await click('.pace-list:has([data-pace-attempt])>summary');
  await el('[data-pace-attempt]').filter({hasText:'국어 · 창작 실전 동형'}).click();
  await el('#paper-minutes').waitFor();assert.equal(await el('#paper-minutes').inputValue(),'48');
  await el('#paper-minutes').fill('41');
  page.once('dialog',d=>d.accept());await click('#cancel-marks');
  await page.waitForFunction(()=>document.querySelector('#paper-minutes')?.value==='48');
  await el('#paper-minutes').fill('46');
  await click('#grading .quick-marks>summary');await click('[data-quick="1"]');
  await waitText('.quick-title','풀이법 17쪽');
  await click('[data-cause="단순 실수"]');await click('[data-picked="2"]');
  for(const width of [390,834])await widthCheck(width);
  page.once('dialog',d=>d.accept());await click('#finish-grade');await waitText('#paper-score','46분');
  const raw=await current(),g=raw.sessions.find(a=>a.id==='round1-국어').grading;
  assert.equal(g.minutes,46);assert.equal(g.details[1].reason,'단순 실수');assert.equal(g.details[1].choice,2);
  assert.equal(raw.events.length,16);validate(raw);
  console.log('PASS raw grade / cancel / amend / retain original score');
  await page.goto(url+'proof.html');await page.goto(url,{waitUntil:'domcontentloaded'});
  await page.evaluate(()=>Object.defineProperty(navigator,'canShare',{configurable:true,value:()=>false}));
  await openHistory();await tab('training');await el('[data-train-subject]').selectOption({label:'국어'});
  await click('.training-files>summary');
  const request=String(await download('[data-drill-request]'));
  assert.ok(request.includes('L06')&&!request.includes('단순 실수')&&!request.includes('round1-'));
  const supply=process.env.YU_DRILL_PROOF?await readFile(process.env.YU_DRILL_PROOF):
    Buffer.from(JSON.stringify({format:'yu-study-drill',version:1,title:'두 문항',subject:'국어',questions:[
      {b5:['L06'],body:'첫 기준에 따라 참인 기호를 찾으세요.\n첫 기준은 가입니다.',choices:['가','나','다','라'],answer:1,solution:'가가 지정됩니다.',optionReasons:['첫 기준','다른 표시','다른 기호','다른 값']},
      {b5:['W04'],body:'마지막에 오는 기호를 고르세요.\n나, 라, 가, 다.',choices:['가','나','다','라'],answer:3,solution:'다가 마지막입니다.',optionReasons:['세 번째','첫 번째','마지막','두 번째']}
    ]}));
  const choose=async(buffer=supply)=>{
    const ready=page.waitForEvent('filechooser');
    await click('[data-drill-import]');
    await (await ready).setFiles({name:'drill.json',mimeType:'application/json',buffer});
  };
  const number=JSON.parse(supply).questions.length;
  page.once('dialog',d=>d.accept());await choose();await el('[data-drill-only]').waitFor();
  assert.equal((await current()).studyNotes.filter(n=>n.drill).length,number);
  await click('.training-files>summary');await choose();await waitText('[data-drill-message]','이미 보관한');
  await click('[data-drill-index="0"]');await el('[data-drill-only]').waitFor({state:'detached'});
  await click('.training-files>summary');await click('[data-drill-index="0"]');await el('[data-drill-only]').waitFor();
  await el('[data-drill-only]').check();await el('[data-train-count]').fill(String(number));
  await click('[data-train-build]');await waitText('[data-train-print]',number+'문항');
  for(const width of [320,390,1194,834])await widthCheck(width);
  await screen('pack');await waitText('[data-whole-pack]',number+'문항 순서대로');
  await click('[data-whole-pack]');await el('#make-proof').waitFor();
  const korean=JSON.parse(supply).subject==='국어';
  if(korean){
    const template=el('#print-korean-drill'),layout=el('#print-layout');
    assert.ok(await template.isChecked());assert.ok(await layout.isHidden());
    await template.uncheck();assert.ok(await layout.isVisible());
    await template.check();assert.ok(await layout.isHidden());
  }else assert.equal(await el('#print-korean-drill').count(),0);
  await click('#make-proof');
  await el('#proof-canvas canvas').waitFor();await page.waitForFunction(()=>document.querySelector('#modal section')?.getAttribute('aria-busy')==='false');
  const draft=await download('#pdfsave');
  assert.ok((await PDFDocument.load(draft)).getPageCount()>0);
  if(prefix)await (await import('node:fs/promises')).writeFile(prefix+'pack.pdf',draft);
  await click('#proof-keep[data-grade-sheet]');await el('#sheet-confirm').waitFor();
  await click('#sheet-key-toggle');await el('.sheet-key').first().waitFor();assert.equal(await el('.sheet-key').count(),number);
  const packState=await current(),ws=packState.worksheets.find(x=>x.refs.length===number);
  validate(packState);assert.ok(ws?.training);
  for(const [i,ref] of ws.refs.entries()){
    const d=packState.documents.find(d=>d.id===ref.doc);
    assert.ok(d.generatedItem.drill);
    assert.equal(d.generatedItem.prompt,JSON.parse(supply).questions[i].body);
    assert.equal(+d.generatedItem.answer,+JSON.parse(supply).questions[i].answer);
    const key=await el('.sheet-key').nth(i).innerText(),correct=+d.generatedItem.answer;
    assert.ok(key.includes(String(correct))||key.includes('①②③④'[correct-1]),key);
  }
  await click('[data-serial="1"]');await click('.quick-marks>summary');
  await waitText('.quick-title','풀이법');assert.equal(await el('[data-picked]').count(),4);
  page.once('dialog',d=>d.accept());await click('#sheet-confirm');
  await page.waitForFunction(async id=>(await (await import('/proof-src/db.js')).state()).worksheets.find(w=>w.id===id).attempts[0]?.confirmed,ws.id);
  const done=await current();validate(done);
  assert.equal(done.questions.find(q=>q.doc===ws.refs[0].doc)?.theme,'b5-'+done.documents.find(d=>d.id===ws.refs[0].doc).generatedItem.b5[0]);
  if(korean){
    await page.goto(url+'proof.html');await page.goto(url,{waitUntil:'domcontentloaded'});
    await page.evaluate(()=>Object.defineProperty(navigator,'canShare',{configurable:true,value:()=>false}));
    await openHistory();await tab('training');await el('[data-train-subject]').selectOption({label:'국어'});
    await click('[data-training-saved]');await el('#sheet-korean-drill').waitFor();
    const prior=await current();
    await click('#sheet-korean-drill');await el('#sheet-drill-preview').waitFor();
    assert.ok(await el('#sheet-drill-share').isHidden());
    for(const width of [320,834])await widthCheck(width);
    const copy=await download('#sheet-drill-save');
    assert.equal((await PDFDocument.load(copy)).getPageCount(),(await PDFDocument.load(draft)).getPageCount());
    await page.waitForFunction(async n=>(await (await import('/proof-src/db.js')).state()).outputLog.length>n,prior.outputLog.length);
    const after=await current();validate(after);
    assert.deepEqual(after.outputLog.at(-1).sheetIds,[ws.id]);
    assert.deepEqual(after.worksheets,prior.worksheets);
    assert.deepEqual(after.sessions,prior.sessions);
    assert.deepEqual(after.events,prior.events);
    assert.equal(createHash('sha256').update(await download('#sheet-pdf')).digest('hex'),ws.hash);
    console.log('PASS Korean drill layout, settings, reprint, saved PDF and grading history');
  }
  console.log('PASS local request, imported drills, duplicate, pause, PDF, answer keys, record, 풀이법 topic');
  // An installed tablet can advertise file sharing but never return a result.
  await page.goto(url+'proof.html');await page.goto(url,{waitUntil:'domcontentloaded'});
  await page.setViewportSize({width:1194,height:834});
  await page.evaluate(()=>{
    window.shareAttempts=[];
    Object.defineProperty(navigator,'canShare',{configurable:true,value:({files})=>files[0]?.type==='application/pdf'});
    Object.defineProperty(navigator,'share',{configurable:true,value:({files:[file]})=>new Promise((resolve,reject)=>{
      window.shareAttempts.push({file,resolve,reject,active:navigator.userActivation?.isActive});
    })});
  });
  await openHistory();await tab('training');await el('[data-train-subject]').selectOption({label:'영어'});
  await el('[data-train-count]').fill('15');await el('[data-practice-ok]').check();
  await click('[data-train-build]');await waitText('[data-train-print]','15문항');
  await click('[data-train-print]');await click('#make-proof');
  await waitText('#print-status','15문항');await el('#proof-canvas canvas').waitFor();
  const before=(await current()).outputLog.length;
  const share=el('#pdfshare'),preview=el('#pdfpreview');
  await share.tap();await waitText('#pdfshare','여는 중');await share.tap();
  assert.equal(await page.evaluate(()=>window.shareAttempts.length),1);
  assert.notEqual(await page.evaluate(()=>window.shareAttempts[0].active),false);
  await waitText('#pdfpreview.primary','PDF 크게 열기');await screen('share-recovery');
  assert.equal(await share.innerText(),'인쇄');
  assert.ok(await share.isEnabled());assert.ok(await el('#pdfsave').isEnabled());
  assert.equal((await current()).outputLog.length,before);
  assert.ok(await preview.evaluate(async a=>{
    const {file}=window.shareAttempts[0],preview=await (await fetch(a.href)).arrayBuffer();
    const original=new Uint8Array(await file.arrayBuffer());
    return a.target==='_blank'&&original.length===preview.byteLength&&new Uint8Array(preview).every((v,i)=>v===original[i]);
  }));
  await share.tap();
  await page.evaluate(()=>window.shareAttempts[0].resolve());
  await waitText('#pdfshare','여는 중');
  await page.evaluate(()=>window.shareAttempts[1].reject(new DOMException('busy','InvalidStateError')));
  await waitText('#pdfpreview.primary','PDF 크게 열기');
  assert.equal((await current()).outputLog.length,before);
  // Suppress the OS viewer in the test. Keep the same anchor click and grading path.
  await preview.evaluate(a=>a.addEventListener('click',e=>e.preventDefault(),{once:true}));
  await preview.tap();await el('#proof-keep[data-grade-sheet]').waitFor();
  const kept=await el('#proof-keep').getAttribute('data-grade-sheet');
  assert.equal((await current()).worksheets.find(w=>w.id===kept).refs.length,15);
  await share.tap();const fallback=await download('#pdfsave');
  await page.evaluate(()=>window.shareAttempts[2].resolve());
  assert.equal((await PDFDocument.load(fallback)).getPageCount(),Number((await el('#proof-page').innerText()).split('/')[1]));
  await page.waitForFunction(async n=>(await (await import('/proof-src/db.js')).state()).outputLog.length>n,before);
  const stored=await current();
  assert.deepEqual(stored.outputLog.slice(before).map(o=>o.method),['pdf-export']);
  assert.deepEqual(stored.outputLog.at(-1).sheetIds,[kept]);
  await share.tap();await waitText('#pdfpreview.primary','PDF 크게 열기');
  await page.evaluate(()=>window.shareAttempts[3].resolve());
  await waitText('#pdf-print-status','인쇄 여부');
  await page.waitForFunction(async n=>(await (await import('/proof-src/db.js')).state()).outputLog.length>n,before+1);
  const completed=await current();validate(completed);
  assert.deepEqual(completed.outputLog.slice(before).map(o=>o.method),['pdf-export','pdf-share']);
  assert.equal(completed.worksheets.length,stored.worksheets.length);
  console.log('PASS English 15-question PDF, stalled share, retry, open, save, late completion and grading');
  await page.goto(url+'proof.html');await page.goto(url,{waitUntil:'domcontentloaded'});
  await openHistory();await tab('training');await el('[data-train-subject]').selectOption({label:'영어'});
  await click('.training-files>summary');page.once('dialog',d=>d.accept());
  const english=process.env.YU_ENGLISH_PROOF?await readFile(process.env.YU_ENGLISH_PROOF):
    Buffer.from(JSON.stringify({format:'yu-study-drill',version:1,title:'영어 한 문항',subject:'영어',questions:[
    {b5:['G01'],body:'다음 빈칸에 들어갈 말은?\nThe new desk ____ blue.',choices:['is','are','were','be'],answer:1,
      solution:'주어가 단수입니다.',optionReasons:['단수 현재','복수 현재','복수 과거','동사 원형']}
  ]}));
  await choose(english);
  const pack=JSON.parse(english);
  await el('[data-whole-pack]').filter({hasText:pack.title}).click();await el('#make-proof').waitFor();
  assert.ok(await el('#print-korean-drill').isChecked());assert.ok(await el('#print-layout').isHidden());
  await el('#print-korean-drill').uncheck();assert.ok(await el('#print-layout').isVisible());
  await el('#print-korean-drill').check();
  // Share exactly the generated file even when a learning history page is behind the preview.
  await page.evaluate(()=>{
    window.printCalls=0;window.print=()=>window.printCalls++;
    window.filesShared=[];
    Object.defineProperty(navigator,'canShare',{configurable:true,value:({files})=>files?.length===1&&files[0].type==='application/pdf'});
    Object.defineProperty(navigator,'share',{configurable:true,value:async({files:[file]})=>{
      window.filesShared.push(file);throw new DOMException('cancel','AbortError');
    }});
  });
  const lastShareHash=()=>page.evaluate(async()=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',await window.filesShared.at(-1).arrayBuffer()))]);
  await click('#make-proof');await el('#proof-canvas canvas').waitFor();
  const pages=Number((await el('#proof-page').innerText()).split('/')[1]);
  assert.deepEqual(await el('#proof-result .proof-output button:visible').allTextContents(),['인쇄','PDF 파일 저장','출력 완료 표시']);
  const mark=el('#proof-result [data-mark-printed]');
  assert.equal(await mark.getAttribute('aria-pressed'),'false');
  await el('#pdfshare').tap();await waitText('#pdf-print-status','공유가 취소');
  assert.equal(await el('#pdfshare').innerText(),'인쇄');
  assert.equal(await page.evaluate(()=>window.printCalls),0);
  assert.equal(await page.evaluate(()=>window.filesShared.length),1);
  assert.equal(await mark.getAttribute('aria-pressed'),'false');
  const enPDF=await download('#pdfsave');
  assert.deepEqual(await lastShareHash(),[...createHash('sha256').update(enPDF).digest()]);
  assert.equal((await PDFDocument.load(enPDF)).getPageCount(),pages);
  assert.equal(await mark.getAttribute('aria-pressed'),'false');
  await mark.tap();
  await el('#proof-result [data-mark-printed][aria-pressed=true]').waitFor();
  console.log('PASS only explicit confirmation marks a saved PDF as printed');
  if(prefix)await (await import('node:fs/promises')).writeFile(prefix+'english.pdf',enPDF);
  await click('#proof-keep[data-grade-sheet]');await el('#sheet-confirm').waitFor();
  const enState=await current(),saved=enState.worksheets.find(s=>s.training==='영어'&&s.refs.length===pack.questions.length&&
    s.refs.every(r=>enState.documents.find(d=>d.id===r.doc)?.generatedItem?.drill));
  assert.ok(saved);
  for(const [i,r] of saved.refs.entries()){
    const item=enState.documents.find(d=>d.id===r.doc).generatedItem,q=pack.questions[i];
    assert.equal(item.prompt,q.body);assert.deepEqual(item.choices,q.choices);
    assert.equal(Number(item.answer),Number(q.answer));assert.deepEqual(item.optionReasons,q.optionReasons);
  }
  await click('#sheet-korean-drill');await el('#sheet-drill-preview').waitFor();
  assert.deepEqual(await el('#sheet-drill-actions button:visible').allTextContents(),['인쇄','PDF 파일 저장','출력 완료 표시']);
  await waitText('#sheet-drill-actions .paper-receipt small','지난 출력');
  const markAgain=el('#sheet-drill-actions [data-mark-printed]');
  await el('#sheet-drill-share').tap();await waitText('#sheet-drill-actions [role=status]','공유가 취소');
  assert.equal(await page.evaluate(()=>window.filesShared.length),2);
  assert.equal(await page.evaluate(()=>window.printCalls),0);
  const reprint=await download('#sheet-drill-save');
  assert.deepEqual(await lastShareHash(),[...createHash('sha256').update(reprint).digest()]);
  assert.equal((await PDFDocument.load(reprint)).getPageCount(),(await PDFDocument.load(enPDF)).getPageCount());
  assert.equal(await markAgain.getAttribute('aria-pressed'),'false');
  await markAgain.tap();await el('#sheet-drill-actions [data-mark-printed][aria-pressed=true]').waitFor();
  await markAgain.tap();await el('#sheet-drill-actions [data-mark-printed][aria-pressed=false]').waitFor();
  await waitText('#sheet-drill-actions .paper-receipt small','지난 출력');
  assert.deepEqual((await current()).worksheets,enState.worksheets);
  console.log('PASS English drill in mock layout, original sequence, key, option reasons and reprint');
  assert.deepEqual(errors,[]);
  console.log('PASS',wk?'WebKit':'Chromium','graded history, final review 3 papers, log / coach agreement, notebook, review status');
}catch(e){
  if(page&&!page.isClosed()){
    console.error((await page.locator('body').innerText().catch(()=>'')).slice(-620));
    if(prefix)await page.screenshot({path:prefix+'debug.png'}).catch(()=>{});
  }
  throw e;
}finally{
  await context?.close();server.close();
}
