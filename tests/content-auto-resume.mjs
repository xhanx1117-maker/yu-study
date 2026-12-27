import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {chromium,webkit} from 'playwright';
import {testServer} from '../scripts/test-server.mjs';

const engine=process.env.YU_TEST_ENGINE==='webkit'?webkit:chromium;
const executablePath=engine===chromium?process.env.YU_BROWSER:undefined;
const skip=!executablePath&&!existsSync(engine.executablePath())&&'Local browser required';

async function boot(){
  document.body.innerHTML='<main id="app"><div id="cards"></div><button id="begin">시작</button></main><p id="notice"></p>';
  window.yuDevice={platform:'iPad',build:11};
  window.tickets=[];
  window.webkit={messageHandlers:{yuPad:{postMessage:async m=>{if(m.action==='open')tickets.push(m.ticket)}}}};
  const {state,putMeta}=await import('/proof-src/db.js');
  const {mountNext}=await import('/proof-src/next-paper-ui.js');
  const {startDrill}=await import('/proof-src/study-drill.js');
  const {pencilSaved}=await import('/proof-src/ink-store.js');
  window.snapshot=async()=>{
    const s=await state();
    return [s,await pencilSaved('other',s.documents[0].hash),await pencilSaved('pending',s.documents[0].hash)];
  };
  window.showCards=async()=>{
    const s=await state();
    await mountNext(document.querySelector('#cards'),s,{subject:'영어'},()=>{},s,{mode:'auto'},()=>{},undefined,undefined,{launch:()=>{}});
  };
  window.begin=async change=>{
    const archive=await state(),sheet=archive.worksheets.find(w=>w.practiceRunId==='run');
    const opener=document.querySelector('#begin');
    await startDrill({archive,refs:sheet.refs,origin:'next',opener,onStart:async id=>{
      window.chosen=id;
      if(change==='capture'){opener.remove();return}
      const s=await state(),w=s.worksheets.find(v=>v.id===sheet.id),a=w.attempts[0];
      if(change==='off')s.studyModes.push({id:'sheet:'+a.id,mode:'off',revision:'later',parents:[]});
      if(change==='confirm')a.confirmed=true;
      if(change==='missing')w.attempts.shift();
      if(change==='revision')a.revision='changed';
      if(change==='flag')a.uncertain=[1];
      if(change==='origin')w.practiceOrigin='diagnosis';
      if(change==='token')w.practiceRunId='replacement';
      await putMeta('archive',s);
      window.afterChange=await snapshot();
    }});
  };
  window.packet=async()=>{
    const ticket=tickets.shift();
    window.send=(op,data)=>window.yuStudyPadDispatch(ticket,op,data);
    return JSON.parse(await send('open',{}));
  };
}

