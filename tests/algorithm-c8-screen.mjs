import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {chromium,webkit} from 'playwright';
import {testServer} from '../scripts/test-server.mjs';

const engine=process.env.YU_TEST_ENGINE==='webkit'?webkit:chromium;
const executablePath=engine===chromium?process.env.YU_BROWSER:undefined;
const skip=!executablePath&&!existsSync(engine.executablePath())&&'Install Playwright WebKit or set YU_BROWSER';

test('mountNext reads only confirmed answer pages, renders once and cannot replace a newer visit',{skip},async t=>{
  const server=testServer({sourceModules:true});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  const origin='http://127.0.0.1:'+server.address().port;
  const browser=await engine.launch({executablePath});
  t.after(()=>browser.close());
  const page=await browser.newPage({locale:'ko-KR'});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  await page.goto(origin+'/yu-study/proof.html');
  const results=await page.evaluate(async()=>{
    const {initial}=await import('/proof-src/model.js');
    const {transaction,putMeta}=await import('/proof-src/db.js');
    const {keyOf,inkPrefix}=await import('/proof-src/ink-records.js');
    const {mountNext}=await import('/proof-src/next-paper-ui.js');
    const {changeStudyModes}=await import('/proof-src/analysis-policy.js');
    await import('/proof-src/ink-store.js');
    const subject='행정학',s=initial(),pages=[];
    s.books=[{id:'book',subject,title:'가상',themes:[{id:'a',title:'주제 가',number:1},{id:'b',title:'주제 나',number:2}]}];
    const table=f=>Object.fromEntries(Array.from({length:20},(_,i)=>[i+1,f(i+1)]));
    for(const [i,id] of ['past1','past2','newA','newB'].entries()){
      const hash=String(i+1).repeat(64),year=[2023,2024,2025,2025][i],exam=i%2?'지방직':'국가직';
      const doc={id,hash,year,heldYear:year,exam,subject,grade:'9급',title:year+' '+exam+' 9급 '+subject,
        count:20,type:'기출문제지',kind:'문제지'};
      s.documents.push(doc);
      for(let n=1;n<=20;n++)s.questions.push({id:id+'#'+n,doc:id,number:n,subject,secondary:[],
        theme:i<2?(n<=5?'a':n<=10?'b':''):n===1?(i===2?'a':'b'):'',status:'미복습'});
      if(i>=2)continue;
      const date=new Date(Date.now()-(5-i)*86400000).toISOString(),round='trial'+i,revision='revision'+i;
      const bad=n=>n===1||n===6;
      const marks=table(n=>({choice:bad(n)?2:1,doubt:false}));
      const details=table(n=>({choice:marks[n].choice,state:bad(n)?'오답':'정답'}));
      s.sessions.push({id:round,doc:id,date,solvedAt:date,grading:{total:20,confirmed:true,updated:date,wrong:[1,6],details,revision}});
      for(const n of [1,6])s.events.push({id:round+'#'+n,session:round,q:id+'#'+n,date,number:n});
      pages.push({attempt:round,hash,number:0,page:0,count:20,parents:[],revision:'page',updated:date,
        grade:revision,keys:table(()=>[1]),marks,firstPicks:{v:1,owner:id,subject,first:table(n=>n<=2?2:1)}});
    }
    await transaction(['files'],'readwrite',({files})=>{
      for(const d of s.documents)files.put(new Blob(['fake',d.id]),d.hash);
    });
    s.targetExam=undefined;
    const box=document.createElement('div');document.body.replaceChildren(box);
    const keys=pages.map(p=>keyOf(p)),reads=[],delayed=[];
    const get=IDBObjectStore.prototype.get;
    let mode='normal',renders=0,snapshots=0,notify;
    const observer=new MutationObserver(changes=>{
      for(const change of changes)for(const child of change.addedNodes)if(child.matches?.('article.next-card'))renders++;
    });
    observer.observe(box,{childList:true,subtree:true});
    IDBObjectStore.prototype.get=function(key){
      if(typeof key!=='string'||!key.startsWith(inkPrefix))return get.call(this,key);
      reads.push(key);
      if(mode==='fail')throw Error('synthetic read failure');
      const request=get.call(this,key);
      if(mode!=='delay')return request;
      const pending={};
      request.onsuccess=()=>{
        delayed.push(()=>{pending.result=request.result;pending.onsuccess?.()});
        if(delayed.length===2)notify?.();
      };
      return pending;
    };
    const visit=async (archive=s)=>{
      let analyses=0;
      const {recommendationData}=await import('/proof-src/recommendation-focus.js');
      const {resourcesFor}=await import('/proof-src/resource-store.js');
      const analyze=recommendationData(archive,await resourcesFor(archive));
      await mountNext(box,archive,{subject},()=>{},archive,{mode:'weak'},undefined,
        (...args)=>{analyses++;return analyze(...args)});
      snapshots+=analyses;
      return box.querySelector('article h3')?.textContent;
    };
    const legacy=await visit();
    for(const p of pages)await putMeta(keyOf(p),p);
    const changed=await visit();
    mode='fail';const failed=await visit();
    mode='delay';const slow=await visit();
    const card=box.querySelector('article');
    for(const finish of delayed.splice(0))finish();
    await new Promise(resolve=>requestAnimationFrame(resolve));
    const stable=card===box.querySelector('article');
    const started=new Promise(resolve=>{notify=resolve});
    const old=visit();
    await Promise.race([started,old]);
    const oldWaiting=delayed.length===2;
    mode='normal';
    const hidden=structuredClone(s);
    changeStudyModes(hidden,[{id:'paper:trial1',mode:'off'}]);
    const start=reads.length;
    const fresh=await visit(hidden);
    for(const finish of delayed.splice(0))finish();
    await old;
    const final=box.querySelector('article h3')?.textContent;
    observer.disconnect();IDBObjectStore.prototype.get=get;
    return {legacy,changed,failed,slow,stable,oldWaiting,fresh,final,reads:reads.length,
      onlyKeys:reads.every(key=>keys.includes(key)),after:reads.length-start,renders,snapshots};
  });
  t.diagnostic(JSON.stringify(results));
  assert.deepEqual(errors,[]);
  assert.match(results.legacy,/국가직/);
  assert.match(results.changed,/지방직/);
  assert.equal(results.failed,results.legacy);
  assert.equal(results.slow,results.legacy);
  assert.equal(results.stable,true);
  assert.equal(results.oldWaiting,true);
  assert.equal(results.fresh,results.final);
  assert.equal(results.onlyKeys,true);
  assert.equal(results.after,0);
  assert.equal(results.reads,10);
  assert.equal(results.snapshots,6);
  assert.equal(results.renders,5);
});
