// Hold only the local original resolver. Exercise real paper reads, timer, draft writes and UI.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import path from 'node:path';

const require=createRequire(import.meta.url);
const engine=process.env.YU_ENGINE==='webkit'?'webkit':'chromium';
const ctx=await require('playwright')[engine].launchPersistentContext('',{
  executablePath:process.env.YU_BROWSER,hasTouch:true,locale:'ko-KR',viewport:{width:834,height:1194},
  reducedMotion:'reduce',serviceWorkers:'block'});
const origin='https://first-pick.invalid',errors=[];
let release;
const wait=new Promise(resolve=>{release=resolve});
try{
  await ctx.route('**/*',async route=>{
    const {origin:host,pathname:file}=new URL(route.request().url());
    if(host!==origin)return route.abort();
    if(file==='/')return route.fulfill({path:'index.html',contentType:'text/html'});
    if(file==='/src/reading-origin.js')await wait;
    if(/^\/src\/[\w-]+\.(js|css)$/.test(file))return route.fulfill({path:'.'+file,
      contentType:file.endsWith('css')?'text/css':'text/javascript'});
    if(/^\/vendor\/pdf(\.worker)?\.min\.mjs$/.test(file))return route.fulfill({
      path:require.resolve('pdfjs-dist/legacy/build/'+path.basename(file)),contentType:'text/javascript'});
    return route.fulfill({status:404,body:''});
  });
  const p=await ctx.newPage(),$=s=>p.locator('#run '+s);
  p.setDefaultTimeout(7500);
  p.on('pageerror',e=>errors.push(e.message));
  await p.goto(origin);
  await p.getByText('자료실',{exact:true}).first().waitFor();
  const pdf=await require('pdf-lib').PDFDocument.create();
  pdf.addPage().drawText('Synthetic practice');
  await p.evaluate(async bytes=>{
    const {savePdf}=await import('/src/import-pdf.js'),{change,state,get}=await import('/src/db.js');
    const {practiceRun}=await import('/src/topic-practice-run.js'),{practiceDraft}=await import('/src/topic-practice.js');
    const {readDrills}=await import('/src/drill-preflight.js'),{draftStorageKey}=await import('/src/ink-records.js');
    const title='합성 연습',subject='국어',file=new File([Uint8Array.from(bytes)],title+'.pdf',{type:'application/pdf'});
    const doc=await savePdf(file,{title,subject,type:'모의고사',count:3,scanned:true,tags:'',year:'',exam:''},
      {signal:new AbortController().signal,onProgress(){}});
    const refs=[1,2,3].map(number=>({doc,number}));
    await change(s=>{
      for(const {number} of refs)s.questions.push({id:doc+'#'+number,doc,number,regions:[],secondary:[],
        status:'미복습',memo:'',text:'연습 원문 '+number+'번',solution:{answer:'2',text:'연습 해설'}});
    });
    const archive=await state(),[{items}]=await readDrills(archive,[refs],{origin:'next'});
    // A conflicting key must leave the third question locked.
    items[2]={...items[2],answers:[1]};
    const host=document.createElement('section');
    host.id='run';host.className='tp study-drill';document.querySelector('#app').append(host);
    let run,draft;
    window.start=()=>{
      run?.teardown();host.replaceChildren();
      draft={...practiceDraft(subject,items),origin:'next',marks:{1:{choice:4},2:{choice:2,doubt:true}}};
      run=practiceRun(host,archive,items,draft,{});
      return draft.token;
    };
    window.readMarks=async token=>{
      await run.flushed();
      return (await get('meta',draftStorageKey({origin:'next',token})))?.marks;
    };
  },Array.from(await pdf.save()));
  const pick=$('[data-bar] [data-pick="3"]'),flag=$('[data-doubt]');
  const marks=token=>p.evaluate(t=>window.readMarks(t),token);
  const point=async b=>{const {x,y,width,height}=await b.boundingBox();return [x+width/2,y+height/2]};
  const blocked=async()=>{
    assert.ok(await pick.isDisabled());
    assert.ok(await flag.isDisabled());
    const xy=await point(pick);
    await p.touchscreen.tap(...xy);await p.touchscreen.tap(...xy);
    await p.touchscreen.tap(...await point(flag));
    await p.keyboard.press('3');await p.keyboard.press('d');
  };
  const loading=()=>$('.tp-problem').filter({hasText:'원문을 불러오는 중'}).waitFor();
  const ready=n=>$('.tp-problem').filter({hasText:'연습 원문 '+n+'번'}).waitFor();
  const first=await p.evaluate(()=>window.start());
  await loading();await blocked();
  await $('[data-next]').tap();await loading();await blocked();
  assert.equal(await $('[data-bar] [aria-pressed=true]').innerText(),'4');
  assert.equal(await marks(first),undefined);

  // An earlier completion must not unlock or alter a different run.
  const second=await p.evaluate(()=>window.start());
  assert.notEqual(second,first);
  await loading();await blocked();
  await p.mouse.move(...await point(pick));await p.mouse.down();
  release();await ready(1);await p.mouse.up();
  assert.equal(await marks(first),undefined);
  assert.equal(await marks(second),undefined);
  assert.equal(await $('[data-count]').innerText(),'2 / 3 응답');
  assert.ok(await pick.isEnabled());
  await pick.tap();
  assert.deepEqual(await marks(second),{0:{choice:3},1:{choice:4},2:{choice:2,doubt:true}});

  await p.mouse.move(...await point(pick));await p.mouse.down();
  await $('[data-next]').evaluate(b=>b.click());await ready(2);await p.mouse.up();
  assert.equal(await $('[data-bar] [aria-pressed=true]').innerText(),'4');
  await $('[data-next]').tap();
  await $('.tp-problem').filter({hasText:'정답이 바뀌었어요'}).waitFor();
  await blocked();
  assert.equal(await flag.getAttribute('aria-pressed'),'true');
  assert.deepEqual(await marks(second),{0:{choice:3},1:{choice:4},2:{choice:2,doubt:true}});
  await $('[data-prev]').tap();await ready(2);await p.keyboard.press('1');
  assert.deepEqual(await marks(second),{0:{choice:3},1:{choice:1},2:{choice:2,doubt:true}});
  assert.equal(await marks(first),undefined);
  assert.deepEqual(errors,[]);
  console.log(engine,'passed pending controls, repeated touch, cross-run and held presses, failed read and single ready input');
}finally{
  release();await ctx.close();
}
