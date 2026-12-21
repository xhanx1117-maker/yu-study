import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';

// A synthetic five-choice note on an isolated origin. No exam or guide file
// is required and no real explanation is included in the fixture.
export async function checkOptionGuides(page,origin,pdf){
  const hash='058b7b6e212b90812bb54d46d73969f8'+'0'.repeat(32);
  const options=[1,2,3,4,5].map(number=>({number,reason:'가상 선지 '+number,ox:'O'}));
  const payload=['yu.option.v1','행정법','',hash,3,options.map(o=>[o.number,o.ox,o.reason])];
  const key=createHash('sha256').update(JSON.stringify(payload)).digest('hex').slice(0,32);
  await page.goto(origin+'/seed.html');
  const url=origin+'/proof-src/option-guide-pins.js';
  await page.route(url,r=>r.fulfill({contentType:'text/javascript',body:'export default {"'+key+'":"68a 68b/76b 76a - 68b"};'}));
  await page.evaluate(async({hash,options})=>{
    const base=document.createElement('base');
    base.href='/yu-study/';document.head.append(base);
    const {initial}=await import('/proof-src/model.js');
    const {bindOptionGuides}=await import('/proof-src/option-guide-ui.js');
    const {readingHtml}=await import('/proof-src/question-reading.js');
    const s=initial();
    s.books=[{id:'law',title:'연습',subject:'행정법',themes:[
      {number:'68',id:'AL-68',title:'행정심판'},{number:'76',id:'AL-76',title:'정보공개'}]}];
    const doc={subject:'행정법',hash,id:'example',count:25};
    const note={kind:'explanation',localPaperHash:hash,questionIds:['example#3'],title:'연습',options};
    const row={doc,number:3,serial:15,notes:[note]};
    document.body.innerHTML='<button id="outside">밖</button><section></section>';
    const box=document.querySelector('section');
    box.innerHTML=readingHtml({},[note],'');
    const button=document.createElement('button');
    button.className='ox-bookmark';button.textContent='OX';
    button.onclick=e=>{e.stopPropagation();button.textContent='ON'};
    box.querySelector('li[data-option="1"]').append(button);
    await bindOptionGuides(box,s,row);
    await bindOptionGuides(box,s,row);
  },{hash,options});
  const button=n=>page.locator('li[data-option="'+n+'"] .option-toggle');
  const shown=page.locator('.option-pages');
  const labels=()=>page.locator('[data-option-guide]').evaluateAll(bs=>bs.map(b=>b.dataset.optionGuide+'/'+b.dataset.page));
  assert.equal(await page.locator('.option-hint').count(),1);
  assert.equal(await button(4).count(),0);
  await button(1).tap();
  assert.deepEqual(await labels(),['AL-68/57']);
  await button(2).tap();
  assert.equal(await button(1).getAttribute('aria-expanded'),'false');
  assert.deepEqual(await labels(),['AL-68/58','AL-76/69']);
  await page.locator('[data-option-guide="AL-76"]').tap();
  await page.locator('.paper-connect [data-link-books]').waitFor();
  assert.match(await page.locator('.paper-connect').innerText(),/69쪽/);
  await page.locator('.paper-close').tap();
  await page.locator('.paper-layer').waitFor({state:'detached'});
  assert.equal(await shown.count(),1);
  await button(2).tap();
  assert.equal(await shown.count(),0);
  await page.locator('li[data-option="5"] .option-verdict').tap();
  assert.deepEqual(await labels(),['AL-68/58']);
  await page.locator('#outside').tap();
  assert.equal(await shown.count(),0);
  await button(1).tap();await page.locator('.ox-bookmark').tap();
  assert.equal(await page.locator('.ox-bookmark').innerText(),'ON');
  assert.equal(await shown.count(),0);
  await button(3).press('Enter');await page.keyboard.press('Escape');
  assert.equal(await shown.count(),0);
  await button(2).tap();await page.locator('.reading-options summary').tap();
  await shown.waitFor({state:'detached'});
  await page.unroute(url);

  // Exercise the real PDF.js worker with a small, generated one-page book.
  // Every dialog must release its canvas before the next one reuses the worker.
  const workers=[];
  const track=w=>{if(w.url().endsWith('/pdf.worker.min.mjs'))workers.push(w)};
  page.on('worker',track);
  try{
    const closed=await page.evaluate(async bytes=>{
      const {paperLayer,displayPaper}=await import('/proof-src/paper-layer.js');
      const file=new Blob([new Uint8Array(bytes)],{type:'application/pdf'});
      const sample=[[1000,1800,4200,2000],[2300,2100,4200,2300]];
      const ensure=(ok,msg)=>{if(!ok)throw Error(msg)};
      const sizes=[];
      for(let i=0;i<3;i++){
        const view=paperLayer('연습');
        const focus=i===0?{pages:new Map([[1,sample]])}:i===1?{page:1,choices:[sample,sample.slice(1),sample]}:undefined;
        await displayPaper(view,file,{start:1,total:1,guide:true,focus});
        const canvas=view.main.querySelector('canvas[aria-label="1쪽"]');
        if(!canvas?.width)throw Error(view.main.innerText);
        const count=()=>view.main.querySelectorAll('.paper-ink i').length;
        const marker=view.controls.querySelector('.paper-marker');
        if(i===0){
          ensure(count()===2&&marker.getAttribute('aria-pressed')==='true','missing ink');
          marker.click();
          ensure(count()===0&&marker.getAttribute('aria-pressed')==='false','clear ink');
          marker.click();
          ensure(count()===2&&view.main.querySelector('canvas')===canvas,'unexpected document reload');
        }else if(i===1){
          const actions=view.footer.querySelectorAll('.paper-stages button');
          ensure(count()===0&&actions.length===3&&marker.hidden,'must wait for a stage');
          actions[0].click();ensure(count()===2,'first stage');
          actions[1].click();ensure(count()===1&&actions[0].getAttribute('aria-pressed')==='false','switch stages');
          actions[1].click();ensure(count()===0,'toggle off');
        }else ensure(count()===0&&!marker,'mark leaked to another dialog');
        const finished=new Promise(r=>view.panel.addEventListener('close',r,{once:true}));
        view.close();await finished;
        ensure(count()===0,'marks must be cleared on close');
        sizes.push([canvas.width,canvas.height,view.panel.isConnected]);
      }
      window.dispatchEvent(new Event('pagehide'));
      return sizes;
    },[...pdf]);
    assert.deepEqual(closed,Array.from({length:3},()=>[0,0,false]));
    assert.ok(workers.length<=1,'Repeated guide opens should share one PDF worker');
  }finally{page.off('worker',track)}
}
