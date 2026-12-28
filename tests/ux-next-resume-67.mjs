import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {chromium,webkit} from 'playwright';
import {testServer} from '../scripts/test-server.mjs';

const engine=process.env.YU_TEST_ENGINE==='webkit'?webkit:chromium;
const executablePath=engine===chromium?process.env.YU_BROWSER:undefined;
const skip=!executablePath&&!existsSync(engine.executablePath())&&'Local browser required';

async function seed(){
  document.body.innerHTML='<main id="app"><div id="next-results"></div></main><p id="notice"></p>';
  window.yuDevice={platform:'iPad',build:14};
  window.tickets=[];
  window.webkit={messageHandlers:{yuPad:{postMessage:m=>{if(m.action==='open')tickets.push(m.ticket)}}}};
  const {initial}=await import('/proof-src/model.js');
  const {transaction,hash,state,entries,putMeta}=await import('/proof-src/db.js');
  const {drillPrefix,keyOf}=await import('/proof-src/ink-records.js');
  const {mountNext}=await import('/proof-src/next-paper-ui.js');
  const {practiceDraft}=await import('/proof-src/topic-practice.js');
  const {savePractice}=await import('/proof-src/topic-practice-store.js');
  const {readDrills}=await import('/proof-src/drill-preflight.js');
  const subject='영어',title=subject+' · 기억 점검',origin='next';
  const doc={id:'demo',title:'가상 기출',subject,count:8,year:2024,heldYear:2024,grade:'9급',exam:'국가직',
    hash:'a'.repeat(64),type:'기출문제지',session:'graded'};
  const refs=Array.from({length:8},(_,i)=>({doc:doc.id,number:i+1}));
  const date=new Date(Date.now()-12*86400000).toISOString(),now=new Date().toISOString();
  const questions=refs.map(r=>({...r,id:r.doc+'#'+r.number,subject,solution:{answer:'1'},
    text:r.number+'. Sample '+r.number+'\n① red\n② blue\n③ green\n④ yellow'}));
  const sheet={id:await hash(new Blob(['topic practice 1','board'])),title,hash:doc.hash,refs,created:now,
    practiceOrigin:origin,practiceRunId:'board',inkPaper:{hash:doc.hash,layout:{version:1,pages:1,sizes:refs.map(()=>4),targets:[],zones:[]}},
    attempts:[{id:'round',revision:'first',board:true,confirmed:false,wrong:[],created:now,updated:now}]};
  const archive={...initial(),documents:[doc],questions,worksheets:[sheet],
    sessions:[{id:doc.session,doc:doc.id,date,solvedAt:date,grading:{total:8,confirmed:true,wrong:refs.map(r=>r.number),updated:date}}],
    events:questions.map(q=>({id:q.id,session:doc.session,number:q.number,q:q.id,doc:doc.id,date}))};
  const answers={attempt:'round',hash:doc.hash,page:0,number:0,revision:'blank',parents:[],updated:now,count:8,marks:{}};
  await transaction(['files','meta'],'readwrite',({files,meta})=>{
    files.put(new Blob(['sample']),doc.hash);meta.put(archive,'archive');meta.put(answers,keyOf(answers));
  });
  window.show=async()=>{
    const s=await state();
    await mountNext(document.querySelector('#next-results'),s,doc,()=>{},s,{mode:'auto'},()=>{},undefined,undefined,{launch:()=>{}});
  };
  window.snapshot=async()=>[await state(),await entries(drillPrefix),await entries('pencil:1:')];
  window.addDraft=async({token,reverse=false})=>{
    const [{items}]=await readDrills(archive,[reverse?[...refs].reverse():refs],{origin});
    await savePractice({...practiceDraft(subject,items),token,title,origin,position:token==='b'?1:0});
    // A separate per-question drawing must stay with its own draft.
    const ink={attempt:token,hash:doc.hash,number:1,page:1,revision:'pen',parents:[],updated:now,
      strokes:[{tool:'sky',width:1,points:[10,20,30,40]}]};
    await putMeta(keyOf(ink),ink);
  };
}

