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
  await page.locator('#print-original').click();
  await page.waitForFunction(()=>document.querySelector('[data-print-pages]')?.disabled===false||
    document.querySelector('#modal [role="status"]')?.textContent.includes('실패')||document.querySelector('#notice')?.getAttribute('role')==='alert');
  assert.ok(await page.locator('[data-print-pages]').isEnabled(),await page.locator('#modal').innerText());
  const printable=await page.evaluate(()=>{
    const win=document.querySelector('iframe').contentWindow,doc=win.document;
    win.print=()=>{window.printRequested=true};
    return [...doc.querySelectorAll('section')].map(p=>[p.className,p.firstChild.naturalWidth,p.firstChild.naturalHeight]);
  });
  assert.equal(printable.length,2);assert.ok(printable[0][1]<printable[0][2]);
  assert.equal(printable[1][0],'wide');assert.ok(printable[1][1]>printable[1][2]);
  if(engine===chromium){
    const copy=await context.newPage();await copy.goto(page.url());
    const markup=await page.locator('iframe').evaluate(el=>el.contentDocument.documentElement.outerHTML);
    await copy.setContent(markup);await copy.locator('img').evaluateAll(images=>Promise.all(images.map(i=>i.decode())));
    const result=await PDFDocument.load(await copy.pdf({preferCSSPageSize:true,printBackground:true}));
    assert.equal(result.getPageCount(),2);
    const [first,second]=result.getPages();assert.ok(first.getHeight()>first.getWidth());assert.ok(second.getHeight()<second.getWidth());
    await copy.close();
  }
  await page.locator('[data-print-pages]').click();
  await page.waitForFunction(async()=>window.printRequested&&(await (await import('/proof-src/db.js')).state()).outputLog?.at(-1)?.method==='print-request');
  await page.locator('dialog form button').click();
  await page.waitForFunction(()=>!document.querySelector('iframe'));
  const confirm=async()=>{
    page.once('dialog',d=>d.accept());await page.locator('#finish-grade').click();
    await page.waitForFunction(()=>!document.querySelector('#finish-grade').closest('details').inert&&document.querySelector('#notice').textContent.includes('채점을 완료'));
  };
  await page.locator('[data-n="2"]').click();
  await confirm();
  await page.locator('[data-wrong-explanation="2"]').waitFor();
  await page.locator('[data-wrong-explanation="2"]').click();
  await page.waitForFunction(()=>document.querySelector('#res-number')?.value==='2');
  await page.locator('dialog form button').click();
  await page.setViewportSize({width:1180,height:820});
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