async function seed(kind){
  const {initial}=await import('/proof-src/model.js');
  const {transaction,hash}=await import('/proof-src/db.js');
  const {changeStudyModes,policyKey}=await import('/proof-src/analysis-policy.js');
  const doc={id:'paper',title:'2023 국가직 9급 영어',subject:'영어',year:2023,heldYear:2023,
    count:2,grade:'9급',exam:'국가직',type:'기출문제지',hash:'a'.repeat(64)};
  const refs=[2,1].map(number=>({doc:doc.id,number}));
  const s={...initial(),documents:[doc],worksheets:[]};
  s.questions=refs.map(r=>({...r,id:r.doc+'#'+r.number,subject:doc.subject,solution:{answer:'1'},
    text:r.number+'. Example '+r.number+'\n① red\n② green\n③ blue\n④ black'}));
  const when=n=>new Date(Date.now()-n*86400000).toISOString();
  const attempt=(id,n)=>({id,board:true,confirmed:false,wrong:[],uncertain:[],created:when(n),updated:when(n),revision:'rev-'+id});
  const make=async(token,a)=>({id:await hash(new Blob(['topic practice 1',token])),title:'같은 제목',refs,
    hash:doc.hash,practiceOrigin:'next',practiceRunId:token,created:when(3),attempts:[a],
    inkPaper:{hash:doc.hash,layout:{version:1,pages:1,sizes:[4,4],targets:[],zones:[]}}});
  const first=await make('run',attempt('pending',2)),other=attempt('other',kind==='late'?4:1);
  s.worksheets.push(first);
  if(kind==='separate')s.worksheets.push(await make('copy',other));
  else first.attempts.push(other);
  if(kind==='only')first.attempts.shift();
  if(kind==='late')first.attempts.push(attempt('older',3));
  changeStudyModes(s,[{id:policyKey('other',true),mode:'off'}]);
  if(kind==='separate')changeStudyModes(s,[{id:policyKey('pending',true),mode:'practice'}]);
  const date=when(8);
  s.sessions.push({id:'orig',doc:doc.id,date,solvedAt:date,grading:{total:doc.count,confirmed:true,wrong:[1,2],updated:date}});
  doc.session='orig';
  s.events=s.questions.map(q=>({id:q.id,session:'orig',date,number:q.number,q:q.id,doc:q.doc}));
  await transaction(['meta','files'],'readwrite',({meta,files})=>{
    meta.put(s,'archive');files.put(new Blob(['synthetic']),doc.hash);
  });
  return first.id;
}

