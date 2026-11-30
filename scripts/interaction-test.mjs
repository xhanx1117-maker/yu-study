import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {chromium,webkit} from 'playwright';
import {testServer} from './test-server.mjs';

const engine=process.env.YU_TEST_ENGINE==='webkit'?webkit:chromium;
const server=testServer();await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port+'/yu-study/';
// Offline installation is covered separately. Keep the compositor probe isolated
// from hundreds of first-install cache requests on shared runners.
const ctx=await engine.launchPersistentContext('',{headless:true,serviceWorkers:'block',viewport:{width:390,height:844},hasTouch:true,...(engine===chromium&&{executablePath:process.env.YU_BROWSER})});
const folder=process.env.YU_MOTION_DIR;
try{
  const page=await ctx.newPage();page.setDefaultTimeout(10000);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin);await page.locator('#home-search').waitFor();await page.bringToFront();
  const trace={},midpoints={};
  // Mix valid CSS units as a release minifier can do on different hosts.
  await page.evaluate(()=>{
    const root=document.documentElement.style;
    root.setProperty('--time-route','0.21s');root.setProperty('--time-fold','215ms');root.setProperty('--time-dialog','.24s');
  });
  if(folder)await mkdir(folder,{recursive:true});
  async function sample(name,button,selector,action='click'){
    const run=page.evaluate(async({button,selector,action,name})=>{
      const frames=[],middle=[],time=performance.now();
      const ready=name==='route'?()=>Boolean(document.querySelector('#filters')):
        name==='popup-open'?()=>document.querySelector('#modal').open:null;
      let started=!ready,first=time;
      const q=()=>document.querySelector(selector);
      const node=q(),animate=node.animate;
      function frame(animation=node.getAnimations()[0]){
        const css=getComputedStyle(node),r=node.getBoundingClientRect();
        return {ms:Math.round(performance.now()-time),duration:Number(animation?.effect.getTiming().duration)||0,opacity:+(+css.opacity).toFixed(3),
          y:css.transform==='none'?0:+new DOMMatrixReadOnly(css.transform).m42.toFixed(2),h:+r.height.toFixed(1)};
      }
      // Some headless WebKit platforms skip every JS frame during the first
      // native dialog paint. Also sample the actual element at its midpoint on
      // the real animation, restoring its clock before the next paint.
      node.animate=function(...args){
        const a=animate.apply(this,args),start=a.currentTime,ms=Number(a.effect.getTiming().duration);
        if(ms>0){a.currentTime=ms/2;middle.push(frame(a));a.currentTime=start??0}
        return a;
      };
      try{
        frames.push(frame());if(action==='back')history.back();else document.querySelector(button).click();
        while(started?performance.now()-first<600:performance.now()-time<10000){
          await new Promise(requestAnimationFrame);
          if(!started&&ready()){started=true;first=performance.now()}
          frames.push(frame());
        }
      }finally{delete node.animate}
      return {frames,middle};
    },{button,selector,action,name});
    if(folder&&['popup-open','popup-close','fold-open','route'].includes(name)){
      let n=0;const until=Date.now()+300;
      do{await page.screenshot({path:path.join(folder,name+'-'+String(n++).padStart(2,'0')+'.png')})}while(Date.now()<until);
    }
    const {frames,middle}=await run;trace[name]=frames;midpoints[name]=middle;return frames;
  }
  function report(label,frames){
    return engine.name()+' '+label+' '+JSON.stringify({errors,frames:frames.filter((f,i)=>!i||f.h!==frames[i-1].h||f.opacity!==frames[i-1].opacity||f.y!==frames[i-1].y||f.duration!==frames[i-1].duration)});
  }
  function moved(name,ms,frames,test){
    const matches=f=>Math.abs(f.duration-ms)<1&&test(f);
    if(frames.some(matches))return true;
    const middle=midpoints[name].find(matches);
    const skipped=middle&&frames.some((f,i)=>i>0&&f.ms-frames[i-1].ms>=ms&&
      frames[i-1].ms<=middle.ms+ms&&f.ms>=middle.ms);
    if(skipped)console.log(engine.name()+' '+name+': frame clock skipped the transition; verified the rendered midpoint at '+ms/2+'ms');
    return Boolean(skipped);
  }
  const route=await sample('route','[data-menu="2"]','#app');
  assert.ok(moved('route',210,route,f=>f.opacity>.82&&f.opacity<.999&&f.y>0),report('workspace transition',route));
  const panel=page.locator('#filters'),summary=panel.locator(':scope>summary');
  const height=await panel.evaluate(el=>el.getBoundingClientRect().height);assert.ok(height>=44&&height<=48);
  const opened=await sample('fold-open','#filters>summary','#filters');
  assert.ok(moved('fold-open',215,opened,f=>f.h>height+1&&f.h<opened.at(-1).h-1),report('disclosure height',opened));
  const closed=await sample('fold-close','#filters>summary','#filters');
  assert.ok(closed.some(f=>f.h>height)&&closed.at(-1).h===height);
  await page.evaluate(()=>{const s=document.querySelector('#filters>summary');s.click();s.click();s.click()});
  await page.waitForFunction(()=>document.querySelector('#filters').open&&!document.querySelector('#filters').hasAttribute('data-fold'));
  await summary.focus();await page.keyboard.press('Space');await page.waitForFunction(()=>!document.querySelector('#filters').open);
  async function checkSheet(name,label,frames){
    if(moved(name,240,frames,f=>f.h>0&&f.opacity>.01&&f.opacity<.99&&f.y>0))return;
    const state=await page.locator('#modal').evaluate(d=>({open:d.open,presentation:d.dataset.presentation,visual:d.dataset.visual,
      duration:getComputedStyle(d).getPropertyValue('--time-dialog'),message:document.querySelector('#notice')?.textContent}));
    assert.fail(report(label+' '+JSON.stringify(state),frames));
  }
  const show=await sample('popup-open','#study-log','.modal-panel');
  await checkSheet('popup-open','sheet entrance',show);
  assert.ok(await page.locator('#modal').evaluate(d=>d.open));
  const leave=await sample('popup-close','#modal form button','.modal-panel');
  await checkSheet('popup-close','sheet exit before removal',leave);
  assert.equal(leave.at(-1).h,0);
  const anchors=await page.evaluate(()=>{const b=document.querySelector('#study-log');b.focus();return {y:scrollY,id:document.activeElement.id}});
  await page.locator('#study-log').click();await page.locator('#modal[open]').waitFor();
  await page.goBack();await page.waitForFunction(()=>!document.querySelector('#modal').open);
  assert.equal(await page.locator('#app h1').innerText(),'오답노트');
  assert.ok(Math.abs(await page.evaluate(()=>scrollY)-anchors.y)<=1);
  await page.evaluate(()=>{for(const i of [1,3,0,2])document.querySelector('[data-menu="'+i+'"]').click()});
  await page.waitForFunction(()=>!document.querySelector('#app').inert&&document.querySelector('#filters'));
  assert.equal(await page.locator('nav [aria-current]').getAttribute('data-menu'),'2');
  await page.emulateMedia({reducedMotion:'reduce'});await page.locator('[data-menu="0"]').click();await page.locator('#home-target').waitFor();
  assert.equal(await page.locator('#app').evaluate(el=>el.getAnimations().length),0);
  await page.locator('#home-target').click();await page.locator('#modal[open]').waitFor();
  assert.equal(await page.locator('.modal-panel').evaluate(el=>getComputedStyle(el).transform),'none');
  await page.locator('#target-name').fill('편집 중인 시험');
  page.once('dialog',confirmation=>confirmation.dismiss());await page.keyboard.press('Escape');
  assert.equal(await page.locator('#modal[open] #target-name').inputValue(),'편집 중인 시험');
  page.once('dialog',confirmation=>confirmation.accept());await page.locator('#modal form button').click();
  await page.waitForFunction(()=>!document.querySelector('#modal').open);
  const daily=page.locator('#home-daily-log');await daily.scrollIntoViewIfNeeded();
  const at=await page.evaluate(()=>scrollY);assert.ok(at>0);
  await daily.click();await page.locator('#modal[open]').waitFor();await page.keyboard.press('Escape');
  await page.waitForFunction(()=>!document.querySelector('#modal').open);
  assert.ok(Math.abs(await page.evaluate(()=>scrollY)-at)<=1,'restore a scrolled study page');
  const img=page.locator('#brand-home img');assert.equal(await img.evaluate(el=>el.complete&&el.naturalWidth),96);
  const icons=await page.evaluate(async()=>{
    const m=await (await fetch(document.querySelector('link[rel=manifest]').href)).json();
    const urls=[...m.icons.map(i=>i.src),document.querySelector('link[rel="apple-touch-icon"]').href,document.querySelector('link[rel="icon"]').href];
    return Promise.all(urls.map(async src=>{const i=new Image();i.src=src;await i.decode();return [i.naturalWidth,i.naturalHeight]}));
  });
  assert.deepEqual(icons,[[192,192],[512,512],[180,180],[48,48]]);
  assert.deepEqual(errors,[]);
  if(folder)await writeFile(path.join(folder,'frames.json'),JSON.stringify(trace));
  console.log(engine.name()+' | route, segment navigation, disclosure reversal, native back, modal entry/exit, reduced motion and four install/brand assets passed');
}finally{await ctx.close();await new Promise(r=>server.close(r))}
