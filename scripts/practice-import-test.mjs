import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium,webkit} from 'playwright';
import {PDFDocument} from 'pdf-lib';
import {testServer} from './test-server.mjs';
import {validate} from '../src/model.js';
import {practiceFixture} from './practice-fixture.mjs';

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
    const more=page.locator('.mock-exports:not([open])').filter({has:page.locator(selector)});
    if(await more.count())await more.locator('summary').click();
    const done=page.waitForEvent('download');await click(selector);
    return PDFDocument.load(await readFile(await (await done).path()));
  };
  const paper=await exported('#pdfsave');await el('#proof-keep[data-grade-sheet]').waitFor();
  assert.equal(paper.getPageCount(),10);
  const labels=paper.getSubject().split('\n');
  assert.equal(labels.length,50);assert.ok(labels[0].startsWith('국어 1번 ='));assert.ok(labels[25].startsWith('영어 1번 ='));
  const key=await exported('#proof-key');
  assert.deepEqual(key.getSubject().split('\n'),data.papers.flatMap(({paper:p})=>p.questions.map(q=>p.subject+' '+q.number+'번 = '+q.answer)));
  assert.ok((await exported('#proof-notes')).getPageCount()>=2);
  await click('#proof-keep');await el('[data-serial="50"]').waitFor();
  await click('#sheet-key-toggle');await el('.sheet-key').first().waitFor();
  assert.equal(await el('[data-serial="1"] .sheet-key').innerText(),'1');
  assert.equal(await el('[data-serial="26"] .sheet-key').innerText(),'2');
  await click('[data-serial="26"]');
  page.once('dialog',d=>d.accept());await click('#sheet-confirm');await el('#sheet-score').filter({hasText:'98점'}).waitFor();
  await click('#modal form button');await el('#modal').waitFor({state:'hidden'});
  const saved=await current(),sheet=saved.worksheets[0];validate(saved);
  assert.equal(sheet.numbering,'subjects-3-v1');assert.equal(saved.events.length,1);
  assert.equal(saved.events[0].q,saved.documents[1].id+'#1');
  assert.equal(saved.questions.length,1);
  await el('[data-practice-state]').filter({hasText:'영어 · 96점'}).waitFor();
  assert.equal(await el('[data-print-session]').innerText(),'채점 결과 보기 · 재인쇄');
  assert.equal(await el('#session-workspace [data-save-guide]').count(),0);
  await click('[data-print-session]');await el('[data-serial="26"][aria-pressed=true]').waitFor();
  await click('#modal form button');await el('#modal').waitFor({state:'hidden'});
  await load(data);await el('#notice').filter({hasText:'이미 보관한 회차'}).waitFor();
  assert.deepEqual((await current()).worksheets,saved.worksheets);assert.equal((await current()).documents.length,2);
  assert.match(await el('[data-practice-state]').innerText(),/국어 · 100점.*영어 · 96점/);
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
}catch(error){
  if(page)console.error(await page.evaluate(()=>[...document.querySelectorAll('#notice,#print-status,[role=status]')].map(n=>n.textContent.slice(0,150))));
  throw error;
}finally{await context?.close();server.close()}

// Both browser jobs exercise the imported edition before and after grading.
await import('./mock-reading-test.mjs');
