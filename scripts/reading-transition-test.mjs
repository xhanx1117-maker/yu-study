// Exercise the normal UI and the native-board JS entry point on a fresh browser database.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import path from 'node:path';

const require=createRequire(import.meta.url);
const {chromium,webkit}=require('playwright');
const {PDFDocument}=require('pdf-lib');
const engine=process.env.YU_ENGINE==='webkit'?webkit:chromium;
// A temporary profile also gives WebKit disk-backed IndexedDB Blob support.
const ctx=await engine.launchPersistentContext('',{executablePath:process.env.YU_BROWSER,
  hasTouch:true,locale:'ko-KR',serviceWorkers:'block',reducedMotion:'reduce',viewport:{width:834,height:1194}});
const origin='https://reading.invalid';
const errors=[];
let releaseReader;
try{
  // Deliver the real reader while the next subject is still waiting for IndexedDB.
  let notify;
  const requested=new Promise(resolve=>notify=resolve);
  await ctx.route('**/*',async route=>{
    const {origin:host,pathname:file}=new URL(route.request().url());
    if(host!==origin)return route.abort();
    if(file==='/src/mock-reading.js'&&notify){
      notify();notify=null;
      await new Promise(resolve=>releaseReader=resolve);
    }
    if(file==='/')return route.fulfill({path:'index.html',contentType:'text/html'});
    if(/^\/src\/[\w-]+\.(js|css)$/.test(file))return route.fulfill({path:'.'+file,
      contentType:file.endsWith('css')?'text/css':'text/javascript'});
    if(/^\/vendor\/pdf(\.worker)?\.min\.mjs$/.test(file))return route.fulfill({
      path:require.resolve('pdfjs-dist/legacy/build/'+path.basename(file)),contentType:'text/javascript'});
    return route.fulfill({status:404,body:''});
  });
  await ctx.addInitScript(()=>{
    window.webkit??={};
    window.webkit.messageHandlers??={};
    window.webkit.messageHandlers.yuPad={postMessage:async m=>{if(m.action==='open')window.ticket=m.ticket}};
    window.yuDevice={platform:'iPad',build:11};
  });
  const p=await ctx.newPage(),$=sel=>p.locator(sel);
  p.setDefaultTimeout(6500);
  p.on('pageerror',e=>errors.push(e.message));
  const pdf=await PDFDocument.create();
  pdf.addPage([595.28,841.89]).drawText('Test');
  await p.goto(origin);
  const library=p.getByText('자료실',{exact:true}).first();
  await library.waitFor();
  await p.evaluate(async bytes=>{
    const {savePdf}=await import('/src/import-pdf.js'),{change}=await import('/src/db.js');
    const {storeWorksheet,openSheet}=await import('/src/worksheet-ui.js');
    const file=new File([Uint8Array.from(bytes),'\n% KO'],'ko.pdf',{type:'application/pdf'});
    const doc=await savePdf(file,{title:'연습 국어',subject:'국어',type:'모의고사',count:10,scanned:true,tags:'',year:'',exam:''},
      {signal:new AbortController().signal,onProgress(){}});
    await change(s=>{
      for(let number=1;number<=10;number++)s.questions.push({id:doc+'#'+number,doc,number,regions:[],
        secondary:[],status:'미복습',memo:'',text:'국어 '+number,solution:{answer:'2',text:'국어 해설'}});
    });
    // A verified practice source supplies real digits (not "확인") on the paper grid.
    const {importPractice}=await import('/src/practice-import.js'),{hash,state}=await import('/src/db.js');
    const paper={series:'연습',subject:'영어',pages:1,round:1,questions:Array.from({length:25},(_,i)=>({
      number:i+1,kind:'어휘',prompt:'Test '+(i+1),choices:['a','b','c','d'],answer:'1',solution:'설명',
      optionReasons:['A','B','C','D'],regions:[{page:1,x:.1,y:.04+i*.036,w:.8,h:.03}]}))};
    const data=new Uint8Array([...bytes,10,37,69,78]);
    await importPractice({format:'yu-study-practice',version:1,papers:[{paper,pdf:btoa(String.fromCharCode(...data)),
      pdfHash:await hash(new Blob([data])),paperHash:await hash(new Blob([JSON.stringify(paper)]))}]},['영어']);
    const english=(await state()).documents.find(d=>d.subject==='영어');
    const refs=[doc,english.id].flatMap(doc=>Array.from({length:10},(_,i)=>({doc,number:i+1})));
    const layout={version:1,pages:1,sizes:refs.map(()=>4),targets:[],zones:refs.map((_,i)=>({
      n:i+1,page:1,x:.1,y:.03+.04*i,w:.8,h:.035}))};
    const id=await storeWorksheet('국어와 영어',new Blob([Uint8Array.from(bytes)],{type:'application/pdf'}),
      refs,undefined,false,'subjects-3-v1',false,layout);
    window.sheet=()=>openSheet(id,undefined,undefined,undefined,'국어');
  },Array.from(await pdf.save()));

  // Queue real reads behind a short transaction. No answers or app callbacks are substituted.
  async function hold(){
    await p.evaluate(async()=>{
      const {transaction}=await import('/src/db.js');
      window.waiting=true;
      await new Promise(start=>{window.barrier=transaction(['meta'],'readwrite',({meta},read,done)=>{
        const until=performance.now()+5000;
        const next=()=>read(meta.get('empty-transition-test'),()=>{
          start();
          if(window.waiting&&performance.now()<until)next();
          else done();
        });
        next();
      })});
    });
  }
  const resume=()=>p.evaluate(()=>{window.waiting=false;return window.barrier});
  const settled=()=>p.evaluate(async()=>{
    const {state}=await import('/src/db.js');
    for(let i=0;i<4;i++)await state();
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));
  });
  async function grade(button){
    await p.evaluate(()=>window.ticket=null);
    await $(button).tap();await p.waitForFunction(()=>window.ticket);
    const result=await p.evaluate(async()=>{
      const send=(op,data)=>window.yuStudyPadDispatch(window.ticket,op,data);
      const {scope}=JSON.parse(await send('open',{}));
      const answers=Array(10).fill(2);answers[1]=4;
      for(const [n,choice] of [[2,2],...answers.map((v,i)=>[i+1,v])]){
        if(await send('mark',{scope,n,mark:{choice,doubt:false,blue:false}})!=='ok')throw Error('mark');
      }
      const {wrong}=JSON.parse(await send('grade',{scope,answers,minutes:7}));
      if(await send('leave',{scope,action:'paper'})!=='ok')throw Error('leave');
      return {scope,wrong};
    });
    assert.deepEqual(result.wrong,[2]);await loss.waitFor();return result.scope;
  }
  const loss=$('.answer-changes [data-change-outcome=lost]'),old=$('[data-wrong-explanation="2"]');
  const original=$('#library-results').getByText('연습 국어',{exact:true});
  await library.tap();
  const card=$('#library-results [data-card]').filter({hasText:'연습 국어'});
  const answers=card.locator('[data-resource="answers"]');
  await hold();await answers.tap();
  await $('#library-results').getByText('연습 제1회 · 영어',{exact:true}).tap();await resume();
  await $('#pencil-toggle').waitFor();await settled();
  assert.match(await $('.reader-title h1').innerText(),/영어/);
  assert.equal(await $('#modal[open]').count(),0,'Old solution on a different exam');
  await $('#view-back').tap();await original.waitFor();
  await hold();await answers.tap();await $('#lib-subjects [data-lib-sub="영어"]').tap();
  await resume();await settled();assert.equal(await $('#modal[open]').count(),0,'Old solution after filtering');
  await $('#lib-subjects [data-lib-sub="국어"]').tap();
  await answers.tap();await $('#res-number').waitFor();
  assert.match(await $('#res-number').getAttribute('aria-label'),/국어/);
  await $('#modal [data-review-back]').tap();
  await original.tap();
  const round=await grade('#pencil-toggle');
  for(const opener of [loss,old]){
    await hold();await opener.tap();await $('#newSession').tap();
    assert.equal(await loss.isVisible(),false,'Hide old changes during the switch');
    await resume();
    await p.waitForFunction(id=>document.querySelector('#sessions').value!==id,round);
    await settled();
    assert.equal(await $('#modal[open]').count(),0,'Previous solution on a new attempt');
    assert.equal(await $('#paper-score.completed').count(),0);
    await $('#round-trigger').tap();await $('.round-pick').filter({hasText:'1회'}).first().tap();
    await loss.waitFor();assert.equal(await $('#sessions').inputValue(),round);
    await hold();await opener.tap();await resume();
    await $('#res-number').waitFor();assert.equal(await $('#res-number').inputValue(),'2');
    await $('#modal [data-review-back]').tap();
    assert.match(await $('#paper-score').innerText(),/90점[\s\S]*7분/);
  }
  await hold();await loss.tap();await $('#view-back').tap();await resume();
  await original.waitFor();await settled();assert.equal(await $('#modal[open]').count(),0);
  console.log('Original changes and existing links, reopening and back passed');

  await p.evaluate(()=>window.sheet());
  const ko=await grade('#sheet-pencil');
  const lang=name=>$('#modal [data-grade-subject="'+name+'"]');
  await loss.tap();
  await Promise.race([requested,p.waitForTimeout(3500).then(()=>{throw Error('Reader did not load')})]);
  await hold();await lang('영어').tap();releaseReader();
  await p.evaluate(async()=>{await import('/src/mock-reading.js')});
  assert.equal(await $('[data-reading-layer]').count(),0,'Old solution before subject load');
  await resume();
  await $('[data-grade-subject="영어"][aria-pressed=true]').waitFor();
  assert.equal(await $('#sheet-attempt').inputValue(),'new');
  await $('#sheet-answer-table').tap();await $('[data-reading-layer]').waitFor();
  assert.equal(await $('#mock-answers > *').count(),10);
  await $('[data-review-back]').tap();
  await $('[data-toggle-grid]').tap();
  await $('#sheet-key-toggle').tap();await $('.sheet-key').first().waitFor();
  assert.deepEqual(await $('.sheet-key').allTextContents(),Array(10).fill('1'));
  assert.equal(await $('[data-serial][aria-label*=" 정답 1번"]').count(),10);
  await hold();await lang('국어').tap();
  assert.equal(await $('.sheet-key').count(),0,'Clear a revealed key immediately');
  assert.equal(await $('[data-serial][aria-label*=" 정답 1번"]').count(),0);
  await resume();await loss.waitFor();assert.equal(await $('#sheet-attempt').inputValue(),ko);
  await loss.tap();await $('[data-review-number]').waitFor();
  assert.equal(await $('[data-review-number]').inputValue(),'2');
  await $('[data-review-back]').tap();assert.ok(await loss.evaluate(el=>el===document.activeElement));
  await hold();await $('#sheet-attempt').selectOption('new');
  assert.equal(await loss.isVisible(),false);await resume();await $('#sheet-score').filter({hasText:'문항'}).waitFor();
  await settled();assert.equal(await loss.count(),0);assert.equal(await $('.sheet-key').count(),0);
  await $('#sheet-attempt').selectOption(ko);await loss.waitFor();
  await p.evaluate(()=>window.ticket=null);
  await hold();await $('[data-again]').tap();
  const busy=await loss.isVisible();
  await resume();await p.waitForFunction(()=>window.ticket);
  const fresh=await p.evaluate(async()=>{
    const {scope,marks,graded}=JSON.parse(await window.yuStudyPadDispatch(window.ticket,'open',{}));
    const exit=await window.yuStudyPadDispatch(window.ticket,'leave',{scope,action:'paper'});
    return {scope,marks,graded,exit};
  });
  assert.notEqual(fresh.scope,ko);assert.equal(fresh.graded,false);assert.deepEqual(fresh.marks,{});
  assert.equal(fresh.exit,'ok');await settled();assert.equal(await loss.count(),0);
  assert.equal(busy,false,'Old answer while preparing a fresh board');
  assert.deepEqual(errors,[]);
  console.log('Subject, visible key, explicit reading and new worksheet attempt passed');
}finally{
  releaseReader?.();
  await ctx.close();
}
