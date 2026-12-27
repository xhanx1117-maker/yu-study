import test from 'node:test';
import {chromium,webkit} from 'playwright';
import {PDFDocument} from 'pdf-lib';
import {fileURLToPath} from 'node:url';
import {existsSync,readFileSync} from 'node:fs';
import {testServer} from '../scripts/test-server.mjs';
import assert from 'node:assert/strict';

const engine=process.env.YU_TEST_ENGINE==='webkit'?webkit:chromium;
const executablePath=engine===chromium?process.env.YU_BROWSER:undefined;
const skip=!executablePath&&!existsSync(engine.executablePath())&&'Install Playwright WebKit or set YU_BROWSER';
const libraries=new Map(['pdf.min.mjs','pdf.worker.min.mjs','ts-fsrs.mjs'].map(f=>
  [f,fileURLToPath(import.meta.resolve(f==='ts-fsrs.mjs'?'ts-fsrs':'pdfjs-dist/build/'+f))]));
async function seed({files,kind}){
  const {initial,validate}=await import('/proof-src/model.js');
  const {transaction,hash,state}=await import('/proof-src/db.js');
  const s=initial();
  const date=new Date(Date.now()-120*86400000).toISOString();
  const blobs=[];
  for(const [i,bytes] of files.entries()){
    const blob=new Blob([new Uint8Array(bytes)],{type:'application/pdf'});
    const subject=i===3?'행정법':'영어',year=String(2025-i),exam='국가직';
    const id='sample'+i,session='round'+i;
    const d={id,session,hash:await hash(blob),title:year+' '+exam+' 9급 '+subject,year,exam,grade:'9급',subject,
      type:'기출문제지',kind:'문제지',scanned:true,count:20};
    if(kind==='basic')d.heldYear=year;
    const a={id:session,doc:id,date};
    if(kind==='graded')Object.assign(a,{solvedAt:date,grading:{confirmed:true,updated:date,total:20,wrong:[]}});
    if(kind==='draft'&&i===3)d.heldYear=year;
    s.documents.push(d);s.sessions.push(a);blobs.push(blob);
  }
  if(kind==='draft')s.questions=[1,2].map(n=>({
    id:'sample0#'+n,doc:'sample0',number:n,regions:[],secondary:[],subject:'영어',solution:{answer:'1'},
    text:n+'. Sample '+n+'\n① red\n② blue\n③ green\n④ yellow'
  }));
  await transaction(['meta','files'],'readwrite',({meta,files})=>{
    meta.put(validate(s),'archive');
    for(const [i,b] of blobs.entries())files.put(b,s.documents[i].hash);
  });
  window.yuDevice={platform:'iPad',build:11};
  window.tickets=[];
  window.webkit={messageHandlers:{yuPad:{postMessage:async m=>{if(m.action==='open')tickets.push(m.ticket)}}}};
  if(kind==='draft'){
    const {readDrills}=await import('/proof-src/drill-preflight.js');
    const {practiceDraft}=await import('/proof-src/topic-practice.js');
    const {savePractice}=await import('/proof-src/topic-practice-store.js');
    const [{items}]=await readDrills(s,[s.questions.map(q=>q.id)],{origin:'next'});
    if(items.length!==2)throw Error('missing drill');
    await savePractice({...practiceDraft('영어',items),origin:'next',title:'영어 · 기억 점검',marks:{0:{choice:2}}});
  }
  window.packet=async()=>{
    const ticket=tickets.shift();
    window.send=(op,data)=>window.yuStudyPadDispatch(ticket,op,data);
    return JSON.parse(await send('open',{}));
  };
  window.archive=state;
}

