import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,mkdir} from 'node:fs/promises';
import path from 'node:path';
import {chromium,webkit} from 'playwright';
import {testServer} from './test-server.mjs';
import {themeFixture} from './theme-fixture.mjs';

// Decode the unique colored square printed inside each synthetic source question.
// This verifies the literal PDF pages independently of their database mapping.
async function readPrintedPages(key){
  const {get}=await import('/proof-src/db.js'),{openPdf}=await import('/proof-src/pdf.js');
  const pdf=await openPdf(await get('files',key)),years=['2023','2025','2026'];
  const questions=[];
  try{
    for(let n=1;n<=pdf.numPages;n++){
      const p=await pdf.getPage(n),view=p.getViewport({scale:1}),canvas=document.createElement('canvas');
      canvas.width=Math.ceil(view.width);canvas.height=Math.ceil(view.height);
      const ctx=canvas.getContext('2d',{willReadFrequently:true});await p.render({canvasContext:ctx,viewport:view}).promise;
      const {data}=ctx.getImageData(0,0,canvas.width,canvas.height),markers=new Map();
      for(let y=0;y<canvas.height;y+=2)for(let x=0;x<canvas.width;x+=2){
        const i=(y*canvas.width+x)*4;
        if(Math.abs(data[i+2]-128)>1)continue;
        const year=Math.round((data[i]-32)/48),number=Math.round((data[i+1]-20)/8);
        if(year<0||year>=years.length||number<1||number>25||Math.abs(data[i]-(32+year*48))>1||Math.abs(data[i+1]-(20+number*8))>1)continue;
        const id=years[year]+'#'+number,mark=markers.get(id)||{id,x,y,count:0};mark.count++;markers.set(id,mark);
      }
      questions.push(...[...markers.values()].filter(m=>m.count>=6).sort((a,b)=>Number(a.x>=canvas.width/2)-Number(b.x>=canvas.width/2)||a.y-b.y).map(m=>m.id));
      p.cleanup();canvas.width=canvas.height=1;
    }
    return {questions,pages:pdf.numPages};
  }finally{await pdf.destroy()}
}

