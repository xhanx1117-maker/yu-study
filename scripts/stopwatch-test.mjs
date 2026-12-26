import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {chromium,webkit} from 'playwright';
import {testServer} from './test-server.mjs';

const engine=process.env.YU_TEST_ENGINE==='webkit'?webkit:chromium,proof=process.env.YU_STOPWATCH_PROOF;
const server=testServer();
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
let context,page;
async function snapshot(name){
  if(proof)await page.screenshot({path:join(proof,engine.name()+'-'+name+'.png')});
}
try{
  if(proof)await mkdir(proof,{recursive:true});
  context=await engine.launchPersistentContext('',{
    headless:true,isMobile:true,hasTouch:true,serviceWorkers:'block',reducedMotion:'reduce',
    colorScheme:'light',viewport:{width:834,height:1194},...(engine===chromium?{executablePath:process.env.YU_BROWSER}:{})
  });
  page=await context.newPage();page.setDefaultTimeout(16000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>{
    localStorage.setItem('yu-study:appearance','system');
    window.addEventListener('keydown',event=>{if(event.code==='Space')window.lastSpace=event},true);
    // A real screen wake lock cannot be measured on headless CI machines.
    window.locks=0;
    Object.defineProperty(navigator,'wakeLock',{configurable:true,value:{async request(type){
      if(type!=='screen')throw Error('unexpected lock type');
      if(window.denyLock)throw new DOMException('test','NotAllowedError');
      if(window.deferLock)await new Promise(resolve=>{window.grantLock=resolve});
      window.locks++;
      const sentinel=new EventTarget();
      sentinel.released=false;
      sentinel.release=async()=>{
        if(sentinel.released)return;
        sentinel.released=true;window.locks--;sentinel.dispatchEvent(new Event('release'));
      };
      return sentinel;
    }}});
  });
  const el=q=>page.locator(q),watch=el('#home-stopwatch'),time=watch.locator('[data-stopwatch-time]');
  const expand=()=>el('#stopwatch-expand').tap({position:{x:22,y:22}});
  const fold=el('#stopwatch-fold'),focus=el('#stopwatch-focus[open]'),hint=el('.watch-hint');
  const home=()=>el('#app:not([inert]) #home-stopwatch').waitFor();
  const state=async expected=>assert.equal(await watch.getAttribute('data-state'),expected);
  const clock=async()=>{
    const value=(await time.textContent()).trim();
    assert.match(value,/^\d{2}:[0-5]\d\.\d{2}$/);
    return Number(value.slice(0,2))*6000+Number(value.slice(3,5))*100+Number(value.slice(6));
  };
  const unlocked=()=>page.waitForFunction(()=>window.locks===0);
  const space=async consumed=>{
    await page.keyboard.press('Space');
    assert.equal(await page.evaluate(()=>window.lastSpace.defaultPrevented),consumed);
  };
  const widthCheck=async(width,height)=>{
    await page.setViewportSize({width,height});
    const overflow=await page.evaluate(async()=>{
      await new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok)));
      return [...document.querySelectorAll('html,#home-stopwatch,[data-stopwatch-time]')]
        .filter(n=>n.clientWidth&&n.scrollWidth>n.clientWidth+2)
        .map(n=>[n.id||n.tagName,n.clientWidth,n.scrollWidth]);
    });
    assert.deepEqual(overflow,[],'Overflow at '+width+'px '+JSON.stringify(overflow));
  };

  await page.goto('http://127.0.0.1:'+server.address().port+'/yu-study/',{waitUntil:'domcontentloaded'});
  await home();await state('idle');assert.equal(await clock(),0);
  const homePosition=()=>page.evaluate(()=>history.state.at);
  const checkReturn=async at=>{
    await focus.waitFor({state:'detached'});
    await page.waitForFunction(position=>window.history.state.at===position,at);
    await home();
    assert.ok(await el('#watch-time').isVisible());
    assert.ok(await el('#home-weak').isEnabled());
    assert.equal(await el('dialog[open]').count(),0);
    assert.equal(await el('#app').getAttribute('data-section'),'홈');
  };
  // Native back (e.g. an OS edge swipe that cancels all pointer events) must
  // return to the same Home even if this is the first visit to the app.
  const first=await homePosition();
  await expand();await focus.waitFor();assert.equal(await homePosition(),first+1);
  await page.evaluate(()=>window.history.back());await checkReturn(first);
  await state('idle');
  await snapshot('home');
  await widthCheck(390,650);
  const y=await page.evaluate(()=>scrollY);
  await page.keyboard.down('Space');
  await page.keyboard.down('Space');
  await state('running');
  await page.waitForFunction(()=>window.locks===1&&
    document.querySelector('[data-stopwatch-time]').textContent.trim()>='00:00.40');
  await page.keyboard.up('Space');
  assert.equal(await page.evaluate(()=>scrollY),y,'Space must not scroll the home page');
  await space(true);await state('stopped');await unlocked();
  const frozen=await clock();assert.ok(frozen>=40);
  await snapshot('narrow');
  await widthCheck(320,640);assert.equal(await clock(),frozen);
  await space(true);await state('idle');assert.equal(await clock(),0);

  // Text fields, open dialogs and the folded card must leave Space to the browser.
  await page.evaluate(()=>{const f=document.createElement('input');f.id='typing-probe';document.querySelector('#app').prepend(f)});
  const search=el('#typing-probe');
  await search.fill('a');await page.keyboard.press('Space');await page.keyboard.type('b');
  assert.equal(await search.inputValue(),'a b');await state('idle');
  await search.evaluate(f=>f.remove());await el('#home-target').click();await el('#modal[open]').waitFor();
  await el('#modal').focus();await space(false);await state('idle');
  await el('#modal form button').first().click();await el('#modal').waitFor({state:'hidden'});
  await fold.click();assert.equal(await fold.getAttribute('aria-expanded'),'false');
  await page.evaluate(()=>document.activeElement.blur());
  await space(false);await state('idle');
  await fold.click();assert.equal(await fold.getAttribute('aria-expanded'),'true');
  await widthCheck(1194,834);await page.emulateMedia({colorScheme:'dark'});await snapshot('dark');

  assert.equal(await el('#stopwatch-expand svg,#stopwatch-shrink:visible').count(),0);
  await expand();assert.ok(await focus.isVisible());
  await space(true);await state('running');await time.waitFor();
  await page.waitForFunction(()=>window.locks===1&&document.querySelector('[data-stopwatch-time]').textContent.trim()>'00:00.10');
  await snapshot('focus');await widthCheck(320,640);await snapshot('focus-narrow');
  await page.keyboard.press('Escape');
  assert.ok(await focus.isHidden());await state('running');
  await widthCheck(834,1194);
  const bounds=await watch.boundingBox();
  await page.touchscreen.tap(bounds.x+bounds.width-55,bounds.y+bounds.height-22);
  await focus.waitFor();await el('#stopwatch-shrink').tap();
  assert.ok(await focus.isHidden());await state('running');
  const prior=await clock();
  await el('[data-menu="4"]').click();await el('#app[data-section="설정"]:not([inert])').waitFor();
  await unlocked();await page.evaluate(()=>document.activeElement.blur());await space(false);
  await el('[data-menu="0"]').click();await home();await state('running');
  await space(true);await state('stopped');await unlocked();assert.ok(await clock()>prior);
  await space(true);await state('idle');assert.equal(await clock(),0);
  await space(true);await state('running');await space(true);await state('stopped');
  await space(true);await state('idle');await unlocked();assert.equal(await clock(),0);
  // Folding only suspends drawing and the lock. The elapsed time still advances.
  await el('#brand-home').click();
  await space(true);await state('running');
  await page.waitForFunction(()=>window.locks===1);
  await fold.click();await unlocked();
  const hiddenTime=await clock();
  await page.waitForTimeout(130);assert.equal(await clock(),hiddenTime);
  await fold.click();await space(true);await state('stopped');assert.ok(await clock()>hiddenTime);
  await space(true);await state('idle');

  // A lock granted after Stop must be released, and a refusal must not block timing.
  await page.evaluate(()=>{window.deferLock=true});
  await space(true);await page.waitForFunction(()=>!!window.grantLock);
  await space(true);await state('stopped');
  await page.evaluate(()=>{window.grantLock();window.deferLock=false;window.denyLock=true});
  await unlocked();await space(true);await state('idle');
  await space(true);await state('running');
  await page.waitForFunction(()=>document.querySelector('[data-stopwatch-time]').textContent>'00:00.05');
  await space(true);await state('stopped');await unlocked();
  const last=await clock();
  await page.keyboard.press('Shift+Space');await state('stopped');
  await page.evaluate(()=>{
    document.body.dispatchEvent(new KeyboardEvent('keydown',{code:'Space',key:' ',bubbles:true,isComposing:true}));
  });
  await state('stopped');assert.equal(await clock(),last);
  const rows=el('#watch-history li'),clear=el('#watch-clear'),undo=el('.watch-note button');
  const history=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('yu-study:stopwatch-history'))||[]);
  const swipe=async (i,distance,dy=0)=>{
    const {x,y,width,height}=await rows.nth(i).boundingBox();
    const from=x+width-18,mid=y+height/2;
    await page.mouse.move(from,mid);
    await page.mouse.down();
    await page.mouse.move(from-distance,mid+dy,{steps:8});
    await page.mouse.up();
  };
  await expand();
  assert.equal(await rows.count(),6,'Each completed measurement is recorded once, including stops at Home');
  assert.equal((await history())[0].n,6);
  assert.equal(await rows.first().locator('.watch-entry>span+span').textContent(),await time.textContent());
  await space(true);await state('idle');assert.equal(await rows.count(),6);
  await el('#watch-history-toggle').click();assert.ok(await el('#watch-history').isHidden());
  await space(true);await space(true);await state('stopped');
  await el('#watch-history-toggle').click();assert.equal(await rows.count(),7);
  await space(true);
  // Use a fixed clock for exact durations, including equal consecutive times.
  await page.evaluate(()=>{
    let now=0;
    Object.defineProperty(performance,'now',{configurable:true,value:()=>now});
    const press=()=>document.querySelector('#watch-face').dispatchEvent(new KeyboardEvent('keydown',{code:'Space',bubbles:true,cancelable:true}));
    for(const ms of [37880,132300,78060,58910,49980,151040,101820,62350,49900,27710,97040,77170,
      45670,79120,134770,92010,98320,36700,44600,52330,127100,99340,99340,47600,88940]){
      press();now+=ms;press();if(ms!==88940)press();
    }
    delete performance.now;
  });
  await state('stopped');
  const saved=await history();
  assert.equal(saved.length,30);assert.equal(await rows.count(),30);
  assert.deepEqual(saved[0],{n:32,ms:88940});assert.equal(saved.at(-1).n,3);
  assert.equal(await rows.first().locator('.watch-entry>span+span').textContent(),'01:28.94');
  for(const [w,h,scheme] of [[1280,850,'light'],[1194,834,'dark'],[834,1194,'light'],[390,780,'light'],[320,568,'dark'],[740,360,'light']]){
    await page.emulateMedia({colorScheme:scheme});await widthCheck(w,h);
    const fits=await page.evaluate(()=>{
      const q=s=>document.querySelector(s);
      const rail=q('#watch-history').getBoundingClientRect(),clock=q('[data-stopwatch-time]').getBoundingClientRect();
      return (clock.left>=rail.right-1||clock.bottom<=rail.top)&&clock.right<=innerWidth+1&&
        q('#watch-history').scrollWidth<=q('#watch-history').clientWidth+1&&q('#watch-history ol').clientHeight>=44;
    });
    assert.ok(fits,'Timer and list must fit '+w+'x'+h);
    await snapshot('records-'+w+'-'+scheme);
  }
  await widthCheck(1194,834);
  await page.reload();await home();await expand();
  await state('idle');assert.deepEqual(await history(),saved);
  await swipe(2,17,110);assert.equal(await rows.count(),30,'Vertical scroll must not delete');
  assert.equal(await el('.watch-delete:visible').count(),0);
  await rows.nth(1).locator('.watch-entry').tap();await page.keyboard.press('Escape');
  assert.equal(await el('.watch-delete:visible').count(),0);assert.ok(await focus.isVisible());
  await swipe(2,65);
  await rows.nth(2).locator('.watch-delete').click();
  assert.deepEqual((await history()).slice(0,3).map(r=>r.n),[32,31,29]);
  await undo.click();assert.deepEqual(await history(),saved);
  await space(true);await state('running');
  await swipe(3,165);
  assert.equal(await rows.count(),29);assert.ok(!(await history()).some(r=>r.n===29));
  await state('running');await undo.click();assert.equal(await rows.count(),30);
  await rows.nth(1).locator('.watch-entry').tap();await rows.nth(1).locator('.watch-delete').tap();
  assert.equal(await rows.count(),29);await undo.tap();
  await rows.nth(1).locator('.watch-entry').focus();await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');await page.keyboard.press('Enter');
  assert.equal(await rows.count(),29);await undo.click();
  await page.emulateMedia({reducedMotion:'no-preference'});
  await rows.first().evaluate(row=>window.firstEntry=row);
  await swipe(1,62);
  await page.waitForFunction(()=>document.querySelectorAll('.watch-entry')[1].getAttribute('aria-expanded')==='true');
  await rows.nth(1).locator('.watch-delete').tap();
  assert.equal((await history()).length,29);
  await page.waitForFunction(()=>document.querySelectorAll('#watch-history li').length===29);
  assert.ok(await rows.first().evaluate(row=>row===window.firstEntry),'keep unaffected rows in place');
  await undo.tap();assert.deepEqual(await history(),saved);
  await swipe(2,170);await undo.tap();
  await page.waitForTimeout(310);assert.deepEqual(await history(),saved);assert.equal(await rows.count(),30);
  await page.emulateMedia({reducedMotion:'reduce'});
  let prompts=0;
  page.on('dialog',d=>{prompts++;return d.dismiss()});
  await clear.tap();assert.equal(prompts,0);
  assert.equal(await rows.count(),0);assert.deepEqual(await history(),[]);
  await undo.tap();assert.deepEqual(await history(),saved);
  await clear.tap();assert.equal(prompts,0);
  await state('running');await space(true);await state('stopped');
  assert.equal(await rows.count(),1);assert.ok(await undo.isHidden());
  await space(true);await state('idle');assert.equal(await rows.count(),1);
  // A right swipe closes the timer. Vertical and short drags leave it open.
  const drag=async(x,dx,dy)=>{
    await page.mouse.move(x,185);await page.mouse.down();
    await page.mouse.move(x+dx,185+dy,{steps:9});await page.mouse.up();
  };
  await time.tap();await state('running');
  await drag(3,101,130);await drag(3,28,1);
  assert.ok(await focus.isVisible());await state('running');
  const inProgress=await history();
  const base=(await homePosition())-1;
  await drag(4,112,6);await checkReturn(base);
  // Delayed compatibility click landing on the Home card must not reopen it.
  await el('#stopwatch-expand').dispatchEvent('click',{detail:1});
  assert.ok(await focus.isHidden());await state('running');
  await expand();await focus.waitFor();await drag(382,152,3);await checkReturn(base);
  await expand();await focus.waitFor();
  await page.evaluate(()=>window.history.back());await checkReturn(base);
  await state('running');assert.deepEqual(await history(),inProgress);
  assert.ok(await hint.locator('kbd').isHidden(),'hide the keyboard hint on touch screens');
  await hint.tap();await state('stopped');assert.ok(await focus.isHidden());
  await time.tap();await state('idle');
  await hint.locator('span').tap();await state('running');
  await expand();await hint.tap();await state('stopped');
  assert.equal((await history()).length,inProgress.length+2);
  await time.tap();await state('idle');await space(true);await state('running');
  await space(true);await state('stopped');await hint.tap();await state('idle');
  // Reproduce an iPad standalone touch sequence with a cancelled pointer,
  // no records, and a frozen result. Home must stay interactive after release.
  await time.tap();await time.tap();await state('stopped');await clear.tap();
  const duration=await clock();
  const touchBack=()=>focus.evaluate(dialog=>{
    const fire=(type,x,y=218)=>{
      const e=new Event(type,{bubbles:true,cancelable:true});
      const point={clientX:x,clientY:y,identifier:11};
      Object.assign(e,{touches:type==='touchend'?[]:[point],changedTouches:[point]});
      dialog.dispatchEvent(e);
      return e.defaultPrevented;
    };
    fire('touchstart',5);
    dialog.dispatchEvent(new PointerEvent('pointercancel',{bubbles:true,pointerType:'touch'}));
    fire('touchmove',55);
    return fire('touchend',183);
  });
  assert.ok(await touchBack());await checkReturn(base);await state('stopped');
  assert.equal(await clock(),duration);assert.deepEqual(await history(),[]);
  await time.tap();await state('idle');
  await el('[data-menu="4"]').tap();await el('#app[data-section="설정"]:not([inert])').waitFor();
  await el('[data-menu="0"]').tap();await home();
  const afterTab=await homePosition();
  await expand();await focus.waitFor();
  await page.evaluate(()=>window.history.back());await checkReturn(afterTab);
  await page.evaluate(()=>window.history.back());await el('#app[data-section="설정"]:not([inert])').waitFor();
  await page.evaluate(records=>localStorage.setItem('yu-study:stopwatch-history',JSON.stringify(records)),saved);
  await page.reload();await home();await expand();await state('idle');
  if(engine===chromium){
    const devtools=await context.newCDPSession(page);
    const {x,y,width,height}=await rows.nth(1).boundingBox();
    const touch=(type,dx=0,dy=0)=>devtools.send('Input.dispatchTouchEvent',{type,
      touchPoints:['touchEnd','touchCancel'].includes(type)?[]:[{x:x+width-16-dx,y:y+height/2+dy}]});
    await touch('touchStart');for(const d of [10,25,50,80,120,160])await touch('touchMove',d);
    await touch('touchCancel');assert.equal(await rows.count(),30);
    assert.equal(await el('.watch-delete:visible').count(),0);
    await touch('touchStart',0);for(const d of [10,25,50,80,120,160])await touch('touchMove',d);
    await touch('touchEnd',160);
    assert.equal(await rows.count(),29);await undo.click();
    await touch('touchStart',30,240);
    for(const d of [230,200,150,80,20,0])await touch('touchMove',30,d);
    await touch('touchEnd');
    await page.waitForFunction(()=>document.querySelector('#watch-history ol').scrollTop>0);
    assert.deepEqual(await history(),saved);assert.equal(await el('.watch-delete:visible').count(),0);
    const finger=(type,x)=>devtools.send('Input.dispatchTouchEvent',{type,touchPoints:x?[{x,y:204}]:[]});
    await finger('touchStart',19);
    for(const x of [32,60,84,110,143])await finger('touchMove',x);
    await finger('touchEnd');await devtools.detach();
    await focus.waitFor({state:'detached'});await home();await state('idle');
  }
  await page.evaluate(()=>localStorage.setItem('yu-study:stopwatch-history','{invalid'));
  await page.reload();await home();await expand();assert.equal(await rows.count(),0);
  await page.evaluate(()=>{
    const set=Storage.prototype.setItem;
    Storage.prototype.setItem=function(key,value){
      if(key==='yu-study:stopwatch-history')throw new Error('no space');
      return set.call(this,key,value);
    };
  });
  await space(true);await space(true);await state('stopped');assert.equal(await rows.count(),1);
  await space(true);await state('idle');
  assert.deepEqual(errors,[]);
  console.log('PASS',engine.name(),'stopwatch, repeat, focus, navigation, keyboard scope, wake lock, responsive history, cap, swipe, undo, clear, storage');
}catch(error){
  if(page&&!page.isClosed())await snapshot('failed').catch(()=>{});
  throw error;
}finally{
  await context?.close();server.close();
}
