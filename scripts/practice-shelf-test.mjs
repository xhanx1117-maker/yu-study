import {checkScreenKey} from './screen-key.mjs';
import assert from 'node:assert/strict';
import path from 'node:path';
import {readFile,mkdir} from 'node:fs/promises';
import {chromium,webkit} from 'playwright';
import {PDFDocument} from 'pdf-lib';
import {testServer} from './test-server.mjs';
import {validate} from '../src/model.js';
import {fixtureBundle,correctionFixture} from './practice-fixture.mjs';

const server=testServer({sourceModules:true});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
const base='http://127.0.0.1:'+server.address().port+'/yu-study/';
const engine=process.env.YU_TEST_ENGINE==='webkit'?'webkit':'chromium',data=await fixtureBundle(3);
const captureDir=process.env.YU_RELEASE_CAPTURE;
if(captureDir)await mkdir(captureDir,{recursive:true});
let context,page,phase='start';
try{
  context=await (engine==='webkit'?webkit:chromium).launchPersistentContext('',{headless:true,serviceWorkers:'block',acceptDownloads:true,
    isMobile:true,hasTouch:true,viewport:{width:1194,height:834},colorScheme:'dark',...(engine==='chromium'?{executablePath:process.env.YU_BROWSER}:{})});
  page=await context.newPage();page.setDefaultTimeout(15000);
  // Windows Chromium can expose Web Share. Exercise the download fallback
  // deterministically before enabling the separate native-share fixture.
  await page.addInitScript(()=>Object.defineProperty(navigator,'canShare',{configurable:true,value:()=>false}));
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error'&&!m.text().includes('정답 정보가 바뀌었어요'))console.error('Console error',m.text().slice(0,800))});
  const el=selector=>page.locator(selector),click=selector=>el(selector).click(),see=(selector,hasText)=>el(selector).filter({hasText}).first().waitFor();
  const close=async()=>{await click('#modal form button');await el('#modal').waitFor({state:'hidden'})};
  const current=()=>page.evaluate(async()=>(await (await import('/proof-src/db.js')).state()));
  const load=async raw=>el('#mock-draft-file').setInputFiles({name:'sample-set.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(raw))});
  async function capture(name){
    if(captureDir)await page.screenshot({path:path.join(captureDir,engine+'-'+name+'.png'),animations:'disabled'});
    const overflow=await page.evaluate(()=>[...document.querySelectorAll('html,#modal[open] .modal-panel,.practice-shelf,.review-page,.weak-types,.batch-list')]
      .filter(n=>n.clientWidth&&n.scrollWidth>n.clientWidth+2).map(n=>[n.className,n.clientWidth,n.scrollWidth]));
    assert.deepEqual(overflow,[],name+' has horizontal overflow');
  }
  const checkFooters=async (subjects,bytes)=>{
    const footers=await page.evaluate(async values=>{
      const {openPdf,textContent}=await import('/proof-src/pdf.js');
      const pdf=await openPdf(values?new Uint8Array(values):window.sharedFile),result=[];
      try{
        for(let i=1;i<=pdf.numPages;i++){
          const p=await pdf.getPage(i),width=p.getViewport({scale:1}).width;
          const items=(await textContent(p)).items.filter(t=>t.str.trim()&&t.transform[5]<30);
          result.push(items.map(t=>[t.str,Math.abs(t.transform[4]+t.width/2-width/2)<.5]));
          p.cleanup();
        }
        return result;
      }finally{await pdf.destroy()}
    },bytes?[...bytes]:null);
    assert.deepEqual(footers,Array.from({length:subjects*5},(_,i)=>[[(i%5+1)+' / 5',true]]));
  };
  const exported=async (selector,subjects)=>{
    const done=page.waitForEvent('download');await click(selector);
    const bytes=await readFile(await (await done).path()),pdf=await PDFDocument.load(bytes);
    if(subjects)await checkFooters(subjects,bytes);
    assert.ok(pdf.getPages().every(p=>Math.abs(p.getWidth()-595)<2&&Math.abs(p.getHeight()-842)<2));
    return pdf;
  };
  const grade=async expected=>{
    page.once('dialog',d=>d.accept());
    await click('#sheet-confirm');await see('#sheet-score',expected);
  };
  phase='atomic import';
  await page.goto(base);await click('#home-mock');
  const broken=structuredClone(data);broken.papers.at(-1).paper.questions[24].answer='4';
  await load(broken);await see('#notice','정답 정보가 바뀌었어요');
  assert.equal((await current()).documents.length,0);
  await load(data);await see('[data-edition-status]','국어 · 사용 전');
  const original=await current();validate(original);assert.equal(original.documents.length,6);
  assert.equal(await el('[data-edition] option').count(),3);
  await capture('shelf');
  phase='subject folders before any sheet is printed';
  assert.deepEqual(await el('[data-folder] small').allTextContents(),['3','3','3']);
  await click('[data-folder="영어"]');
  assert.equal(await el('[data-edition-status]').textContent(),'영어 · 사용 전');
  await el('[data-edition]').selectOption('2');
  await click('[data-edition-reading]');
  await see('[data-review-number]','영어 1번');
  assert.equal(await el('[data-review-number] option').count(),25);
  assert.equal(await el('[data-read-subject]').count(),0);
  await click('[data-review-back]');
  await click('[data-print-batch]');await see('.batch-end','25문항');
  await click('[data-upcoming]');await see('.batch-end','75문항');
  assert.equal(await el('.batch-row [data-paper-id]').count(),3);
  assert.equal(await el('.batch-row').filter({hasText:'국어'}).count(),0);
  await close();
  await click('[data-folder="국어"]');await see('[data-edition-status]','국어 · 사용 전');
  await click('[data-folder="영어"]');assert.equal(await el('[data-edition]').inputValue(),'2');
  await click('[data-folder=""]');
  assert.equal(await el('[data-edition]').inputValue(),'0');
  assert.deepEqual((await current()).worksheets,original.worksheets);
  await click('[data-next-practice="1"]');await see('#session-workspace [data-total]','총 25문항');
  assert.deepEqual(await el('[data-pick][aria-pressed=true]').allTextContents(),['영어']);
  await click('#brand-home');await see('#home-practice','국어 1회 · 영어 1회');await capture('home');
  await click('#home-practice');
  phase='batch selection';
  await see('.batch-end','50문항');
  await click('[data-clear]');assert.ok(await el('[data-batch-build]').isDisabled());
  await click('[data-upcoming]');await see('.batch-end','150문항');
  await click('[data-clear]');await el('.practice-search select').selectOption('');
  await el('.practice-search input').fill('1');assert.equal(await el('.batch-row').count(),1);
  await click('[data-whole]');await el('.practice-search input').fill('');
  await el('.batch-row').nth(1).locator('[data-paper-id]').first().click();
  await see('.batch-end','75문항');await capture('batch');
  await el('.practice-search input').fill('3');await click('[data-only]');
  assert.equal(await el('.batch-row').count(),2);
  assert.equal(await el('[data-paper-id]').count(),3);
  await click('[data-only]');assert.equal(await el('.batch-row').count(),1);
  await el('.practice-search input').fill('');
  phase='cancel before write';
  await el('[data-batch-build]').evaluate(b=>{b.click();b.click()});
  await see('.batch-select [role=status]','취소했어요');
  assert.equal((await current()).worksheets?.length||0,0);
  phase='batch and answer key';
  await click('[data-batch-build]');await el('[data-batch-grade="1"]').waitFor();
  const batch=await exported('[data-batch-print]',3);
  assert.equal(batch.getPageCount(),15);
  const labels=batch.getSubject().split('\n');
  assert.equal(labels.length,75);
  assert.deepEqual([0,25,50].map(i=>labels[i].split(' =')[0]),['국어 1번','영어 1번','국어 1번']);
  assert.equal(await el('[data-batch-key]').count(),2);
  for(const [i,subjects] of [['국어','영어'],['국어']].entries()){
    const answers=subjects.flatMap(subject=>data.papers.find(({paper})=>paper.subject===subject&&paper.round===i+1)
      .paper.questions.map(q=>q.answer));
    await checkScreenKey(page,'[data-batch-key="'+i+'"]',subjects,answers);
  }
  assert.equal((await current()).worksheets.length,2);
  await capture('batch-ready');
  await click('[data-batch-reading="1"]');
  await see('.lesson-source','제2회');
  assert.equal(await el('[data-review-number] option').count(),25);
  phase='resume question reading without a tap';
  await el('[data-review-number]').focus();
  await page.evaluate(()=>{
    window.dispatchEvent(new Event('blur'));
    window.dispatchEvent(new Event('focus'));
  });
  await page.keyboard.press('ArrowRight');
  assert.equal(await el('[data-review-number]').inputValue(),'2');
  assert.ok(await el('.mock-reading').evaluate(v=>v.contains(document.activeElement)&&document.activeElement.tagName!=='SELECT'));
  await page.keyboard.press('ArrowLeft');
  assert.equal(await el('[data-review-number]').inputValue(),'1');
  await el('[data-read-filter]').focus();
  assert.ok(await el('[data-read-filter]').evaluate(node=>node.dispatchEvent(
    new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true}))));
  await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));
  await page.keyboard.press('ArrowRight');
  assert.equal(await el('[data-review-number]').inputValue(),'2');
  await click('[data-review-back]');
  assert.ok(await page.evaluate(()=>window.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',cancelable:true}))));
  phase='batch and answer key';
  await click('[data-batch-reading="0"]');
  await see('.lesson-source','제1회');
  assert.equal(await el('[data-review-number] option').count(),25);
  await click('[data-read-subject="영어"]');
  assert.equal(await el('[data-review-number] option').count(),25);
  assert.equal(await el('[data-review-number]').inputValue(),'26');
  await see('.lesson-source','영어 1번');
  await click('[data-review-back]');
  // Preserve coverage of pre-split archived joint attempts and their cross-subject review PDFs.
  phase='legacy paired grade';
  await page.evaluate(async()=>{
    const {change}=await import('/proof-src/db.js');
    const {markWorksheet}=await import('/proof-src/worksheet-model.js');
    await change(s=>{
      const sheet=s.worksheets.find(w=>w.refs.length===50);
      markWorksheet(s,sheet.id,'legacy-joint','',[],false);
    });
  });
  const legacy=async()=>{await el('#sheet-attempt').selectOption('legacy-joint');await el('[data-serial="50"]').waitFor()};
  await click('[data-batch-grade="0"]');await legacy();await click('[data-serial="1"]');
  await click('[data-grade-mode=uncertain]');await click('[data-serial="26"]');
  await grade('98점');
  const saved=await current(),sheet=saved.worksheets.find(w=>w.refs.length===50);validate(saved);
  assert.deepEqual(sheet.attempts[0].wrong,[1]);assert.deepEqual(sheet.attempts[0].uncertain,[26]);
  assert.equal(sheet.refs[0].doc,original.documents[0].id);assert.equal(sheet.refs[25].doc,original.documents[1].id);
  await exported('#sheet-pdf',2);
  assert.deepEqual((await current()).worksheets,saved.worksheets);
  await capture('graded');
  phase='filtered review';
  await click('[data-sheet-review]');await see('.review-problem h3','국어 1번');await see('.review-solution','예시 해설 0-1');
  const checkSubject=async (name,serial)=>{
    assert.equal(await el('[data-review-subject]').inputValue(),name);
    assert.deepEqual(await el('[data-review-number] option').evaluateAll(nodes=>nodes.map(n=>n.value)),[serial]);
    assert.deepEqual(await el('#mock-answers button').evaluateAll(nodes=>nodes.map(n=>n.dataset.to)),[serial]);
    assert.equal(await el('#mock-answers [aria-current]').getAttribute('data-to'),serial);
    assert.ok((await el('#mock-answers [aria-current]').boundingBox()).width<90);
  };
  await checkSubject('국어','1');
  assert.equal(await el('.review-problem u').count(),2);
  assert.ok(await el('[data-review-prev]').isDisabled());
  const split=await el('.review-page').evaluate(n=>n.firstElementChild.getBoundingClientRect().right<n.lastElementChild.getBoundingClientRect().left);
  assert.equal(split,true);
  await capture('review');await click('[data-review-next]');await see('.review-problem h3','영어 1번');
  await checkSubject('영어','26');
  await el('[data-review-subject]').selectOption('국어');await checkSubject('국어','1');
  await el('[data-review-subject]').selectOption('영어');await checkSubject('영어','26');
  await see('.review-answer','정답 2번');await see('.review-solution','예시 해설 1-1');
  assert.ok(await el('[data-review-next]').isDisabled());
  phase='review keyboard after focus leaves a disabled button';
  // Safari can return focus to the document when the final page disables Next.
  await page.evaluate(()=>document.activeElement?.blur());
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  assert.ok(await el('.review-split').evaluate(v=>v.contains(document.activeElement)));
  assert.ok(await page.evaluate(()=>window.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',altKey:true,cancelable:true}))));
  await see('.review-problem h3','영어 1번');
  await page.keyboard.press('ArrowLeft');await see('.review-problem h3','국어 1번');
  await page.keyboard.press('ArrowRight');await see('.review-problem h3','영어 1번');
  await page.keyboard.press('ArrowLeft');await see('.review-problem h3','국어 1번');
  phase='filtered review PDF';
  const reviewPdf=async mode=>{
    const filter='[data-review-filter='+mode+']';
    await click(filter);await el(filter+'[aria-pressed=true]').waitFor();
    const pdf=await exported('[data-review-pdf]');
    // WebKit can report the download before the output log finishes saving.
    await el('[data-review-pdf]:enabled').waitFor();
    return pdf;
  };
  await click('[data-note-size]');
  const flag=await reviewPdf('flag');await see('.review-problem h3','영어 1번');
  assert.equal(await el('[data-review-subject]').isVisible(),false);
  await checkSubject('영어','26');
  assert.match(flag.getSubject(),/^△ · 영어 1번/);assert.doesNotMatch(flag.getSubject(),/국어/);
  const wrong=await reviewPdf('wrong');await see('.review-problem h3','국어 1번');
  await checkSubject('국어','1');
  assert.match(wrong.getSubject(),/^오답 · 국어 1번/);assert.doesNotMatch(wrong.getSubject(),/영어/);
  assert.equal((await reviewPdf('both')).getSubject().split('\n').length,2);
  await page.emulateMedia({reducedMotion:'reduce',colorScheme:'light'});
  await page.evaluate(async()=>(await import('/proof-src/interface.js')).useAppearance('light'));
  for(const [width,height] of [[834,1194],[680,900],[390,844],[320,700]]){
    await page.setViewportSize({width,height});await click('[data-review-next]');await capture('review-'+width);
    assert.equal(await el('.review-page').evaluate(n=>n.getAnimations().length),0);
    await click('[data-review-prev]');
  }
  await page.setViewportSize({width:1194,height:834});await click('[data-review-back]');await see('#sheet-score','98점');await close();
  await see('#home-practice','국어 3회 · 영어 2회');
  assert.equal(await page.evaluate(()=>window.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',cancelable:true}))),true);
  phase='reopen without reassigning attempts';
  await click('#home-practice');await click('[data-clear]');await el('[data-whole]').first().click();
  await click('[data-batch-build]');await click('[data-batch-grade="0"]');await legacy();await see('#sheet-score','98점');await close();
  assert.deepEqual((await current()).worksheets,saved.worksheets);
  await click('#home-mock');await el('[data-edition]').selectOption('1');await see('[data-edition-status]','채점 전');
  await el('[data-edition]').selectOption('0');await see('[data-edition-status]','국어 · 96점');
  await click('[data-progress=영어]');await legacy();await see('#sheet-score','98점');await close();
  for(const [width,height] of [[320,765],[390,844],[680,900],[768,1024],[834,1194],[1194,834]]){
    await page.setViewportSize({width,height});
    await capture('shelf-graded-'+width);
    const controls=await page.evaluate(()=>Array.from(document.querySelectorAll('#round-workspace :is(button,select)'))
      .filter(el=>el.offsetWidth&&(el.offsetWidth<44||el.offsetHeight<44||el.tagName==='BUTTON'&&el.scrollWidth>el.clientWidth+2))
      .map(el=>[el.outerHTML.slice(0,70),el.offsetWidth,el.offsetHeight]));
    assert.deepEqual(controls,[],'shelf touch targets at '+width);
  }
  await click('[data-folder="국어"]');await click('[data-weak]');
  await see('.weak-types section','국어');
  assert.equal(await el('.weak-types section').count(),1);
  await see('.weak-actions','1문항');
  await click('[data-weak-review]');await see('.review-problem h3','국어 1번');await click('[data-review-back]');
  await see('.weak-actions','1문항');
  assert.equal(await el('.weak-types section').count(),1);
  await close();await click('[data-folder=""]');
  await click('[data-weak]');await see('.weak-actions','2문항');await capture('weak');
  await see('.weak-types section','정답률 96%');await see('.weak-types section','정답률 100%');
  for(const [width,height] of [[834,1194],[680,900],[390,844]]){
    await page.setViewportSize({width,height});await capture('weak-'+width);
  }
  await page.setViewportSize({width:1194,height:834});
  phase='weakness retest';
  await click('[data-all-types]');assert.equal(await el('[data-weak-paper]').isDisabled(),true);
  await el('[data-type]').first().click();await see('.weak-actions','1문항');
  await click('[data-weak-review]');await see('.review-problem h3','국어 1번');await click('[data-review-back]');
  await see('.weak-actions','1문항');
  await click('[data-all-types]');await click('[data-all-types]');
  await el('.weak-options select').first().selectOption('flag');await see('.weak-actions','1문항');
  await click('[data-weak-paper]');await click('#make-proof');await el('#modal section[aria-busy="false"] #pdfsave').waitFor();
  await exported('#pdfsave');await click('#proof-keep[data-grade-sheet]');
  await grade('100점');await close();await click('[data-weak]');await see('.weak-actions','1문항');
  await see('.weak-types section','모두 정답');
  await close();
  const retest=await current();validate(retest);
  const retry=retest.worksheets.find(w=>w.refs.length===1);
  assert.equal(retry.refs[0].doc,original.documents[1].id);assert.equal(retry.refs[0].number,1);
  phase='errata';
  const revision=correctionFixture(data.papers[0]),update={format:data.format,version:2,papers:[revision]};
  page.once('dialog',d=>d.dismiss());await load(update);
  await el('#mock-draft-pick:enabled').waitFor();assert.equal((await current()).documents.length,6);
  page.once('dialog',d=>d.accept());await load(update);await see('#notice','수정판 1개');
  await el('[data-edition]').selectOption('0');await see('[data-edition-status]','이전 판 응시');
  await click('[data-errata]');await see('.revision-block','예시 정답과 근거 수정');await capture('errata');await close();
  const amended=await current();validate(amended);
  assert.equal(amended.documents.length,7);assert.deepEqual(amended.worksheets,retest.worksheets);
  assert.deepEqual(amended.events,retest.events);
  assert.equal(amended.documents.at(-1).hash,original.documents[0].hash);
  assert.equal(await page.evaluate(async key=>{
    const {get,hash}=await import('/proof-src/db.js');
    return hash(await get('files',key));
  },original.documents[0].hash),original.documents[0].hash);
  assert.notEqual(amended.documents.at(-1).id,original.documents[0].id);
  await click('[data-progress=영어]');await legacy();await see('#sheet-score','98점');await el('[data-revision-alert]').waitFor();
  await click('[data-serial="3"]');await click('[data-revision-alert] summary');
  await see('[data-revision-alert] .revision-block','예시 정답과 근거 수정');
  assert.equal(await el('[data-serial="3"]').getAttribute('aria-pressed'),'true');
  await click('[data-serial="3"]');await click('[data-revision-alert] summary');
  await click('[data-sheet-review]');await see('.review-version','예시 정답과 근거 수정');
  await see('.review-solution','예시 해설 0-1');await see('.review-answer','정답 1번');await close();
  await click('[data-print-batch]');await click('[data-clear]');await el('.batch-row').first().locator('[data-paper-id]').first().click();
  await click('[data-batch-build]');await click('[data-batch-grade="0"]');await click('#sheet-key-toggle');
  await see('[data-serial="1"] .sheet-key','2');
  await click('[data-serial="1"]');await grade('96점');await click('[data-sheet-review]');
  await see('.review-solution','수정된 예시 해설 2-1');await see('.review-answer','정답 2번');await close();
  const final=await current();validate(final);assert.equal(final.worksheets.length,4);
  phase='backup restore';
  page.once('dialog',d=>d.accept());
  await page.evaluate(async()=>{
    const {transferPackage,restore}=await import('/proof-src/backup.js');
    const file=new File([(await transferPackage()).blob],'example.zip',{type:'application/zip'});
    if(!await restore(file))throw Error('restore cancelled');
    await restore(file,{merge:true,interactive:false});
  });
  const restored=await current();validate(restored);
  assert.deepEqual(restored.worksheets,final.worksheets);
  assert.deepEqual(restored.documents.map(d=>d.practicePaper),final.documents.map(d=>d.practicePaper));
  assert.deepEqual(restored.events,final.events);assert.equal(restored.sessions.length,final.sessions.length);
  phase='touch, PDF sharing and cancel';
  await page.reload();await see('#home-practice','국어 3회 · 영어 2회');
  await page.evaluate(()=>{
    window.shareChecks=[];
    Object.defineProperty(navigator,'canShare',{configurable:true,value:({files})=>files.length===1&&files[0].type==='application/pdf'});
    Object.defineProperty(navigator,'share',{configurable:true,value:async({files:[file]})=>{
      window.sharedFile=file;
      window.shareChecks.push([file.name,file.size,await file.slice(0,5).text()]);
      if(window.shareChecks.length===1)throw new DOMException('cancelled','AbortError');
    }});
  });
  await page.setViewportSize({width:834,height:1194});
  await el('#home-practice').tap();await see('.batch-end','50문항');await capture('batch-portrait');
  for(const [width,height] of [[680,900],[390,844]]){
    await page.setViewportSize({width,height});await capture('batch-'+width);
  }
  await page.setViewportSize({width:1194,height:834});
  await el('[data-clear]').tap();await el('.batch-row').nth(1).locator('[data-paper-id]').first().tap();
  await see('.batch-end','25문항');await el('[data-batch-build]').tap();
  await el('[data-batch-print]').waitFor();
  assert.equal(await el('[data-batch-print]').innerText(),'인쇄');
  const printed=async()=>(await current()).outputLog.filter(e=>e.method==='pdf-share').length;
  const beforeShare=await printed();
  await el('[data-batch-print]').tap();await see('#modal [role=status]','취소');
  assert.equal(await printed(),beforeShare);
  await el('[data-batch-print]').tap();await see('#modal [role=status]','인쇄 여부는 선택한 앱 또는 프린터에서');
  await page.waitForFunction(async n=>{
    const {state}=await import('/proof-src/db.js');
    return (await state()).outputLog.filter(e=>e.method==='pdf-share').length===n+1;
  },beforeShare);
  const receipt=el('[data-mark-printed]');
  assert.equal(await receipt.getAttribute('aria-pressed'),'false');
  await receipt.tap();
  await el('[data-mark-printed][aria-pressed=true]').waitFor();
  const marked=await page.evaluate(async()=>{
    const {queueReceipts}=await import('/proof-src/printed-state.js');
    return queueReceipts(await (await import('/proof-src/db.js')).state());
  });
  assert.equal(marked.length,1);
  assert.ok(marked[0].sheet);
  await receipt.tap();
  await el('[data-mark-printed][aria-pressed=false]').waitFor();
  const calls=await page.evaluate(()=>window.shareChecks);
  assert.equal(calls.length,2);assert.deepEqual(calls[0],calls[1]);
  await checkFooters(1);
  assert.equal(await page.evaluate(async key=>{
    const {get,hash}=await import('/proof-src/db.js');
    return hash(await get('files',key));
  },data.papers[2].pdfHash),data.papers[2].pdfHash);
  assert.equal(calls[0][2],'%PDF-');assert.match(calls[0][0],/제2회.*국어.*pdf$/);
  assert.deepEqual((await current()).worksheets,restored.worksheets);
  assert.deepEqual(errors,[]);
  console.log('PASS '+engine+' · atomic bundle, 75 slots and key, separate grades, filtered notes, weak retest, immutable errata, restore and merge');
}catch(error){
  console.error('PHASE '+phase);
  if(page){
    console.error(await page.evaluate(()=>[...document.querySelectorAll('#notice,#print-status,[role=status],#modal[open] h2')].map(n=>n.textContent.slice(0,150))));
    if(captureDir)await page.screenshot({path:path.join(captureDir,engine+'-failure.png')}).catch(()=>{});
  }
  throw error;
}finally{await context?.close();server.close()}
