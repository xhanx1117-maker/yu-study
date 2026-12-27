// Portrait iPad layout, disposable IndexedDB, real reader + a stub for device-only cleanup.
import assert from 'node:assert/strict';
import {chromium,webkit} from 'playwright';
import {testServer} from './test-server.mjs';
import {fixturePaper} from './bulk-fixture.mjs';

const engine=process.env.YU_TEST_ENGINE==='webkit'?webkit:chromium;
const server=testServer({sourceModules:true});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const url='http://127.0.0.1:'+server.address().port+'/yu-study/';
let context;
try{
  context=await engine.launchPersistentContext('',{headless:true,hasTouch:true,isMobile:true,
    serviceWorkers:'block',locale:'ko-KR',colorScheme:'light',viewport:{width:968,height:1366},deviceScaleFactor:2,
    ...(engine===chromium?{executablePath:process.env.YU_BROWSER}:{})});
  await context.addInitScript(()=>{
    window.webkit??={};window.webkit.messageHandlers??={};
    window.yuDevice={platform:'iPad',version:'1.2.0',build:11};
    window.retired=[];
    window.webkit.messageHandlers.yuPad={postMessage:async m=>{
      if(m.action==='forgetRound'){
        retired.push(m.scope);
        if(window.failCleanup)throw Error('Simulated bridge failure');
      }
    }};
  });
  const page=await context.newPage(),errors=[];
  page.setDefaultTimeout(6000);
  page.on('pageerror',e=>errors.push(e.message));
  page.on('dialog',d=>{errors.push(d.message());return d.dismiss()});
  await page.goto(url+'proof.html');
  await page.evaluate(async bytes=>{
    localStorage.setItem('yu-study:appearance','system');
    const {change,hash}=await import('/proof-src/db.js');
    const {saveGrade}=await import('/proof-src/paper-grading.js');
    const {markAnswers}=await import('/proof-src/ink-grade.js');
    const {openInk}=await import('/proof-src/ink-store.js');
    const pdf=new Blob([new Uint8Array(bytes)],{type:'application/pdf'}),key=await hash(pdf);
    const doc={id:'book',subject:'영어',title:'2026 국가직 9급 영어',type:'문제지',year:'2026',exam:'국가직 9급',
      form:'가',count:20,hash:key,countKnown:true,scanned:true,session:'three',created:'2026-12-02T02:00:00Z'};
    const ids=['one','two','three'],marks={15:{choice:2,pencil:true}};
    const dates=['2026-12-02','2026-12-27T00:10:00+09:00','2026-12-26T15:20:00Z'];
    const keys=Object.fromEntries(Array.from({length:20},(_,i)=>[i+1,[1]]));
    const {wrong,edits}=markAnswers(20,Array(21).fill(4),marks,keys,{scoreBlanks:true});
    let grade;
    await change(s=>{
      s.documents.push(doc);
      for(const [i,id] of ids.entries()){
        s.sessions.push({id,doc:doc.id,date:dates[i]});
        grade=saveGrade(s,doc,id,i===2?wrong:[15,i+1],{finish:true,...(i===2?{edits}:{})}).revision;
      }
      s.questions[0].memo='공통 메모';
    },[[key,pdf]]);
    for(const id of ids){
      const pen=await openInk(id,key);
      pen.set(4,{strokes:[{tool:'black',width:1.6,points:[100,100,200,200]}]});
      if(id==='three')pen.set(0,{count:20,marks,keys,grade});
      await pen.flush();
    }
  },[...await fixturePaper()]);
  const el=s=>page.locator(s),tap=s=>el(s).tap();
  async function proof(name){
    if(process.env.YU_ROUND_PROOF)await page.screenshot({scale:'css',animations:'disabled',
      path:process.env.YU_ROUND_PROOF+'/'+engine.name()+'-'+name+'.png'});
  }
  const active=id=>page.waitForFunction(id=>document.querySelector('#sessions')?.value===id&&!document.querySelector('#grading').inert,id);
  async function open(id){
    await page.goto(url);await tap('[data-menu="1"]');await tap('.material-title[data-doc="book"]');await active(id);
  }
  const snapshot=()=>page.evaluate(async()=>{
    const {state,entries,get,hash,transaction}=await import('/proof-src/db.js');
    const {validate}=await import('/proof-src/model.js');
    const s=validate(await state()),doc=s.documents[0];
    const log=await transaction(['studyLog'],'readonly',({studyLog},read,done)=>read(studyLog.getAll(),done));
    return {current:doc.session,ids:s.sessions.map(a=>a.id),grades:s.sessions.map(a=>a.grading?.revision),
      events:s.events.map(e=>e.id),ink:(await entries('pencil:1:')).map(r=>[r.attempt,r.page,r.revision]),
      log:log.filter(r=>!r.removed),retired:s.removedPaperRounds?.map(a=>a.id)||[],
      memo:s.questions[0].memo,original:doc.hash===await hash(await get('files',doc.hash))};
  });
  const row='.round-row[data-index="2"]',red=row+' .round-remove';
  const client=engine===chromium?await context.newCDPSession(page):null;
  async function move(sel,dx){
    const b=await el(sel).boundingBox(),x=b.x+b.width*(dx<-24?.78:.5),y=b.y+b.height/2;
    if(client){
      const touch=(type,p)=>client.send('Input.dispatchTouchEvent',{type,touchPoints:p?[{x:p,y}]:[]});
      await touch('touchStart',x);
      for(let i=1;i<=5;i++)await touch('touchMove',x+dx*i/5);
      await touch('touchEnd');
    }else{
      await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+dx,y,{steps:5});await page.mouse.up();
    }
  }
  const revealed=()=>el(row+'[data-revealed]').waitFor();
  const confirm='#modal[open] [data-delete-round]';
  async function menu(){
    await tap('#round-trigger');
    await el('#round-list .round-pick:focus').waitFor();
  }
  await open('three');
  await el('#pg').fill('4');await el('#pg').press('Tab');
  assert.equal(await el('#pg').inputValue(),'4');
  assert.match(await el('#paper-score').textContent(),/0점/);
  assert.equal(await el('#pencil-toggle small').textContent(),'1/20');
  assert.equal(await el('#pencil-toggle').getAttribute('aria-label'),'필기 보기 · 저장한 필기 답안 20문항 중 1개');
  const before=await snapshot();
  assert.deepEqual(before.ids,['one','two','three']);
  assert.ok(before.log.some(r=>r.session==='three'&&r.kind==='solved'));
  await menu();
  assert.deepEqual(await el('.round-pick').allTextContents(),['1회 · 2026.12.02','2회 · 2026.12.27','3회 · 2026.12.27']);
  assert.match(await el(row).textContent(),/3회 · 2026.12.27/);
  await move(row,-90);await revealed();
  await proof('round-three');
  await move(red,35);await el(row+'[data-revealed]').waitFor({state:'hidden'});
  if(client){
    await client.send('Emulation.setPageScaleFactor',{pageScaleFactor:1.5});
    await page.waitForFunction(()=>visualViewport.scale>1.4&&
      document.querySelector('#round-list').getBoundingClientRect().right<=visualViewport.width+visualViewport.offsetLeft);
    await client.send('Emulation.setPageScaleFactor',{pageScaleFactor:1});
    await page.waitForFunction(()=>visualViewport.scale===1&&document.querySelector('#round-list').getBoundingClientRect().right>800);
  }
  await el(row+' .round-pick').press('Delete');
  await revealed();await page.keyboard.press('Escape');
  await el(row+'[data-revealed]').waitFor({state:'hidden'});
  await move(row,-90);await revealed();await tap(red);
  await el(confirm).waitFor();
  await proof('confirm-three');
  assert.match(await el('#modal section').textContent(),/3회 · 2026.12.27.*영어.*필기.*오답.*다른 회차/);
  assert.equal(await el('#modal [data-cancel-round]:focus').count(),1);
  await tap('#modal [data-cancel-round]');
  await active('three');
  assert.deepEqual(await snapshot(),before);
  await menu();
  // Abort an actual transaction after the score and log have been scheduled.
  await page.evaluate(()=>{
    const erase=IDBObjectStore.prototype.delete;
    IDBObjectStore.prototype.delete=function(key){
      if(this.name==='meta'&&key instanceof IDBKeyRange&&key.lower.startsWith('pencil:1:three:')){
        IDBObjectStore.prototype.delete=erase;
        throw new DOMException('Full','QuotaExceededError');
      }
      return erase.call(this,key);
    };
  });
  await move(row,-90);await revealed();await tap(red);await tap(confirm);
  await el('#notice[role="alert"]').waitFor();
  assert.match(await el('#notice').textContent(),/3회.*삭제.*저장 공간/);
  await proof('storage-error');
  assert.deepEqual(await page.evaluate(()=>retired),[]);
  await menu();
  await move(row,-90);await revealed();
  assert.deepEqual(await snapshot(),before);
  // Stay inside the exposed button with a small amount of horizontal finger drift.
  await move(red,-9);
  await tap(confirm);
  await active('two');
  assert.deepEqual(await snapshot(),{...before,current:'two',ids:['one','two'],grades:before.grades.slice(0,2),
    events:before.events.filter(id=>!id.startsWith('three#')),ink:before.ink.filter(([id])=>id!=='three'),
    log:before.log.filter(r=>r.session!=='three'),retired:['three']});
  assert.deepEqual(await page.evaluate(()=>retired),['three']);
  const after=await snapshot();await open('two');assert.deepEqual(await snapshot(),after);
  assert.equal(await el('#sessions option').count(),2);
  await menu();await proof('reopened');await page.keyboard.press('Escape');
  await el('#round-list:popover-open').waitFor({state:'hidden'});
  // Reuse the same visual slot for a new, empty attempt. A Pencil release
  // without a browser-generated click still needs to retire only that ID.
  await tap('#newSession');
  await page.waitForFunction(()=>document.querySelector('#sessions').length===3&&!document.querySelector('#grading').inert);
  const blank=await el('#sessions').inputValue();
  await menu();await move(row,-90);await revealed();
  const b=await el(red).boundingBox(),x=b.x+b.width/2,y=b.y+b.height/2;
  if(client){
    await page.evaluate(()=>document.addEventListener('click',e=>{
      if(e.isTrusted&&e.target.closest('.round-remove'))e.stopImmediatePropagation();
    },true));
    for(const type of ['mousePressed','mouseReleased'])await client.send('Input.dispatchMouseEvent',
      {type,x,y,pointerType:'pen',button:'left',buttons:type==='mousePressed'?1:0,clickCount:1});
  }else await tap(red);
  await active('two');
  await page.touchscreen.tap(x,y);
  assert.ok(await el('#cancel-marks').isHidden(),'double tap edited a surviving grade');
  assert.equal(await el('#modal[open]').count(),0);
  assert.deepEqual(await page.evaluate(()=>retired),[blank]);
  assert.deepEqual(await snapshot(),{...after,retired:['three',blank]});
  // A tab-local, unsaved mark counts as work even when the archive is blank.
  await tap('#newSession');
  await page.waitForFunction(()=>document.querySelector('#sessions').length===3&&!document.querySelector('#grading').inert);
  const draft=await el('#sessions').inputValue(),num='.numbers [data-n="7"]';
  await tap(num);
  await menu();await move(row,-90);await revealed();await tap(red);await el(confirm).waitFor();
  await page.keyboard.press('Escape');await active(draft);
  assert.equal(await el(num).getAttribute('aria-pressed'),'true');
  await tap(num);assert.ok(await el('#cancel-marks').isHidden());
  // Protect ink-only attempts and reject a stale confirmation if another
  // writer saves a page while the question is visible.
  const addInk=n=>page.evaluate(async n=>{
    const {state}=await import('/proof-src/db.js'),{openInk}=await import('/proof-src/ink-store.js');
    const doc=(await state()).documents[0],pen=await openInk(doc.session,doc.hash);
    pen.set(n,{strokes:[{tool:'black',width:1.6,points:[120,100,200,200]}]});await pen.flush();
  },n);
  await addInk(1);
  await menu();await move(row,-90);await revealed();await tap(red);await el(confirm).waitFor();
  await addInk(2);
  const live=await snapshot();
  await tap(confirm);await active(draft);
  assert.match(await el('#notice').textContent(),/변경됐어요/);
  assert.deepEqual(await snapshot(),live);
  await page.evaluate(()=>window.failCleanup=true);
  await menu();await move(row,-90);await revealed();await tap(red);await tap(confirm);
  await active('two');
  assert.match(await el('#notice').textContent(),/삭제했어요.*타이머/);
  assert.deepEqual(await page.evaluate(()=>retired),[blank,draft]);
  assert.deepEqual(await snapshot(),{...after,retired:['three',blank,draft]});
  assert.deepEqual(errors,[]);
  console.log(engine.name()+': portrait, 1/20 and zero points, same date in KST, drift tap, rollback and retry, survivors, ink, study log, reopen, '+
    'cancel, double tap, empty, draft-only, ink-only, stale confirmation, device cleanup failure, '+
    (client?'zoom and pen without compatibility click':'mouse swipe and touch tap')+' passed.');
}finally{await context?.close();server.close()}
