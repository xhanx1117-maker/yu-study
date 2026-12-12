import assert from 'node:assert/strict';
import {chromium,webkit} from 'playwright';
import {testServer} from './test-server.mjs';
import {fixturePaper} from './bulk-fixture.mjs';
import {record} from '../src/model.js';

const engine=process.env.YU_TEST_ENGINE==='webkit'?webkit:chromium;
const server=testServer({sourceModules:true});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
const context=await engine.launchPersistentContext('',{hasTouch:true,isMobile:true,headless:true,
  viewport:{width:390,height:844},...(engine===chromium?{executablePath:process.env.YU_BROWSER}:{})});
try{
  const page=await context.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(6500);
  await page.goto(origin+'/yu-study/proof.html');
  const doc={id:'sample',title:'국가직 9급 행정학',year:'2025',exam:'국가직 9급',subject:'행정학',count:4,type:'문제지',session:'round'};
  const archive={questions:[],events:[],sessions:[{id:doc.session,doc:doc.id,date:'2025-01-01'}],documents:[doc]};
  record(archive,doc,doc.session,[1]);
  archive.questions[0].regions=[{page:1,x:.02,y:.02,w:.95,h:.9}];
  archive.questions[0].solution={answer:'1',text:'가상 해설 본문 '.repeat(320)};
  await page.evaluate(async({archive,bytes})=>{
    const {change,hash}=await import('/proof-src/db.js');
    const pdf=new Blob([new Uint8Array(bytes)],{type:'application/pdf'}),key=await hash(pdf);
    archive.documents[0].hash=key;
    await change(s=>{Object.assign(s,archive)},[[key,pdf]]);
  },{archive,bytes:[...await fixturePaper(4)]});
  await page.goto(origin+'/yu-study/');
  await page.locator('[data-menu="2"]').tap();
  const panel=page.locator('.modal-panel'),dialog=page.locator('#modal');
  const ready=async()=>{
    await page.locator('#modal[open]').waitFor();
    await page.waitForFunction(()=>!document.querySelector('.modal-panel').getAnimations().length);
  };
  const closed=async()=>page.waitForFunction(()=>!document.querySelector('#modal[data-present]'));
  const open=async()=>{
    await page.locator('[data-detail="sample#1"]').tap();
    await page.locator('#detail-reading .reading-note').waitFor();
    await ready();
  };
  // Chromium runs a browser touch sequence. WebKit automation exposes taps
  // only, so dispatch the equivalent cancelable events on the hit-tested node.
  const session=engine===chromium?await context.newCDPSession(page):null;
  async function send(type,x,y){
    const points=type==='touchEnd'||type==='touchCancel'?[]:[{x,y,id:1}];
    if(session)return session.send('Input.dispatchTouchEvent',{type,touchPoints:points});
    await page.evaluate(({type,x,y,points})=>{
      if(type==='touchStart')window.hit=document.elementFromPoint(x,y);
      const event=new Event(type.toLowerCase(),{cancelable:true,bubbles:true});
      const finger={clientX:x,clientY:y,identifier:1};
      Object.assign(event,{changedTouches:[finger],touches:points.length?[finger]:[]});
      window.hit.dispatchEvent(event);
    },{type,x,y,points});
  }
  let x,y,lastX,lastY;
  async function start(offset=20){
    const b=await panel.boundingBox();x=Math.round(b.x+b.width*.48);y=Math.round(b.y+offset);
    lastX=x;lastY=y;
    await send('touchStart',x,y);
  }
  const move=(dy,dx=0)=>{lastX=x+dx;lastY=y+dy;return send('touchMove',lastX,lastY)};
  const end=()=>send('touchEnd',lastX,lastY);
  const offset=()=>panel.evaluate(el=>new DOMMatrix(getComputedStyle(el).transform==='none'?'':getComputedStyle(el).transform).m42);
  const shade=()=>page.locator('.modal-backdrop').evaluate(el=>Number(getComputedStyle(el).opacity));
  const top=n=>panel.evaluate((el,n)=>{el.scrollTop=n},n);
  const back=async()=>{
    await ready();assert.ok(await dialog.evaluate(d=>d.open));assert.equal(await offset(),0);assert.equal(await shade(),1);
  };
  for(const size of [{width:390,height:844},{width:834,height:1194},{width:1194,height:834}]){
    await page.setViewportSize(size);await open();
    // Each trial starts on a freshly opened notebook. Holding the release
    // rules out velocity as a fallback for a too-large distance threshold.
    for(const [scroll,hit,dy] of [[0,14,60],[360,14,48],[360,34,55],[0,55,48]]){
      await top(scroll);
      await start(hit);await move(3,8);await move(dy,10);
      await page.waitForTimeout(150);await end();
      assert.equal(await dialog.evaluate(d=>d.open),false,'one pull at '+hit+'px with scroll '+scroll);
      await closed();await open();
    }
    if(!session){
      // One last unsampled movement at release and a noncancelable grip move.
      await start();await move(18);await send('touchEnd',x,y+50);await closed();await open();
      await start();
      await page.evaluate(({x,y})=>{
        const event=new Event('touchmove',{bubbles:true,cancelable:false});
        const t={identifier:1,clientX:x,clientY:y+52};
        Object.assign(event,{changedTouches:[t],touches:[t]});window.hit.dispatchEvent(event);
      },{x,y});
      assert.ok(await offset()>50);
      await send('touchEnd',x,y+52);await closed();await open();
    }
    await start();await move(30);
    assert.ok(Math.abs(await offset()-30)<2,'follow the finger');
    assert.ok(await shade()<1&&await shade()>0);
    await end();await back();
    await start(55);await move(90);
    assert.ok(await offset()>80,'pull from title');
    await send('touchCancel',x,y);await back();
    // A second finger cancels even a pull that already passed the distance threshold.
    await start(170);await move(165);
    assert.ok(await offset()>155);
    if(session){
      await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y:y+165,id:1},{x:x+55,y:y+175,id:2}]});
    }else{
      await page.evaluate(()=>{
        const event=new Event('touchstart',{cancelable:true,bubbles:true});
        const second={identifier:2};
        Object.assign(event,{changedTouches:[second],touches:[{identifier:1},second]});
        window.hit.dispatchEvent(event);
      });
    }
    await end();await back();
    await start();await move(8,80);await move(55,115);await end();await back();
    await top(230);
    assert.ok(await panel.evaluate(el=>el.scrollTop>100));
    await start(190);await move(40);await move(105);await page.waitForTimeout(150);await end();await back();
    if(session)assert.ok(await panel.evaluate(el=>el.scrollTop<230),'normal scroll');
    await top(0);
    await start(215);await move(-40);await move(-115);await page.waitForTimeout(150);await end();await back();
    if(session)assert.ok(await panel.evaluate(el=>el.scrollTop>0),'upward scroll');
    // Release after a pause to avoid flinging the scroll area into the next gesture.
    await top(0);
    await page.waitForFunction(()=>document.querySelector('.modal-panel').scrollTop===0);
    await start(170);await move(70);await move(180);
    assert.ok(await offset()>160,'pull from top of body');
    await end();await closed();
    await open();
    await page.locator('.detail-tools > summary').tap();
    await page.locator('#memo').fill('보존할 메모');
    await page.locator('#memo').blur();await top(140);
    let prompts=0;
    page.once('dialog',async d=>{prompts++;await d.dismiss()});
    await start();await move(65);await move(195);await end();await back();
    assert.equal(prompts,1);assert.equal(await page.locator('#memo').inputValue(),'보존할 메모');
    page.once('dialog',async d=>{prompts++;await d.accept()});
    await start();await move(65);await move(195);await end();await closed();assert.equal(prompts,2);
    await open();await page.locator('#goto-solution').tap();
    await page.locator('#res-body').waitFor();await ready();
    const chooser=await page.locator('#res-number').boundingBox();
    await send('touchStart',chooser.x+10,chooser.y+10);
    await send('touchMove',chooser.x+10,chooser.y+185);
    assert.equal(await offset(),0,'selector keeps its own touches');
    await send('touchCancel',x,y);await back();
    await start();await move(45);await move(85);
    assert.ok(await offset()>80,'grab area stays above the question selector');
    await end();await closed();
    console.log(engine.name(),size,'PASS single pull after open and mid-scroll, restore, cancel, scroll, edit guard and explanation flick');
  }
  await open();await dialog.locator('form button').tap();await closed();
  await open();await page.touchscreen.tap(3,200);await closed();
  assert.deepEqual(errors,[]);
}finally{await context.close();server.close()}
