import assert from 'node:assert/strict';
import {chromium,webkit} from 'playwright';
import {PDFDocument} from 'pdf-lib';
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
  await tap('go','themes');
  assert.ok(await action('try-topics').isDisabled());
  await tap('pick-topic','AL-68');await tap('pick-topic','AL-31');
  await tap('try-topics');await question();
  assert.match(await panel.locator('.rc-session-meta').innerText(),/1 \/ 4/);
  assert.equal(await panel.locator('.rc-solution').count(),0);
  await tap('back');
  assert.equal(await panel.locator('.rc-topic[aria-pressed=true]').count(),2);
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
  // A prior review session must survive an ungraded OX preview and a retry.
  const history=await deck();
  await page.goto(new URL('/seed.html',url).href);
  const pdf=await PDFDocument.create();pdf.addPage().drawText('Meeting record');
  await page.evaluate(async bytes=>{
    const {change,hash}=await import('/proof-src/db.js');
    const blob=new Blob([new Uint8Array(bytes)],{type:'application/pdf'}),digest=await hash(blob);
    const today=new Date().toISOString(),checkedAt=today.slice(0,10);
    await change(s=>{
      s.documents.push({id:'demo',hash:digest,title:'행정법 가상 회의록',type:'문제지',subject:'행정법',year:'2025',
        exam:'국가직 9급',count:1,pages:1,form:'가',created:today,countKnown:true});
      s.questions.push({id:'demo#1',number:1,doc:'demo',regions:[],theme:null,secondary:[],memo:'',status:'미복습',
        text:'1. 회의 기록에 대한 설명으로 옳지 않은 것은? ① 회의는 오전에 시작되었다. ② 회의에 다섯 명이 참석했다. ③ 회의는 오후에 시작되었다. ④ 회의는 공개로 진행되었다.'});
      s.studyNotes=[{id:'demo-note',kind:'explanation',title:'회의 기록',body:'오전에 공개로 회의를 열었고 다섯 명이 참석했다.',
        questionIds:['demo#1'],sources:['가상 회의록'],created:today,checkedAt,answer:'3',personalExplanation:true,subjects:['행정법'],
        law:{status:'검토 완료',checkedAt,current:'가상 회의록 확인',atExam:'같은 회의록 확인'},
        options:['오전이었다.','다섯 명이었다.','오후가 아닌 오전이었다.','공개 회의였다.'].map((reason,i)=>({number:i+1,ox:i===2?'X':'O',reason}))}];
    },[[digest,blob]]);
  },Array.from(await pdf.save()));
  await page.goto(url);await enter();await tap('go','all');
  await panel.locator('[data-field=kind]').selectOption('ox');
  assert.equal(await panel.locator('.rc-row').count(),4);
  await tap('inspect');await result();await tap('next-preview');
  await tap('start');await question();
  const firstQuestion=await panel.locator('.rc-question').innerText();
  // A guessed X must not reveal the answer. App switching and touch keep
  // the last picked word, and changing one's mind must not record a trial.
  await tap('find');await key('x');
  const words=panel.locator('.rc-question [data-word]');
  await words.first().waitFor();
  assert.equal(await panel.locator('.rc-solution,.rc-error,.rc-guide,.rc-verdict').count(),0);
  await words.nth(1).tap();
  await panel.locator('.paper-content').evaluate(node=>{
    node.focus();window.dispatchEvent(new Event('focus'));
  });
  assert.equal(await page.evaluate(()=>document.activeElement.dataset.word),'1');
  await key('ArrowLeft');await key('Enter');
  assert.equal(await panel.locator('[data-word][aria-pressed=true]').count(),2);
  await tap('reconsider');
  assert.equal(await words.count(),0);
  assert.equal(await panel.locator('.rc-question').innerText(),firstQuestion);
  await tap('find');
  assert.deepEqual(await deck(),history);
  const pick=firstQuestion.includes('오후')?'O':'X';
  await tap('judge',pick);await tap('next-preview');await tap('prev-preview');
  assert.match(await panel.locator('.rc-verdict').innerText(),/오답/);
  await key('ArrowRight');assert.equal(await panel.locator('.rc-solution').count(),0);
  for(let i=1;i<4;i++){await tap('reveal');await tap('next-preview')}
  await finish();assert.match(await panel.locator('.rc-finished').innerText(),/1장 중 0장 정답[\s\S]*정답만 본 OX 3장/);
  assert.deepEqual(await deck(),history);
  await tap('retry');await question();
  assert.equal(await panel.locator('.rc-question').innerText(),firstQuestion);
  assert.equal(await panel.locator('.rc-solution').count(),0);
  await key(pick.toLowerCase());await key('ArrowRight');await finish();await tap('enroll-misses');
  await action('enroll-misses').waitFor({state:'detached'});
  const enrolled=await deck();
  assert.deepEqual(enrolled.run,history.run);
  assert.deepEqual(enrolled.cards.slice(0,-1),history.cards);
  assert.equal(enrolled.cards.length,history.cards.length+1);
  assert.deepEqual(enrolled.cards.at(-1).log,[]);
  await tap('back');assert.equal(await panel.locator('.rc-row').count(),4);
  await tap('back');await tap('subject','행정학');await tap('go','themes');
  await tap('subject','행정법');await tap('pick-topic','AL-68');await tap('subject','행정법');
  assert.equal(await action('pick-topic','AL-68').getAttribute('aria-pressed'),'true');
  await tap('back');assert.equal(await action('subject','행정법').getAttribute('aria-pressed'),'true');
  // Practice is ungraded, even when opened in the middle of a scheduled run.
  await tap('go','practice');
  assert.equal(await action('practice','mixed').count(),0);
  assert.match(await action('practice','행정법').innerText(),/4장/);
  await tap('practice','행정법');await question();
  assert.equal(await panel.locator('.rc-solution,.rc-guide,.rc-error,.rc-cite').count(),0);
  const text=await panel.locator('.rc-question').innerText();
  await key('d');await result();
  assert.match(await panel.locator('.rc-verdict').innerText(),/△ 헷갈림/);
  const original=el('.rc-source-sheet[open]');
  await key('r');await original.locator('li[aria-current]').waitFor();
  assert.equal(await original.locator('li').count(),4);
  assert.equal(await original.locator('li[aria-current] span').last().innerText(),text);
  assert.match(await original.locator('h3').innerText(),/옳지 않은/);
  await key('ArrowRight');await key('Escape');
  await original.waitFor({state:'detached'});
  assert.equal(await panel.locator('.rc-question').innerText(),text);
  await key('ArrowRight');await question();
  const second=await panel.locator('.rc-question').innerText();
  const wrong=second.includes('오후')?'O':'X';
  await tap('judge',wrong);await result();
  // Reopening from the home screen retains responses and never enters a rated queue.
  await page.reload();await enter();await tap('go','practice');
  await tap('practice','resume');await result();
  assert.equal(await panel.locator('.rc-question').innerText(),second);
  assert.match(await panel.locator('.rc-verdict').innerText(),/오답/);
  assert.deepEqual(await deck(),enrolled);
  await key('ArrowLeft');await result();
  assert.match(await panel.locator('.rc-verdict').innerText(),/△ 헷갈림/);
  await key('ArrowRight');await key('ArrowRight');
  for(let i=2;i<4;i++){await key('Space');await result();await key('ArrowRight')}
  await finish();assert.match(await panel.locator('.rc-finished').innerText(),/1장 중 0장 정답[\s\S]*헷갈림 1장[\s\S]*정답만 본 OX 2장/);
  await tap('subset','wrong');assert.match(await action('retry').innerText(),/틀린 1장/);
  await tap('subset','unsure');await tap('retry');await question();
  assert.equal(await panel.locator('.rc-question').innerText(),text);
  // A second tap on a newly rendered control at the previous location
  // must not unintentionally move on to another prompt.
  const locked=await panel.evaluate(async p=>{
    const press=b=>b.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,detail:1,clientX:422,clientY:703}));
    const answer=p.querySelector('[data-act=judge][data-id="△"]');
    press(answer);
    await new Promise(resolve=>setTimeout(resolve,0));
    const advance=p.querySelector('[data-act=next-preview]');
    return !!advance&&!press(advance);
  });
  assert.ok(locked);await result();await key('ArrowRight');await finish();
  assert.deepEqual(await deck(),enrolled);
  await tap('back');await action('practice','recent').waitFor();
  assert.equal(await action('practice','resume').count(),0);
  assert.equal(await action('practice','recent').isEnabled(),true);
  await tap('practice','recent');await question();
  assert.equal(await panel.locator('.rc-solution').count(),0);
  await tap('back');await tap('back');await panel.locator('.rc-dash').waitFor();
  assert.deepEqual(await deck(),enrolled);
  // A scheduled uncertain answer persists as its own choice. The one-minute
  // relearning step must not turn it into an incorrect exam response.
  await tap('go','mine');await panel.locator('[data-field=kind]').selectOption('ox');
  assert.equal(await panel.locator('.rc-row').count(),1);
  await panel.locator('[data-field=mode]').selectOption('all');await tap('start');
  if(await action('confirm').count())await tap('confirm');
  await question();await tap('judge','△');await result();
  assert.equal(await panel.locator('[data-act=rate]:enabled').count(),1);
  await key('1');await finish();
  assert.match(await panel.locator('.rc-finished').innerText(),/△ 1장/);
  const rated=await deck(),current=rated.cards.find(c=>c.kind==='ox');
  assert.deepEqual(current.log[0].slice(1),[1,'△']);
  await home();await tap('go','missed');
  await panel.locator('[data-field=review]').selectOption('difficult');
  assert.match(await panel.locator('.rc-row').filter({hasText:'△ 헷갈림'}).innerText(),/△ 헷갈림/);
  await panel.locator('.paper-close').tap();
  await panel.waitFor({state:'detached'});
  // Real ZIP roundtrip inside this isolated, synthetic archive. Duplicate
  // merges preserve per-card revisions. Local practice shortcuts stay local.
  await page.goto(new URL('/seed.html',url).href);
  page.once('dialog',d=>d.accept());
  const roundtrip=await page.evaluate(async()=>{
    const {transferPackage,restore}=await import('/proof-src/backup.js');
    const {get}=await import('/proof-src/db.js');
    const {saveDeck,loadDeck}=await import('/proof-src/recall-store.js');
    const {undoRating}=await import('/proof-src/recall-model.js');
    const original=await loadDeck(),recent=await get('meta','recall:recent:v1');
    const file=(await transferPackage()).blob;
    await saveDeck(original,undoRating(original));
    const conflict=await saveDeck(original,original).then(()=>false,()=>true);
    await restore(file);
    const cleared=!await get('meta','recall:recent:v1');
    await restore(file,{merge:true,interactive:false});
    await restore(file,{merge:true,interactive:false});
    const restored=await loadDeck();
    return {conflict,hadPreview:!!recent?.rows?.length,cleared,cards:restored.cards,run:restored.run};
  });
  assert.deepEqual(roundtrip,{conflict:true,hadPreview:true,cleared:true,cards:rated.cards,run:rated.run});
  // Reuse the real reader and its persisted card after the backup merge.
  // A tap detaches it, a fresh view restores it with the same schedule.
  const reader=el('[data-reading-number="1"]');
  const row=reader.locator('.reading-options li[data-option="'+current.ref.option+'"]');
  const card=row.locator('.recall-save');
  const openReading=async pressed=>{
    await page.goto(url);await el('[data-menu="1"]').tap();
    await el('[data-card="demo"] [data-resource]').first().tap();
    await reader.locator('[data-lesson="choices"]').tap();
    await row.locator('.recall-save[aria-pressed="'+pressed+'"]:enabled').waitFor();
  };
  await openReading(true);
  await card.tap();
  await row.locator('.recall-save[aria-pressed=false]:enabled').waitFor();
  const detached=(await deck()).cards.find(c=>c.id===current.id);
  assert.ok(detached.removed);
  assert.deepEqual(detached.savedReview.log,current.log);
  assert.equal(await row.locator('.ox-bookmark').getAttribute('aria-pressed'),'false');
  await openReading(false);
  await card.tap();
  await row.locator('.recall-save[aria-pressed=true]:enabled').waitFor();
  const resumed=await deck(),reattached=resumed.cards.find(c=>c.id===current.id);
  assert.equal(resumed.cards.length,rated.cards.length);
  assert.deepEqual(reattached.schedule,current.schedule);
  assert.deepEqual(reattached.log,current.log);
  assert.deepEqual(errors,[]);
  console.log(wk?'WebKit':'Chromium','recall: preview, subjects, resume, undo, due time, hold, OX review, source, practice, △, duplicate merges and ZIP restore passed');
}finally{
  await context?.close();
  server.close();
}
