import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {initial,record} from '../src/model.js';
import {fixturePaper} from './bulk-fixture.mjs';
import {testServer} from './test-server.mjs';
const require=createRequire(import.meta.url),{chromium,webkit}=require('playwright'),Zip=require('jszip');
const tablet=process.env.YU_TEST_ENGINE==='webkit',server=testServer({sourceModules:true});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base='http://127.0.0.1:'+server.address().port,url=base+'/yu-study/';
const ctx=await (tablet?webkit:chromium).launchPersistentContext('',{headless:true,...(tablet?{}:{executablePath:process.env.YU_BROWSER}),viewport:{width:834,height:1194},hasTouch:true,isMobile:tablet});
try{
  const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(15000);
  await page.addInitScript(()=>Object.defineProperty(navigator,'standalone',{configurable:true,value:true}));
  const pdf=await fixturePaper(18),s=initial(),blobs=[];
  function document(id,title,type,extra={}){
    const bytes=Buffer.concat([pdf,Buffer.from('\n%'+id)]),hash=createHash('sha256').update(bytes).digest('hex');
    const d={id,title,type,hash,filename:title+'.pdf',size:bytes.length,subject:'행정법',year:'2026',exam:'국가직 9급',form:'가',round:'1',count:18,session:id+'-s',scanned:true,...extra};
    blobs.push([hash,[...bytes]]);s.documents.push(d);s.sessions.push({id:d.session,doc:id,date:'2026-01-01'});return d;
  }
  const paper=document('paper','가상 행정법 원문','시험지'),key=document('key','가상 통합 최종 정답','정답지',{subject:'통합',combined:true,answerEdition:'최종',authority:'공식'});
  const displayPaper='2026 국가직 9급 행정법';
  const sol=document('sol','가상 해설집','문제·해설 혼합'),wrong=document('old','잘못 분류한 자료','기출문제지',{round:'2'});
  document('admin','가상 행정학 원문','기출문제지',{subject:'행정학'});document('different','다른 책형','정답지',{form:'나'});
  document('shared','공유 해설 원본','해설지',{deleted:true,round:'2'});
  wrong.solutionIds=['shared'];record(s,paper,paper.session,[2]);record(s,wrong,wrong.session,[3]);
  s.questions[0].solution={doc:sol.id,page:2};s.questions[1].memo='보존';s.questions[0].regions=[{page:1,x:.04,y:.05,w:.4,h:.21}];
  for(let i=0;i<68;i++)document('trash'+i,'삭제 연습 '+i,'기타',{deleted:true});
  await page.goto(base+'/seed.html');
  await page.evaluate(async({s,blobs})=>{
    const db=await import('/proof-src/db.js');await db.change(()=>s,blobs.map(([hash,bytes])=>[hash,new Blob([new Uint8Array(bytes)],{type:'application/pdf'})]));
  },{s,blobs});
  await page.goto(url);
  async function nav(name){
    await page.locator('nav').getByRole('button',{name,exact:true}).click();
    await page.getByRole('heading',{name:name==='홈'?'학습 서재':name,exact:true}).waitFor();
    await page.locator('main:not([aria-busy=true])').waitFor();
  }
  const click=id=>page.locator('#'+id).click(),heading=name=>page.getByRole('heading',{name,exact:true}).waitFor();
  const loaded=()=>page.waitForFunction(()=>document.querySelector('.paper canvas')?.width>350);
  const snapshot=()=>page.evaluate(async()=>(await import('/proof-src/db.js')).state());
  async function switchDoc(id,title){
    await page.evaluate(()=>{
      const check=()=>{
        if(!(document.querySelector('.paper canvas')?.width>350))window.blankFrames++;
        window.readerFrame=requestAnimationFrame(check);
      };
      window.blankFrames=0;check();
    });
    await page.locator('.workspace-tabs [data-open-material="'+id+'"]').click();
    await heading(title);await loaded();
    assert.equal(await page.evaluate(()=>{cancelAnimationFrame(window.readerFrame);return window.blankFrames}),0,'linked PDF had a blank frame');
  }
  const swipe=async(dx,dy)=>page.evaluate(({dx,dy})=>{
    const target=document.querySelector('main');
    function fire(name,x,y,end){const e=new Event(name,{bubbles:true,cancelable:true}),touch={identifier:9,clientX:x,clientY:y};
      Object.assign(e,{changedTouches:[touch],touches:end?[]:[touch]});target.dispatchEvent(e)}
    fire('touchstart',4,80);fire('touchmove',4+dx,80+dy);fire('touchend',4+dx,80+dy,true);
  },{dx,dy});
  await nav('자료실');assert.equal(await page.locator('[data-doc]').count(),3);
  assert.equal(await page.locator('#kind-tabs,#file-kind').count(),0);
  const card=page.locator('[data-card="paper"]');assert.deepEqual(await card.locator('.material-actions button').allTextContents(),['문제지','정답·해설','더보기']);
  await card.locator('[data-card-more]').click();await page.locator('#modal [data-save-paper]').waitFor();await page.locator('#modal form button').click();
  await page.locator('.library-management>summary').click();await click('manage-originals');await page.locator('#file-kind').selectOption('해설지');assert.equal(await page.locator('[data-doc]').count(),1);
  await page.locator('#file-kind').selectOption('정답지');await page.locator('[data-lib-sub="행정학"]').click();
  assert.deepEqual(await page.locator('[data-doc]').evaluateAll(bs=>bs.map(b=>b.dataset.doc)),['key']);
  await click('scope-back');await page.locator('[data-lib-sub=""][aria-pressed=true]').waitFor();
  assert.equal(await page.locator('#file-kind').count(),0);
  // Re-selecting a primary tab keeps the same input element and history entry.
  const sameTab=await page.evaluate(()=>{const field=document.querySelector('#query'),at=history.state.at;
    document.querySelector('nav [aria-current]').click();return field===document.querySelector('#query')&&!field.closest('[inert]')&&history.state.at===at});
  assert.ok(sameTab);
  // A real route change retires old controls immediately, including when an
  // outstanding IndexedDB writer delays the new archive read.
  await page.evaluate(async()=>{
    const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('yu-study-archive');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
    const tx=db.transaction('meta','readwrite'),store=tx.objectStore('meta');
    let held=true;
    window.releaseLibraryRead=()=>{held=false};
    tx.oncomplete=()=>db.close();
    function hold(){store.get('test:pending-read').onsuccess=()=>{if(held)hold()}}
    hold();
  });
  await page.locator('nav').getByRole('button',{name:'오답노트',exact:true}).click();
  const staleInteractive=await page.locator('#query').evaluate(el=>{el.focus();return document.activeElement===el});
  if(staleInteractive)await page.locator('#query').fill('보존되어야 할 입력');
  await page.evaluate(()=>{window.releaseLibraryRead();delete window.releaseLibraryRead});
  await heading('오답노트');await page.locator('nav').getByRole('button',{name:'자료실',exact:true}).click();
  await heading('자료실');assert.equal(await page.locator('#file-kind').count(),0);
  assert.equal(staleInteractive,false,'Stale library accepted input before remount; remaining value: '+await page.locator('#query').inputValue());
  await page.locator('[data-lib-sub="행정법"]').click();await page.locator('#query').fill('가상 행정법');
  await page.waitForFunction(()=>document.querySelectorAll('[data-card]').length===1);
  await page.locator('[data-card="paper"] [data-open-material="paper"]').click();await loaded();
  assert.equal(await page.locator('#zoom,.reader-header .publisher-link').count(),0);
  assert.equal(await page.locator('#prev').isDisabled(),true);
  assert.equal(await page.locator('#pg').getAttribute('inputmode'),'numeric');
  for(const width of [320,390,834]){
    await page.setViewportSize({width,height:1050});
    const layout=await page.locator('.reader-toolbar').evaluate(async toolbar=>{
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      const bounds=toolbar.getBoundingClientRect();
      const actions=[...document.querySelectorAll('.reader-actions button,.reader-toolbar button,.reader-toolbar input')];
      return {overflow:actions.some(e=>e.getBoundingClientRect().right>bounds.right+1),controls:actions.map(e=>({id:e.id||e.textContent.trim(),h:e.getBoundingClientRect().height,css:getComputedStyle(e).minHeight}))};
    });
    assert.equal(layout.overflow,false,'Reader actions overflowed at '+width+' px');
    assert.ok(layout.controls.every(c=>c.h>=44),'Reader controls lost mobile hit area at '+width+' px: '+JSON.stringify(layout.controls));
    if(process.env.YU_READER_SHOT)await page.screenshot({path:process.env.YU_READER_SHOT+'-'+width+'.png'});
  }
  await page.setViewportSize({width:834,height:1194});
  await page.locator('.reader-actions [data-resource=notes]').click();
  await page.locator('#modal[open]').waitFor();
  await page.locator('#modal form button').click();
  await click('next');await page.waitForFunction(()=>document.querySelector('#pg').value==='2');
  await page.locator('#pg').fill('1');
  await page.locator('#pg').press('Tab');
  await page.waitForFunction(()=>document.querySelector('#prev').disabled);
  await click('next');await page.waitForFunction(()=>document.querySelector('#pg').value==='2');
  await page.locator('[data-n="4"]').click();
  const paperWidth=()=>page.locator('.sheet').evaluate(el=>el.clientWidth);
  const narrow=await paperWidth();
  await click('reader-wide');
  assert.ok(await paperWidth()>narrow+200);
  assert.equal(await page.locator('#reader-panel').isVisible(),false);
  assert.equal(await page.locator('#reader-wide').getAttribute('aria-expanded'),'false');
  assert.equal(await page.locator('#pg').inputValue(),'2');
  const sheet=page.locator('.sheet');
  const position=()=>sheet.evaluate(async el=>{
    await new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(ok))));
    return {width:el.clientWidth,y:el.scrollTop};
  });
  await sheet.evaluate(el=>el.scrollTop=55);
  const portrait=await position();assert.ok(portrait.y>0);
  await page.setViewportSize({width:1194,height:834});
  const landscape=await position();assert.ok(landscape.width>portrait.width+120);
  assert.ok(Math.abs(landscape.y-portrait.y*landscape.width/portrait.width)<=2,JSON.stringify({portrait,landscape}));
  await page.setViewportSize({width:834,height:1194});
  const returned=await position();
  assert.ok(Math.abs(returned.y-portrait.y)<=2,JSON.stringify({portrait,returned}));
  await page.setViewportSize({width:640,height:950});
  await page.locator('#reader-panel').waitFor();
  await page.locator('#reader-wide').waitFor({state:'hidden'});
  await page.setViewportSize({width:834,height:1194});
  await page.locator('#reader-wide').waitFor();
  await click('reader-wide');
  assert.equal(await paperWidth(),narrow);
  assert.equal(await page.locator('[data-n="4"]').getAttribute('aria-pressed'),'true');
  const scroll=await page.locator('.sheet').evaluate(el=>{el.scrollTo(0,65);return [el.scrollLeft,el.scrollTop]});
  await switchDoc('key',key.title);assert.equal(await page.locator('.numbers').count(),0);
  await switchDoc('sol',sol.title);await switchDoc('paper',displayPaper);
  assert.equal(await page.locator('#pg').inputValue(),'2');assert.ok(await page.locator('.sheet').evaluate(el=>Math.abs(el.querySelector('.paper').getBoundingClientRect().width-el.clientWidth)<1));
  assert.deepEqual(await page.locator('.sheet').evaluate(el=>[el.scrollLeft,el.scrollTop]),scroll);
  assert.equal(await page.locator('[data-n="4"]').getAttribute('aria-pressed'),'true');
  await swipe(18,100);await heading(displayPaper);await swipe(130,6);
  await heading('자료실');assert.equal(await page.locator('#query').inputValue(),'가상 행정법');
  assert.equal(await page.locator('[data-card]').count(),1);
  await nav('오답노트');await page.locator('[data-subject="행정법"]').click();
  await click('notebook-back');await page.locator('[data-subject=""][aria-pressed=true]').waitFor();
  await page.locator('[data-detail="paper#2"]').click();await click('goto-solution');await heading(sol.title);await loaded();
  assert.equal(await page.locator('#pg').inputValue(),'2');await click('view-back');await page.locator('#modal #goto-original').waitFor();
  await page.keyboard.press('Escape');await page.locator('#modal').waitFor({state:'hidden'});
  await page.locator('nav').getByRole('button',{name:'자료실',exact:true}).click();await heading('자료실');assert.equal(await page.locator('#query').inputValue(),'가상 행정법');await click('clear-quick-library');await click('library-edit');await page.locator('[data-select="old"]').check();await click('edit-selected');
  await page.locator('#bulk-kind').selectOption('해설지');page.once('dialog',d=>d.accept());await click('apply-batch');
  await page.waitForFunction(()=>!document.querySelector('#modal').open);
  let a=await snapshot();assert.equal(a.documents.find(d=>d.id==='old').hash,wrong.hash);assert.equal(a.questions.find(q=>q.doc==='old').memo,'보존');assert.equal(a.events.length,2);
  await click('trash');await heading('자료실 휴지통');await swipe(125,5);await heading('자료실');
  await click('trash');await page.locator('nav').getByRole('button',{name:'자료실',exact:true}).click();await heading('자료실');assert.equal(await page.locator('#file-kind').count(),0);
  await click('trash');await click('empty-library-trash');await click('stop-purge');
  assert.equal((await snapshot()).documents.length,s.documents.length);
  await click('empty-library-trash');
  await page.evaluate(()=>{
    const original=window.setTimeout;
    window.setTimeout=function(fn,delay,...args){
      if(delay===0&&document.querySelector('#purge-files')?.closest('[aria-busy=true]')&&document.querySelector('#modal [role=status]')?.textContent.includes('32 /'))return 0;
      return original.call(window,fn,delay,...args);
    };
  });
  await click('purge-files');await page.waitForFunction(()=>document.querySelector('#modal [role=status]')?.textContent.includes('32 /'));
  await page.reload();await nav('자료실');await click('trash');await click('resume-purge');await click('purge-files');
  await page.waitForFunction(()=>!document.querySelector('#modal').open);
  a=await snapshot();assert.equal(a.documents.filter(d=>d.deleted).length,1);assert.ok(a.documents.find(d=>d.id==='shared'));
  assert.equal(a.events.length,2);assert.deepEqual(a.questions.find(q=>q.id==='paper#2').regions,s.questions[0].regions);
  await click('brand-home');await heading('학습 서재');await nav('설정');await page.locator('main > footer.settings-credit').waitFor();assert.equal(await page.locator('main > :last-child').textContent(),'Made by Yuchan.');
  await page.locator('summary').filter({hasText:'저장 공간 관리'}).click();await click('settings-back');
  await page.waitForFunction(()=>document.querySelector('[data-settings-panel="storage"]')?.open===false);
  await nav('자료실');await click('bring');
  const zip=new Zip(),path='2026/국가직9급/제1회/행정법_가_추가.pdf',bytes=Buffer.concat([pdf,Buffer.from('\n%manifest-study')]);
  const {PDFDocument}=require('pdf-lib'),appended=await PDFDocument.create();
  appended.addPage().drawText('1. Fictional question only');
  appended.addPage().drawText('Answer: B. Explanation: a fictional worked example');
  zip.file('2025/지방직9급/행정학_시험지.pdf',await appended.save());
  zip.file(path,bytes);zip.file('manifest.json',JSON.stringify({files:[{path,type:'mixed',sha256:createHash('sha256').update(bytes).digest('hex')}]}));
  await page.locator('#bulk-files').setInputFiles({name:'연습.zip',mimeType:'application/zip',buffer:await zip.generateAsync({type:'nodebuffer'})});
  await page.locator('#bulk-register').waitFor();assert.match(await page.locator('#modal').innerText(),/해설지 2/);await click('bulk-register');await click('bulk-library');
  const imported=(await snapshot()).documents.find(d=>d.title.includes('추가'));assert.equal(imported.type,'문제·해설 혼합');assert.equal(imported.analysisState,'off');
  await page.locator('#file-kind').waitFor();assert.equal(await page.locator('#file-kind').inputValue(),'해설지');
  const mixed=(await snapshot()).documents.find(d=>d.title==='행정학_시험지');assert.equal(mixed.type,'문제·해설 혼합');assert.equal(mixed.analysisState,'off');
  async function single(name,tag,override){
    await nav('홈');await page.locator('#pdf-files').setInputFiles({name,mimeType:'application/pdf',buffer:Buffer.concat([await appended.save(),Buffer.from('\n%'+tag)])});
    await page.locator('#add').waitFor();
    if(override){await page.locator('#type').selectOption('정답지');await page.locator('#title').fill('직접 수정한 정답표')}
    await click('add');await page.locator('#modal').waitFor({state:'hidden'});
    await page.locator('#file-kind').waitFor();assert.equal(await page.locator('#file-kind').inputValue(),override?'정답지':'해설지');
    return (await snapshot()).documents.find(d=>d.filename===name);
  }
  assert.equal((await single('2024_국가직9급_행정학.pdf','single')).type,'문제·해설 혼합');
  const manual=await single('2023_국가직9급_행정법.pdf','manual',true);assert.equal(manual.type,'정답지');assert.equal(manual.title,'직접 수정한 정답표');
  await page.waitForFunction(()=>navigator.serviceWorker.controller?.state==='activated');
  const controlled=await page.reload();assert.equal(controlled.fromServiceWorker(),true);
  const stopped=new Promise(resolve=>server.close(resolve));server.closeAllConnections();await stopped;
  await assert.rejects(fetch(page.url()));
  if(!tablet&&process.platform!=='win32')await ctx.setOffline(true);
  const restarted=await page.reload();assert.equal(restarted.fromServiceWorker(),true);
  await nav('자료실');await card.locator('[data-card-more]').click();await page.locator('#modal [data-open-material="key"]').click();await heading(key.title);await loaded();
  await switchDoc('paper',displayPaper);assert.equal(await page.locator('#pg').inputValue(),'2');assert.ok(await page.locator('.sheet').evaluate(el=>Math.abs(el.querySelector('.paper').getBoundingClientRect().width-el.clientWidth)<1));
  assert.deepEqual(errors,[]);console.log('PASS '+(tablet?'WebKit':'Chromium')+' companion roles, matching, selected draft, compact reader toolbar, page and scroll restore, detail return, edge/vertical gesture, mixed ZIP, protected source, purge interruption and offline restart.');
}finally{await ctx.close();if(server.listening)server.close()}
