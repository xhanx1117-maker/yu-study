import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {PDFDocument} from 'pdf-lib';
import {chromium,webkit} from 'playwright';
import {testServer} from '../scripts/test-server.mjs';

const engine=process.env.YU_TEST_ENGINE==='webkit'?webkit:chromium;
const executablePath=engine===chromium?process.env.YU_BROWSER:undefined;
const skip=!executablePath&&!existsSync(engine.executablePath())&&'Local browser required';
const ready='#app:not([inert]) #next-results>:not([aria-busy])';

async function seed({bytes,graded}){
  const {initial,validate}=await import('/proof-src/model.js');
  const {transaction,hash}=await import('/proof-src/db.js');
  const {saveGrade}=await import('/proof-src/paper-grading.js');
  const archive=initial(),file=new Blob([new Uint8Array(bytes)],{type:'application/pdf'});
  const date=new Date(Date.now()-125*86400000).toISOString();
  const d={id:'paper',hash:await hash(file),subject:'영어',title:'2024 국가직 9급 영어',year:'2024',
    heldYear:'2024',exam:'국가직',grade:'9급',kind:'문제지',type:'기출문제지',session:'A',count:20,scanned:true};
  const a={id:'A',doc:d.id,date};
  archive.documents.push(d);archive.sessions.push(a);
  if(graded){
    saveGrade(archive,d,a.id,[],{finish:true});
    a.solvedAt=a.grading.updated=date;
  }
  await transaction(['meta','files'],'readwrite',({meta,files})=>{
    meta.put(validate(archive),'archive');files.put(file,d.hash);
  });
  window.tickets=[];
  window.yuDevice={platform:'iPad',build:12};
  window.webkit={messageHandlers:{yuPad:{postMessage:async m=>{if(m.action==='open')tickets.push(m.ticket)}}}};
  await import('/proof-src/app.js');
}

async function setup(t){
  const server=testServer({sourceModules:true});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  const origin='http://127.0.0.1:'+server.address().port;
  const pdf=await PDFDocument.create();
  pdf.addPage([480,620]);
  const bytes=Array.from(await pdf.save());
  const html=readFileSync('index.html','utf8').replace('<script type="module" src="./src/app.js"></script>','');
  const libs=new Map(['pdf.min.mjs','pdf.worker.min.mjs','ts-fsrs.mjs'].map(name=>
    [name,fileURLToPath(import.meta.resolve(name==='ts-fsrs.mjs'?'ts-fsrs':'pdfjs-dist/build/'+name))]));
  return async(t,graded)=>{
    const context=await engine.launchPersistentContext('',{executablePath,locale:'ko-KR',hasTouch:true,
      reducedMotion:'reduce',serviceWorkers:'block',viewport:{width:834,height:1210}});
    t.after(()=>context.close());
    context.setDefaultTimeout(8000);
    await context.route('**/*',r=>{
      const url=new URL(r.request().url());
      if(url.origin!==origin)return r.abort();
      const path=url.pathname;
      if(path==='/yu-study/')return r.fulfill({body:html,contentType:'text/html; charset=utf-8'});
      if(/^\/yu-study\/src\/[\w-]+\.css$/.test(path))return r.fulfill({path:path.slice('/yu-study/'.length),contentType:'text/css'});
      const lib=libs.get(path.split('/').at(-1));
      if(lib)return r.fulfill({path:lib,contentType:'application/javascript'});
      return path.startsWith('/proof-src/')||path==='/yu-study/proof.html'?r.continue():r.fulfill({status:404,body:''});
    });
    const p=await context.newPage(),other=await context.newPage(),errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    t.after(()=>assert.deepEqual(errors,[]));
    await other.goto(origin+'/yu-study/proof.html');
    await p.goto(origin+'/yu-study/');
    await p.evaluate(seed,{bytes,graded});
    await p.tap('#app:not([inert]) #home-next');
    await p.waitForSelector(ready);
    return {p,other,button:p.locator(graded?'[data-start-revisit]':'[data-open="0"]')};
  };
}

async function open(p){
  await p.waitForFunction(()=>tickets.length===1);
  return p.evaluate(async()=>{
    const ticket=tickets.shift();
    window.send=(op,data)=>yuStudyPadDispatch(ticket,op,data);
    return JSON.parse(await send('open',{}));
  });
}
async function changeElsewhere(action){
  const {change}=await import('/proof-src/db.js');
  const {saveGrade}=await import('/proof-src/paper-grading.js');
  const {removePaperRound}=await import('/proof-src/paper-rounds.js');
  await change(s=>{
    const d=s.documents[0],a=s.sessions.find(x=>x.id===d.session);
    if(action==='grade')saveGrade(s,d,a.id,[1],{finish:true});
    else if(action==='remove')removePaperRound(s,d,a,a.id);
    else if(action==='subject')d.subject='행정법';
    else if(action==='count')d.count=25;
    else if(action==='hash')d.hash='e'.repeat(64);
    else{
      s.sessions.push({id:'B',doc:d.id,date:new Date().toISOString()});
      d.session='B';
    }
  });
}
async function snapshot(){
  const {state}=await import('/proof-src/db.js');
  const {pencilPage}=await import('/proof-src/ink-store.js');
  const s=await state(),d=s.documents[0];
  const answers=await Promise.all(s.sessions.map(a=>pencilPage(a.id,d.hash,0,0)));
  return {active:d.session,subject:d.subject,sessions:s.sessions,answers};
}
async function rejected(p,old){
  await p.waitForFunction(([b,ready])=>tickets.length||(!b.isConnected&&document.querySelector(ready)),[old,ready]);
  assert.equal(await p.evaluate(()=>tickets.length),0);
  await p.waitForSelector(ready);
  assert.equal(await p.innerText('[data-next-subject][aria-pressed=true]'),'영어');
  assert.equal(await p.locator('.reader-header').count(),0);
}

