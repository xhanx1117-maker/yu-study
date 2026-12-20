import assert from 'node:assert/strict';
import {readFile,mkdir,mkdtemp} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {createRequire} from 'node:module';
import {record} from '../src/model.js';
import {fixture} from './workbook-fixture.mjs';
import {testServer} from './test-server.mjs';

const require=createRequire(import.meta.url);
const {chromium,webkit}=require('playwright'),{PDFDocument}=require('pdf-lib');
const engine=process.env.YU_TEST_ENGINE==='webkit'?webkit:chromium;
const server=testServer();let context;
try{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  context=await engine.launchPersistentContext(await mkdtemp(path.join(os.tmpdir(),'yu-notebook-period-')),{headless:true,timezoneId:'America/Los_Angeles',viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce',
    ...(engine===chromium?{executablePath:process.env.YU_BROWSER}:{})});
  const page=await context.newPage();page.setDefaultTimeout(25000);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  // For a source-only checkout, use its entry point and the existing vendor build.
  if(process.env.YU_TEST_SOURCE){
    const src=path.resolve(process.env.YU_TEST_SOURCE);
    await page.route(origin+'/yu-study/',route=>route.fulfill({path:path.join(src,'../index.html'),contentType:'text/html'}));
    await page.route(origin+'/yu-study/src/*',route=>{
      const name=path.basename(new URL(route.request().url()).pathname);
      return route.fulfill({path:path.join(src,name),contentType:name.endsWith('.css')?'text/css':'text/javascript'});
    });
  }
  await page.clock.setFixedTime(new Date('2026-12-02T02:00:00Z'));
  await page.goto(origin+'/seed.html');
  await page.evaluate(()=>localStorage.setItem('yu-study:appearance','system'));
  const png=await page.evaluate(()=>document.createElement('canvas').toDataURL().split(',')[1]);
  const {archive,files}=await fixture(Buffer.from(png,'base64'));
  const doc=archive.documents.find(d=>d.id==='law');
  archive.questions.find(q=>q.id==='law#1').solution={answer:'4',text:'반복 문항의 원문 해설'};
  archive.sessions.push({id:'third',doc:doc.id,date:'2017-01-01'});record(archive,doc,'third',[1]);
  archive.events.find(e=>e.session==='law-session'&&e.number===1).date='2026-12-01T14:59:59Z';
  archive.events.find(e=>e.session==='law-repeat').date='2026-12-01T15:00:00Z';
  archive.events.find(e=>e.session==='third').date='2026-12-02';
  archive.events.find(e=>e.session==='law-session'&&e.number===2).date='2026-12-01T10:00:00+09:00';
  await page.evaluate(async({archive,files})=>{
    const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('yu-study-archive');
      r.onupgradeneeded=()=>{r.result.createObjectStore('meta');r.result.createObjectStore('files')};
      r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
    await new Promise((resolve,reject)=>{const tx=db.transaction(['meta','files'],'readwrite');
      tx.objectStore('meta').put(archive,'archive');
      for(const f of files)tx.objectStore('files').put(new Blob([new Uint8Array(f.bytes)],{type:'application/pdf'}),f.hash);
      tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error)});db.close();
  },{archive,files});
  await page.goto(origin+'/yu-study/');
  await page.getByRole('button',{name:'오답노트',exact:true}).click();
  await page.locator('[data-subject="행정법"]').click();
  await page.locator('#filters > summary').click();
  assert.equal(await page.locator('#f-exam,#f-book,#f-kind,#f-status').count(),0);
  await page.locator('#f-year').selectOption('2025');
  await page.waitForFunction(()=>document.querySelectorAll('[data-q]').length===7);
  const click=id=>page.locator('#'+id).click(),select=(id,value)=>page.locator('#'+id).selectOption(value);
  const count=n=>page.waitForFunction(n=>document.getElementById('print-count')?.textContent.endsWith('출력 대상 '+n+'문항'),n);
  const listCount=n=>page.waitForFunction(n=>document.querySelectorAll('[data-q]').length===n,n);
  await select('f-period','최근 30일');await listCount(2);
  assert.match(await page.locator('.notebook-counts').textContent(),/기간 내 오답 4회.*고유 2문항.*누적 4회/);
  await select('f-period','오늘');await listCount(1);
  assert.match(await page.locator('[data-q="law#1"]').innerText(),/기간 내 2회 · 누적 3회/);
  if(process.env.YU_PAPER_CAPTURE)await page.screenshot({path:process.env.YU_PAPER_CAPTURE+'/'+engine.name()+'-notebook.png'});
  await select('f-period','직접 기간 지정');await page.locator('#f-start').fill('2026-12-01');await page.locator('#f-end').fill('2026-12-02');await listCount(2);
  await select('f-period','최근 30일');await click('print');await count(2);
  assert.equal(await page.locator('#print-period').inputValue(),'최근 30일');
  assert.match(await page.locator('#print-count').textContent(),/고유 2문항 · 오답 발생 4회/);
  await select('print-period','전체 기간');await count(7);
  assert.equal(await page.locator('#print-period option').count(),7);
  for(const [period,n] of [['오늘',1],['어제',2],['최근 7일',2],['최근 30일',2],['최근 3개월',2]]){
    await select('print-period',period);await count(n);
  }
  await select('print-period','직접 기간 지정');
  assert.ok(await page.locator('.modal-panel').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await page.locator('#print-start').fill('2026-12-03');assert.equal(await page.locator('#make-proof').isDisabled(),true);
  await page.locator('#print-start').fill('2026-11-01');await page.locator('#print-end').fill('2026-11-01');await count(0);
  assert.equal(await page.locator('#make-proof').isDisabled(),true);
  await select('print-period','오늘');await select('print-repeats','each');await count(2);
  await page.locator('.print-more > summary').click();
  await page.locator('[data-option="serial"]').check();
  await click('make-proof');
  await page.waitForFunction(()=>/^2문항 · \d+쪽$/.test(document.getElementById('print-status')?.textContent),null,{timeout:75000});
  await click('proof-answers');
  const table=page.locator('#mock-answers');
  await table.locator('[data-to="2"][data-numeric-key]').waitFor();
  assert.deepEqual(await table.locator('button span').allTextContents(),['1','2']);
  assert.deepEqual(await table.locator('button b').allTextContents(),['4','4']);
  await table.locator('[data-to="2"]').click();
  await page.locator('.review-solution').filter({hasText:'반복 문항의 원문 해설'}).waitFor();
  assert.match(await page.locator('.mock-source').innerText(),/^2번 .*원문 1번/);
  await page.locator('[data-review-back]').click();
  await page.locator('[data-review-back]').click();
  const download=page.waitForEvent('download');await click('pdfsave');
  const pdf=await PDFDocument.load(await readFile(await (await download).path()));
  for(const p of pdf.getPages()){
    assert.ok(Math.abs(p.getWidth()-595.276)<.02);assert.ok(Math.abs(p.getHeight()-841.89)<.02);
  }
  assert.deepEqual(pdf.getSubject().split('\n').map(s=>s.match(/^\d+ = .*원문 (\d+)번$/)?.[1]),['1','1']);
  await click('proof-keep');
  await page.waitForFunction(()=>document.getElementById('proof-keep')?.textContent.includes('보관됨'));
  const saved=await page.evaluate(async()=>{
    const db=await new Promise((res,rej)=>{const r=indexedDB.open('yu-study-archive');r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});
    try{return await new Promise((res,rej)=>{const r=db.transaction('meta').objectStore('meta').get('archive');r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)})}finally{db.close()}
  });
  assert.deepEqual(saved.events,archive.events);assert.deepEqual(saved.reviews,archive.reviews);
  assert.deepEqual(saved.worksheets[0].refs.map(r=>[r.doc,r.number,r.wrongDay]),[['law',1,'2026-12-02'],['law',1,'2026-12-02']]);
  assert.equal(new Set(saved.worksheets[0].refs.map(r=>r.occurrence)).size,2);
  await click('proof-settings');await select('print-repeats','once');await count(1);assert.equal(await page.locator('#pdfsave').count(),0);
  page.on('dialog',d=>d.accept());await page.locator('dialog form button').click();
  await listCount(2);assert.equal(await page.locator('#f-period').inputValue(),'최근 30일');
  await page.locator('[data-menu="1"]').click();await page.locator('[data-menu="2"]').click();await listCount(2);
  assert.equal(await page.locator('#f-period').inputValue(),'최근 30일');assert.equal(await page.locator('#f-year').inputValue(),'2025');
  if(process.env.YU_CAPTURE_DIR){
    await mkdir(process.env.YU_CAPTURE_DIR,{recursive:true});
    for(const [name,width,height] of [['iphone',390,844],['ipad',820,1180]]){
      await page.setViewportSize({width,height});await page.emulateMedia({colorScheme:name==='iphone'?'light':'dark',reducedMotion:'reduce'});
      await page.evaluate(async()=>{scrollTo(0,0);await Promise.all(document.getAnimations().map(a=>a.finished.catch(()=>{})));await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))});
      await page.screenshot({path:path.join(process.env.YU_CAPTURE_DIR,'notebook-'+name+'.png')});
    }
  }
  assert.equal(await page.locator('#print').innerText(),'현재 목록 2문항 출력');
  await click('edit-notebook');await page.locator('[data-pick="law#2"]').check();
  assert.equal(await page.locator('#print').innerText(),'선택한 1문항 출력');
  await click('print-list');await count(2);await page.locator('dialog form button').click();
  await click('print');await count(1);await click('make-proof');
  await page.waitForFunction(()=>/^1문항 · \d+쪽$/.test(document.getElementById('print-status')?.textContent),null,{timeout:75000});
  const selectedDownload=page.waitForEvent('download');await click('pdfsave');
  const selectedPdf=await PDFDocument.load(await readFile(await (await selectedDownload).path()));
  assert.match(selectedPdf.getSubject(),/^1 = [^\n]*원문 2번$/);
  await click('proof-settings');await select('print-period','오늘');await count(0);
  await select('print-period','어제');await count(1);
  assert.deepEqual(errors,[]);
  console.log('Notebook period, combined filters, selected rows, repeated A4 file, stored serial references and original records passed.');
}finally{
  await context?.close();await new Promise(resolve=>server.close(resolve));
}
