import assert from 'node:assert/strict';
import {chromium,webkit} from 'playwright';
import {testServer} from './test-server.mjs';

// Synthetic cards only. The test begins in a clean, isolated browser profile.
const server=testServer({sourceModules:true});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
const url='http://127.0.0.1:'+server.address().port+'/yu-study/';
const wk=process.env.YU_TEST_ENGINE==='webkit';
let context;
try{
  context=await (wk?webkit:chromium).launchPersistentContext('',{
    headless:true,hasTouch:true,isMobile:true,viewport:{width:1280,height:881},locale:'ko-KR',
    ...(!wk?{executablePath:process.env.YU_BROWSER}:{})
  });
  const page=await context.newPage(),errors=[];
  page.setDefaultTimeout(13000);
  page.on('pageerror',e=>errors.push(e.message));
  const el=s=>page.locator(s),panel=el('.recall-layer[open]');
  const action=(k,id)=>panel.locator('[data-act="'+k+'"]'+(id==null?'':'[data-id="'+id+'"]'));
  const tap=(k,id)=>action(k,id).first().tap(),key=k=>page.keyboard.press(k);
  const deck=()=>page.evaluate(async()=>{
    const read=q=>new Promise((resolve,reject)=>{q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error)});
    const db=await read(indexedDB.open('yu-study-archive'));
    try{return await read(db.transaction('meta').objectStore('meta').get('recall:v1'))}finally{db.close()}
  });
  const enter=async()=>{await el('[data-rc-home]').tap();await panel.locator('.rc-dash').waitFor()};
  const home=async()=>{await tap('home');await panel.locator('.rc-dash').waitFor()};
  const finish=()=>panel.locator('.rc-finished').waitFor();
  const question=()=>panel.locator('.rc-question').waitFor();
  const result=()=>panel.locator('.rc-verdict').waitFor();
  const send=()=>panel.locator('[type=submit]').tap();
  const submitCard=async(subject,prompt,answer)=>{
    await tap('compose');
    await panel.locator('[name=subject]').selectOption(subject);
    if(!answer)await panel.locator('[name=kind]').selectOption('cloze');
    await panel.locator('[name=front]').fill(prompt);
    if(answer)await panel.locator('[name=answer]').fill(answer);
    await send();await panel.locator('.rc-dash').waitFor();
  };
  const motionFree=async()=>{
    const n=await panel.evaluate(node=>node.getAnimations({subtree:true}).filter(a=>a.playState==='running').length);
    assert.equal(n,0);
  };
  const now=new Date('2026-12-27T06:00:00Z');
  await page.clock.setFixedTime(now);
  await page.goto(url);await enter();
  await tap('go','themes');await tap('pick-topic','AL-68');await tap('pick-topic','AL-31');
  await tap('open-topics');
  assert.equal(await panel.locator('.rc-row').count(),4);
  await tap('start');await question();assert.equal(await panel.locator('.rc-guide').count(),0);
  await key('Space');await result();assert.equal(await panel.locator('.rc-guide').count(),1);
  assert.equal(await panel.locator('.rc-guide[data-ink]').count(),0);
  await tap('back');await tap('back');await tap('back');
  assert.equal((await deck())?.cards.length||0,0);
  await submitCard('행정학','기억할 [[두 글자]], 확인할 [[다음 말]]까지.');
  await tap('go','mine');await tap('start');await question();
  assert.deepEqual(await panel.locator('.rc-question .rc-gap').allTextContents(),[',','까지.']);
  assert.doesNotMatch(await panel.locator('.rc-question').innerHTML(),/두 글자|다음 말/);
  await tap('back');await tap('back');
  await submitCard('행정법','다음에 할 일','다시 확인');
  await tap('today');await question();
  await key('Space');await result();await key('1');await panel.locator('.rc-verdict').waitFor({state:'hidden'});
  const first=await deck();assert.equal(first.run.at,1);assert.equal(first.run.ids.length,2);
  const retry=first.cards.find(c=>c.log.length).schedule.due;
  assert.equal(retry-now.getTime(),60000);
  await page.reload();
  await el('[data-rc-start]').filter({hasText:'이어하기'}).tap();await question();
  await page.setViewportSize({width:768,height:1024});await page.emulateMedia({reducedMotion:'reduce',colorScheme:'dark'});
  await page.evaluate(()=>{window.dispatchEvent(new Event('focus'));document.dispatchEvent(new Event('visibilitychange'))});
  await key('Space');await result();await motionFree();
  await key('4');await finish();await key('z');await question();
  assert.equal((await deck()).cards.filter(c=>c.log.length).length,1);
  await key('Space');await result();await key('4');await finish();
  await page.clock.setFixedTime(new Date(retry+100));
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  await tap('today');await question();await key('Space');await result();await key('1');await finish();
  await home();await tap('go','missed');
  assert.equal(await panel.locator('.rc-row').count(),1);
  await tap('manage');await tap('report');await panel.locator('[name=report]').fill('다시 검토');await send();
  await panel.locator('.rc-browse').waitFor();await tap('back');await tap('go','held');
  assert.match(await panel.locator('.rc-row').innerText(),/다시 검토/);
  await tap('release');await panel.locator('.rc-row').waitFor({state:'detached'});
  assert.deepEqual((await deck()).cards.map(c=>c.log.length).sort(),[1,2]);
  assert.deepEqual(errors,[]);
  console.log(wk?'WebKit':'Chromium','recall: preview, two subjects, resume, undo, due time, hold and release passed');
}finally{
  await context?.close();
  server.close();
}