async function setup(t){
  const server=testServer({sourceModules:true});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  const origin='http://127.0.0.1:'+server.address().port;

  const files=[];
  for(let i=0;i<4;i++){
    const doc=await PDFDocument.create();
    const page=doc.addPage([480,620]);
    page.drawRectangle({x:40,y:440,width:80+i,height:1});
    files.push(Array.from(await doc.save()));
  }
  const html=readFileSync('index.html','utf8').replace('<script type="module" src="./src/app.js"></script>','');
  return async(t,kind,width=834,height=1210,colorScheme='light')=>{
    const opts={hasTouch:true,locale:'ko-KR',viewport:{width,height},reducedMotion:'reduce',colorScheme};
    // A disposable profile also supports IndexedDB Blob writes on Windows WebKit.
    const context=await engine.launchPersistentContext('',{...opts,executablePath,serviceWorkers:'block'});
    t.after(()=>context.close());
    const page=await context.newPage();
    page.setDefaultTimeout(8000);
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    t.after(()=>assert.deepEqual(errors,[]));
    await page.route('**/*',r=>{
      const url=new URL(r.request().url());
      if(url.origin!==origin)return r.abort();
      const path=url.pathname;
      if(path==='/yu-study/')return r.fulfill({body:html,contentType:'text/html; charset=utf-8'});
      if(/^\/yu-study\/src\/[\w-]+\.css$/.test(path))return r.fulfill({path:path.slice('/yu-study/'.length),contentType:'text/css; charset=utf-8'});
      if(path==='/yu-study/brand-v32-96.png')return r.fulfill({path:'public/brand-v32-96.png'});
      const lib=libraries.get(path.split('/').at(-1));
      if(lib)return r.fulfill({path:lib,contentType:'application/javascript'});
      if(path.startsWith('/proof-src/'))return r.continue();
      return r.fulfill({status:404,body:''});
    });
    await page.goto(origin+'/yu-study/');
    await page.evaluate(()=>localStorage.setItem('yu-study:appearance','system'));
    await page.evaluate(seed,{files:files.slice(0,kind==='empty'?0:kind==='basic'||kind==='draft'?4:1),kind});
    await page.evaluate(()=>import('/proof-src/app.js').then(()=>true));
    await page.waitForSelector('#app:not([inert]) #home-next');
    await page.tap('#home-next');
    await ready(page);
    return page;
  };
}

const ready=p=>p.waitForSelector('#app:not([inert]) #next-results>:not([aria-busy])');
async function open(page){
  await page.waitForFunction(()=>tickets.length===1);
  return page.evaluate(()=>packet());
}
async function markAndLeave(page,scope){
  assert.deepEqual(await page.evaluate(async scope=>[
    await send('mark',{scope,n:2,mark:{choice:3}}),
    await send('mark',{scope,n:3,mark:{choice:0,doubt:true}}),
    await send('leave',{action:'close'})
  ],scope),['ok','ok','ok']);
  await ready(page);
}

