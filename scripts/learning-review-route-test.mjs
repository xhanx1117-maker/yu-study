// Exercise the actual worksheet reader against isolated editions, grades and browser storage.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import path from 'node:path';
import {practiceFixture,correctionFixture} from './practice-fixture.mjs';

const require=createRequire(import.meta.url);
const engine=process.env.YU_ENGINE==='webkit'?'webkit':'chromium';
const ctx=await require('playwright')[engine].launchPersistentContext('',{
  executablePath:process.env.YU_BROWSER,hasTouch:true,viewport:{width:834,height:1194},
  locale:'ko-KR',serviceWorkers:'block',reducedMotion:'reduce'});
const origin='https://result-review.invalid';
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
  const p=await ctx.newPage(),$=s=>p.locator(s),errors=[],prompts=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.on('dialog',d=>{prompts.push(d.message());return d.accept()});
  p.setDefaultTimeout(8500);
  await p.goto(origin);
  await p.getByText('자료실',{exact:true}).first().waitFor();
  const {format,papers}=await practiceFixture();
  const result=await p.evaluate(async({format,first,second})=>{
    const {importPractice}=await import('/src/practice-import.js');
    const {storeWorksheet,openSheet}=await import('/src/worksheet-ui.js');
    const {markWorksheet}=await import('/src/worksheet-model.js');
    const {change,state,get}=await import('/src/db.js');
    const create=async item=>{
      await importPractice({format,version:2,papers:[item]},['국어'],{confirmUpdate:()=>true});
      const d=(await state()).documents.find(d=>d.practiceHash===item.paperHash);
      const refs=d.practicePaper.questions.map(q=>({doc:d.id,number:q.number}));
      const layout={version:1,pages:d.practicePaper.pages,sizes:refs.map(()=>4),targets:[],
        zones:d.practicePaper.questions.map(q=>({n:q.number,...q.regions.at(-1)}))};
      return storeWorksheet(d.title,await get('files',d.hash),refs,undefined,false,'subjects-1-v1',false,layout);
    };
    const old=await create(first),id=crypto.randomUUID();
    await change(s=>{markWorksheet(s,old,id,'',[1],true,[3])});
    const next=await create(second);
    window.viewGrade=(sheet,attempt,refresh)=>openSheet(sheet,refresh,attempt,undefined,undefined,true);
    window.saved=async()=>{
      const {worksheets,sessions,reviews,events}=await state();
      return {attempts:worksheets.map(w=>w.attempts),sessions,reviews,events};
    };
    await window.viewGrade(old,id);
    return {old,next,id};
  },{format,first:papers[0],second:correctionFixture(papers[0])});
  const saved=()=>p.evaluate(()=>window.saved());
  const go=$('[data-sheet-review]'),serial=$('[data-review-number]');
  const double=b=>b.evaluate(node=>{node.click();node.click()});
  const returned=async id=>{
    await p.waitForFunction(id=>document.querySelector('#modal[open] .sheet-grading:not([hidden]) #sheet-attempt')?.value===id,id);
    assert.equal(await $('.mock-reading').count(),0);
    assert.ok(await go.evaluate(b=>b===document.activeElement));
  };
  const original=await saved();
  assert.equal(await $('.review-answer').count(),0);
  await double(go);
  await $('.review-version').filter({hasText:'예시 정답과 근거 수정'}).waitFor();
  assert.equal(await serial.count(),1);
  assert.match(await $('.review-answer').innerText(),/정답 1번/);
  assert.match(await $('.review-solution').innerText(),/예시 해설 0-1/);
  assert.deepEqual(await serial.locator('option').allTextContents(),['국어 1번 · 오답','국어 3번 · △']);
  await $('[data-review-next]').tap();
  await $('#modal form button').first().tap();
  await returned(result.id);
  await go.tap();
  await $('.review-mark').filter({hasText:'△'}).waitFor();
  assert.equal(await serial.inputValue(),'3');
  await $('.finish-review').tap();
  await returned(result.id);
  assert.deepEqual(await saved(),original);

  // Hold the refresh after saving. A second submission or Escape must not
  // create a second round or open a reader over a different result.
  await p.evaluate(id=>window.viewGrade(id,'new',()=>window.release?undefined:
    new Promise(resolve=>{window.release=resolve})),result.next);
  assert.equal(await go.count(),0);
  await $('[data-serial="1"]').tap();
  await double($('#sheet-confirm'));
  await p.waitForFunction(()=>typeof window.release==='function');
  await p.keyboard.press('Escape');
  assert.equal(await $('#modal[open] .sheet-grading[inert]').count(),1);
  assert.equal(await $('.review-answer').count(),0);
  await p.evaluate(()=>window.release());
  await go.waitFor();
  const second=await saved(),id=await $('#sheet-attempt').inputValue();
  assert.equal(second.attempts.flat().length,2);
  assert.equal(prompts.length,1);
  assert.notEqual(id,result.id);
  await go.tap();
  await $('.review-answer').filter({hasText:'정답 2번'}).waitFor();
  assert.match(await $('.review-solution').innerText(),/수정된 예시 해설 2-1/);
  assert.equal(await $('.review-mark').innerText(),'오답');
  await p.keyboard.press('Escape');
  await returned(id);
  assert.deepEqual(await saved(),second);

  // Grade the next attempt using the board's JS bridge. A single answered
  // miss and all skipped positions still belong to the same wrong filter.
  await $('[data-again]').tap();
  await p.waitForFunction(()=>window.ticket);
  const scope=await p.evaluate(async()=>{
    const send=(op,data)=>window.yuStudyPadDispatch(window.ticket,op,data);
    const {scope}=JSON.parse(await send('open',{}));
    await send('mark',{scope,n:1,mark:{choice:4,doubt:true,blue:false}});
    const {wrong}=JSON.parse(await send('grade',{scope,answers:[4,...Array(24).fill(0)],minutes:11}));
    if(wrong.length!==25)throw Error('Missing wrong positions');
    await send('leave',{scope,action:'paper'});
    return scope;
  });
  await $('#sheet-score').filter({hasText:'0 / 25 · 0점 · 오답 25 (미응답 24 포함)'}).waitFor();
  assert.equal(await $('#sheet-attempt').inputValue(),scope);
  const zero=await saved();
  await go.tap();
  await $('.review-mark').filter({hasText:'오답'}).waitFor();
  await $('[data-review-filter="wrong"]').tap();
  assert.equal(await serial.locator('option').count(),25);
  await $('[data-review-next]').tap();
  assert.equal(await $('.review-mark').innerText(),'미응답');
  assert.match(await $('#mock-answers [aria-current]').getAttribute('aria-label'),/국어 2번.*미응답/);
  await $('[data-review-back]').tap();
  await returned(scope);
  assert.deepEqual(await saved(),zero);
  assert.deepEqual(errors,[]);
  console.log(engine,'passed editions, repeated taps, bookmark, finish, focus, grading, Escape and all wrong positions');
}finally{await ctx.close()}