test('an original recommendation is bound to its displayed round',{skip},async t=>{
  const make=await setup(t);
  for(const graded of [false,true])await t.test((graded?'retake':'original')+' cannot follow another tab to B',async t=>{
    const {p,other,button}=await make(t,graded);
    if(graded)assert.match(await button.innerText(),/새 회차/);
    await button.tap();
    const {scope}=await open(p);
    assert.equal(scope==='A',!graded);
    assert.deepEqual(await p.evaluate(async scope=>[
      await send('mark',{scope,n:2,mark:{choice:3}}),
      await send('mark',{scope,n:3,mark:{choice:0,doubt:true}}),
      await send('leave',{action:'close'})
    ],scope),['ok','ok','ok']);
    await p.waitForSelector(ready);
    assert.equal(await button.innerText(),'이어 풀기');
    const old=await button.elementHandle();
    await other.evaluate(changeElsewhere,'switch');
    const before=await other.evaluate(snapshot);
    assert.equal(before.sessions.length,graded?3:2);
    assert.equal(before.answers.at(-2).marks[2].choice,3);
    assert.equal(before.answers.at(-2).marks[3].doubt,true);
    await button.press('Enter');
    await rejected(p,old);
    assert.deepEqual(await other.evaluate(snapshot),before);
    // A new tap may open B, and explicitly selecting the old round must still work.
    await button.tap();
    assert.equal((await open(p)).scope,'B');
    assert.equal(await p.evaluate(()=>send('leave',{action:'paper'})),'ok');
    await p.selectOption('#sessions',scope);
    await p.waitForFunction(async scope=>(await (await import('/proof-src/db.js')).state()).documents[0].session===scope,scope);
    const restored=await other.evaluate(snapshot);
    assert.equal(restored.sessions.length,before.sessions.length);
    assert.deepEqual(restored.answers.at(-2),before.answers.at(-2));
  });
  for(const action of ['remove','grade','subject','count','hash'])await t.test('stale original after '+action,async t=>{
    const {p,other,button}=await make(t,false);
    const old=await button.elementHandle();
    await other.evaluate(changeElsewhere,action);
    const before=await other.evaluate(snapshot);
    await button.tap();
    await rejected(p,old);
    assert.deepEqual(await other.evaluate(snapshot),before);
  });
  for(const phase of ['log','retake'])await t.test('a competing write at '+phase+' cannot redirect the tap',async t=>{
    const {p,other,button}=await make(t,phase==='retake');
    const old=await button.elementHandle();
    // Enqueue a real IndexedDB writer immediately behind the recommendation log
    // or immediately ahead of the retake transaction, after the last reader check.
    await p.evaluate(phase=>{
      function compete(db){
        const store=db.transaction('meta','readwrite').objectStore('meta');
        const request=store.get('archive');
        request.onsuccess=()=>{
          const s=request.result,d=s.documents[0];
          s.sessions.push({id:'B',doc:d.id,date:new Date().toISOString()});
          d.session='B';
          store.put(s,'archive');
        };
      }
      if(phase==='log'){
        const put=IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put=function(value,key){
          const request=put.apply(this,arguments);
          if(key==='next-paper:feedback:영어'){
            IDBObjectStore.prototype.put=put;
            compete(this.transaction.db);
          }
          return request;
        };
      }else{
        const start=IDBDatabase.prototype.transaction;
        IDBDatabase.prototype.transaction=function(names,mode){
          if(mode==='readwrite'&&names.includes('studyLog')){
            IDBDatabase.prototype.transaction=start;
            compete(this);
          }
          return start.apply(this,arguments);
        };
      }
    },phase);
    await button.tap();
    await rejected(p,old);
    const after=await other.evaluate(snapshot);
    assert.deepEqual(after.sessions.map(a=>a.id),['A','B']);
    assert.equal(after.active,'B');
    assert.equal(!!after.sessions[0].grading?.confirmed,phase==='retake');
  });
  await t.test('a change during PDF load cannot create a retake',async t=>{
    const {p,other,button}=await make(t,true);
    let before;
    await p.route('**/pdf.min.mjs',async r=>{
      await other.evaluate(changeElsewhere,'switch');
      before=await other.evaluate(snapshot);
      await r.fulfill({path:fileURLToPath(import.meta.resolve('pdfjs-dist/build/pdf.min.mjs')),contentType:'application/javascript'});
    },{times:1});
    const old=await button.elementHandle();
    await button.tap();
    await rejected(p,old);
    assert.equal(before?.active,'B');
    assert.deepEqual(await other.evaluate(snapshot),before);
  });
});
