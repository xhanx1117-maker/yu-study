// A complete paper workflow on a synthetic archive, including two distinct histories.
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
    reducedMotion:'reduce',viewport:{width:390,height:844},colorScheme:'light',
    ...(engine===chromium?{executablePath:process.env.YU_BROWSER}:{})});
  const page=await browser.newPage();
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(12000);
  await page.goto(url+'proof.html');
  await page.evaluate(async bytes=>{
    localStorage.setItem('yu-study:appearance','system');
    const {change,hash}=await import('/proof-src/db.js');
    const {keepWorksheet,markWorksheet}=await import('/proof-src/worksheet-model.js');
    const pdf=new Blob([new Uint8Array(bytes)],{type:'application/pdf'}),key=await hash(pdf);
    const date=new Date().toISOString(),refs=[];
    await change(s=>{
      for(const [i,subject] of ['국어','영어','행정법','행정학'].entries()){
        const id='doc'+i,session='round'+i;
        const doc={id,subject,title:'연습 '+subject,type:'문제지',year:'2026',exam:'국가직 9급',form:'가',count:25,
          hash:key,countKnown:true,scanned:true,session,detected:{1:{regions:[{page:1,x:.04,y:.05,w:.3,h:.2}],reviewed:true,text:'1'},
            8:{regions:[{page:2,x:.04,y:.31,w:.3,h:.2}],reviewed:true,text:'8'}}};
        s.documents.push(doc);s.sessions.push({id:session,doc:id,date});
        for(let number=1;number<=25;number++)refs.push({number,doc:id});
      }
      keepWorksheet(s,{id:key,hash:key,title:'네 과목 복습지',created:date,refs,attempts:[]});
      markWorksheet(s,key,'older','',[1],true,[99]);
      markWorksheet(s,key,'newer','',[],true,[]);
    },[[key,pdf]]);
  },[...await fixturePaper(25)]);
  const loc=sel=>page.locator(sel);
  const click=sel=>loc(sel).click();
  const ready=sel=>loc('#app:not([inert]) '+sel).first().waitFor();
  const state=()=>page.evaluate(async()=>await (await import('/proof-src/db.js')).state());
  const rows='#history-attempts [data-round-index]';
  await page.goto(url);
  const search='행정법 2026 국가직';
  await click('[data-menu="1"]');await loc('#query').fill(search);
  await ready('[data-doc="doc2"]');
  await page.waitForFunction(()=>document.querySelectorAll('.material-title[data-doc]').length===1);
  assert.equal(await loc('.material-title[data-doc]').count(),1);
  await click('[data-doc="doc2"]');await ready('#sessions');
  await page.goBack();await ready('#query');
  assert.equal(await loc('#query').inputValue(),search);
  await click('[data-doc="doc2"]');
  await ready('#sessions');
  assert.equal(await loc('.paper .rect').count(),0);
  await page.evaluate(()=>{window.firstPage=document.querySelector('.paper canvas')});
  await click('#next');await page.waitForFunction(()=>document.querySelector('#pg').value==='2');
  await click('#prev');await page.waitForFunction(()=>document.querySelector('#pg').value==='1');
  assert.ok(await page.evaluate(()=>document.querySelector('.paper canvas')===window.firstPage));
  await click('#jump-grade');
  assert.ok((await loc('#grading').boundingBox()).y<140);
  assert.equal(await loc('#partial-grade').isDisabled(),true);
  await click('[data-n="8"]');await click('#jump-paper');
  await page.waitForFunction(()=>document.querySelector('#pg').value==='2');
  assert.equal(await loc('.paper .rect').count(),1);
  await click('[data-n="8"]');await click('#prev');
  await page.waitForFunction(()=>document.querySelector('#pg').value==='1');
  await click('[data-n="1"]');assert.equal(await loc('.paper .rect').count(),1);
  await click('[data-grade-mode="uncertain"]');await click('[data-n="5"]');
  assert.equal(await loc('[data-n].uncertain').count(),1);
  // Navigating away must not silently write a score or discard this in-memory draft.
  await click('[data-menu="0"]');await ready('#daily-primary');
  assert.equal((await state()).sessions.find(a=>a.id==='round2').grading,undefined);
  await page.reload();await ready('#daily-primary');
  assert.match(await loc('#daily-primary').innerText(),/저장 전/);
  assert.equal((await state()).sessions.find(a=>a.id==='round2').grading,undefined);
  await click('#daily-primary');await ready('#sessions');
  assert.equal(await loc('[data-n="5"].uncertain').count(),1);
  await click('#partial-grade');
  await page.waitForFunction(()=>document.querySelector('#partial-grade')?.disabled);
  const partial=(await state()).sessions.find(a=>a.id==='round2').grading;
  assert.equal(partial.confirmed,false);assert.deepEqual(partial.wrong,[1]);assert.equal(partial.details[5].uncertain,true);
  await click('#jump-paper');assert.ok((await loc('#jump-grade').boundingBox()).y<140);
  await page.reload();await ready('#daily-primary');
  assert.match(await loc('#daily-primary').innerText(),/채점 이어서/);
  await click('#daily-primary');await ready('#sessions');
  assert.equal(await loc('#sessions').inputValue(),'round2');
  assert.ok((await loc('#grading').boundingBox()).y<140);
  assert.equal(await loc('[data-n="5"].uncertain').count(),1);
  page.once('dialog',d=>d.accept());await click('#finish-grade');
  await loc('#paper-score').filter({hasText:'96점'}).waitFor();
  assert.equal(await loc('#finish-grade').isVisible(),false);
  await loc('[data-uncertain-explanation="5"]').waitFor();
  await click('[data-n="3"]');
  assert.equal(await loc('#finish-grade').innerText(),'수정한 채점 저장');
  assert.equal(await loc('[data-uncertain-explanation="5"]').isVisible(),false);
  await click('[data-n="3"]');
  await loc('#paper-score.completed').waitFor();
  assert.equal(await loc('#finish-grade').isVisible(),false);
  await click('#newSession');await page.waitForFunction(()=>document.querySelector('#sessions').value!=='round2');
  const latest=await loc('#sessions').inputValue();
  await click('[data-menu="3"]');await ready(rows);
  const round=loc(rows).filter({hasText:'96점'});
  assert.match(await round.innerText(),/1회/);
  assert.match(await round.innerText(),/△ 1/);
  assert.equal(await loc('#history-trend').evaluate(el=>el.open),false);
  await click('#history-trend>summary');
  await round.click();await ready('#sessions');
  assert.equal(await loc('#sessions').inputValue(),'round2');
  assert.equal(await loc('[data-n="1"].selected').count(),1);
  // A draft from a historical round stays tied to that exact round.
  await click('[data-n="4"]');await click('[data-menu="0"]');await ready('#daily-primary');
  await page.reload();await ready('#daily-primary');await click('#daily-primary');await ready('#sessions');
  assert.equal(await loc('#sessions').inputValue(),'round2');
  assert.equal(await loc('[data-n="4"].selected').count(),1);
  page.once('dialog',d=>d.accept());await click('#cancel-marks');
  await loc('#paper-score.completed').waitFor();assert.equal(await loc('[data-n="4"].selected').count(),0);
  assert.equal((await state()).documents.find(d=>d.id==='doc2').session,latest);
  await click('[data-menu="3"]');await ready(rows);
  await click('#history-trend>summary');
  await loc(rows).filter({hasText:'96점'}).click();await ready('#sessions');
  await click('#view-back');await ready(rows);
  assert.ok(await loc('#history-trend').evaluate(el=>el.open),'restore the selected chart disclosure');
  await loc(rows).filter({hasText:'99 / 100'}).click();
  await loc('#sheet-attempt').waitFor();assert.equal(await loc('#sheet-attempt').inputValue(),'older');
  assert.equal(await loc('[data-mark-group]').count(),4);
  assert.match(await loc('[data-mark-group]').last().innerText(),/△ 1개/);
  await click('#modal [data-grade-mode="uncertain"]');
  await click('[data-serial="100"]');
  assert.match(await loc('[data-mark-group]').last().innerText(),/△ 2개/);
  const bar=await loc('.sheet-mode-bar').boundingBox(),panel=await loc('.modal-panel').boundingBox();
  const save=await loc('#sheet-confirm').boundingBox();
  assert.ok(save.y+save.height<=panel.y+panel.height&&save.y>bar.y+bar.height,'save and mode controls both reachable');
  assert.ok(bar.y>=panel.y-1&&bar.y<panel.y+70,'mode selector reachable after scrolling to 100');
  await click('#modal [data-grade-mode="wrong"]');await click('[data-serial="100"]');
  assert.match(await loc('[data-mark-group]').last().innerText(),/오답 1개 · △ 1개/);
  await click('[data-serial="100"]');
  await click('#modal form button');await loc('#modal').waitFor({state:'hidden'});
  const end=await state();
  assert.deepEqual(end.worksheets[0].attempts.map(a=>[a.id,a.wrong,a.uncertain||[]]),[['older',[1],[99]],['newer',[],[]]]);
  assert.equal(end.events.filter(e=>e.session==='round2').length,1);
  assert.ok(await page.evaluate(async()=>{
    const {get,hash,state}=await import('/proof-src/db.js'),key=(await state()).documents[0].hash;
    return (await hash(await get('files',key)))===key;
  }));
  assert.deepEqual(errors,[]);
  console.log(engine.name()+': multi-keyword search and back, jump, draft, reload, exact round, 100 marks, original bytes preserved');
}finally{
  await browser?.close();server.close();
}
