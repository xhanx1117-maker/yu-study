import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {chromium,webkit} from 'playwright';
import {testServer} from '../scripts/test-server.mjs';

const engine=process.env.YU_TEST_ENGINE==='webkit'?webkit:chromium;
const executablePath=engine===chromium?process.env.YU_BROWSER:undefined;
const skip=!executablePath&&!existsSync(engine.executablePath())&&'Install Playwright WebKit or set YU_BROWSER to Chrome';

test('iPad guide proxies preserve only the selected option’s matching page and highlight',{skip},async t=>{
  const server=testServer({sourceModules:true});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  const origin='http://127.0.0.1:'+server.address().port;
  const browser=await engine.launch({executablePath});
  t.after(()=>browser.close());
  const page=await browser.newPage({hasTouch:true,locale:'ko-KR'});
  page.setDefaultTimeout(5000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  // Synthetic anchors and an in-memory book. Keep the real reader, tap
  // handlers, topic selection and focus calculation up to the PDF renderer.
  const fixtures={
    'choice-index':"export * from './choice-index.js?real';export const verifiedPages=(_,row)=>row.pages",
    db:"export * from './db.js?real';export const get=async store=>store==='files'?new Blob():undefined",
    'guide-option-markers':"export const options={sample:'0/4/1 1 - 2',admin:'3 - - -'}",
    'guide-notelines':`export const lines=[['AL-68',58,[1,2,3,4]],['AL-52',41,[5,6,7,8]],
      ['AL-68',58,[9,10,11,12]],['PA-145',49,[13,14,15,16]],['AL-68',57,[17,18,19,20]]]`,
    'paper-layer':`export * from './paper-layer.js?real';
      export function displayPaper(layer,file,{start,focus}){
        window.results.push([start,focus?.pages.get(start)??null]);
      }`
  };
  await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin!==origin)return route.abort();
    const key=url.pathname.match(/^\/proof-src\/([a-z-]+)\.js$/)?.[1];
    if(!url.search&&Object.hasOwn(fixtures,key))return route.fulfill({contentType:'text/javascript',body:fixtures[key]});
    return route.continue();
  });
  await page.goto(origin+'/yu-study/proof.html');
  await page.evaluate(async()=>{
    window.webkit??={};
    window.webkit.messageHandlers={yuPad:{postMessage:async()=>{}}};
    const {createPadReview}=await import('/proof-src/ipad-review.js');
    const reader=createPadReview('test');
    window.results=[];
    const source=(number,admin)=>{
      const doc={subject:admin?'행정학':'행정법',id:admin?'admin':'sample',title:'Test',count:2};
      const topics=(admin?[145,144]:[68,52,75]).map(i=>({
        id:(admin?'PA-':'AL-')+i,subject:doc.subject,title:'Test '+i,number:String(i)}));
      const options=[1,2,3,4].map(number=>({number,ox:'O',reason:'Test '+number}));
      const link=(i,start,index)=>({...topics[i],start,end:start,optionRef:{key:doc.id,index}});
      const pages=admin?[[link(0,49,0)],[],[],[]]:[[link(0,58,0),link(0,57,0),link(1,41,0)],
        [link(1,41,1)],[link(0,58,2)],[link(0,58,3)]];
      return {archive:{documents:[doc]},mark:{},row:{doc,number,topics,pages,text:'Test',
        answer:{answer:'1'},notes:[{title:'Test',body:'Test',options}]}};
    };
    window.read=(n,admin=false)=>reader.open(n,number=>source(number,admin));
    window.normal=async()=>{
      reader.hide();
      const {showRow}=await import('/proof-src/reading-page.js');
      const {archive,row}=source(1,false);
      const dialog=document.createElement('dialog');
      dialog.innerHTML='<div class="review-page"><div class="review-problem"></div><div class="review-solution"></div></div>';
      document.body.append(dialog);
      dialog.showModal();
      await showRow(dialog.querySelector('.review-problem'),dialog.querySelector('.review-solution'),row,new Map(),
        {serial:1,label:'1번',mark:'오답'},null,{tab:'choices',signal:new AbortController().signal},archive,2);
    };
    await window.read(1);
  });
  const first='.pad-links .pad-guide span:first-child';
  const more='.pad-more',other='.pad-related .pad-guide';
  const tap=selector=>page.locator(selector).tap();
  const pick=n=>tap('[data-option="'+n+'"] .option-toggle');
  const selected=()=>page.locator('.option-toggle[aria-expanded=true]').count();
  async function open(touch,answer){
    await touch();
    await page.waitForFunction(()=>window.results.length>0);
    assert.deepEqual(await page.evaluate(()=>window.results.splice(0)),[answer]);
    await tap('.paper-layer[open] .paper-close');
  }
  await tap('[data-lesson="choices"]');
  await pick(1);
  await open(()=>tap('.option-page[data-page="58"]'),[58,[[1,2,3,4]]]);
  await open(()=>tap(first),[58,[[1,2,3,4]]]);
  await open(()=>tap('.option-page[data-page="57"]'),[57,[[17,18,19,20]]]);
  await open(()=>tap(first),[57,[[17,18,19,20]]]);
  await tap(more);
  await open(()=>page.locator(other).first().tap(),[41,[[5,6,7,8]]]);
  await open(()=>tap(first),[57,[[17,18,19,20]]]);
  await pick(1);
  await pick(1);
  await open(()=>tap(first),[58,[[1,2,3,4]]]);
  await pick(2);
  await tap(more);
  assert.equal(await selected(),1);
  await page.keyboard.press('Escape');
  assert.equal(await selected(),1);
  await tap(more);
  await open(()=>page.locator(other).first().tap(),[41,[[5,6,7,8]]]);
  await tap(more);
  await open(()=>page.locator(other).last().tap(),[65,null]);
  assert.equal(await selected(),0);
  await pick(3);
  await open(()=>tap(first),[58,null]);
  assert.equal(await selected(),1);
  await pick(4);
  await open(()=>tap(first),[58,[[9,10,11,12]]]);
  await pick(4);
  await open(()=>tap(first),[57,null]);
  await pick(1);
  await tap('[data-larger]');
  assert.equal(await selected(),0);
  await pick(1);
  await page.evaluate(()=>window.read(2));
  await open(()=>tap(first),[57,null]);
  // Two distinct topics share the same printed page. Never transfer a
  // highlight just because the page number matches.
  await page.evaluate(()=>window.read(1,true));
  await pick(1);
  await open(()=>tap(first),[49,[[13,14,15,16]]]);
  await tap(more);
  await open(()=>tap(other),[49,null]);
  assert.equal(await selected(),0);
  // Shared by the full reader and wrong-answer review. Opening the menu
  // after the pick must work exactly like opening it beforehand.
  await page.evaluate(()=>window.normal());
  const main='.guide-links > .guide-jump',summary='.guide-links summary';
  const related='.guide-jump[data-guide="AL-52"]';
  await pick(1);
  await open(()=>tap('.option-page[data-page="57"]'),[57,[[17,18,19,20]]]);
  await open(()=>tap(main),[57,[[17,18,19,20]]]);
  await tap(summary);
  assert.equal(await selected(),1);
  await open(()=>tap(related),[41,[[5,6,7,8]]]);
  await open(()=>tap(main),[57,[[17,18,19,20]]]);
  await pick(2);
  await open(()=>tap(related),[41,[[5,6,7,8]]]);
  await open(()=>tap(main),[57,null]);
  assert.equal(await selected(),0);
  assert.deepEqual(errors,[]);
});
