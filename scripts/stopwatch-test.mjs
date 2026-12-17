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
  const expand=el('#stopwatch-expand'),fold=el('#stopwatch-fold');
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
  const search=el('#home-query');
  await search.fill('a');await page.keyboard.press('Space');await page.keyboard.type('b');
  assert.equal(await search.inputValue(),'a b');await state('idle');
  await search.fill('');await el('#home-target').click();await el('#modal[open]').waitFor();
  await el('#modal').focus();await space(false);await state('idle');
  await el('#modal form button').first().click();await el('#modal').waitFor({state:'hidden'});
  await fold.click();assert.equal(await fold.getAttribute('aria-expanded'),'false');
  await page.evaluate(()=>document.activeElement.blur());
  await space(false);await state('idle');
  await fold.click();assert.equal(await fold.getAttribute('aria-expanded'),'true');
  await widthCheck(1194,834);await page.emulateMedia({colorScheme:'dark'});await snapshot('dark');

  await expand.click();assert.equal(await expand.getAttribute('aria-pressed'),'true');
  await space(true);await state('running');await time.waitFor();
  await page.waitForFunction(()=>window.locks===1&&document.querySelector('[data-stopwatch-time]').textContent.trim()>'00:00.10');
  await snapshot('focus');await widthCheck(320,640);await snapshot('focus-narrow');
  await page.keyboard.press('Escape');
  assert.equal(await expand.getAttribute('aria-pressed'),'false');await state('running');
  await widthCheck(834,1194);await expand.click();await expand.click();
  assert.equal(await expand.getAttribute('aria-pressed'),'false');await state('running');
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
  assert.deepEqual(errors,[]);
  console.log('PASS',engine.name(),'home stopwatch, repeat, focus, navigation, keyboard scope, wake lock and mobile widths');
}catch(error){
  if(page&&!page.isClosed())await snapshot('failed').catch(()=>{});
  throw error;
}finally{
  await context?.close();server.close();
}
