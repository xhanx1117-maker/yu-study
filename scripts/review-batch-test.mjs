import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PDFDocument} from 'pdf-lib';
import {chromium,webkit} from 'playwright';
import {testServer} from './test-server.mjs';
import {initial,record} from '../src/model.js';
import {createHash} from 'node:crypto';

const s=initial(),files=[],date='2025-09-01T12:00:00Z';
for(const [index,subject] of ['행정법','행정학'].entries()){
  const pdf=await PDFDocument.create(),id='review-'+index;
  const doc={id,title:'연습 '+subject,session:'attempt-'+index,subject,type:'시험지',year:'2025',count:29,countKnown:true,scanned:true,detected:{}};
  let page;
  const numbers=Array.from({length:29},(_,i)=>i+1);
  for(const n of numbers){
    const slot=(n-1)%6;
    if(!slot)page=pdf.addPage([595,842]);
    const top=44+slot*112;
    page.drawText('Sample '+index+' question '+n,{x:40,y:842-top-25,size:11});
    doc.detected[n]={regions:[{page:Math.ceil(n/6),x:.05,y:top/842,w:.42,h:.08}],reviewed:true,text:subject+' '+n};
  }
  const data=await pdf.save();
  doc.hash=createHash('sha256').update(data).digest('hex');files.push({hash:doc.hash,bytes:[...data]});
  s.documents.push(doc);s.sessions.push({id:doc.session,doc:id,date});record(s,doc,doc.session,numbers);
  for(const q of s.questions.filter(q=>q.doc===id)){
    if(q.number!==7)q.solution={answer:String((q.number+index)%4+1),text:subject+' 원문 '+q.number+'번 해설'};
  }
}
for(const e of s.events)e.date=date;
const server=testServer({sourceModules:true});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
const url='http://127.0.0.1:'+server.address().port+'/yu-study/';
const wk=process.env.YU_TEST_ENGINE==='webkit';
let context;
try{
  context=await (wk?webkit:chromium).launchPersistentContext('',{headless:true,serviceWorkers:'block',acceptDownloads:true,
    isMobile:true,hasTouch:true,viewport:{width:1194,height:834},...(!wk?{executablePath:process.env.YU_BROWSER}:{})});
  const page=await context.newPage(),errors=[];
  page.setDefaultTimeout(35000);page.on('pageerror',e=>errors.push(e.message));
  await page.goto(url+'proof.html');
  await page.evaluate(async({s,files})=>{
    const db=await import('/proof-src/db.js');
    await db.change(()=>s,files.map(f=>[f.hash,new Blob([new Uint8Array(f.bytes)],{type:'application/pdf'})]),true);
  },{s,files});
  const current=()=>page.evaluate(async()=>(await (await import('/proof-src/db.js')).state()));
  await page.goto(url);
  const el=selector=>page.locator(selector);
  const click=selector=>el(selector).click();
  await click('#daily-open');
  await el('#daily-limit').selectOption('0');assert.equal(await el('[data-daily-row]').count(),50);
  await click('[data-show-more]');assert.equal(await el('[data-daily-row]').count(),58);
  const button=name=>el('#daily-sub [data-pick="'+name+'"]');
  assert.ok(await button('국어').isDisabled());
  await button('행정법').click();
  assert.equal(await el('#daily-total').textContent(),'총 29문항');
  await button('행정학').click();assert.ok(await el('#daily-print').isDisabled());
  await button('행정학').click();await button('행정법').click();
  await click('#daily-sub [data-pick-all]');assert.ok(await el('#daily-print').isDisabled());
  await click('#daily-sub [data-pick-all]');
  await el('#daily-limit').selectOption('20');
  assert.match(await el('#daily-status').innerText(),/다음 38문항/);
  await click('#daily-batch');assert.match(await el('#daily-status').innerText(),/20 \+ 20 \+ 18문항/);
  await click('#daily-print');await click('#make-proof');
  await el('#modal section[aria-busy="false"] #pdfsave').waitFor();
  assert.deepEqual(await el('.proof-companions button').allTextContents(),['정답표','문항 해설']);
  const readKeys=async()=>{
    await el('#mock-answers').waitFor();
    await el('#mock-answers b').filter({hasText:'…'}).first().waitFor({state:'detached'});
    return el('#mock-answers b').allTextContents();
  };
  await click('#proof-next');
  await el('#proof-page').filter({hasText:/^2 \/ /}).waitFor();
  const proofPage=await el('#proof-page').innerText(),urlBefore=await el('#pdfpreview').getAttribute('href');
  await click('#proof-answers');
  const keys=[await readKeys()];
  assert.equal(await el('[data-read-round]').inputValue(),'제1회');
  for(const round of ['제2회','제3회']){
    await el('[data-read-round]').selectOption(round);
    keys.push(await readKeys());
  }
  assert.deepEqual(keys.map(k=>k.length),[20,20,18]);
  assert.equal(await el('#mock-answers [data-to="41"] span').innerText(),'1');
  await click('#mock-answers [data-to="58"]');
  await el('.mock-source').waitFor();
  assert.equal(await el('[data-review-number]').inputValue(),'58');
  assert.equal(await el('[data-review-number] option:checked').innerText(),'제3회 18번');
  assert.equal(await el('[data-review-next]').isDisabled(),true);
  await click('[data-review-back]');assert.equal(await el('[data-read-round]').inputValue(),'제3회');
  await click('[data-review-back]');
  assert.equal(await el('#proof-page').innerText(),proofPage);assert.equal(await el('#pdfpreview').getAttribute('href'),urlBefore);
  assert.equal((await current()).worksheets?.length||0,0);
  const download=page.waitForEvent('download');await click('#pdfsave');
  const file=await download,pdf=await PDFDocument.load(await readFile(await file.path()));
  await el('#proof-round').waitFor();
  const before=await current(),sheets=before.worksheets;
  assert.deepEqual(sheets.map(w=>w.refs.length),[20,20,18]);assert.equal(before.sessions.length,2);
  for(const [i,w] of sheets.entries())assert.deepEqual(keys[i],w.refs.map(r=>
    s.questions.find(q=>q.id===r.doc+'#'+r.number).solution?.answer||'–'));
  assert.equal(new Set(sheets.flatMap(w=>w.refs.map(r=>r.doc+'#'+r.number))).size,58);
  for(const d of s.documents){
    const numbers=sheets.flatMap(w=>w.refs.filter(r=>r.doc===d.id).map(r=>r.number));
    assert.deepEqual(numbers,Array.from({length:29},(_,i)=>i+1));
  }
  assert.equal(pdf.getSubject().split('\n').length,58);
  const refs=pdf.getSubject().split('\n');
  assert.ok(refs[0].startsWith('제1회 1 ='));assert.ok(refs[20].startsWith('제2회 1 ='));assert.ok(refs[57].startsWith('제3회 18 ='));
  assert.ok(pdf.getPageCount()>=3);
  await el('#proof-round').selectOption(sheets[2].id);assert.ok(await el('#pdfsave').isVisible());
  await click('#proof-reading');
  assert.equal(await el('[data-read-round]').inputValue(),'제3회');
  assert.equal(await el('[data-review-number]').inputValue(),'41');
  await el('[data-read-round]').selectOption('제1회');
  assert.deepEqual(await readKeys(),keys[0]);
  await click('[data-review-back]');
  assert.equal(await el('#proof-round').inputValue(),sheets[2].id);
  await click('#proof-keep');await el('[data-serial="18"]').waitFor();
  assert.equal(await el('[data-serial]').count(),18);
  await page.reload();await el('#home-queue [data-queue-more]').waitFor();
  await click('[data-queue-more]');assert.equal(await el('[data-queue-open]').count(),3);
  await el('[data-queue-hide]').last().click();await el('#home-queue details').waitFor();
  await click('#daily-open');await el('#daily-limit').selectOption('0');
  assert.equal(await el('#daily-total').textContent(),'총 18문항');
  await click('#daily-held');assert.equal(await el('#daily-total').textContent(),'총 58문항');
  await click('#modal form button');await el('#modal').waitFor({state:'hidden'});
  await click('#home-queue details summary');await click('#home-queue details [data-queue-hide]');
  await el('[data-queue-more]').waitFor();
  await el('[data-queue-open]').first().click();await el('[data-serial="20"]').waitFor();
  await click('[data-serial="1"]');page.once('dialog',d=>d.accept());await click('#sheet-confirm');
  await page.waitForFunction(async()=>(await (await import('/proof-src/db.js')).state()).worksheets[0].attempts[0]?.confirmed);
  await page.reload();await el('#home-queue h2').waitFor();
  assert.equal(await el('#home-queue h2 span').innerText(),'2');
  const saved=await current();
  assert.deepEqual(saved.worksheets[0].attempts[0].wrong,[1]);
  assert.ok(saved.worksheets.slice(1).every(w=>!w.attempts.length));assert.deepEqual(errors,[]);
  console.log('PASS 58 review items, all or 20+20+18, combined PDF, individual grades, release and restore');
}finally{await context?.close();server.close()}