test('one review action per saved target',{skip},async t=>{
  const browser=await engine.launchPersistentContext('',{locale:'ko-KR',executablePath,hasTouch:true,viewport:{width:834,height:1194}});
  t.after(()=>browser.close());
  async function setup(t){
    const server=testServer({sourceModules:true});
    await new Promise(done=>server.listen(0,'127.0.0.1',done));
    t.after(()=>server.close());
    const url='http://127.0.0.1:'+server.address().port;
    const p=await browser.newPage(),errors=[];
    t.after(async()=>{await p.close();assert.deepEqual(errors,[])});
    p.setDefaultTimeout(4500);
    p.on('pageerror',e=>errors.push(e.message));
    await p.route('**/*',r=>{
      const {origin,pathname}=new URL(r.request().url());
      if(origin!==url)return r.abort();
      if(/^\/yu-study\/src\/[\w-]+\.css$/.test(pathname))return r.fulfill({path:pathname.slice('/yu-study/'.length),contentType:'text/css; charset=utf-8'});
      return r.continue();
    });
    await p.goto(url+'/yu-study/proof.html');
    await p.evaluate(seed);
    for(const file of ['interaction','study-actions','ipad-compact'])await p.addStyleTag({url:'./src/'+file+'.css'});
    return p;
  }
  const actions='[data-paper-do="resume"],[data-resume-drill],[data-start-revisit]';
  await t.test('empty board, keyboard resume and return keep the exact round',async t=>{
    const p=await setup(t);
    await p.evaluate(()=>show());
    await p.waitForSelector('[data-revisit="review"]');
    assert.equal(await p.locator(actions).count(),1);
    assert.equal(await p.innerText('button.primary'),'이어 풀기');
    await p.waitForFunction(()=>document.querySelector('.paper-recent small')?.textContent.includes('0/8'));
    await p.locator('button.primary').press('Enter');
    await p.waitForFunction(()=>tickets.length===1);
    const packet=await p.evaluate(async()=>JSON.parse(await yuStudyPadDispatch(tickets[0],'open',{})));
    assert.equal(packet.scope,'round');
    assert.equal(packet.sizes.length,8);
    assert.equal(await p.evaluate(()=>yuStudyPadDispatch(tickets[0],'mark',{scope:'round',n:1,mark:{choice:2}})),'ok');
    assert.equal(await p.evaluate(()=>yuStudyPadDispatch(tickets[0],'leave',{action:'close'})),'ok');
    await p.waitForSelector('#next-results:not([inert]) [data-paper-do="resume"]');
    await p.waitForFunction(()=>document.querySelector('.paper-recent small')?.textContent.includes('1/8'));
    assert.equal(await p.locator(actions).count(),1);
    await p.tap('[data-paper-do="resume"]');
    await p.waitForFunction(()=>tickets.length===2);
    const again=await p.evaluate(async()=>JSON.parse(await yuStudyPadDispatch(tickets[1],'open',{})));
    assert.equal(again.scope,packet.scope);
    assert.equal(again.marks[1].choice,2);
    assert.equal(await p.evaluate(()=>yuStudyPadDispatch(tickets[1],'leave',{action:'close'})),'ok');
    const [s]=await p.evaluate(()=>snapshot());
    assert.deepEqual(s.worksheets.flatMap(w=>w.attempts.map(a=>a.id)),['round']);
  });
  await t.test('separate tokens, identical titles and counts, cancel and targeted discard',async t=>{
    const p=await setup(t);
    await p.evaluate(async()=>{await addDraft({token:'a'});await addDraft({token:'b',reverse:true});await show()});
    const before=await p.evaluate(()=>snapshot());
    assert.equal(await p.locator(actions).count(),3);
    assert.equal(await p.locator('[data-resume-drill]').count(),2);
    assert.equal(await p.locator('button.primary').count(),1);
    assert.match(await p.innerText('[data-drill-drafts]'),/문항별 풀이 2/);
    const forget=p.locator('[data-forget-drill="0"]');
    const decide=accept=>p.waitForEvent('dialog').then(d=>accept?d.accept():d.dismiss());
    await Promise.all([decide(false),forget.tap()]);
    assert.deepEqual(await p.evaluate(()=>snapshot()),before);
    const old=await forget.elementHandle();
    await Promise.all([decide(true),forget.tap()]);
    await old.waitForElementState('hidden');
    await p.waitForSelector('#next-results:not([inert]) [data-resume-drill="0"]');
    assert.equal(await p.locator('[data-resume-drill]').count(),1);
    const [s,remaining,ink]=await p.evaluate(()=>snapshot());
    assert.deepEqual(s,before[0]);
    assert.deepEqual(remaining,before[1].filter(d=>d.token==='b'));
    assert.deepEqual(ink,before[2].filter(r=>r.attempt!=='a'));
    assert.equal(await p.locator(actions).count(),2);
    assert.equal(await p.locator('[data-start-revisit][data-paper-do="resume"]').count(),1);
  });
  await t.test('two matching drafts keep both routes and a deleted target cannot open its sibling',async t=>{
    const p=await setup(t);
    await p.setViewportSize({width:375,height:720});
    await p.evaluate(async()=>{await addDraft({token:'a'});await addDraft({token:'b'});await show()});
    assert.equal(await p.locator(actions).count(),3);
    const chosen=p.locator('[data-start-revisit][data-resume-drill="0"]');
    assert.equal(await chosen.innerText(),'이어 풀기');
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await p.evaluate(async()=>{
      const {savePractice}=await import('/proof-src/topic-practice-store.js');
      const [a]=(await snapshot())[1];
      await savePractice(a,a.revision,'discard');
    });
    const before=await p.evaluate(()=>snapshot());
    await chosen.tap();
    await p.waitForFunction(()=>document.querySelector('#notice')?.textContent);
    assert.deepEqual(await p.evaluate(()=>snapshot()),before);
    assert.equal(await p.locator('.study-drill').count(),0);
    assert.equal(await p.evaluate(()=>tickets.length),0);
    await chosen.tap();
    await p.waitForFunction(()=>tickets.length===1);
    assert.equal(await p.innerText('.tp-question header strong'),'2번');
    assert.equal(await p.evaluate(()=>yuStudyPadDispatch(tickets[0],'leave',{action:'library'})),'ok');
    await p.waitForSelector('#next-results:not([inert]) [data-start-revisit][data-resume-drill]');
    assert.equal(await p.evaluate(()=>tickets.length),1);
    assert.deepEqual((await p.evaluate(()=>snapshot()))[1].map(d=>d.token),['b']);
  });
  await t.test('a new matching draft after render cannot redirect the saved board button',async t=>{
    const p=await setup(t);
    await p.evaluate(async()=>{await show();await addDraft({token:'late'})});
    const before=await p.evaluate(()=>snapshot());
    await p.tap('[data-paper-do="resume"]');
    await p.waitForFunction(()=>tickets.length||document.querySelector('#notice')?.textContent);
    assert.equal(await p.evaluate(()=>tickets.length),0);
    assert.match(await p.innerText('#notice'),/다시 선택/);
    assert.deepEqual(await p.evaluate(()=>snapshot()),before);
  });
});
