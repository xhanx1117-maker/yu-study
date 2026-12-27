// Tap a visible pair while only the optional notebook data is still in flight.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {testServer} from './test-server.mjs';
import {pdfGuidePosition} from '../src/pdf-guide-pins.js';

const engine=process.env.YU_ENGINE==='webkit'?'webkit':'chromium';
const server=testServer({sourceModules:true});
const doc={id:'demo',subject:'행정법',title:'연습',count:20};
// A public catalog prefix plus a synthetic suffix. No PDF or saved notes.
const pins=readFileSync(new URL('../src/pdf-guide-pins.js',import.meta.url),'utf8');
doc.hash=[...pins.matchAll(/\['([0-9a-f]{32})',\['행정법'/gu)].map(m=>m[1]+'0'.repeat(32))
  .find(hash=>[3,4].every(n=>pdfGuidePosition({...doc,hash},n)));
assert(doc.hash);
const stamp=text=>createHash('sha256').update(text).digest('hex').slice(0,32);
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
let browser;
try{
  browser=await createRequire(import.meta.url)('playwright')[engine].launch({executablePath:process.env.YU_BROWSER});
  for(const action of ['keep','switch','clear','next','close','missing']){
    const p=await browser.newPage({hasTouch:true,locale:'ko-KR'});
    p.setDefaultTimeout(5000);
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    let release;
    const gate=new Promise(resolve=>release=resolve);
    const request=p.waitForRequest('**/proof-src/option-guide-pins.js');
    await p.route('**/proof-src/option-guide-pins.js',async route=>{
      const index=await gate;
      if(action==='missing')return route.abort();
      await route.fulfill({contentType:'application/javascript',body:'export default '+JSON.stringify(index)});
    });
    await p.route('**/proof-src/choice-ink-index.js',async route=>{
      const keys=Object.keys(await gate);
      const ink=Object.fromEntries(keys.map((key,i)=>[key+'2',[stamp('나'),[0,1],[0,2],stamp((3+i)+'번근거2')]]));
      await route.fulfill({contentType:'application/javascript',body:'export default '+JSON.stringify(ink)});
    });
    await p.goto('http://127.0.0.1:'+server.address().port+'/yu-study/proof.html');
    const index=await p.evaluate(async doc=>{
      const {showRow}=await import('/proof-src/reading-page.js');
      const {optionIdentity}=await import('/proof-src/option-guides.js');
      const {initial}=await import('/proof-src/model.js');
      const archive=initial(),keys={},rows={},jobs=[];
      archive.documents.push(doc);
      archive.books.push({id:'law',title:'연습',subject:doc.subject,
        themes:[52,68].map(number=>({number,id:'AL-'+number,title:'근거 '+number}))});
      for(const number of [3,4]){
        const options=[1,2,3,4].map(n=>({number:n,ox:n===3?'O':'X',reason:number+'번 근거 '+n}));
        const note={kind:'explanation',title:'연습',body:'설명',localPaperHash:doc.hash,
          questionIds:[doc.id+'#'+number],options};
        const row=rows[number]={doc,number,notes:[note],parts:['','연습','','가','나','다','라'],answer:{answer:'3'}};
        keys[await optionIdentity(row,note)]=number===3?'- 52b 68b -':'- 52a 68a -';
      }
      document.body.innerHTML='<div class="review-page"><div class="review-problem"></div><div class="review-solution"></div></div>';
      const solution=document.querySelector('.review-solution');
      solution.style.cssText='height:320px;overflow:auto';
      const saved=JSON.stringify(archive);
      window.render=n=>{
        jobs.push(showRow(document.querySelector('.review-problem'),solution,rows[n],new Map(),
          {serial:n,label:n+'번',mark:'오답'},null,{tab:'core'},archive,1));
        const tail=document.createElement('div');
        tail.style.height='1600px';
        solution.append(tail);
      };
      window.finish=async()=>{
        await Promise.all(jobs);
        await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
        return saved===JSON.stringify(archive);
      };
      window.render(3);
      return keys;
    },doc);
    await request;
    const left=n=>p.locator('.question-read li[value="'+n+'"]');
    const right=n=>p.locator('[data-option="'+n+'"] :is(.pair-toggle,.option-toggle)');
    async function paired(n,active,linked=false){
      const el=right(n);
      assert.equal(await left(n).getAttribute('aria-pressed'),String(active),action);
      assert.equal(await el.getAttribute(linked?'aria-expanded':'aria-pressed'),String(active),action);
      assert.equal(await el.getAttribute(linked?'aria-pressed':'aria-expanded'),null);
    }
    if(action==='missing'){
      await p.locator('[data-lesson="choices"]').tap();
      await right(2).tap();
    }else await left(2).tap();
    await paired(2,true);
    if(action==='next'){await p.evaluate(()=>window.render(4));await paired(2,false);await left(2).tap()}
    if(action==='clear')await left(2).tap();
    if(action==='switch')await right(3).tap();
    if(action==='close')await p.locator('.review-page').evaluate(el=>el.remove());
    const active=action==='switch'?3:2;
    let readingPosition;
    if(action!=='close'){
      await paired(2,!['clear','switch'].includes(action));
      await right(active).focus();
      readingPosition=await p.evaluate(async()=>{
        await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
        const box=document.querySelector('.review-solution');
        box.scrollTop=900;
        // Appending a link above the viewport can move scrollTop by its
        // height. Check the actual point the reader was looking at.
        return box.lastElementChild.getBoundingClientRect().top;
      });
    }
    release(index);
    const highlighted=['keep','next','missing'].includes(action);
    if(highlighted)await p.locator('.read-basis').waitFor({state:'attached'});
    assert(await p.evaluate(()=>window.finish()));
    assert.equal(await p.locator('.read-basis').count(),Number(highlighted));
    assert.equal(await p.locator('.read-error').count(),Number(highlighted));
    const pages=await p.locator('.option-page').evaluateAll(list=>list.map(b=>b.dataset.page));
    assert.deepEqual(pages,({keep:['41'],switch:['58'],next:['40']})[action]||[],action);
    if(action!=='close'){
      const y=await p.locator('.review-solution').evaluate(el=>el.lastElementChild.getBoundingClientRect().top);
      assert.equal(y,readingPosition,action);
      assert(await right(active).evaluate(el=>el===document.activeElement));
      await paired(2,!['clear','switch'].includes(action),action!=='missing');
      await paired(3,action==='switch',action!=='missing');
      await p.keyboard.press('Enter');
      await paired(active,action==='clear',action!=='missing');
    }
    assert.deepEqual(errors,[]);
    await p.close();
    console.log(engine,action,'ok');
  }
}finally{
  await browser?.close();
  server.close();
}