const {s,assets}=await themeFixture(),server=testServer({sourceModules:true});await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port,isWebKit=process.env.YU_TEST_ENGINE==='webkit';
let context,page;
try{
  context=await (isWebKit?webkit:chromium).launchPersistentContext('',{headless:true,acceptDownloads:true,hasTouch:true,viewport:{width:390,height:844},...(!isWebKit&&{executablePath:process.env.YU_BROWSER})});
  page=await context.newPage();page.setDefaultTimeout(20000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin+'/yu-study/proof.html');
  await page.evaluate(async({s,assets})=>{
    const {change}=await import('/proof-src/db.js');await change(()=>s,assets.map(a=>[a.key,new Blob([Uint8Array.from(a.data)],{type:a.type})]),true);
  },{s,assets});
  await page.goto(origin+'/yu-study/');
  const button=selector=>page.locator(selector),close=()=>button('#modal form button').click();
  const total=(n,m)=>page.waitForFunction(([n,m])=>document.querySelector('#collect-total')?.textContent==='조건에 맞는 문항 '+n+'개 / 선택 '+m+'개',[n,m]);
  const input=async(id,value)=>{await button(id).fill(value);await button(id).blur()};
  const current=()=>page.evaluate(async()=>(await import('/proof-src/db.js')).state());
  const capture=async(label)=>{if(!process.env.YU_CAPTURE_DIR)return;await mkdir(process.env.YU_CAPTURE_DIR,{recursive:true});await page.screenshot({path:path.join(process.env.YU_CAPTURE_DIR,label+'.png'),animations:'disabled'})};
  await button('#home-target').waitFor();assert.match(await button('#home-target').innerText(),/날짜 설정/);
  await button('#home-target').click();await button('#target-name').fill('가상 국가직 9급');await button('#target-day').fill('2027-04-03');
  await page.locator('#modal details summary').click();await button('#target-second-name').fill('가상 지방직');await button('#target-second-day').fill('2027-06-19');
  await button('#target-save').click();await page.waitForFunction(()=>document.querySelector('#home-target')?.textContent.includes('가상 지방직'));
  const waking=await context.newPage();await waking.clock.install({time:new Date('2027-04-02T14:58:00Z')});
  await waking.goto(origin+'/yu-study/');await waking.locator('#home-target').getByText('D−1',{exact:true}).waitFor();
  await waking.clock.fastForward(121000);await waking.locator('#home-target').getByText('D-day',{exact:true}).waitFor();
  await waking.clock.setSystemTime(new Date('2027-04-03T16:00:00Z'));await waking.evaluate(()=>window.dispatchEvent(new Event('pageshow')));
  await waking.locator('#home-target').getByText('D+1',{exact:true}).waitFor();await waking.close();
  for(const mode of ['light','dark']){
    await page.evaluate(mode=>localStorage.setItem('yu-study:appearance',mode),mode);await page.reload();
    for(const [width,height] of [[390,844],[844,390],[820,1180],[1180,820]]){
      await page.setViewportSize({width,height});await button('#home-target strong').waitFor();
      assert.ok(await page.evaluate(()=>{
        const b=document.querySelector('#home-target').getBoundingClientRect(),box=document.querySelector('.home-overview').getBoundingClientRect();
        const date=document.querySelector('[data-home-date]').getBoundingClientRect();
        return b.width>=44&&b.height>=44&&b.right<=box.right+1&&b.x>=date.right-1&&b.x>=0&&b.right<=innerWidth&&document.documentElement.scrollWidth<=innerWidth;
      }),'home target fits '+width+' '+mode);
      if(height>width)await capture('target-'+mode+'-'+width);
    }
  }
  await page.setViewportSize({width:390,height:844});await button('#home-mock').click();await total(78,0);
  await button('#collect-available').click();await total(78,77);await button('#collect-clear').click();await total(78,0);
  const options=page.locator('details').filter({has:button('#collect-collapse')}),presets=page.locator('details').filter({has:button('#preset-save')});
  await button('#collect-book').selectOption('law-book');await input('#collect-from','2023');await input('#collect-to','2026');
  await button('#theme-picker > summary').click();
  await button('#theme-query').fill('02');await page.waitForFunction(()=>document.querySelectorAll('[data-theme]').length===1);
  assert.equal(await button('[data-theme]').getAttribute('data-theme'),'law-2');await button('#theme-query').fill('');await button('[data-theme="law-1"]').waitFor();
  for(const id of ['law-1','law-2','law-3'])await button('[data-theme="'+id+'"]').check();
  await button('#theme-picker > summary').click();await total(75,0);assert.equal(await button('#collect-list article').count(),30);
  await button('#collect-all').click();await total(75,75);await button('#collect-pager [data-page="1"]').click();
  const page2=await button('#collect-list article').first().getAttribute('data-result-id');await button('#collect-list [data-preview]').first().click();
  assert.equal(await page.locator('#modal details[open]').count(),0);await button('[data-crop]').click();await button('[data-original] canvas').waitFor();
  await close();assert.equal(await button('#collect-list article').first().getAttribute('data-result-id'),page2);
  await button('#collect-list [data-check]').first().uncheck();await total(75,74);await button('#collect-only').click();await total(75,74);await button('#collect-only').click();
  await button('[data-workspace="mock"]').click();await input('#collect-count','90');await button('#collect-sample').click();await total(75,75);assert.match(await button('#sample-feedback').innerText(),/15문항 부족/);
  await input('#collect-count','9');await button('#collect-sample').click();await total(75,9);await button('#collect-only').click();
  const prev=await button('#collect-list [data-check]').first().getAttribute('data-check');await button('#collect-list [data-swap]').first().click();assert.notEqual(await button('#collect-list [data-check]').first().getAttribute('data-check'),prev);
  await button('#collect-only').click();await button('[data-workspace="all"]').click();await total(75,9);
  await options.locator(':scope > summary').click();await button('#collect-collapse').check();await page.waitForFunction(()=>document.querySelector('#collect-total').textContent.includes('71개 /'));
  await button('#collect-collapse').uncheck();await input('#collect-volume','40');await options.locator(':scope > summary').click();
  await presets.locator(':scope > summary').click();await button('#preset-title').fill('가상 3개 테마');await button('#preset-save').click();
  await page.waitForFunction(()=>document.querySelector('#preset-list').value);await button('#collect-sub').selectOption('행정학');
  await button('#collect-book').selectOption('admin-book');await button('#theme-picker > summary').click();await button('[data-branch="part-1"] > summary').click();
  await button('[data-group="partId"]').click();assert.match(await button('#collect-chips').innerText(),/선택 3개/);
  await button('[data-branch="ch-1"] > summary').click();await button('[data-off="chapterId"][data-id="ch-1"]').click();assert.match(await button('#collect-chips').innerText(),/선택 1개/);
  await button('#preset-load').click();await total(75,0);assert.equal(await button('#collect-from').inputValue(),'2023');
  await presets.locator(':scope > summary').click();if(await button('#theme-picker').getAttribute('open')!==null)await button('#theme-picker > summary').click();
  await button('#collect-query').fill('마지막 가상 선택지');await total(75,0);
  await button('#collect-all').click();await total(75,75);
  for(const [width,height] of [[390,844],[844,390],[820,1180],[1180,820]]){
    await page.setViewportSize({width,height});
    for(const mode of ['light','dark']){
      await page.evaluate(async(mode)=>(await import('/proof-src/interface.js')).useAppearance(mode,false),mode);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'picker fits '+width+' '+mode);
      if(height>width){await page.evaluate(()=>scrollTo(0,0));await capture('themes-'+mode+'-'+width)}
    }
  }
  await button('#collect-confirm').click();assert.match(await button('.plan-ranges').innerText(),/1권 · 40문항/);assert.match(await button('.plan-ranges').innerText(),/2권 · 35문항/);
  await button('#plan-save').click();await button('[data-volume="0"]').waitFor();
  const first=(await current()).collectionPlans[0];assert.equal(first.refs.length,75);const result=[];
  for(const [i,expected] of [40,35].entries()){
    await button('[data-volume="'+i+'"]').click();await button('#make-proof').click();
    await page.waitForFunction(n=>document.querySelector('#print-status')?.textContent.startsWith(n+'문항 · '),expected,{timeout:120000});
    const saved=(await current()).worksheets.find(w=>w.volumeNumber===i+1);
    assert.deepEqual(saved.refs,first.refs.slice(i*40,i*40+expected).map(r=>({doc:r.doc,number:r.number})));
    const checked=await page.evaluate(readPrintedPages,saved.hash);
    assert.deepEqual(checked.questions,saved.refs.map(r=>r.doc.replace('fixture-','')+'#'+r.number));
    const download=page.waitForEvent('download');await button('#pdfsave').click();
    const out=await download;assert.equal(createHash('sha256').update(await readFile(await out.path())).digest('hex'),saved.hash);
    result.push({count:expected,pages:checked.pages});await close();
  }
  await button('[data-volume="0"]').click();for(const n of [2,4])await button('[data-serial="'+n+'"]').click();
  await button('#sheet-partial').click();await page.getByRole('button',{name:/이 회차 오답만 다시 출력/}).waitFor();
  const final=await current(),sheet=final.worksheets.find(w=>w.volumeNumber===1);
  assert.deepEqual(final.events.map(e=>e.q).sort(),[1,3].map(i=>sheet.refs[i].doc+'#'+sheet.refs[i].number).sort());
  assert.equal(sheet.attempts[0].confirmed,false);assert.equal(final.documents.length,s.documents.length);assert.deepEqual(final.books,s.books);
  const again=page.waitForEvent('download');await button('#sheet-pdf').click();assert.equal(createHash('sha256').update(await readFile(await (await again).path())).digest('hex'),sheet.hash);
  await page.getByRole('button',{name:/이 회차 오답만 다시 출력/}).click();await button('#make-proof').click();await page.waitForFunction(()=>document.querySelector('#print-status')?.textContent.startsWith('2문항 · '));
  await page.evaluate(async()=>{
    const {get,state,change}=await import('/proof-src/db.js'),{storeWorksheet}=await import('/proof-src/worksheet-ui.js');
    const archive=await state(),prior=archive.worksheets.find(w=>w.volumeNumber===1),second={...archive.collectionPlans[0],id:'second-plan'};
    await change(v=>{v.collectionPlans.push(second)});
    const id=await storeWorksheet(prior.title,await get('files',prior.hash),prior.refs,{planId:second.id,volumeNumber:1});
    const saved=(await state()).worksheets.find(w=>w.id===id);
    if(id===prior.id||saved.planId!==second.id||saved.hash!==prior.hash)throw Error('Identical PDF bytes must retain independent plan identities.');
  });
  assert.deepEqual(errors,[]);console.log(JSON.stringify({engine:isWebKit?'WebKit':'Chromium',found:75,printed:result,physicalOrder:'75 colored source markers verified',graded:[2,4],presets:true,appearances:2,viewports:4}));
}catch(error){
  if(page)console.error(await page.locator('#notice,#print-status,#collect-progress,#volume-progress,#collect-total').allTextContents());
  throw error;
}finally{await context?.close();server.close()}
