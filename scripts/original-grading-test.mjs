import assert from 'node:assert/strict';
import {chromium,webkit} from 'playwright';
import {PDFDocument} from 'pdf-lib';
import {testServer} from './test-server.mjs';

const server=testServer({sourceModules:true});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const engine=process.env.YU_TEST_ENGINE==='webkit'?webkit:chromium;
let context;
try{
  context=await engine.launchPersistentContext('',{headless:true,hasTouch:true,reducedMotion:'reduce',
    viewport:{width:390,height:844},...(engine===chromium?{executablePath:process.env.YU_BROWSER}:{})});
  const page=await context.newPage();
  await page.goto('http://127.0.0.1:'+server.address().port+'/yu-study/proof.html');
  const fixture=await PDFDocument.create();
  for(const size of [[595,842],[842,595]])fixture.addPage(size).drawText('Original page '+fixture.getPageCount(),{x:40,y:490});
  const source=[...await fixture.save()];
  await page.evaluate(async bytes=>{
    const {change,hash,state}=await import('/proof-src/db.js');
    const {reader}=await import('/proof-src/reader.js');
    const file=new Blob([new Uint8Array(bytes)],{type:'application/pdf'});
    const id='graded-fixture',doc={id,session:'attempt1',type:'문제지',title:'인쇄·채점 검증',subject:'행정학',count:2,countKnown:true,scanned:true,hash:await hash(file)};
    await change(s=>{
      s.documents.push(doc);s.sessions.push({id:doc.session,doc:id,date:new Date().toISOString()});
    },[[doc.hash,file]]);
    document.body.innerHTML='<main id="app"></main><p id="notice" hidden></p><dialog id="modal"><div class="modal-backdrop"></div><div class="modal-panel"><form method="dialog"><button>닫기</button></form><section></section></div></dialog>';
    await reader(id,()=>true,undefined,await state(),()=>{});
  },source);
  await page.evaluate(()=>{
    Object.defineProperty(navigator,'canShare',{configurable:true,value:({files})=>files?.[0]?.type==='application/pdf'});
    Object.defineProperty(navigator,'share',{configurable:true,value:async({files})=>{
      window.shareCalls=(window.shareCalls||0)+1;
      if(!window.allowShare)throw new DOMException('cancelled','AbortError');
      window.pdfShared=[...new Uint8Array(await files[0].arrayBuffer())];
    }});
  });
  await page.locator('#print-original').click();
  const share=page.locator('[data-print-pages]');
  if(!await page.evaluate(()=>window.shareCalls))await share.click();
  await page.getByText('공유가 취소되었습니다.').waitFor();
  assert.equal(await page.evaluate(async()=>(await (await import('/proof-src/db.js')).state()).outputLog?.length||0),0);
  await page.evaluate(()=>{window.allowShare=true});
  await share.click();
  await page.waitForFunction(async()=>(await (await import('/proof-src/db.js')).state()).outputLog?.at(-1)?.method==='pdf-share');
  assert.deepEqual(await page.evaluate(()=>window.pdfShared),source);
  assert.equal(await page.locator('#modal iframe').count(),0);
  await page.locator('dialog form button').click();
  const confirm=async()=>{
    page.once('dialog',d=>d.accept());await page.locator('#finish-grade').click();
    await page.waitForFunction(()=>!document.querySelector('#finish-grade').closest('details').inert&&document.querySelector('#notice').textContent.includes('채점을 완료'));
  };
  await page.locator('[data-n="2"]').click();
  await confirm();
  await page.locator('[data-wrong-explanation="2"]').waitFor();
  await page.locator('[data-reader-review]').click();
  await page.locator('.review-problem h3').filter({hasText:'행정학 2번'}).waitFor();
  assert.equal(await page.locator('[data-review-next]').isDisabled(),true);
  await page.locator('dialog form button').click();
  await page.locator('[data-wrong-explanation="2"]').click();
  await page.waitForFunction(()=>document.querySelector('#res-number')?.value==='2');
  await page.locator('dialog form button').click();
  await page.setViewportSize({width:1180,height:820});
  assert.equal(await page.locator('#finish-grade').isVisible(),false);
  await page.locator('#finish-grade').evaluate(button=>button.click());
  assert.match(await page.locator('#paper-score').textContent(),/채점 완료.*50점/);
  assert.equal(await page.locator('#next-after-grade .practice-options').count(),0);
  await page.locator('#next-after-grade>details>summary').click();
  await page.locator('#next-after-grade .practice-options').waitFor();
  await page.locator('#next-after-grade>details>summary').click();

  // Editing only #2 must neither publish nor forget the draft on #1.
  await page.locator('[data-grade-mode="uncertain"]').click();
  await page.locator('[data-n="1"]').click();
  await page.locator('#mark-number').fill('2');await page.locator('#edit-mark').click();
  await page.locator('#mark-note').fill('메모만 수정');await page.locator('#mark-apply').click();
  await page.locator('#modal').waitFor({state:'hidden'});
  const grading=()=>page.evaluate(async()=>(await (await import('/proof-src/db.js')).state()).sessions[0].grading);
  const before=await grading();
  assert.equal(before.details[2].note,'메모만 수정');
  assert.equal(before.details[1],undefined);
  assert.equal(before.confirmed,true);
  await page.locator('[data-n="1"].uncertain').waitFor();
  await page.locator('#edit-mark').click();
  await page.locator('#mark-state').selectOption('정답');
  let prompt;
  page.once('dialog',async dialog=>{prompt=dialog.message();await dialog.dismiss()});
  await page.locator('#mark-apply').click();
  assert.match(prompt,/50점에서 100점/);
  assert.ok(await page.locator('#mark-apply').isVisible());
  assert.deepEqual(await grading(),before);
  page.once('dialog',d=>d.accept());await page.locator('#mark-apply').click();
  await page.locator('#modal').waitFor({state:'hidden'});
  assert.equal((await grading()).confirmed,true);
  assert.deepEqual((await grading()).wrong,[]);
  assert.equal((await grading()).details[1],undefined);
  await page.locator('[data-n="1"].uncertain').click();
  assert.match(await page.locator('#paper-score').textContent(),/100점/);
  await page.locator('[data-grade-mode="wrong"]').click();
  await page.locator('[data-n="2"]').click();
  await confirm();
  await page.locator('#newSession').evaluate(b=>{b.click();b.click()});
  await page.waitForFunction(()=>document.querySelector('#sessions')?.options.length===2);
  await confirm();
  await page.waitForFunction(()=>document.querySelector('#paper-score')?.textContent.includes('100점'));
  const saved=await page.evaluate(async()=>{
    const {state,get,hash}=await import('/proof-src/db.js'),{completedPaperRounds}=await import('/proof-src/paper-grading.js'),s=await state();
    return {count:completedPaperRounds(s.sessions).get(s.documents[0].id),wrong:s.events.map(e=>e.number),
      rounds:s.sessions.map(a=>a.grading.wrong),intact:s.documents[0].hash===await hash(await get('files',s.documents[0].hash)),logs:s.outputLog.length};
  });
  assert.deepEqual(saved,{count:2,wrong:[2],rounds:[[2],[]],intact:true,logs:1});
  console.log(engine.name()+' original print, independent graded rounds, wrong explanation link and PDF preservation passed.');
}finally{await context?.close();server.close()}
