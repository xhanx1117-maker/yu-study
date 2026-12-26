import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,mkdir} from 'node:fs/promises';
import path from 'node:path';
import {chromium,webkit} from 'playwright';
import {testServer} from './test-server.mjs';
import {themeFixture,readPrintedPages} from './theme-fixture.mjs';

const {s,assets}=await themeFixture(),server=testServer({sourceModules:true});
const outsider=Buffer.concat([Buffer.from(assets.find(a=>a.key===s.documents[0].hash).data),Buffer.from('\n% regression: out-of-scope gosi')]);
const outsiderHash=createHash('sha256').update(outsider).digest('hex');
assets.push({key:outsiderHash,type:'application/pdf',data:[...outsider]});
s.documents.push({...s.documents[0],id:'out-of-scope-gosi',hash:outsiderHash,officialPaperId:undefined,session:'out-of-scope-session',exam:'법원행정고등고시',title:'2006_법원행정고등고시_제24회_행정법_문제_변환',year:'2026',count:1});
s.sessions.push({id:'out-of-scope-session',doc:'out-of-scope-gosi',date:'2026-01-01'});await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port,isWebKit=process.env.YU_TEST_ENGINE==='webkit';
let context,page;
try{
  context=await (isWebKit?webkit:chromium).launchPersistentContext('',{headless:true,acceptDownloads:true,hasTouch:true,viewport:{width:390,height:844},...(!isWebKit&&{executablePath:process.env.YU_BROWSER})});
  page=await context.newPage();page.setDefaultTimeout(20000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin+'/yu-study/proof.html');
  await page.evaluate(async({s,assets})=>{
    s.documents[0].opened=new Date().toISOString();s.documents[0].favorite=true;
    s.outputLog=[{id:'seoul-after-midnight',type:'문제지',subjects:['행정법'],count:1,at:'2027-04-02T15:30:00Z'}];
    const {change}=await import('/proof-src/db.js');await change(()=>s,assets.map(a=>[a.key,new Blob([Uint8Array.from(a.data)],{type:a.type})]),true);
    const {viewed}=await import('/proof-src/reader-memory.js');
    await viewed(s.documents[0]);
    await viewed(s.documents.find(d=>d.id==='out-of-scope-gosi'));
  },{s,assets});
  await page.goto(origin+'/yu-study/');
  const button=selector=>page.locator(selector),close=()=>button('#modal form button').click();
  const total=(n,m)=>page.waitForFunction(([n,m])=>document.querySelector('#collect-total')?.textContent==='조건에 맞는 문항 '+n+'개 / 선택 '+m+'개',[n,m]);
  const input=async(id,value)=>{await button(id).fill(value);await button(id).blur()};
  const current=()=>page.evaluate(async()=>(await import('/proof-src/db.js')).state());
  const capture=async(label)=>{if(!process.env.YU_CAPTURE_DIR)return;await mkdir(process.env.YU_CAPTURE_DIR,{recursive:true});await page.screenshot({path:path.join(process.env.YU_CAPTURE_DIR,label+'.png'),animations:'disabled'})};
  const saved=await current();delete saved.documents[0].opened;
  await button('#home-target').waitFor();
  assert.equal(await button('.recent-pdf[data-doc="out-of-scope-gosi"]').count(),0);
  assert.match(await button('.recent-outputs').innerText(),/2027-04-03/);
  for(const width of [390,820]){
    await page.setViewportSize({width,height:width===390?844:1180});
    const clear=button('#clear-recent');await clear.scrollIntoViewIfNeeded();
    assert.ok(await clear.evaluate(b=>{
      const title=b.previousElementSibling.getBoundingClientRect(),row=b.parentElement.getBoundingClientRect(),target=b.getBoundingClientRect();
      return title.right<=target.left&&Math.abs(row.right-target.right)<2&&target.height>=44&&Math.abs((title.top+title.bottom-target.top-target.bottom)/2)<2;
    }),'recent history header alignment '+width);
    await capture('home-recent-'+width);
  }
  await button('#clear-recent').click();await button('#clear-recent').waitFor({state:'detached'});
  assert.deepEqual(await current(),saved);
  assert.equal(await page.evaluate(async key=>{
    const db=await import('/proof-src/db.js');
    return !await db.get('meta','library:recent')&&await db.hash(await db.get('files',key))===key;
  },s.documents[0].hash),true);
  await button('#home-target').waitFor();assert.match(await button('#home-target').innerText(),/날짜 설정/);
  await button('#home-target').click();await button('#target-name').fill('가상 국가직 9급');await button('#target-day').fill('2027-04-03');
  await page.locator('#modal details summary').click();await button('#target-second-name').fill('가상 지방직');await button('#target-second-day').fill('2027-06-19');
  await button('#target-save').click();await button('#home-target').getByText('가상 국가직 9급',{exact:true}).waitFor();
  assert.doesNotMatch(await button('#home-target').innerText(),/지방직/);
  // This isolated browser archive has one wrong answer before midnight and a
  // completed test the day after. Exercise both live rollover and app resume.
  await page.evaluate(async()=>{
    const {transaction}=await import('/proof-src/db.js');
    await transaction(['studyLog'],'readwrite',({studyLog})=>{
      studyLog.put({id:'midnight-wrong',kind:'wrong',day:'2027-04-02',time:'2027-04-02T13:00:00Z'});
      studyLog.put({id:'resume-solved',kind:'solved',day:'2027-04-03',time:'2027-04-02T15:00:00Z'});
    });
  });
  const waking=await context.newPage();await waking.clock.install({time:new Date('2027-04-02T14:58:00Z')});
  await waking.clock.pauseAt(new Date('2027-04-02T14:59:59Z'));
  await waking.goto(origin+'/yu-study/');await waking.locator('#home-target').getByText('D−1',{exact:true}).waitFor();
  const counts=waking.locator('.today-metrics dd');
  assert.deepEqual(await counts.allTextContents(),['1','0']);
  await waking.clock.runFor(1100);await waking.locator('#home-target').getByText('D-day',{exact:true}).waitFor();
  await counts.nth(1).filter({hasText:/^1$/}).waitFor({state:'attached'});
  assert.deepEqual(await counts.allTextContents(),['0','1']);
  await waking.clock.setSystemTime(new Date('2027-04-03T16:00:00Z'));await waking.evaluate(()=>window.dispatchEvent(new Event('pageshow')));
  const card=waking.locator('#home-target'),cardName=card.locator('.exam-banner-name');
  await card.getByText('D+1',{exact:true}).waitFor();
  await counts.nth(1).filter({hasText:/^0$/}).waitFor({state:'attached'});
  assert.deepEqual(await counts.allTextContents(),['0','0']);
  await waking.clock.runFor(3000);assert.equal(await cardName.innerText(),'가상 지방직');
  const {x,y,width,height}=await card.boundingBox(),middle=x+width/2,cy=y+height/2;
  async function drag(from,to){
    await waking.mouse.move(from,cy);await waking.mouse.down();await waking.mouse.move(to,cy,{steps:4});await waking.mouse.up();
    assert.equal(await waking.locator('#modal[open]').count(),0);
    assert.equal(await waking.locator('nav [aria-current]').getAttribute('data-menu'),'0');
  }
  await waking.clock.runFor(2850);await drag(middle+24,middle-24);assert.equal(await cardName.innerText(),'가상 국가직 9급');
  await waking.clock.runFor(250);assert.equal(await cardName.innerText(),'가상 국가직 9급');
  await drag(middle-24,middle+24);assert.equal(await cardName.innerText(),'가상 지방직');
  if(!isWebKit){
    const touch=await context.newCDPSession(waking);
    await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:middle+24,y:cy}]});
    await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:middle-24,y:cy}]});
    await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    assert.equal(await cardName.innerText(),'가상 국가직 9급');
    assert.equal(await waking.locator('#modal[open]').count(),0);
    assert.equal(await waking.locator('nav [aria-current]').getAttribute('data-menu'),'0');
    await touch.detach();
  }
  const lastName=await cardName.innerText();
  await waking.evaluate(()=>window.dispatchEvent(new Event('pagehide')));
  await waking.clock.runFor(3500);assert.equal(await cardName.innerText(),lastName);
  await waking.evaluate(()=>window.dispatchEvent(new Event('pageshow')));
  await waking.clock.runFor(3000);assert.notEqual(await cardName.innerText(),lastName);
  await waking.clock.resume();await waking.close();
  for(const mode of ['light','dark']){
    await page.evaluate(mode=>localStorage.setItem('yu-study:appearance',mode),mode);await page.reload();
    for(const [width,height] of [[390,844],[844,390],[820,1180],[1180,820]]){
      await page.setViewportSize({width,height});await button('#home-target strong').waitFor();
      assert.ok(await page.evaluate(()=>{
        const b=document.querySelector('#home-target').getBoundingClientRect(),box=document.querySelector('.home-overview').getBoundingClientRect();
        const date=document.querySelector('[data-home-date]').getBoundingClientRect();
        return b.width>=44&&b.height>=44&&b.right<=box.right+1&&b.x>=date.right-1&&b.x>=0&&b.right<=innerWidth&&document.documentElement.scrollWidth<=innerWidth;
      }),'home target fits '+width+' '+mode);
      if(height>width)await capture('target-'+mode+'-'+width);
    }
  }
  await page.setViewportSize({width:390,height:844});await button('#home-mock').click();
  assert.equal(await button('[data-workspace="all"],[data-workspace="mock"]').count(),0);
  // Exercise the collection component directly against a synthetic archive.
  // Neither retired picker is exposed as a mock-exam tab any longer.
  async function collection(){
    await page.evaluate(async()=>{
      const {mountCollection}=await import('/proof-src/collection-ui.js'),{state}=await import('/proof-src/db.js');
      const root=document.createElement('div');root.id='collection-workspace';document.querySelector('#app').replaceChildren(root);
      window.component=mountCollection(root,await state(),{subject:'행정법',themeIds:[]},()=>{},()=>{});
    });
  }
  await collection();await total(78,0);
  await button('#collect-available').click();await total(78,77);await button('#collect-clear').click();await total(78,0);
  const options=page.locator('details').filter({has:button('#collect-collapse')}),presets=page.locator('details').filter({has:button('#preset-save')});
  await button('#collect-book').selectOption('law-book');await input('#collect-from','2023');await input('#collect-to','2026');
  await button('#theme-picker > summary').click();
  await button('#theme-query').fill('02');await page.waitForFunction(()=>document.querySelectorAll('[data-theme]').length===1);
  assert.equal(await button('[data-theme]').getAttribute('data-theme'),'law-2');await button('#theme-query').fill('');await button('[data-theme="law-1"]').waitFor();
  for(const id of ['law-1','law-2','law-3'])await button('[data-theme="'+id+'"]').check();
  await button('#theme-picker > summary').click();await total(75,0);assert.equal(await button('#collect-list article').count(),30);
  await button('#collect-all').click();await total(75,75);await button('#collect-pager [data-page="1"]').click();
  const page2=await button('#collect-list article').first().getAttribute('data-result-id');await button('#collect-list [data-preview]').first().click();
  assert.equal(await page.locator('#modal details[open]').count(),0);await button('[data-crop]').click();await button('[data-original] canvas').waitFor();
  await close();assert.equal(await button('#collect-list article').first().getAttribute('data-result-id'),page2);
  await button('#collect-list [data-check]').first().uncheck();await total(75,74);await button('#collect-only').click();await total(75,74);await button('#collect-only').click();
  await page.evaluate(()=>window.component.mode('mock'));
  assert.equal(await button('#collect-exams input[data-exam*="고시"]').count(),0);
  assert.equal(await button('#collect-list [data-result-id*="out-of-scope"]').count(),0);
  assert.equal((await current()).documents.some(d=>d.id==='out-of-scope-gosi'),true);
  await input('#collect-count','90');await button('#collect-sample').click();await total(75,75);assert.match(await button('#sample-feedback').innerText(),/15문항 부족/);
  await input('#collect-count','9');await button('#collect-sample').click();await total(75,9);await button('#collect-only').click();
  const prev=await button('#collect-list [data-check]').first().getAttribute('data-check');await button('#collect-list [data-swap]').first().click();assert.notEqual(await button('#collect-list [data-check]').first().getAttribute('data-check'),prev);
  await button('#collect-only').click();await page.evaluate(()=>window.component.mode('all'));await total(75,9);
  await options.locator(':scope > summary').click();await button('#collect-collapse').check();await page.waitForFunction(()=>document.querySelector('#collect-total').textContent.includes('71개 /'));
  await button('#collect-collapse').uncheck();await input('#collect-volume','40');await options.locator(':scope > summary').click();
  await presets.locator(':scope > summary').click();await button('#preset-title').fill('가상 3개 테마');await button('#preset-save').click();
  await page.waitForFunction(()=>document.querySelector('#preset-list').value);await button('#collect-sub').selectOption('행정학');
  await button('#collect-book').selectOption('admin-book');await button('#theme-picker > summary').click();await button('[data-branch="part-1"] > summary').click();
  await button('[data-group="partId"]').click();assert.match(await button('#collect-chips').innerText(),/선택 3개/);
  await button('[data-branch="ch-1"] > summary').click();await button('[data-off="chapterId"][data-id="ch-1"]').click();assert.match(await button('#collect-chips').innerText(),/선택 1개/);
  await button('#preset-load').click();await total(75,0);assert.equal(await button('#collect-from').inputValue(),'2023');
  await presets.locator(':scope > summary').click();if(await button('#theme-picker').getAttribute('open')!==null)await button('#theme-picker > summary').click();
  await button('#collect-query').fill('마지막 가상 선택지');await total(75,0);
  await button('#collect-all').click();await total(75,75);
  for(const [width,height] of [[390,844],[844,390],[820,1180],[1180,820]]){
    await page.setViewportSize({width,height});
    for(const mode of ['light','dark']){
      await page.evaluate(async(mode)=>(await import('/proof-src/interface.js')).useAppearance(mode,false),mode);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'picker fits '+width+' '+mode);
      if(height>width){await page.evaluate(()=>scrollTo(0,0));await capture('themes-'+mode+'-'+width)}
    }
  }
  await button('#collect-confirm').click();assert.match(await button('.plan-ranges').innerText(),/1권 · 40문항/);assert.match(await button('.plan-ranges').innerText(),/2권 · 35문항/);
  await button('#plan-save').click();await button('[data-volume="0"]').waitFor();
  const first=(await current()).collectionPlans[0];assert.equal(first.refs.length,75);const result=[];
  for(const [i,expected] of [40,35].entries()){
    await button('[data-volume="'+i+'"]').click();await button('#make-proof').click();
    await page.waitForFunction(n=>document.querySelector('#print-status')?.textContent.startsWith(n+'문항 · '),expected,{timeout:120000});
    const saved=(await current()).worksheets.find(w=>w.volumeNumber===i+1);
    assert.deepEqual(saved.refs,first.refs.slice(i*40,i*40+expected).map(r=>({doc:r.doc,number:r.number})));
    const checked=await page.evaluate(readPrintedPages,saved.hash);
    assert.deepEqual(checked.questions,saved.refs.map(r=>r.doc.replace('fixture-','')+'#'+r.number));
    const download=page.waitForEvent('download');await button('#pdfsave').click();
    const out=await download;assert.equal(createHash('sha256').update(await readFile(await out.path())).digest('hex'),saved.hash);
    result.push({count:expected,pages:checked.pages});await close();
  }
  await button('[data-volume="0"]').click();for(const n of [2,4])await button('[data-serial="'+n+'"]').click();
  await button('#sheet-partial').click();await page.getByRole('button',{name:/이 회차 오답만 다시 출력/}).waitFor();
  const final=await current(),sheet=final.worksheets.find(w=>w.volumeNumber===1);
  assert.deepEqual(final.events.map(e=>e.q).sort(),[1,3].map(i=>sheet.refs[i].doc+'#'+sheet.refs[i].number).sort());
  assert.equal(sheet.attempts[0].confirmed,false);assert.equal(final.documents.length,s.documents.length);assert.deepEqual(final.books,s.books);
  const again=page.waitForEvent('download');await button('#sheet-pdf').click();assert.equal(createHash('sha256').update(await readFile(await (await again).path())).digest('hex'),sheet.hash);
  await page.getByRole('button',{name:/이 회차 오답만 다시 출력/}).click();await button('#make-proof').click();await page.waitForFunction(()=>document.querySelector('#print-status')?.textContent.startsWith('2문항 · '));
  await page.evaluate(async()=>{
    const {get,state,change}=await import('/proof-src/db.js'),{storeWorksheet}=await import('/proof-src/worksheet-ui.js');
    const archive=await state(),prior=archive.worksheets.find(w=>w.volumeNumber===1),second={...archive.collectionPlans[0],id:'second-plan'};
    await change(v=>{v.collectionPlans.push(second)});
    const id=await storeWorksheet(prior.title,await get('files',prior.hash),prior.refs,{planId:second.id,volumeNumber:1});
    const saved=(await state()).worksheets.find(w=>w.id===id);
    if(id===prior.id||saved.planId!==second.id||saved.hash!==prior.hash)throw Error('Identical PDF bytes must retain independent plan identities.');
  });
  // A gap in automatically found numbers can join two questions. A common passage
  // without the individual body cannot be printed as that question either.
  await page.evaluate(async()=>{const {change}=await import('/proof-src/db.js');await change(s=>{
    const d=s.documents.find(d=>d.id==='fixture-2025');
    d.detected[5].reviewed=false;delete d.detected[6];d.detected[7].regions[0].shared=true;
    s.questions.find(q=>q.id===d.id+'#8').classificationNeedsReview=true;
  })});
  await page.reload();await button('#home-weak').waitFor();await collection();await button('#collect-book').selectOption('law-book');
  await input('#collect-from','2025');await input('#collect-to','2025');await total(24,0);
  assert.match(await button('#issues-title').innerText(),/미분류 1 · 원본 누락 0 · 영역 확인 3/);
  await button('#collect-available').click();await total(24,21);
  for(const n of [5,6,7])assert.equal(await button('[data-check="fixture-2025#'+n+'"]').isChecked(),false);
  await button('[data-preview="fixture-2025#5"]').click();await button('[data-crop]').click();
  await button('[data-original]').getByText(/다음 문항과의 경계 확인 필요/).waitFor();
  assert.equal(await button('[data-original] canvas').count(),0);await close();
  assert.deepEqual(errors,[]);console.log(JSON.stringify({engine:isWebKit?'WebKit':'Chromium',found:75,printed:result,physicalOrder:'75 colored source markers verified',graded:[2,4],presets:true,appearances:2,viewports:4}));
}catch(error){
  if(page)console.error(await page.locator('#notice,#print-status,#collect-progress,#volume-progress,#collect-total').allTextContents());
  throw error;
}finally{await context?.close();server.close()}
