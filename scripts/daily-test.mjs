import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {chromium,webkit} from 'playwright';
import {testServer} from './test-server.mjs';
import {fixture} from './workbook-fixture.mjs';

const server=testServer({sourceModules:true});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
const url='http://127.0.0.1:'+server.address().port+'/yu-study/';
const wk=process.env.YU_TEST_ENGINE==='webkit';
let context;
try{
  context=await (wk?webkit:chromium).launchPersistentContext('',{headless:true,serviceWorkers:'block',acceptDownloads:true,
    isMobile:true,hasTouch:true,reducedMotion:'reduce',viewport:{width:390,height:844},...(!wk?{executablePath:process.env.YU_BROWSER}:{})});
  const page=await context.newPage(),errors=[];
  page.setDefaultTimeout(24000);page.on('pageerror',e=>errors.push(e.message));
  await page.goto(url+'proof.html');
  const {archive:s,files}=await fixture(Buffer.from(await page.evaluate(()=>document.createElement('canvas').toDataURL().split(',')[1]),'base64'));
  const a=s.sessions.find(a=>a.doc==='law');
  const date=new Date(Date.now()-2*86400000).toISOString();
  a.grading={confirmed:true,wrong:[1,2,3,4,5,6,7],total:8,updated:date,details:{8:{state:'정답',uncertain:true,choice:0,reason:'',note:''}}};
  for(const e of s.events)e.date=date;
  await page.evaluate(async({s,files})=>{
    const db=await import('/proof-src/db.js');
    await db.change(()=>s,files.map(f=>[f.hash,new Blob([new Uint8Array(f.bytes)],{type:'application/pdf'})]),true);
  },{s,files});
  const current=()=>page.evaluate(async()=>(await (await import('/proof-src/db.js')).state()));
  await page.goto(url,{waitUntil:'domcontentloaded'});
  // The archive has more than ten due questions. The key describes the selected ten only.
  const mix=page.locator('#daily-open .daily-mix');
  assert.equal(await mix.evaluate(node=>node.style.getPropertyValue('--wrong-share')),'90%');
  assert.equal(await page.locator('#daily-open .wrong').innerText(),'오답 9');
  assert.equal(await page.locator('#daily-open .uncertain').innerText(),'△ 헷갈린 정답 1');
  await page.locator('#daily-open').click();
  for(const width of [320,390,834,1194]){
    await page.setViewportSize({width,height:width===390?844:820});
    await page.locator('#daily-items button').first().waitFor();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&document.querySelector('.modal-panel').scrollWidth<=document.querySelector('.modal-panel').clientWidth+1));
  }
  await page.locator('[data-scope="flags"]').click();
  assert.equal(await page.locator('#daily-items button').count(),1);
  // Safari does not focus a clicked button, so restore via an explicit opener.
  await page.locator('#daily-limit').selectOption('25');
  await page.locator('[data-daily-row="0"]').click();
  const grid=page.locator('[data-n="2"]');
  await grid.scrollIntoViewIfNeeded();
  await page.locator('[data-grade-mode="wrong"]').focus();
  await page.waitForTimeout(250);
  await grid.click({delay:700});
  await page.locator('#mark-state').waitFor();
  await page.locator('#modal form button').first().click();
  await page.locator('#modal').waitFor({state:'hidden'});
  await page.locator('#view-back').click();
  await page.locator('#daily-limit').waitFor();
  assert.equal(await page.locator('#daily-limit').inputValue(),'25');
  assert.equal(await page.locator('[data-scope="flags"]').getAttribute('aria-pressed'),'true');
  await page.setViewportSize({width:390,height:700});
  await page.evaluate(()=>Object.defineProperty(navigator,'canShare',{configurable:true,value:()=>false}));
  await page.locator('#daily-print').click();
  await page.locator('#make-proof').click();await page.locator('#proof-canvas canvas').waitFor();
  await page.waitForFunction(()=>document.querySelector('#modal section')?.getAttribute('aria-busy')==='false');
  assert.equal(await page.locator('#pdfshare').isVisible(),false);
  assert.ok(await page.locator('#pdfsave').evaluate(el=>{
    const r=el.getBoundingClientRect(),p=el.closest('.modal-panel').getBoundingClientRect();
    return r.top>=p.top&&r.bottom<=p.bottom&&r.bottom<=innerHeight;
  }));
  const fileUrl=await page.locator('#pdfpreview').getAttribute('href');
  const beforeRead=await current(),downloads=[],track=f=>downloads.push(f.suggestedFilename());
  page.on('download',track);
  const actions=page.locator('.proof-companions button'),back=page.locator('[data-review-back]');
  assert.deepEqual(await actions.allTextContents(),['정답표','문항 해설']);
  const [keyRect,readRect]=await actions.evaluateAll(buttons=>buttons.map(b=>b.getBoundingClientRect().toJSON()));
  assert.equal(keyRect.top,readRect.top);assert.ok(keyRect.height>=44&&Math.abs(keyRect.width-readRect.width)<2);
  await page.locator('#proof-answers').tap();
  // The original was marked △ without a saved question or a key. Leave it ungraded.
  await page.locator('#mock-answers [data-to="1"][data-missing]').waitFor();
  assert.equal(await page.locator('#mock-answers button').count(),1);
  assert.equal(await page.locator('.review-page').isVisible(),false);
  await page.locator('#mock-answers button').tap();
  const solution=page.locator('.review-solution').filter({hasText:'해설 자료 미보유'});
  await solution.waitFor();
  assert.match(await page.locator('.mock-source').innerText(),/^1번 .*원문 8번/);
  assert.equal(await page.locator('#mock-answers').isVisible(),false);
  await back.tap();await page.locator('.mock-reading[data-overview]').waitFor();
  await back.tap();assert.equal(await page.locator('#pdfpreview').getAttribute('href'),fileUrl);
  await page.locator('#proof-reading').tap();await solution.waitFor();
  await page.keyboard.press('Escape');await page.locator('#proof-reading').waitFor();
  page.off('download',track);
  assert.deepEqual(downloads,[]);
  const afterRead=await current();
  for(const key of ['worksheets','sessions','events','questions','outputLog'])assert.deepEqual(afterRead[key],beforeRead[key]);
  assert.equal(await page.locator('#make-proof').isVisible(),false);
  await page.locator('#proof-settings').click();
  assert.ok(await page.locator('#print-mode').evaluate(el=>el.getBoundingClientRect().top>0));
  assert.equal(await page.locator('#pdfsave').isVisible(),false);
  await page.locator('#make-proof').click();
  assert.equal(await page.locator('#pdfpreview').getAttribute('href'),fileUrl);
  // Check the app's exact filename before Linux WebKit normalizes spaces.
  await page.evaluate(()=>{
    const click=HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click=function(){
      HTMLAnchorElement.prototype.click=click;
      window.requestedName=this.download;
      return click.call(this);
    };
  });
  const downloading=page.waitForEvent('download');await page.locator('#pdfsave').click();
  const pdf=await downloading,name='헷갈린 정답.pdf',suggested=pdf.suggestedFilename();
  assert.equal(await page.evaluate(()=>window.requestedName),name);
  assert.ok(suggested===name||wk&&suggested===name.replaceAll(' ','_'),suggested);
  await page.locator('#proof-keep[data-grade-sheet]').waitFor();
  const before=await current(),sheet=before.worksheets[0];
  assert.equal(createHash('sha256').update(await readFile(await pdf.path())).digest('hex'),sheet.hash);
  assert.deepEqual(sheet.refs.map(r=>r.doc+'#'+r.number),['law#8']);
  assert.equal(sheet.daily,true);assert.deepEqual(before.events,s.events);assert.deepEqual(before.sessions,s.sessions);
  const overlay=await page.evaluate(()=>history.state);
  await page.locator('#modal form button').first().click();
  // Wait for the dialog's history entry to be removed before starting a new navigation.
  await page.waitForFunction(h=>!document.querySelector('#modal').open&&
    history.state?.yu===h.yu&&history.state?.at===h.at-1,overlay);
  await page.reload({waitUntil:'domcontentloaded'});
  await page.locator('#daily-primary').filter({hasText:'채점하기'}).click();
  await page.locator('[data-grade-mode="uncertain"]').click();await page.locator('[data-serial="1"]').click();
  await page.locator('#sheet-answer-table').tap();
  await page.locator('#mock-answers [data-mark="△"][data-missing]').waitFor();
  await back.tap();await page.locator('#sheet-reading').tap();await solution.waitFor();
  await page.locator('#modal form button').first().click();
  assert.ok(await page.locator('[data-serial="1"].uncertain').isVisible());
  assert.equal((await current()).worksheets[0].attempts.length,0);
  await page.locator('#sheet-partial').click();
  await page.waitForFunction(async()=>(await (await import('/proof-src/db.js')).state()).worksheets[0].attempts.length===1);
  await page.locator('#modal[open] [data-serial].uncertain').waitFor();
  await page.locator('#sheet-attempt option').first().filter({hasText:'1회'}).waitFor({state:'attached'});
  await page.locator('[data-grade-mode="uncertain"]').click();await page.locator('[data-serial="1"]').click();
  page.once('dialog',d=>d.accept());await page.locator('#sheet-confirm').click();
  await page.locator('#sheet-score').filter({hasText:'100점'}).waitFor();
  assert.equal(await page.locator('#sheet-confirm').isVisible(),false);
  await page.locator('[data-serial="1"]').click();
  assert.equal(await page.locator('#sheet-partial').isVisible(),false);
  assert.equal(await page.locator('#sheet-confirm').innerText(),'수정한 채점 저장');
  page.once('dialog',d=>d.dismiss());await page.locator('#sheet-confirm').click();
  assert.deepEqual((await current()).worksheets[0].attempts[0].wrong,[]);
  await page.locator('[data-serial="1"]').click();
  await page.locator('#modal form button').first().click();
  await page.locator('#daily-primary').waitFor({state:'detached'});
  await page.locator('#daily-open').click();assert.equal(await page.locator('[data-scope="flags"]').isDisabled(),true);
  await page.locator('#modal form button').first().click();
  await page.locator('#home-history').click();
  await page.locator('#history-focus summary').first().click();
  await page.locator('#history-focus .history-sources button').filter({hasText:'8번'}).waitFor();
  await page.locator('#history-retests summary').first().click();
  await page.locator('#history-retests details details summary').first().click();
  assert.match(await page.locator('#history-retests summary').first().innerText(),/△에서 확실한 정답 1문항/);
  await page.locator('[data-retest]').filter({hasText:'8번'}).waitFor();
  const saved=await current();assert.deepEqual(saved.events,s.events);
  assert.equal(saved.worksheets[0].attempts[0].confirmed,true);
  assert.deepEqual(saved.worksheets[0].attempts[0].uncertain,[]);
  assert.deepEqual(errors,[]);
  console.log('PASS',wk?'WebKit':'Chromium','△ print, original mapping, stored reload, partial → correct, historical △ retained');
}finally{await context?.close();server.close()}