test('automatic review respects analysis exclusions without hiding saved attempts',{skip},async t=>{
  // A temporary profile lets WebKit store the synthetic PDF blob across reloads.
  const browser=await engine.launchPersistentContext('',{executablePath,locale:'ko-KR',reducedMotion:'reduce'});
  t.after(()=>browser.close());
  async function setup(t,kind){
    const server=testServer({sourceModules:true});
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    t.after(()=>server.close());
    const origin='http://127.0.0.1:'+server.address().port;
    const page=await browser.newPage(),errors=[];
    t.after(()=>page.close());
    page.setDefaultTimeout(5000);
    page.on('pageerror',e=>errors.push(e.message));
    t.after(()=>assert.deepEqual(errors,[]));
    await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
    await page.goto(origin+'/yu-study/proof.html');
    await page.evaluate(boot);
    const id=await page.evaluate(seed,kind);
    const open=async()=>{
      await page.waitForFunction(()=>tickets.length);
      return page.evaluate(()=>packet());
    };
    return {page,id,open};
  }
  for(const kind of ['same','separate'])await t.test(kind+' sheet: direct resume and automatic resume keep distinct saved answers after reload',async t=>{
    const {page,id,open}=await setup(t,kind);
    await page.evaluate(()=>showCards());
    await page.click('[data-paper-do="resume"]');
    assert.equal((await open()).scope,'other');
    const mark=async(scope,choice)=>assert.deepEqual(await page.evaluate(async({scope,choice})=>[
      await send('mark',{scope,n:1,mark:{choice,doubt:true},pace:{v:1,seconds:12,items:{1:{quality:'focus',seconds:12,assisted:false,doubt:true}}}}),
      await send('ink',{scope,page:1,pencilKit:'',strokes:[{tool:'sky',width:1,points:[10,20,30,40+choice]}]}),
      await send('leave',{action:'close'})
    ],{scope,choice}),['ok','ok','ok']);
    await mark('other',3);
    await page.evaluate(async id=>(await import('/proof-src/workbook-board.js')).openWorkbook({id,attemptId:'pending'}),id);
    assert.equal((await open()).scope,'pending');
    await mark('pending',2);
    const before=await page.evaluate(()=>snapshot());
    assert.deepEqual(before.slice(1).map(rows=>rows.find(r=>r.page===1).strokes[0].points.at(-1)),[43,42]);
    await page.reload();
    await page.evaluate(boot);
    await page.evaluate(()=>showCards());
    await page.click('[data-start-revisit]');
    const current=await open();
    assert.equal(current.scope,'pending');
    assert.equal(current.locked,false);
    assert.equal(current.marks[1].choice,2);
    assert.equal(current.marks[1].doubt,true);
    assert.equal(current.pace.seconds,12);
    assert.equal(await page.evaluate(()=>send('leave',{action:'close'})),'ok');
    await page.click('[data-paper-do="resume"]');
    const explicit=await open();
    assert.equal(explicit.scope,'other');
    assert.equal(explicit.marks[1].choice,3);
    assert.equal(explicit.marks[1].doubt,true);
    assert.equal(await page.evaluate(()=>send('leave',{action:'close'})),'ok');
    assert.deepEqual(await page.evaluate(()=>snapshot()),before);
  });
  await t.test('only excluded attempts leave the ordinary fresh run available',async t=>{
    const {page,id}=await setup(t,'only');
    const before=await page.evaluate(()=>snapshot());
    await page.evaluate(()=>begin('capture'));
    const chosen=await page.evaluate(()=>window.chosen);
    assert.match(chosen,/^[0-9a-f]{64}$/);
    assert.notEqual(chosen,id);
    assert.deepEqual(await page.evaluate(()=>snapshot()),before);
  });
  for(const change of ['off','loading','confirm','missing','revision','flag','origin','token'])await t.test('late '+change+' cannot switch to another round',async t=>{
    const {page,id}=await setup(t,'late');
    if(change==='loading')await page.route('**/proof-src/workbook-board.js',async route=>{
      await page.evaluate(async()=>{
        const {state,putMeta}=await import('/proof-src/db.js');
        const s=await state();
        s.studyModes.push({id:'sheet:pending',mode:'off',revision:'loading',parents:[]});
        await putMeta('archive',s);
        window.afterChange=await snapshot();
      });
      await route.continue();
    });
    await page.evaluate(change=>begin(change),change);
    assert.equal(await page.evaluate(()=>window.chosen),id);
    await page.waitForFunction(()=>tickets.length||document.querySelector('[data-retry]'));
    assert.equal(await page.evaluate(()=>tickets.length),0);
    assert.equal(await page.locator('[data-single]').count(),0);
    assert.deepEqual(await page.evaluate(()=>snapshot()),await page.evaluate(()=>window.afterChange));
  });
  // Commit a separate write after the real read. Never replace the value seen by the reader.
  async function queueChange({stage,change}){
    const {markWorksheet}=await import('/proof-src/worksheet-model.js');
    const {changeStudyModes}=await import('/proof-src/analysis-policy.js');
    const {transaction}=await import('/proof-src/db.js');
    const [s]=await snapshot(),w=s.worksheets[0],a=w.attempts[0];
    if(change==='partial')markWorksheet(s,w.id,a.id,a.revision,[],false,[1]);
    else changeStudyModes(s,[{id:'sheet:'+a.id,mode:'off'}]);
    window.expected=s;
    const write=()=>window.saved=transaction(['meta'],'readwrite',({meta})=>meta.put(s,'archive'));
    if(stage==='ticket')return write();
    const method=stage==='ink'?'getAll':'get',original=IDBObjectStore.prototype[method];
    IDBObjectStore.prototype[method]=function(key){
      const req=original.call(this,key);
      if(stage==='prepare'?this.name==='files':this.name==='meta'&&(stage==='ink'||key==='archive')){
        IDBObjectStore.prototype[method]=original;
        req.addEventListener('success',write);
      }
      return req;
    };
  }
  for(const stage of ['archive','prepare','ticket','ink'])for(const change of ['off','partial']){
    await t.test(change+' saved during '+stage+' stops automatic opening without replacing the round',async t=>{
      const {page,id,open}=await setup(t,'same');
      const before=await page.evaluate(async()=>{
        const {openInk}=await import('/proof-src/ink-store.js');
        const [s]=await snapshot();
        const store=await openInk('pending',s.documents[0].hash);
        store.set(0,{count:2,marks:{1:{choice:2,doubt:true}}});
        store.set(1,{strokes:[{tool:'sky',width:1,points:[10,20,30,42]}]});
        await store.flush();
        return (await snapshot()).slice(1);
      });
      await page.evaluate(()=>showCards());
      const early=stage==='archive'||stage==='prepare';
      if(early)await page.route('**/proof-src/workbook-board.js',async route=>{
        await page.evaluate(queueChange,{stage,change});
        await route.continue();
      });
      await page.click('[data-start-revisit]');
      await page.waitForFunction(()=>tickets.length||document.querySelector('[data-retry]'));
      assert.equal(await page.evaluate(()=>tickets.length),early?0:1);
      if(!early){
        await page.evaluate(queueChange,{stage,change});
        const reply=await page.evaluate(()=>window.yuStudyPadDispatch(tickets[0],'open',{}));
        assert.match(reply,/^!:/);
        assert.match(await page.evaluate(()=>window.yuStudyPadDispatch(tickets[0],'part',{scope:'pending',start:0})),/^!:/);
        assert.equal(await page.evaluate(()=>window.yuStudyPadDispatch(tickets.shift(),'leave',{action:'close'})),'ok');
      }
      assert.equal(await page.evaluate(async()=>{await window.saved;return !!window.saved}),true);
      const [after,...ink]=await page.evaluate(()=>snapshot());
      assert.deepEqual(after,await page.evaluate(()=>window.expected));
      assert.deepEqual(ink,before);
      assert.deepEqual(after.worksheets[0].attempts.map(a=>a.id),['pending','other']);
      if(change==='partial')assert.deepEqual(after.worksheets[0].attempts[0].uncertain,[1]);
      else{
        assert.ok(after.studyModes.some(m=>m.id==='sheet:pending'&&m.mode==='off'));
        await page.evaluate(async id=>(await import('/proof-src/workbook-board.js')).openWorkbook({id,attemptId:'pending'}),id);
        const direct=await open();
        assert.equal(direct.scope,'pending');
        assert.equal(direct.marks[1].choice,2);
        assert.equal(direct.marks[1].doubt,true);
        assert.equal(direct.pages[0].strokes[0].points.at(-1),42);
        assert.equal(await page.evaluate(()=>send('leave',{action:'close'})),'ok');
        assert.deepEqual(await page.evaluate(()=>snapshot()),[after,...before]);
      }
    });
  }
  await t.test('successful automatic opening allows normal grading, undo, regrading and a fresh round',async t=>{
    const {page,open}=await setup(t,'same');
    await page.evaluate(()=>showCards());
    await page.click('[data-start-revisit]');
    const {scope}=await open();
    assert.equal(scope,'pending');
    const act=(op,data={})=>page.evaluate(({op,data})=>send(op,data),{op,data:{scope,...data}});
    assert.equal(await act('mark',{n:1,mark:{choice:1,doubt:true}}),'ok');
    assert.equal(await act('mark',{n:2,mark:{choice:1}}),'ok');
    const grade=async()=>assert.deepEqual(JSON.parse(await act('grade',{answers:[1,1]})).wrong,[]);
    await grade();
    const back=JSON.parse(await act('ungrade'));
    assert.equal(back.scope,scope);
    assert.equal(back.marks[1].doubt,true);
    await grade();
    const next=JSON.parse(await act('fresh'));
    assert.ok(next.scope&&!['pending','other'].includes(next.scope));
    assert.equal(next.locked,false);
    assert.equal(await act('leave',{scope:next.scope,action:'close'}),'ok');
    const [after]=await page.evaluate(()=>snapshot());
    const rounds=after.worksheets[0].attempts;
    assert.deepEqual(rounds.map(a=>a.id),['pending','other',next.scope]);
    assert.deepEqual(rounds[0].uncertain,[1]);
    assert.equal(rounds[0].confirmed,true);
  });
});