test('recommendation entry and return on the same paper',{skip},async t=>{
  const make=await setup(t);
  await t.test('keyboard return restores comparison, evidence and scroll with one primary action',async t=>{
    const p=await make(t,'basic',392,750,'dark');
    await p.selectOption('[data-next-mode]','weak');
    await p.waitForFunction(()=>document.querySelector('.practice-scope b')?.textContent==='약점 보완');
    await p.locator('[data-pick="0"] .practice-details summary').press('Enter');
    assert.equal(await p.locator('[data-pick="0"] .practice-details[open]').count(),1);
    await p.press('[data-more]','Enter');
    await p.waitForSelector('[data-jump="1"]');
    assert.equal(await p.locator('[data-pick="0"] .practice-details[open]').count(),1);
    await p.press('[data-jump="1"]','Enter');
    const action=p.locator('[data-open="1"]');
    await action.focus();
    const y=await p.evaluate(()=>scrollY);
    assert.ok(y>0);
    await p.keyboard.press('Enter');
    const a=await open(p);
    assert.equal(a.scope,'round1');
    await markAndLeave(p,a.scope);
    await p.waitForFunction(()=>document.activeElement?.dataset.open==='1');
    assert.equal(await p.locator('[data-next-subject][aria-pressed=true]').innerText(),'영어');
    assert.equal(await p.inputValue('[data-next-mode]'),'weak');
    assert.equal(await p.locator('[data-pick="0"] .practice-details[open]').count(),1);
    assert.ok(Math.abs(await p.evaluate(()=>scrollY)-y)<2);
    assert.match(await p.innerText('[data-pick="1"]'),/1\/20 응답/);
    assert.equal(await p.locator('#next-results button.primary').innerText(),'이어 풀기');
    await p.keyboard.press('Enter');
    const b=await open(p);
    assert.equal(b.scope,a.scope);
    assert.equal(b.marks[2].choice,3);
    assert.equal(b.marks[3].doubt,true);
    assert.equal(await p.evaluate(async()=>(await archive()).sessions.length),4);
    await p.evaluate(()=>send('leave',{action:'close'}));
    await ready(p);
    await p.tap('#next-back');
    await p.waitForSelector('#app:not([inert]) #home-next');
  });
  await t.test('only the explicit retake of a completed round creates one new round',async t=>{
    const p=await make(t,'graded',1210,834);
    const button=p.locator('[data-start-revisit]');
    assert.match(await button.innerText(),/새 회차로 풀기/);
    await button.tap();
    const a=await open(p);
    assert.notEqual(a.scope,'round0');
    assert.equal(a.locked,false);
    await markAndLeave(p,a.scope);
    assert.equal(await button.innerText(),'이어 풀기');
    await button.tap();
    const b=await open(p);
    assert.equal(b.scope,a.scope);
    assert.equal(b.marks[2].choice,3);
    assert.deepEqual(await p.evaluate(async()=>(await archive()).sessions.map(r=>r.id)),['round0',a.scope]);
  });
  await t.test('a saved drill holds its subject even without a fresh original',async t=>{
    const p=await make(t,'draft');
    assert.equal(await p.innerText('[data-next-subject][aria-pressed=true]'),'영어');
    assert.equal(await p.locator('[data-resume-drill].primary').count(),1);
    await p.tap('[data-next-subject="행정법"]');
    await ready(p);
    assert.equal(await p.locator('[data-resume-drill]').count(),0);
    assert.match(await p.innerText('article h3'),/행정법/);
    await p.tap('[data-next-subject="영어"]');
    await ready(p);
    assert.equal(await p.innerText('#next-results button.primary'),'이어 풀기');
    assert.match(await p.innerText('[data-drill-drafts]'),/응답 1 \/ 2/);
    p.once('dialog',dialog=>dialog.accept());
    await p.tap('[data-forget-drill]');
    await p.waitForSelector('#next-bring.primary');
  });
  await t.test('reject stale, ambiguous and foreign answer pages',async t=>{
    const p=await make(t,'basic');
    const checks=await p.evaluate(async()=>{
      const {putMeta}=await import('/proof-src/db.js');
      const {keyOf}=await import('/proof-src/ink-records.js');
      const {originalAction}=await import('/proof-src/next-paper-display.js');
      const s=await archive(),d=s.documents[0];
      const row={attempt:d.session,hash:d.hash,number:0,page:0,count:d.count,revision:'test',
        updated:new Date().toISOString(),parents:[],marks:{1:{choice:2},2:{doubt:true}}};
      const check=async patch=>{
        await putMeta(keyOf(row),{...row,...patch});
        return originalAction(s,d);
      };
      const answers=[];
      for(const patch of [{attempt:'other'},{hash:s.documents[1].hash},{count:19},{grade:'old'},
        {firstPicks:{owner:d.id,subject:'행정법'}},{firstPicks:{owner:'other',subject:'영어'}}])
        answers.push(await check(patch));
      s.sessions.push({...s.sessions[0]});
      answers.push(await check({}));
      s.sessions.pop();
      return [answers,await check({}),await check({marks:{2:{doubt:true}}})];
    });
    assert.deepEqual(checks,[Array(7).fill({}),{progress:'1/20'},{progress:'0/20'}]);
  });
  for(const kind of ['empty','year-only'])await t.test(kind+' opens the existing import dialog',async t=>{
    const p=await make(t,kind);
    assert.equal(await p.locator('#next-results article').count(),0);
    await p.tap('#next-bring');
    await p.waitForSelector('#modal[open] #bulk-files');
    assert.equal(await p.evaluate(async()=>(await archive()).sessions.length),kind==='empty'?0:1);
  });
});
