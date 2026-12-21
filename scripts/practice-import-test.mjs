import {checkScreenKey} from './screen-key.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium,webkit} from 'playwright';
import {PDFDocument} from 'pdf-lib';
import {testServer} from './test-server.mjs';
import {validate} from '../src/model.js';
import {practiceFixture,withLessons} from './practice-fixture.mjs';

const server=testServer({sourceModules:true});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
const base='http://127.0.0.1:'+server.address().port+'/yu-study/';
const webkitTest=process.env.YU_TEST_ENGINE==='webkit',data=await practiceFixture();
let context,page;
try{
  context=await (webkitTest?webkit:chromium).launchPersistentContext('',{headless:true,serviceWorkers:'block',acceptDownloads:true,
    isMobile:true,hasTouch:true,viewport:{width:1194,height:834},...(!webkitTest?{executablePath:process.env.YU_BROWSER}:{})});
  page=await context.newPage();page.setDefaultTimeout(30000);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const el=selector=>page.locator(selector),click=selector=>el(selector).click();
  const current=()=>page.evaluate(async()=>(await (await import('/proof-src/db.js')).state()));
  await page.goto(base);await click('#home-mock');
  const load=async raw=>{
    await el('#mock-draft-file').setInputFiles({name:'example.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(raw))});
  };
  const corrupt=structuredClone(data);corrupt.papers[1].paper.questions[0].answer='4';
  await load(corrupt);await el('#notice').filter({hasText:'정답 정보가 바뀌었어요'}).waitFor();
  assert.equal((await current()).documents.length,0);
  await load(data);await el('[data-practice]').waitFor();
  await click('[data-workspace="shelf"]');
  await el('[data-edition-status]').filter({hasText:'국어 · 사용 전'}).waitFor();
  assert.equal(await el('[data-round]').count(),0);
  await click('[data-use-edition]');await el('[data-practice]').waitFor();
  const before=await current();validate(before);assert.equal(before.documents.length,2);assert.equal(before.events.length,0);
  assert.deepEqual(await el('[data-pick][aria-pressed=true]').allTextContents(),['국어','영어']);
  assert.equal(await el('#session-workspace [data-total]').textContent(),'총 50문항');
  assert.ok(await el('select[name=per]').isHidden());
  await click('[data-pick="영어"]');assert.equal(await el('[data-total]').first().innerText(),'총 25문항');
  await click('#session-workspace [type=submit]');await el('#modal section[aria-busy="false"] #pdfsave').waitFor();
  assert.equal(await el('#proof-page').innerText(),'1 / 5');
  await click('#proof-settings');assert.ok(await el('#print-layout').isHidden());
  await el('#print-authored').uncheck();assert.ok(await el('#print-layout').isVisible());
  await click('#make-proof');await el('#modal section[aria-busy="false"] #pdfsave').waitFor();
  await click('#modal form button');await el('#modal').waitFor({state:'hidden'});
  await click('[data-pick="영어"]');await click('[data-pick-all]');
  await click('#session-workspace [type=submit]');await el('.exam-results .need').first().waitFor();
  assert.deepEqual(await el('.exam-results .need').allTextContents(),['25문항 부족','25문항 부족']);
  await el('[data-adjust] button').filter({hasText:'국어·영어만'}).click();
  await el('#modal section[aria-busy="false"] #pdfsave').waitFor();
  const exported=async selector=>{
    const done=page.waitForEvent('download');await click(selector);
    return PDFDocument.load(await readFile(await (await done).path()));
  };
  const paper=await exported('#pdfsave');await el('#proof-keep[data-grade-sheet]').waitFor();
  assert.equal(paper.getPageCount(),10);
  const labels=paper.getSubject().split('\n');
  assert.equal(labels.length,50);assert.ok(labels[0].startsWith('국어 1번 ='));assert.ok(labels[25].startsWith('영어 1번 ='));
  await checkScreenKey(page,'#proof-answers',['국어','영어'],data.papers.flatMap(({paper:p})=>p.questions.map(q=>q.answer)));
  await click('#proof-reading');
  for(const {paper:p} of data.papers){
    await click('[data-read-subject="'+p.subject+'"]');
    for(const q of p.questions){
      await el('[data-review-number]').selectOption(String((p.subject==='영어'?25:0)+q.number));
      const solution=el('.review-solution');
      await solution.filter({hasText:q.solution}).waitFor();
      const text=await solution.textContent();
      assert.ok(q.optionReasons.every(line=>text.includes(line)));
    }
  }
  await click('[data-review-back]');
  await click('#proof-keep');await el('[data-serial="25"]').waitFor();
  assert.equal(await el('[data-serial]').count(),25);
  assert.deepEqual(await el('[data-minutes]').evaluateAll(list=>list.map(v=>v.dataset.minutes)),['국어']);
  await click('#sheet-key-toggle');await el('.sheet-key').first().waitFor();
  assert.equal(await el('[data-serial="1"] .sheet-key').innerText(),'1');
  const misses=[1,6,11,16,25];
  for(const n of misses)await click('[data-serial="'+n+'"]');
  page.once('dialog',d=>d.accept());await click('#sheet-confirm');await el('#sheet-score').filter({hasText:'80점'}).waitFor();
  const korean=await current();validate(korean);
  assert.equal(korean.worksheets[0].attempts.length,1);
  assert.equal(korean.worksheets[0].attempts[0].gradedSubject,'국어');
  assert.deepEqual(korean.worksheets[0].attempts[0].wrong,misses);
  assert.deepEqual(korean.sessions.filter(a=>a.doc===korean.documents[1].id),before.sessions.filter(a=>a.doc===before.documents[1].id));
  await el('[data-grade-subject="영어"]').filter({hasText:'미채점'}).waitFor();
  await click('#modal form button');await el('#modal').waitFor({state:'hidden'});
  assert.doesNotMatch(await el('[data-practice-state]').innerText(),/영어 · 100점/);
  await click('[data-print-session]');await el('[data-serial="26"]').waitFor();
  assert.equal(await el('[data-serial]').count(),25);
  assert.equal(await el('[data-serial="26"] b').innerText(),'1');
  await click('#sheet-reading');await el('[data-review-number]').waitFor();
  assert.equal(await el('[data-review-number]').inputValue(),'26');
  assert.equal(await el('[data-review-number] option').count(),25);
  await click('[data-review-back]');
  await click('#sheet-key-toggle');await el('.sheet-key').first().waitFor();
  assert.equal(await el('[data-serial="26"] .sheet-key').innerText(),'2');
  await click('[data-serial="26"]');
  page.once('dialog',d=>d.accept());await click('#sheet-confirm');await el('#sheet-score').filter({hasText:'96점'}).waitFor();
  await click('#modal form button');await el('#modal').waitFor({state:'hidden'});
  const saved=await current(),sheet=saved.worksheets[0];validate(saved);
  assert.equal(sheet.numbering,'subjects-3-v1');assert.equal(saved.events.length,6);
  assert.deepEqual(sheet.attempts[0],korean.worksheets[0].attempts[0]);
  assert.deepEqual(sheet.attempts[1].wrong,[26]);
  assert.equal(saved.events.at(-1).q,saved.documents[1].id+'#1');
  assert.equal(saved.questions.length,6);
  await el('[data-practice-state]').filter({hasText:'영어 · 96점'}).waitFor();
  assert.equal(await el('[data-print-session]').innerText(),'채점 결과 보기 · 재인쇄');
  assert.equal(await el('#session-workspace [data-save-guide]').count(),0);
  await click('[data-print-session]');await el('[data-serial="26"][aria-pressed=true]').waitFor();
  await click('#modal form button');await el('#modal').waitFor({state:'hidden'});
  await load(data);await el('#notice').filter({hasText:'이미 보관한 회차'}).waitFor();
  assert.deepEqual((await current()).worksheets,saved.worksheets);assert.equal((await current()).documents.length,2);
  assert.match(await el('[data-practice-state]').innerText(),/국어 · 80점.*영어 · 96점/);
  await click('#session-workspace [type=submit]');await el('[data-serial="26"][aria-pressed=true]').waitFor();
  await click('#modal form button');await el('#modal').waitFor({state:'hidden'});
  await click('[data-workspace="shelf"]');await click('[data-round="0"]');await click('[data-miss="26"]');
  await el('.round-stem').filter({hasText:'Sample prompt 1 / 1'}).waitFor();
  assert.deepEqual(await el('.round-stem u').allTextContents(),['Sample','Sample']);
  await click('.round-explanation summary');
  assert.match(await el('.round-explanation').innerText(),/예시 해설 1-1/);
  page.once('dialog',d=>d.accept());
  await page.evaluate(async()=>{
    const {transferPackage,restore}=await import('/proof-src/backup.js');
    const file=new File([(await transferPackage()).blob],'example.zip',{type:'application/zip'});
    if(!await restore(file))throw Error('restore cancelled');
    await restore(file,{merge:true,interactive:false});
  });
  const restored=await current();validate(restored);
  assert.deepEqual(restored.worksheets,saved.worksheets);assert.equal(restored.documents.length,2);
  assert.deepEqual(restored.documents.map(d=>d.practicePaper),data.papers.map(i=>i.paper));
  assert.deepEqual(errors,[]);
  console.log('PASS two-subject private import, integrity, joint key, original 1 vs 1, reprint and merge');
  // Add a lesson layer to a graded paper, without giving it new document,
  // session or worksheet identities. Also exercise both backup directions.
  await page.evaluate(async()=>{
    const {transferPackage}=await import('/proof-src/backup.js');
    window.oldPracticeCopy=(await transferPackage()).blob;
  });
  const guided=withLessons(data),damaged=structuredClone(guided);
  damaged.papers[1].lessons.cards[24].detail[0]='깨진 해설';
  await load(damaged);await el('#notice').filter({hasText:'해설 정보가 바뀌었어요'}).waitFor();
  assert.deepEqual(await current(),restored);
  await load(guided);await el('#notice').filter({hasText:'2과목 문항 해설 적용 완료'}).waitFor();
  const after=await current();validate(after);
  const plain=s=>({...s,documents:s.documents.map(({practiceLessons,lessonHash,...doc})=>doc)});
  assert.deepEqual(plain(after),restored);
  assert.deepEqual(after.documents.map(d=>d.lessonHash),guided.papers.map(p=>p.lessonHash));
  await click('[data-session-reading]');
  const view=el('.mock-reading'),guidedRow=view.locator('[data-lesson-format="guided"]');
  await guidedRow.waitFor();
  await click('[data-read-subject="영어"]');
  await view.locator('[data-proof="0"]').click();
  assert.equal(await view.locator('.review-original mark').allTextContents().then(a=>a.join('')),data.papers[1].paper.questions[0].prompt);
  await view.locator('[data-analyze="4"]').click();
  assert.equal(await view.locator('.is-selected').getAttribute('data-option'),'4');
  const selected=view.locator('.lesson-option.is-selected');
  const gap=await selected.evaluate(box=>box.querySelector('p').getBoundingClientRect().top-box.querySelector('div').getBoundingClientRect().bottom);
  assert.ok(gap>=0&&gap<=10,'The global dialog grid must not add a second gap to the option explanation');
  await view.locator('[data-lesson=syntax]').click();await view.locator('.lesson-chunks').waitFor();
  await view.locator('[data-lesson=translation]').click();await view.locator('[data-english]').click();
  assert.ok(await view.locator('.lesson-pair [lang=en]').isHidden());
  await view.locator('[data-lesson=detail]').click();
  assert.match(await guidedRow.innerText(),/<i>예시<\/i>/);
  assert.equal(await guidedRow.locator('i:not([aria-hidden])').count(),0);
  await view.locator('[data-review-back]').click();
  await load(data);await el('#notice').filter({hasText:'이미 보관한 회차'}).waitFor();
  assert.deepEqual(await current(),after);
  page.on('dialog',d=>d.accept());
  const preserved=await page.evaluate(async()=>{
    const {transferPackage,restore}=await import('/proof-src/backup.js');
    const {state}=await import('/proof-src/db.js');
    const file=v=>new File([v],'test.zip',{type:'application/zip'});
    const older=file(window.oldPracticeCopy),newer=file((await transferPackage()).blob);
    const flags=async()=> (await state()).documents.map(d=>Boolean(d.practiceLessons));
    const out=[];
    await restore(older,{merge:true,interactive:false});out.push(await flags());
    await restore(older);out.push(await flags());
    await restore(newer,{merge:true,interactive:false});out.push(await flags());
    await restore(newer);out.push(await flags());
    return out;
  });
  assert.deepEqual(preserved,[[true,true],[false,false],[true,true],[true,true]]);
  const final=await current();validate(final);
  assert.deepEqual(final.worksheets,after.worksheets);assert.deepEqual(final.events,after.events);
  assert.deepEqual(final.documents,after.documents);
  assert.deepEqual(errors,[]);
  console.log('PASS guided lessons, failed import atomicity, selection, stale file and both backup merge directions');
  // A hidden source panel reports all offsets as zero. Returning must
  // keep the picked number rather than jumping to the last heading.
  await page.getByRole('button',{name:'오답노트',exact:true}).click();await click('[data-subject="영어"]');
  await click('[data-q$="#1"] [data-detail]');
  await click('#goto-solution:enabled');await guidedRow.waitFor();
  assert.equal(await view.locator('.lesson-source b').textContent(),'영어 1번');
  await view.locator('[data-review-back]').click();
  await click('#goto-original');await el('[data-resource="notes"]').first().click();
  const picker=el('#res-number');
  await picker.selectOption('19');
  await picker.focus();
  const beforeResume=await page.evaluate(()=>{
    const top=document.querySelector('#modal .modal-panel').scrollTop;
    window.dispatchEvent(new Event('blur'));
    document.activeElement.blur();
    window.dispatchEvent(new Event('focus'));
    return top;
  });
  assert.equal(await el('#modal .modal-panel').evaluate(p=>p.scrollTop),beforeResume);
  await page.keyboard.press('ArrowRight');
  assert.equal(await picker.inputValue(),'20');
  await page.keyboard.press('ArrowLeft');
  assert.equal(await picker.inputValue(),'19');
  // WebKit can nudge the sheet as the sticky action receives focus.
  // Reproduce it even on engines that keep the scroll position unchanged.
  await el('button[data-practice-reading]').evaluate(button=>{
    button.addEventListener('pointerdown',()=>{
      const pane=button.closest('.modal-panel');
      pane.scrollTop-=24;
      pane.dispatchEvent(new Event('scroll'));
    },{once:true});
  });
  await click('button[data-practice-reading]');
  await guidedRow.waitFor();
  assert.equal(await view.locator('.lesson-source b').textContent(),'영어 19번');
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  await page.keyboard.press('ArrowRight');
  assert.equal(await view.locator('.lesson-source b').textContent(),'영어 20번');
  await view.locator('[data-review-back]').click();
  assert.equal(await picker.inputValue(),'19');
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  assert.equal(await picker.inputValue(),'19');
  await picker.evaluate(select=>{
    const pane=select.closest('.modal-panel');
    pane.dispatchEvent(new WheelEvent('wheel',{deltaY:100}));
    pane.scrollTop=pane.querySelector('[data-reading-number="20"]').offsetTop-
      pane.querySelector('.resource-navigation').offsetHeight-parseFloat(getComputedStyle(pane).paddingTop);
  });
  await page.waitForFunction(()=>document.querySelector('#res-number').value==='20');
  // Simulate a different printed round from before per-subject grading.
  await page.goto(base);await el('#home-mock').waitFor();
  await page.evaluate(async()=>{
    const {change}=await import('/proof-src/db.js');
    const {markWorksheet}=await import('/proof-src/worksheet-model.js');
    await change(s=>{
      const w={...s.worksheets[0],id:'c'.repeat(64),attempts:[]};
      s.worksheets.push(w);
      markWorksheet(s,w.id,'legacy','',[3],true);
    });
  });
  await page.reload();await click('#home-mock');await click('[data-workspace="shelf"]');
  await click('[data-progress="영어"]');
  await el('#sheet-attempt').selectOption('legacy');
  await page.getByRole('button',{name:'영어 미채점으로 변경'}).click();
  await el('[data-grade-subject="영어"][aria-pressed=true]').filter({hasText:'미채점'}).waitFor();
  await click('[data-grade-subject="국어"]');
  await el('#sheet-score').filter({hasText:'96점'}).waitFor();
  await el('[data-serial="3"][aria-pressed=true]').waitFor();
  validate(await current());
  assert.deepEqual(errors,[]);
}catch(error){
  if(page)console.error(await page.evaluate(()=>[...document.querySelectorAll('#notice,#print-status,[role=status]')].map(n=>n.textContent.slice(0,150))));
  throw error;
}finally{await context?.close();server.close()}

// Both browser jobs exercise the imported edition before and after grading.
await import('./mock-reading-test.mjs');
