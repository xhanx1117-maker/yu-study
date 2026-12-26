import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {chromium,webkit} from 'playwright';
import {seedLibrary} from './compact-fixture.mjs';
import {testServer} from './test-server.mjs';

const engine=process.env.YU_TEST_ENGINE==='webkit'?webkit:chromium;
const server=testServer({sourceModules:true});await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port+'/yu-study/';
// Offline installation is covered separately. Keep the compositor probe isolated
// from hundreds of first-install cache requests on shared runners.
const ctx=await engine.launchPersistentContext('',{headless:true,serviceWorkers:'block',viewport:{width:390,height:844},hasTouch:true,...(engine===chromium&&{executablePath:process.env.YU_BROWSER})});
const folder=process.env.YU_MOTION_DIR;
try{
  const page=await ctx.newPage();page.setDefaultTimeout(10000);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await seedLibrary(page,origin);await page.bringToFront();
  const trace={},midpoints={};
  // Mix valid CSS units as a release minifier can do on different hosts.
  await page.evaluate(()=>{
    const root=document.documentElement.style;
    root.setProperty('--time-route','0.28s');root.setProperty('--time-fold','215ms');root.setProperty('--time-dialog','.24s');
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
        return {ms:Math.round(performance.now()-time),clock:animation?.currentTime??null,duration:Number(animation?.effect.getTiming().duration)||0,opacity:+(+css.opacity).toFixed(3),
          x:css.transform==='none'?0:+new DOMMatrixReadOnly(css.transform).m41.toFixed(2),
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
    const skipped=middle&&frames.some((f,i)=>{
      if(!i)return false;
      const prior=frames[i-1],gap=f.ms-prior.ms;
      if(gap>=ms&&prior.ms<=middle.ms+ms&&f.ms>=middle.ms)return true;
      // The renderer can also skip just the middle of a fast easing curve.
      // Use the actual WAAPI clock to prove the missing frames straddle it.
      return gap>=ms/3&&prior.duration===ms&&f.duration===ms&&
        prior.clock!==null&&prior.clock<ms/2&&f.clock>=ms/2;
    });
    if(skipped)console.log(engine.name()+' '+name+': frame clock skipped the transition; verified the rendered midpoint at '+ms/2+'ms');
    return Boolean(skipped);
  }
  const route=await sample('route','[data-menu="2"]','#app');
  assert.ok(moved('route',280,route,f=>f.opacity>=.94&&f.opacity<.999&&f.x<0),report('directional workspace transition',route));
  const layers=await page.evaluate(async()=>{
    const host=document.querySelector('.tab-outgoing'),app=document.querySelector('#app');
    document.querySelector('[data-menu="0"]').click();
    // Use DOM mutations to observe the handoff before any unusually long frame.
    return new Promise((resolve,reject)=>{
      const timeout=setTimeout(()=>{watch.disconnect();reject(Error('outgoing surface did not settle'))},10000);
      let during;
      const watch=new MutationObserver(()=>{
        if(!host.hidden)during={inert:host.inert,accessible:host.getAttribute('aria-hidden'),ids:document.querySelectorAll('#app').length};
        if(during&&host.hidden){
          clearTimeout(timeout);watch.disconnect();resolve({...during,last:app.dataset.section});
        }
      });
      watch.observe(host,{attributes:true,attributeFilter:['hidden']});
    });
  });
  assert.deepEqual(layers,{inert:true,accessible:'true',ids:1,last:'홈'});
  await page.locator('[data-menu="2"]').click();await page.locator('#filters').waitFor();
  await page.waitForFunction(()=>document.querySelector('.tab-outgoing').hidden&&!document.querySelector('#app').inert);
  const panel=page.locator('#filters'),summary=panel.locator(':scope>summary');
  const height=await panel.evaluate(el=>el.getBoundingClientRect().height);assert.ok(height>=44&&height<=48,'filter control height '+height);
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
  await page.setViewportSize({width:390,height:352});
  const daily=page.locator('#home-daily-log');await daily.evaluate(el=>el.scrollIntoView({block:'center'}));
  const at=await page.evaluate(()=>scrollY);assert.ok(at>0);
  await daily.click();await page.locator('#modal[open]').waitFor();await page.keyboard.press('Escape');
  await page.waitForFunction(()=>!document.querySelector('#modal').open);
  assert.ok(Math.abs(await page.evaluate(()=>scrollY)-at)<=1,'restore a scrolled study page');
  await page.setViewportSize({width:390,height:844});
  const img=page.locator('#brand-home img');assert.equal(await img.evaluate(el=>el.complete&&el.naturalWidth),96);
  const icons=await page.evaluate(async()=>{
    const m=await (await fetch(document.querySelector('link[rel=manifest]').href)).json();
    const urls=[...m.icons.map(i=>i.src),document.querySelector('link[rel="apple-touch-icon"]').href,document.querySelector('link[rel="icon"]').href];
    return Promise.all(urls.map(async src=>{const i=new Image();i.src=src;await i.decode();return [i.naturalWidth,i.naturalHeight]}));
  });
  assert.deepEqual(icons,[[192,192],[512,512],[180,180],[48,48]]);
  await page.emulateMedia({reducedMotion:'no-preference'});
  assert.equal(await page.locator('.subject-shelf,#home-search,#home-query').count(),0);
  assert.equal(await page.locator('.home-actions button').count(),4);
  await page.locator('[data-menu="1"]').click();
  await page.locator('#lib-subjects [data-lib-sub="행정법"]').click();
  await page.locator('#lib-subjects [data-lib-sub="행정법"][aria-pressed="true"]').waitFor();
  await page.locator('#query').fill('국가직');
  await page.locator('[data-card="example"]').waitFor();
  assert.equal(await page.locator('#query').inputValue(),'국가직');
  await page.locator('[data-menu="0"]').click();await page.locator('#home-weak').waitFor();
  await inspectTabGestures(page);
  if(engine===chromium)await nativeTouchGesture(page);
  assert.deepEqual(errors,[]);
  if(folder)await writeFile(path.join(folder,'frames.json'),JSON.stringify(trace));
  console.log(engine.name()+' | directional route, five-tab drag, cancellation, history/scroll restoration, native back, modal/fold motion, reduced motion and install assets passed');
}finally{await ctx.close();await new Promise(r=>server.close(r))}

async function inspectTabGestures(page){
  const settled=i=>page.waitForFunction(i=>!document.querySelector('#app').inert&&
    document.querySelector('nav [aria-current]')?.dataset.menu===String(i),i);
  const click=i=>page.locator('[data-menu="'+i+'"]').click();
  const depth=()=>page.evaluate(()=>history.state.at);
  async function slide(steps,{target='#app',x=150,split=false}={}){
    return page.evaluate(async({steps,target,x,split})=>{
      const main=document.querySelector('#app'),node=document.querySelector(target),frames=[];
      const fire=(type,dx,dy,ended=false)=>{
        const touch={identifier:51,clientX:x+dx,clientY:165+dy};
        const event=new Event(type,{bubbles:true,cancelable:true});
        Object.assign(event,{changedTouches:[touch],touches:ended?[]:[touch]});
        node.dispatchEvent(event);
      };
      fire('touchstart',0,0);
      for(const [dx,dy] of steps){
        fire('touchmove',dx,dy);await new Promise(requestAnimationFrame);
        const transform=getComputedStyle(main).transform;
        frames.push(transform==='none'?0:new DOMMatrixReadOnly(transform).m41);
      }
      fire(split?'touchcancel':'touchend',...steps.at(-1),true);
      return frames;
    },{steps,target,x,split});
  }
  async function finish(){await page.waitForFunction(()=>!document.documentElement.hasAttribute('data-tab-direction'));await page.locator('#app').evaluate(el=>Promise.allSettled(el.getAnimations().map(a=>a.finished)))}
  const stationary=async()=>{await finish();return depth()};
  for(const width of [390,820]){
    await page.setViewportSize({width,height:width===390?844:1180});
    await click(0);await settled(0);await finish();
    let previous=await depth();
    await click(0);assert.equal(await depth(),previous,'same tab preserves browser position');
    await slide([[-65,0],[-118,3]]);assert.equal(await stationary(),previous,'first tab does not wrap');
    await slide([[0,19],[100,100]]);assert.equal(await stationary(),previous,'vertical gesture stays with the page');
    await slide([[12,0],[24,2]]);assert.equal(await stationary(),previous,'short drag cancelled');
    await slide([[36,1],[75,1]],{split:true});assert.equal(await stationary(),previous,'cancelled touch does not commit');
    await slide([[38,0],[111,2]],{x:4});assert.equal(await stationary(),previous,'edge reserved for browser back');
    const ys=await page.evaluate(()=>{scrollTo(0,210);return scrollY});
    for(const i of [1,2,3,4]){
      const xs=await slide([[24,2],[57,3],[114,3]]);
      assert.ok(xs[0]>0&&xs[2]>xs[1]&&xs[1]>xs[0],'workspace follows positive touch displacement');
      await settled(i);await finish();assert.equal(await depth(),++previous);
      if(i===1){await slide([[38,0],[111,2]],{target:'#query'});assert.equal(await stationary(),previous,'text input excluded')}
      if(i===3){await page.locator('[data-h-sub="행정법"]').click();await page.locator('[data-period="30일"]').click()}
      if(i===4){if(!await page.locator('[data-settings-panel="target"]').evaluate(d=>d.open))await page.locator('[data-settings-panel="target"] > summary').click();await page.locator('[data-settings-panel="target"][open]').waitFor();previous=await depth()}
    }
    await slide([[52,1],[123,0]]);assert.equal(await stationary(),previous,'last tab does not wrap');
    const reverse=await slide([[-28,0],[-68,1],[-113,0]]);
    assert.ok(reverse[2]<reverse[1]&&reverse[1]<reverse[0]&&reverse[0]<0);
    await settled(3);
    assert.equal(await page.locator('[data-h-sub="행정법"]').getAttribute('aria-pressed'),'true');
    assert.equal(await page.locator('[data-period="30일"]').getAttribute('aria-pressed'),'true');
    await click(4);await settled(4);
    assert.ok(await page.locator('[data-settings-panel="target"]').evaluate(d=>d.open),'settings disclosure was restored');
    await click(0);await settled(0);assert.ok(Math.abs(await page.evaluate(()=>scrollY)-ys)<2,'home scroll was restored');
    await page.evaluate(()=>{for(const i of [2,1,4])document.querySelector('[data-menu="'+i+'"]').click()});
    await settled(4);await page.goBack();await settled(0);
    const back=await depth();
    await slide([[38,0],[85,2],[20,2],[-64,2],[-100,1]]);
    assert.equal(await stationary(),back,'reverse into first-tab boundary cancels drag');
  }
}

async function nativeTouchGesture(page){
  const client=await page.context().newCDPSession(page);
  try{
    await page.setViewportSize({width:390,height:844});
    const start=await page.evaluate(()=>{
      document.activeElement.blur();scrollTo(0,0);
      const box=document.querySelector('#app h1').getBoundingClientRect();
      return {x:Math.round(box.left+40),y:Math.round(box.top+box.height/2)};
    });
    const send=(type,x)=>client.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y:start.y,id:71}]});
    await send('touchStart',start.x);
    await send('touchMove',start.x+27);await send('touchMove',start.x+71);
    const offset=await page.locator('#app').evaluate(el=>new DOMMatrixReadOnly(getComputedStyle(el).transform).m41);
    assert.ok(offset>12,'native mobile touch dragged the content before finger-up');
    await send('touchMove',start.x+125);await send('touchEnd');
    await page.waitForFunction(()=>!document.querySelector('#app').inert&&document.querySelector('nav [aria-current]').dataset.menu==='1');
  }finally{await client.detach()}
}
