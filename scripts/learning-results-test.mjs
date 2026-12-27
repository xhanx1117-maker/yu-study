// Source UI + isolated browser storage. Only the iPad message caller is simulated.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import path from 'node:path';

const require=createRequire(import.meta.url);
const {PDFDocument}=require('pdf-lib'),{chromium,webkit}=require('playwright');
const engine=process.env.YU_ENGINE==='webkit'?webkit:chromium;
const ctx=await engine.launchPersistentContext('',{executablePath:process.env.YU_BROWSER,hasTouch:true,
  locale:'ko-KR',serviceWorkers:'block',reducedMotion:'reduce',viewport:{width:1194,height:834}});
const origin='https://learning.invalid',errors=[],prompts=[];
let accept=false;
try{
  await ctx.route('**/*',route=>{
    const {origin:host,pathname:file}=new URL(route.request().url());
    if(host!==origin)return route.abort();
    if(file==='/')return route.fulfill({path:'index.html',contentType:'text/html'});
    if(/^\/src\/[\w-]+\.(js|css)$/.test(file))return route.fulfill({path:'.'+file,
      contentType:file.endsWith('css')?'text/css':'text/javascript'});
    if(/^\/vendor\/pdf(\.worker)?\.min\.mjs$/.test(file))return route.fulfill({
      path:require.resolve('pdfjs-dist/legacy/build/'+path.basename(file)),contentType:'text/javascript'});
    return route.fulfill({status:404,body:''});
  });
  await ctx.addInitScript(()=>{
    window.yuDevice={platform:'iPad',build:11};
    window.webkit??={};window.webkit.messageHandlers??={};
    window.webkit.messageHandlers.yuPad={postMessage:async m=>{if(m.action==='open')window.ticket=m.ticket}};
  });
  const page=await ctx.newPage(),$=selector=>page.locator(selector);
  page.setDefaultTimeout(8000);
  page.on('pageerror',error=>errors.push(error.message));
  page.on('dialog',d=>{prompts.push(d.message());return accept?d.accept():d.dismiss()});
  await page.goto(origin);
  const library=page.getByText('자료실',{exact:true}).first();
  await library.waitFor();
  const pdf=await PDFDocument.create();
  pdf.addPage().drawText('Synthetic paper');
  await page.evaluate(async bytes=>{
    const {savePdf}=await import('/src/import-pdf.js'),{change,state}=await import('/src/db.js');
    const {storeWorksheet,openSheet}=await import('/src/worksheet-ui.js');
    const refs=[];
    for(const subject of ['국어','영어']){
      const title='연습 '+subject,file=new File([Uint8Array.from(bytes),'\n% '+subject],title+'.pdf',{type:'application/pdf'});
      const doc=await savePdf(file,{title,subject,type:'모의고사',count:10,scanned:true,tags:'',year:'',exam:''},
        {signal:new AbortController().signal,onProgress(){}});
      await change(s=>{
        for(let number=1;number<=10;number++){
          s.questions.push({id:doc+'#'+number,doc,number,regions:[],secondary:[],status:'미복습',memo:'',
            text:subject+' 문항 '+number,solution:{answer:'2',text:subject+' 해설 '+number+'번'}});
          refs.push({doc,number});
        }
      });
    }
    const sheet=await storeWorksheet('국어·영어',new Blob([Uint8Array.from(bytes)],{type:'application/pdf'}),
      refs,undefined,false,'subjects-3-v1',false,{version:1,pages:1,sizes:Array(20).fill(4),targets:[],
        zones:refs.map((_,i)=>({n:i+1,page:1,x:.08,y:.03+.045*i,w:.8,h:.04}))});
    window.openPractice=()=>openSheet(sheet,undefined,undefined,undefined,'국어');
    window.readArchive=state;
  },[...await pdf.save()]);
  async function policy(id,mode){
    const key='[data-analysis-mode="'+mode+'"]:visible';
    await $(key).press('Enter');
    await page.waitForFunction(mode=>document.activeElement?.dataset.analysisMode===mode,mode==='off'?'normal':'off');
    assert.equal(await $(key).count(),0);
    const actual=await page.evaluate(async id=>(await window.readArchive()).studyModes.find(m=>m.id===id).mode,id);
    assert.equal(actual,mode);
  }
  await library.tap();
  await $('#library-results').getByText('연습 국어',{exact:true}).tap();
  await $('#pencil-toggle').tap();
  await page.waitForFunction(()=>window.ticket);
  const round=await page.evaluate(async()=>{
    const call=(op,data)=>window.yuStudyPadDispatch(window.ticket,op,data);
    const {scope}=JSON.parse(await call('open',{}));
    for(const n of [1,2])await call('mark',{scope,n,mark:{choice:3,doubt:false,blue:false}});
    await call('leave',{scope,action:'paper'});
    return scope;
  });
  assert.equal(await $('.ink-launch button').count(),1);
  assert.match(await $('#pencil-toggle').getAttribute('aria-label'),/이어 풀기.+10문항 중 2개/);
  await $('[data-n="2"]').tap();
  await $('#grading [data-grade-mode="uncertain"]').tap();
  await $('[data-n="3"]').tap();
  await $('#finish-grade').tap();
  await page.waitForFunction(()=>!document.querySelector('#grading').inert);
  assert.equal(await $('#paper-score.completed').count(),0);
  accept=true;
  await $('#finish-grade').tap();
  await $('#paper-score.completed').waitFor();
  assert.equal(prompts.length,2); // one cancellation, one confirmation
  assert.equal(prompts[0],prompts[1]);
  assert.match(prompts[0],/필기 답안 2개.+보존.*\n표시하지 않은 8문항/);
  assert.match(await $('#paper-score').innerText(),/90점/);
  await policy('paper:'+round,'off');
  await policy('paper:'+round,'normal');
  await $('#view-back').tap();
  await $('#library-results').waitFor();
  await page.setViewportSize({width:834,height:1194});
  await page.evaluate(()=>window.openPractice());
  await $('[data-toggle-grid]').tap();
  for(let n=1;n<=10;n++)await $('[data-serial="'+n+'"]').tap();
  await $('#sheet-confirm').tap();
  await $('#sheet-score').filter({hasText:'0 / 10'}).waitFor();
  const id=await $('#sheet-attempt').inputValue();
  assert.equal(await page.evaluate(async()=>(await window.readArchive()).studyModes.length),1);
  await $('.sheet-grading.paper-summary [data-sheet-review]').tap();
  await page.getByText('국어 해설 1번',{exact:false}).first().waitFor();
  await $('[data-review-back]').tap();
  await policy('sheet:'+id,'off');
  await $('[data-grade-subject="영어"]').tap();
  await page.waitForFunction(()=>document.querySelector('#sheet-attempt')?.value==='new');
  assert.equal(await $('.round-analysis,[data-sheet-review]').count(),0);
  await $('[data-grade-subject="국어"]').tap();
  await policy('sheet:'+id,'normal');
  assert.equal(await $('#sheet-attempt').inputValue(),id);
  assert.match(await $('#sheet-score').innerText(),/0 \/ 10 · 0점/);
  assert.deepEqual(errors,[]);
  console.log(engine.name()+' passed pencil resume, paper confirmation, result review and per-subject analysis');
}finally{await ctx.close()}
