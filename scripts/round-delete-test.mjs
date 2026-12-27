// The real reader and compiled styles against disposable, synthetic data.
import assert from 'node:assert/strict';
import {chromium,webkit} from 'playwright';
import {testServer} from './test-server.mjs';
import {fixturePaper} from './bulk-fixture.mjs';
const engine=process.env.YU_TEST_ENGINE==='webkit'?webkit:chromium;
const server=testServer({sourceModules:true});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const url='http://127.0.0.1:'+server.address().port+'/yu-study/';
let browser;
try{
  browser=await engine.launchPersistentContext('',{headless:true,hasTouch:true,isMobile:true,serviceWorkers:'block',
    viewport:{width:834,height:1194},colorScheme:'light',deviceScaleFactor:2,
    ...(engine===chromium?{executablePath:process.env.YU_BROWSER}:{})});
  const page=await browser.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('dialog',d=>{errors.push('Unexpected dialog '+d.message());return d.dismiss()});
  page.setDefaultTimeout(9000);
  await page.goto(url+'proof.html');
  await page.evaluate(async bytes=>{
    localStorage.setItem('yu-study:appearance','system');
    const {change,hash}=await import('/proof-src/db.js');
    const {saveGrade}=await import('/proof-src/paper-grading.js');
    const {removeEvents}=await import('/proof-src/notebook-model.js');
    const {openInk}=await import('/proof-src/ink-store.js');
    const {changeStudyModes}=await import('/proof-src/analysis-policy.js');
    const pdf=new Blob([new Uint8Array(bytes)],{type:'application/pdf'}),key=await hash(pdf);
    const doc={id:'book',subject:'행정법',title:'회차 연습',type:'문제지',year:'2026',exam:'국가직 9급',
      form:'가',count:20,hash:key,countKnown:true,scanned:true,session:'active',created:'2026-11-26T02:00:00Z'};
    await change(s=>{
      s.documents.push(doc);
      const ids=['first','middle','active'];
      for(const [i,id] of ids.entries()){
        s.sessions.push({id,doc:doc.id,date:(i?'2026-12-26':'2026-11-26')+'T0'+i+':00:00Z'});
        saveGrade(s,doc,id,i===1?[1,2,3]:[1,i?5:4],{finish:true,minutes:10+i,uncertain:[7]});
      }
      removeEvents(s,s.events.filter(e=>e.number===3));
      s.questions[0].memo='공통 메모';
      changeStudyModes(s,ids.map(id=>({id:'paper:'+id,mode:'practice'})));
    },[[key,pdf]]);
    for(const attempt of ['first','middle','active']){
      const pen=await openInk(attempt,key);
      pen.set(1,{strokes:[{tool:'black',width:1.6,points:[100,100,200,200]}]});
      if(attempt==='middle')pen.set(0,{marks:{1:{choice:2}},count:20});
      await pen.flush();
    }
  },[...await fixturePaper(20)]);
  const el=s=>page.locator(s),tap=s=>el(s).tap(),trigger='#round-trigger';
  const active=async id=>page.waitForFunction(id=>document.querySelector('#sessions')?.value===id&&!document.querySelector('#grading').inert,id);
  async function open(){
    await tap('[data-menu="1"]');await tap('.material-title[data-doc="book"]');await el(trigger).waitFor();
  }
  const snapshot=()=>page.evaluate(async()=>{
    const {state,entries,get,hash,transaction}=await import('/proof-src/db.js');
    const {validate}=await import('/proof-src/model.js');
    const s=validate(await state()),doc=s.documents[0];
    const history=await transaction(['studyLog'],'readonly',({studyLog},read,done)=>read(studyLog.getAll(),done));
    const log=history.filter(r=>!r.removed);
    return {active:doc.session,ids:s.sessions.map(a=>a.id),wrong:s.events.map(e=>e.session+'#'+e.number),
      trash:s.removedMistakes.flatMap(r=>r.events).length,ink:(await entries('pencil:1:')).map(r=>r.attempt).sort(),
      modes:s.studyModes.map(r=>r.id),memo:s.questions[0].memo,original:doc.hash===await hash(await get('files',doc.hash)),
      log:log.map(r=>r.session).sort(),ranks:log.filter(r=>r.number===1).map(r=>r.count).sort(),
      order:log.filter(r=>r.kind==='solved').sort((a,b)=>a.sessionNumber-b.sessionNumber).map(r=>[r.session,r.sessionNumber])};
  });
  const row=i=>'.round-row[data-index="'+i+'"]';
  const client=engine===chromium?await browser.newCDPSession(page):null;
  async function swipe(index,dx=-111,dy=1){
    const rect=await el(row(index)).boundingBox();
    const x=rect.x+rect.width*(dx>=0?.29:.78),y=rect.y+rect.height*.5;
    if(engine===chromium){
      const touch=(type,x,y)=>client.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y}]});
      await touch('touchStart',x,y);
      for(let n=1;n<=6;n++)await touch('touchMove',x+dx*n/6,y+dy*n/6);
      await touch('touchEnd');
    }else{
      await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+dx,y+dy,{steps:7});await page.mouse.up();
    }
    await page.waitForTimeout(325);
  }
  const menu=async()=>{
    await tap(trigger);await el('#round-list:popover-open').waitFor();
    await page.waitForTimeout(160);
    const b=await el('#round-list').boundingBox();
    assert.ok(b.x>=0&&b.y>=0&&b.x+b.width<=page.viewportSize().width&&b.y+b.height<=page.viewportSize().height,JSON.stringify(b));
  };
  const proof=async name=>{
    if(!process.env.YU_ROUND_PROOF)return;
    const b=await el('#grading').boundingBox(),p=await el('#round-list').boundingBox();
    const x=Math.max(0,Math.min(b.x,p.x)-16),y=Math.max(0,b.y-12);
    await page.screenshot({path:process.env.YU_ROUND_PROOF+'/'+engine.name()+'-'+name+'.png',
      clip:{x,y,width:Math.min(page.viewportSize().width-x,Math.max(b.x+b.width,p.x+p.width)+15-x),height:p.y+p.height-y+34}});
  };
  await page.goto(url);await open();await active('active');
  await page.evaluate(async()=>{
    const {state}=await import('/proof-src/db.js'),{openInk}=await import('/proof-src/ink-store.js');
    window.stalePen=await openInk('middle',(await state()).documents[0].hash);
    window.pre=(await (await import('/proof-src/backup.js')).transferPackage()).blob;
  });
  const before=await snapshot();
  await menu();await proof('rounds');await swipe(1,-10,24);
  assert.equal(await el('[data-revealed]').count(),0);
  await swipe(1);await el(row(1)+'[data-revealed]').waitFor();await proof('swipe');
  assert.deepEqual(await snapshot(),before);
  await swipe(1,68);assert.equal(await el('[data-revealed]').count(),0);
  await swipe(2);await swipe(1);
  assert.equal(await el('[data-revealed]').count(),1);
  assert.equal(await el(row(1)+'[data-revealed]').count(),1);
  await tap(row(1)+' .round-remove');
  await tap('#modal[open] [data-delete-round]');
  await page.waitForFunction(()=>document.querySelector('#sessions').options.length===2);
  await active('active');
  const expected={active:'active',ids:['first','active'],wrong:['first#1','first#4','active#1','active#5'],
    trash:0,ink:['active','first'],modes:['paper:first','paper:active'],memo:'공통 메모',original:true,
    log:['active','active','active','first','first','first'],ranks:[1,2],order:[['first',1],['active',2]]};
  assert.deepEqual(await snapshot(),expected);
  assert.ok(await page.evaluate(async()=>{
    stalePen.set(2,{strokes:[]});
    try{await stalePen.flush();return false}catch{return true}
  }));
  // Both directions of a backup merge must leave the obsolete round out.
  await page.evaluate(async()=>{
    const {transferPackage,restore}=await import('/proof-src/backup.js');
    window.post=(await transferPackage()).blob;
    await restore(pre,{merge:true,interactive:false});
  });
  assert.deepEqual(await snapshot(),expected);
  await page.evaluate(async()=>{
    const {restore}=await import('/proof-src/backup.js');
    const previous=window.confirm;
    window.confirm=()=>true;
    try{await restore(pre)}finally{window.confirm=previous}
    await restore(post,{merge:true,interactive:false});
  });
  assert.deepEqual(await snapshot(),expected);
  await page.reload();await open();await active('active');
  await menu();await tap(row(0)+' .round-pick');await active('first');
  await menu();await tap(row(1)+' .round-pick');await active('active');
  await page.setViewportSize({width:390,height:844});
  await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'});
  await el(trigger).scrollIntoViewIfNeeded();
  await menu();await swipe(1);await el(row(1)+'[data-revealed]').waitFor();await proof('swipe-dark');
  await tap(row(1)+' .round-remove');await tap('#modal[open] [data-delete-round]');await active('first');
  assert.deepEqual((await snapshot()).wrong,['first#1','first#4']);
  await menu();await el(row(0)+' .round-pick').press('Delete');
  assert.equal(await el('[data-revealed]').count(),1);
  await page.keyboard.press('Enter');
  await el('#modal[open] [data-delete-round]').waitFor();
  assert.match(await el('#modal section').textContent(),/빈 1회/);
  await el('#modal [data-delete-round]').press('Enter');
  await page.waitForFunction(()=>document.querySelector('#sessions').value!=='first'&&!document.querySelector('#grading').inert);
  const empty=await snapshot();
  assert.equal(empty.ids.length,1);assert.equal(empty.active,empty.ids[0]);assert.ok(empty.original);
  for(const key of ['ink','wrong','log','modes','ranks'])assert.deepEqual(empty[key],[]);
  assert.ok(await el('#finish-grade').isVisible());
  await tap('#newSession');await page.waitForFunction(()=>document.querySelector('#sessions').options.length===2);
  assert.deepEqual(errors,[]);
  console.log(engine.name()+': round swipe, cancellation, selection, in-app confirmation, exact deletion, PDF, ink, history, late writes, both merge orders, new blank and restart passed.');
}finally{await browser?.close();server.close()}
