// Measure a visible character, not just scrollTop. Use the app's split and stacked layouts.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {pdfGuidePosition} from '../src/pdf-guide-pins.js';

const engine=process.env.YU_ENGINE==='webkit'?'webkit':'chromium';
const src=resolve(process.env.YU_TEST_SOURCE||'src');
const doc={id:'reading',subject:'행정법',count:20,title:'연습'};
const catalog=readFileSync(resolve(src,'pdf-guide-pins.js'),'utf8');
doc.hash=[...catalog.matchAll(/\['([0-9a-f]{32})',\['행정법'/gu)].map(m=>m[1]+'0'.repeat(32))
  .find(hash=>pdfGuidePosition({...doc,hash},3));
assert(doc.hash);
const stamp=text=>createHash('sha256').update(text).digest('hex').slice(0,32);
const css=readFileSync('index.html','utf8').match(/<link rel="stylesheet" href="\.\/src\/[\w-]+\.css">/g).join('');
const browser=await createRequire(import.meta.url)('playwright')[engine].launch({executablePath:process.env.YU_BROWSER});
try{
  for(const wide of [true,false])for(const [cell,pages] of [['52b',['41']],['52a/52b',['40','41']],['-',[]]]){
    const viewport=wide?{width:1194,height:834}:{width:834,height:1194};
    const p=await browser.newPage({hasTouch:true,locale:'ko-KR',viewport});
    p.setDefaultTimeout(6000);
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    const origin='https://reading.invalid';
    const pins=Promise.withResolvers(),ink=Promise.withResolvers();
    await p.route('**/*',async r=>{
      const url=new URL(r.request().url());
      if(url.origin!==origin)return r.abort();
      if(url.pathname==='/')return r.fulfill({contentType:'text/html',body:'<!doctype html><html lang="ko">'+css+
        '<body class="mock-reading"><div class="review-page" style="height:80vh">'+
        '<div class="review-problem"></div><div class="review-solution"></div></div></body></html>'});
      const file=url.pathname.match(/^\/src\/([\w-]+\.(?:js|css))$/)?.[1];
      if(!file)return r.abort();
      const gate=file==='option-guide-pins.js'?pins:file==='choice-ink-index.js'?ink:null;
      if(gate)return r.fulfill({contentType:'text/javascript',body:'export default '+JSON.stringify(await gate.promise)});
      return r.fulfill({path:resolve(src,file)});
    });
    await p.goto(origin);
    const key=await p.evaluate(async doc=>{
      const {showRow}=await import('/src/reading-page.js');
      const {optionIdentity}=await import('/src/option-guides.js');
      const archive=(await import('/src/model.js')).initial();
      archive.documents.push(doc);
      archive.books.push({id:'law',title:'연습',subject:doc.subject,themes:[{number:52,id:'AL-52',title:'근거'}]});
      const options=[1,2,3,4].map(number=>({number,ox:number===3?'O':'X',
        reason:number===4?'읽고 있던 문장의 위치를 비교합니다. '.repeat(420):'근거 '+number}));
      const note={kind:'explanation',title:'연습',body:'풀이',localPaperHash:doc.hash,questionIds:['reading#3'],options};
      const row={doc,number:3,notes:[note],parts:['','연습','','가','나','다','라'],answer:{answer:'3'}};
      const saved=JSON.stringify(archive);
      const job=showRow(document.querySelector('.review-problem'),document.querySelector('.review-solution'),
        row,new Map(),{serial:3,label:'3번',mark:'오답'},null,{tab:'core'},archive,1);
      window.settled=async()=>{await job;return saved===JSON.stringify(archive)};
      return optionIdentity(row,note);
    },doc);
    assert(key);
    const left=p.locator('.question-read li[value="2"]');
    await left.tap();
    assert.equal(await left.getAttribute('aria-pressed'),'true');
    const measure=()=>p.evaluate(async()=>{
      await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
      return window.position();
    });
    await p.evaluate(async wide=>{
      await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
      await Promise.allSettled(document.getAnimations().filter(a=>a.effect.getTiming().iterations!==Infinity)
        .map(a=>a.finished));
      const pane=document.querySelector(wide?'.review-solution':'.review-page');
      const current=()=>document.querySelector('[data-option="4"] .option-content button span').firstChild;
      const node=current(),range=new Range();
      range.setStart(node,2200);range.setEnd(node,2201);
      const frame=pane.getBoundingClientRect();
      pane.scrollTop+=range.getBoundingClientRect().y-frame.y-frame.height/2;
      window.position=()=>{
        const {x,y,bottom}=range.getBoundingClientRect();
        return {x,y,top:pane.scrollTop,visible:node===current()&&y>frame.y&&bottom<frame.bottom};
      };
    },wide);
    const before=await measure();
    assert(before.visible&&before.top>300);
    pins.resolve({[key]:'- '+cell+' - -'});
    assert(await p.evaluate(()=>window.settled()));
    const linked=await measure();
    assert.deepEqual(await p.locator('.option-page').evaluateAll(bs=>bs.map(b=>b.dataset.page)),pages);
    ink.resolve({[key+'2']:[stamp('나'),[0,1],[0,2],stamp('근거2')]});
    await p.locator('.read-basis').waitFor({state:'attached'});
    const marked=await measure();
    console.log(engine,wide?'split':'stack',cell,before,linked,marked);
    for(const pos of [linked,marked]){
      assert(pos.visible&&Math.abs(pos.y-before.y)<=2&&Math.abs(pos.x-before.x)<=2);
      if(pages.length===1)assert.equal(pos.top,before.top);
    }
    assert.equal(await left.getAttribute('aria-pressed'),'true');
    assert.equal(await p.locator('.read-error').textContent(),'나');
    assert.equal(await p.locator('.option-pages').count(),Number(!!pages.length));
    assert.deepEqual(errors,[]);
    await p.close();
  }
}finally{
  await browser.close();
}
