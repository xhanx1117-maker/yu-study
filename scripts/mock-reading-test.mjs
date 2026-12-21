import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {chromium,webkit} from 'playwright';
import {practiceFixture} from './practice-fixture.mjs';
import {testServer} from './test-server.mjs';

// Use only synthetic practice papers in a disposable profile. Exercise a long
// passage and explanation so the two panes really need their own scroll areas.
const fixture=await practiceFixture();
const [first,second]=fixture.papers,long=first.paper.questions[2];
long.prompt+='\n'+'문단 안에서 서로 다른 조건을 비교하는 예시 문장입니다. '.repeat(80);
long.solution+='\n'+'문제에서 주어진 정보를 차례로 확인하는 예시 해설입니다. '.repeat(70);
const inline=second.paper.questions[13];
inline.inline=true;
inline.prompt+='\n① A ② B ③ C ④ D';
inline.solution+='\n\n전체 해석\n예시 해석 <b>text</b>\n\n구문\n예시 구문';
for(const item of fixture.papers)item.paperHash=createHash('sha256').update(JSON.stringify(item.paper)).digest('hex');
const rows=fixture.papers.flatMap(({paper})=>paper.questions);
const server=testServer({sourceModules:true});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base='http://127.0.0.1:'+server.address().port+'/yu-study/';
const engine=process.env.YU_TEST_ENGINE==='webkit'?webkit:chromium;
const tablet={width:1194,height:834};
let ctx;
try{
  ctx=await engine.launchPersistentContext('',{headless:true,serviceWorkers:'block',hasTouch:true,isMobile:true,
    viewport:tablet,executablePath:engine===chromium?process.env.YU_BROWSER:undefined});
  const page=await ctx.newPage(),errors=[],downloads=[];
  page.setDefaultTimeout(20000);
  page.on('pageerror',e=>errors.push(e.message));
  page.on('download',file=>downloads.push(file.suggestedFilename()));
  const el=s=>page.locator(s),tap=s=>el(s).tap();
  const read=s=>el('.mock-reading '+s);
  const number=read('[data-review-number]'),problem=read('.review-problem'),solution=read('.review-solution');
  const state=()=>page.evaluate(async()=>{
    const {state}=await import('/proof-src/db.js'),s=await state();
    return {worksheets:s.worksheets||[],events:s.events||[],questions:s.questions||[]};
  });
  async function check(serial,subset=null){
    const q=rows[serial-1];
    await solution.filter({hasText:q.solution.split('\n')[0]}).waitFor();
    assert.equal(await number.inputValue(),String(serial));
    const subject=serial<=25?'국어':'영어';
    assert.ok((await number.locator('option:checked').textContent()).startsWith(subject+' '+q.number+'번'));
    const body=await problem.textContent(),notes=await solution.textContent();
    assert.ok(body.includes(q.prompt.trim()));
    if(q.passage){
      assert.ok(body.includes(q.passage));
      assert.deepEqual(await problem.locator('u').allTextContents(),['Sample','Sample']);
    }
    for(const line of q.solution.split('\n'))assert.ok(notes.includes(line.trim()));
    for(const reason of q.optionReasons)assert.ok(notes.includes(reason));
    const begin=serial<=25?1:26;
    const scope=subset||Array.from({length:25},(_,i)=>i+begin);
    assert.deepEqual(await number.locator('option').evaluateAll(opts=>opts.map(o=>Number(o.value))),scope);
    assert.equal(await read('[data-review-prev]').isDisabled(),serial===scope[0]);
    assert.equal(await read('[data-review-next]').isDisabled(),serial===scope.at(-1));
    assert.equal(await read('#mock-answers [aria-current]').getAttribute('data-to'),String(serial));
    assert.equal(await read('#mock-answers [aria-current] b').textContent(),q.answer);
    assert.equal(await read('#mock-answers button').count(),25);
    assert.equal(await read('#mock-answers').getAttribute('aria-label'),subject+' 정답표');
  }
  async function geometry(viewport){
    await page.setViewportSize(viewport);
    // Wait for the viewport change and any short page transition to settle.
    const result=await el('.mock-reading').evaluate(async host=>{
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      await Promise.allSettled(host.getAnimations({subtree:true}).filter(a=>a.effect.getTiming().iterations!==Infinity).map(a=>a.finished));
      const panes=['.review-problem','.review-solution'].map(s=>host.querySelector(s));
      const rects=panes.map(p=>p.getBoundingClientRect());
      return {overflow:Math.max(...[host,...panes].map(p=>p.scrollWidth-p.clientWidth)),
        inside:rects.every(r=>r.left>=-1&&r.right<=innerWidth+1&&r.width>180),
        split:rects[0].right<=rects[1].left&&Math.abs(rects[0].top-rects[1].top)<3,
        stacked:rects[0].bottom<=rects[1].top+1};
    });
    assert.ok(result.inside&&result.overflow<=2,JSON.stringify({viewport,result}));
    if(viewport.width>viewport.height)assert.ok(result.split,'Problem should sit to the left of its explanation');
    else assert.ok(result.stacked,'Problem should precede its explanation in portrait');
  }
  async function closeReader(){
    await read('[data-review-back]').tap();
    await el('#modal').waitFor({state:'hidden'});
  }
  await page.goto(base);
  await tap('#home-mock');
  await el('#mock-draft-file').setInputFiles({name:'sample.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(fixture))});
  await el('#session-workspace [data-total]').filter({hasText:'50문항'}).waitFor();
  const imported=await state();
  await tap('[data-session-reading]');await check(1);await closeReader();
  await tap('[data-pick="국어"]');
  await tap('[data-session-reading]');
  await solution.filter({hasText:'예시 해설 1-1'}).waitFor();
  assert.equal(await number.locator('option').count(),25);
  await closeReader();
  await tap('[data-pick="국어"]');
  await tap('[data-workspace=shelf]');
  await tap('[data-edition-reading]');await check(1);
  await read('[data-read-subject="영어"]').tap();await check(26);
  await number.selectOption('39');await check(39);
  assert.equal(await problem.locator('.review-choice').count(),0);
  await solution.getByRole('button',{name:'전체 해석',exact:true}).tap();
  await solution.getByText('예시 해석 <b>text</b>',{exact:true}).waitFor();
  await closeReader();
  assert.deepEqual(await state(),imported);
  await tap('[data-use-edition]');
  await tap('#session-workspace [type=submit]');
  await el('#modal section[aria-busy=false] #proof-reading').waitFor();
  const before=await state(),pageNo=await el('#proof-page').innerText();
  await tap('#proof-reading');
  await check(1);
  assert.equal(await number.locator('option').count(),25);
  await read('[data-review-next]').tap();await check(2);
  await read('[data-review-next]').tap();await check(3);
  await geometry(tablet);
  const font=()=>problem.evaluate(node=>parseFloat(getComputedStyle(node.querySelector('p')).fontSize));
  const answerSize=()=>read('#mock-answers [aria-current] b').evaluate(b=>parseFloat(getComputedStyle(b).fontSize));
  const normal=await font(),normalAnswer=await answerSize();
  await read('[data-note-size]').tap();await geometry(tablet);
  assert.ok((await font())>normal);
  assert.ok(normalAnswer>=20&&(await answerSize())>normalAnswer,'zoom enlarges the on-screen answer key');
  await problem.evaluate(p=>p.scrollTop=160);
  assert.ok((await problem.evaluate(p=>p.scrollTop))>0);
  assert.equal(await solution.evaluate(p=>p.scrollTop),0);
  await solution.evaluate(p=>p.scrollTop=80);
  assert.ok((await solution.evaluate(p=>p.scrollTop))>0);
  assert.ok((await problem.evaluate(p=>p.scrollTop))>0);
  // Returning to a long question must not reset either reading position.
  const offsets=()=>page.evaluate(()=>[...document.querySelectorAll('.mock-reading .review-page > div')].map(p=>p.scrollTop));
  const beforeResume=await offsets();
  assert.equal(beforeResume.length,2);
  await page.evaluate(()=>{
    window.dispatchEvent(new Event('blur'));
    document.activeElement.blur();
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('focus'));
  });
  await geometry(tablet);
  assert.deepEqual(await offsets(),beforeResume);
  await page.keyboard.press('ArrowRight');await check(4);
  await page.keyboard.press('ArrowLeft');await check(3);
  for(const viewport of [{width:834,height:1194},{width:390,height:844},tablet]){
    await geometry(viewport);await check(3);
    if(viewport.width===390){
      const jump=read('[data-read-jump]');
      await jump.tap();await jump.filter({hasText:'문제로'}).waitFor();
      await page.waitForFunction(()=>{
        const pane=document.querySelector('.mock-reading .review-page');
        return pane.querySelector('.review-solution').getBoundingClientRect().top<=pane.getBoundingClientRect().top+3;
      });
      await jump.tap();await jump.filter({hasText:'해설로'}).waitFor();
      await page.waitForFunction(()=>document.querySelector('.mock-reading .review-page').scrollTop<1);
    }
  }
  await geometry({width:320,height:568});
  await number.selectOption('25');await check(25);
  await read('[data-key-toggle]').tap();
  assert.ok(await read('#mock-answers').evaluate(key=>{
    const current=key.querySelector('[aria-current]');
    const active=current.getBoundingClientRect();
    const bg=getComputedStyle(current).backgroundColor;
    if(bg===getComputedStyle(key.querySelector('button:not([aria-current])')).backgroundColor||
       bg===getComputedStyle(current.querySelector('b')).color)return false;
    if(![...key.querySelectorAll('b')].every(el=>{
      const style=getComputedStyle(el);
      return parseFloat(style.fontSize)>=20&&Number(style.fontWeight)>=650&&el.scrollWidth<=el.parentElement.clientWidth;
    }))return false;
    return active.bottom<=key.getBoundingClientRect().bottom+1;
  }));
  await read('#mock-answers [data-to="24"]').tap();await check(24);
  assert.ok(await read('#mock-answers').isHidden());
  await geometry(tablet);
  await read('[data-note-size]').tap();
  await number.selectOption('25');await check(25);
  assert.equal(await read('[data-review-next]').isDisabled(),true);
  await read('[data-read-subject="영어"]').tap();await check(26);
  await read('[data-read-subject="국어"]').tap();await check(25);
  await read('[data-read-subject="영어"]').tap();await check(26);
  await number.selectOption('50');await check(50);
  await read('[data-review-prev]').tap();await check(49);
  await read('[data-review-back]').tap();
  await el('#proof-keep').waitFor();
  assert.equal(await el('#proof-page').innerText(),pageNo);
  assert.deepEqual(await state(),before);
  await el('#proof-grade').waitFor();
  if(engine===webkit)await tap('#proof-grade');
  else{
    await tap('#proof-keep');
    await tap('#proof-keep[data-grade-sheet]');
  }
  await tap('[data-serial="1"]');await tap('[data-grade-mode=uncertain]');await tap('[data-serial="2"]');
  await tap('.sheet-timing summary');
  await el('[data-minutes="국어"]').fill('32');
  await tap('#sheet-key-toggle');await el('[data-serial="2"] .sheet-key').waitFor();
  const draft=()=>page.evaluate(()=>({
    attempt:document.querySelector('#sheet-attempt').value,
    marks:[...document.querySelectorAll('[data-serial][aria-pressed=true]')].map(b=>[b.dataset.serial,b.classList.contains('uncertain')]),
    minutes:document.querySelector('[data-minutes="국어"]').value,
    key:document.querySelector('#sheet-key-toggle').getAttribute('aria-pressed'),
    summary:document.querySelector('#sheet-checked').textContent
  }));
  const pending=await draft(),stored=await state();
  assert.deepEqual(pending.marks,[['1',false],['2',true]]);
  assert.equal(pending.minutes,'32');
  assert.equal(stored.worksheets.length,1);
  assert.equal(stored.worksheets[0].attempts.length,0);
  await page.emulateMedia({reducedMotion:'reduce'});
  await tap('#sheet-reading');assert.equal(await read('[data-read-subject="영어"]').count(),0);await check(1);
  await read('[data-review-back]').tap();await el('#sheet-confirm').waitFor();
  assert.deepEqual(await draft(),pending);
  await tap('#sheet-reading');
  await read('[data-read-filter]').selectOption('△');
  await check(2,[2]);
  await tap('#modal form button');await el('#sheet-confirm').waitFor();
  assert.deepEqual(await draft(),pending);
  assert.deepEqual(await state(),stored);
  page.once('dialog',d=>d.accept());await tap('#sheet-confirm');
  await el('#sheet-score').filter({hasText:'96점'}).waitFor();
  await tap('[data-grade-subject="영어"]');
  await tap('[data-grade-mode=uncertain]');await tap('[data-serial="26"]');
  page.once('dialog',d=>d.accept());await tap('#sheet-confirm');
  await el('#sheet-score').filter({hasText:'100점'}).waitFor();
  await tap('#modal form button');await el('#modal').waitFor({state:'hidden'});
  const scored=await state(),attempt=scored.worksheets[0].attempts[0];
  assert.deepEqual(attempt.wrong,[1]);
  assert.deepEqual(attempt.uncertain,[2]);
  assert.deepEqual(scored.worksheets[0].attempts[1].uncertain,[26]);
  await tap('[data-workspace=shelf]');await tap('[data-round="0"]');
  await el('[data-number]').selectOption('25');
  await tap('[data-round-reading]');await check(26);
  await read('[data-read-filter]').selectOption('△');await check(26,[26]);
  await read('[data-read-subject="국어"]').tap();await check(1);
  await read('[data-read-filter]').selectOption('오답');await check(1,[1]);
  await read('[data-read-subject="영어"]').tap();await check(26,[26]);
  await read('#mock-answers [data-to="27"]').tap();await check(27);
  assert.equal(await read('[data-read-filter]').inputValue(),'');
  await read('[data-read-subject="국어"]').tap();await check(1,[1]);
  assert.equal(await read('[data-read-filter]').inputValue(),'오답');
  await read('[data-read-subject="영어"]').tap();await check(27);
  await closeReader();
  assert.equal(await el('[data-number]').inputValue(),'25');
  await tap('[data-paper]');await tap('#modal [data-next]');
  await el('#modal [data-prev]:enabled').waitFor();
  const storedPage=el('#modal [data-page]'),canvas=el('#modal canvas.round-pdf');
  const image=await canvas.evaluate(node=>node.toDataURL());
  assert.equal(await storedPage.innerText(),'2 / 10쪽');
  await tap('[data-stored-reading]');await check(1);
  await read('[data-read-subject="영어"]').tap();await check(26);
  await read('[data-review-back]').tap();
  await canvas.waitFor();
  assert.equal(await storedPage.innerText(),'2 / 10쪽');
  assert.ok((await canvas.evaluate(node=>node.toDataURL()))===image,'Stored PDF page changed');
  assert.deepEqual(await state(),scored);
  await tap('[data-stored-reading]');
  await read('[data-read-subject="영어"]').tap();
  await read('[data-read-filter]').selectOption('△');await check(26,[26]);
  await page.goto(base);
  const resume=el('[data-resume-review]');
  await resume.waitFor();assert.match(await resume.innerText(),/영어 1번/);
  await resume.tap();await check(26,[26]);
  await read('.finish-review').tap();
  await el('#modal').waitFor({state:'hidden'});
  await resume.waitFor({state:'detached'});
  await page.reload();await el('#home-next').waitFor();
  assert.equal(await resume.count(),0);
  assert.deepEqual(await state(),scored);
  assert.deepEqual(downloads,[]);
  assert.deepEqual(errors,[]);
  console.log('PASS',engine.name(),'practice reader, split layout, zoom, subject numbering, preview and unsaved marks');
}finally{await ctx?.close();server.close()}
