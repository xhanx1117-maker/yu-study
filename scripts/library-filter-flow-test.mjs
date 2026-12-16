import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import path from 'node:path';
import {fixturePaper} from './bulk-fixture.mjs';
import {testServer} from './test-server.mjs';

const {chromium,webkit}=createRequire(import.meta.url)('playwright');
const hash=x=>createHash('sha256').update(x).digest('hex');
const server=testServer({sourceModules:true}),engine=process.env.YU_TEST_ENGINE==='webkit'?webkit:chromium;
let context;
try{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  context=await engine.launchPersistentContext('',{headless:true,hasTouch:true,viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce',
    ...(engine===chromium?{executablePath:process.env.YU_BROWSER}:{})});
  const page=await context.newPage();page.setDefaultTimeout(18000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
  if(process.env.YU_TEST_SOURCE){
    const src=path.resolve(process.env.YU_TEST_SOURCE);
    await page.route(origin+'/yu-study/',route=>route.fulfill({path:path.join(src,'../index.html'),contentType:'text/html'}));
    await page.route(origin+'/yu-study/src/*',route=>{
      const name=path.basename(new URL(route.request().url()).pathname);
      return route.fulfill({path:path.join(src,name),contentType:name.endsWith('.css')?'text/css':'text/javascript'});
    });
  }
  const bytes=await fixturePaper(4),localBytes=await fixturePaper(5),paperId='PRB-1234567890ABCDEF';
  const questions=[['의미를 고르시오.','가상 조건 A'],['가상 조건 B가 성립하는가?','선지 B'],['가상 조건 C','선지 C'],['별도 질문','선지 D']]
    .map(([stem,option],i)=>({id:paperId+'-Q'+(i+1),number:i+1,parts:['',stem,'',option,'선지 2','선지 3','선지 4',''],answer:'1',source:'가상 정답',status:'공개 정답',warnings:[],group:''}));
  const p={id:paperId,examId:'EXM-2026-01',subjectCode:'01',subjectName:'행정학개론',subject:'행정학',year:'2026',exam:'국가직 9급',sourceExam:'가상',form:'가',count:4,available:4,title:'공식연습',pdfHash:hash(bytes),contentHash:hash(JSON.stringify(questions)),answerHash:''};
  await page.goto(origin+'/yu-study/proof.html');
  await page.evaluate(async({p,questions,bytes,localBytes,localHash})=>{
    const {change,putMeta}=await import('/proof-src/db.js');
    const crop=n=>({page:1,x:.027,y:.065+(n-1)*.262,w:.45,h:.18});
    await putMeta('auto-regions:sample-58:'+localHash,{1:{regions:[crop(1)],reviewed:true},2:{text:'외부 저장 문항 본문'}});
    await change(s=>{
      const meta={subject:p.subject,exam:'국가직',year:p.year,grade:'9급',date:'2026-04-01',type:'기출문제지',count:4,scanned:true};
      s.books.push({id:'book',subject:p.subject,title:'가상 교재',themes:['red','blue','other'].map(id=>({id,title:id}))});
      function document(id,changes={}){
        const d={...meta,id,session:id+'-session',hash:s.documents.length.toString(16).padStart(64,'0'),title:'가상 '+id,filename:id+'.pdf',...changes};
        s.documents.push(d);s.sessions.push({id:d.session,doc:d.id,date:'2020-01-01'});return d;
      }
      document('official',{hash:p.pdfHash,officialPaperId:p.id,title:p.title,form:p.form,detected:{1:{regions:[crop(1)],reviewed:true},2:{regions:[crop(2)],reviewed:true}}});s.officialPapers=[p];s.bankTags=[];
      for(const [i,theme] of ['red','blue','other','blue'].entries())s.bankTags.push({id:questions[i].id,paperId:p.id,subject:p.subject,number:i+1,theme,secondary:[],group:'',concept:'',difficulty:'',revision:'version-'+i,parents:[]});
      function local(id,changes={},theme='red'){
        const d=document(id,changes);
        s.questions.push({id:id+'#1',doc:id,number:1,theme,secondary:[],text:'가상 조건을 다룬 연습',regions:[],status:'미복습',memo:''});
        return d;
      }
      for(let i=0;i<60;i++)local('sample-'+String(i).padStart(2,'0'),{date:i%2?'2026-04-01':'2026-05-31',...(i===58?{hash:localHash,count:5,externalRegions:true,favorite:true}:{})},i%2?'red':'blue');
      local('old-year',{year:'2023',date:'2023-05-01',exam:'지방직'});local('other-exam',{exam:'지방직'});document('supplement',{type:'기타 자료'});
      local('archive-2014',{year:'2014',date:'2014-05-01'});
      local('archive-2012',{year:'2012',date:'2012-05-01'});
      local('first-paper',{year:'2015',date:'2015-05-01'});
      local('later-paper',{year:'2027',date:'2027-05-01'});
      local('outside-range',{year:'2028',date:'2028-05-01'});
      local('next-recruitment',{year:'2027',recruitmentYear:'2027',date:'2026-08-01',subject:'국어',exam:'경찰간부'});
      local('wrong-grade',{grade:'7급'});local('too-early',{date:'2026-03-31'});local('too-late',{date:'2026-06-01'});
      local('no-date',{date:''});local('wrong-subject',{subject:'국어'});local('wrong-theme',{},'other');
      const split=local('different-questions',{},'other');
      s.questions.push({id:split.id+'#2',doc:split.id,number:2,theme:'red',secondary:[],text:'주제만 일치',regions:[],status:'미복습',memo:''});
    },[[p.pdfHash,new Blob([Uint8Array.from(bytes)],{type:'application/pdf'})],[localHash,new Blob([Uint8Array.from(localBytes)],{type:'application/pdf'})],[p.contentHash,new Blob([JSON.stringify(questions)],{type:'application/json'})]]);
  },{p,questions,bytes:[...bytes],localBytes:[...localBytes],localHash:hash(localBytes)});
  await page.goto(origin+'/yu-study/');
  const nav=n=>page.locator('[data-menu="'+n+'"]').click();
  // Back/forward snapshots from an older app must only restore today's visible search conditions.
  const legacy=await page.evaluate(async()=>{
    const {restoreLibrary,librarySnapshot}=await import('/proof-src/library-ui.js');
    restoreLibrary({year:'2026',extra:'정답지 미보유',order:'즐겨찾기순',status:'미풀이',review:true,themeIds:['other']});
    return librarySnapshot();
  });
  assert.equal(legacy.year,'2026');for(const key of ['status','extra','order','review','themeIds'])assert.ok(!(key in legacy));
  await nav(1);
  const rail=page.locator('.library-years');
  await rail.waitFor();
  const yearLabels=['전체',...Array.from({length:13},(_,i)=>String(15+i))];
  assert.deepEqual(await rail.locator('[data-lib-year]').allTextContents(),yearLabels);
  assert.deepEqual(await rail.locator('[data-lib-year]').evaluateAll(bs=>bs.map(b=>b.getAttribute('aria-label'))),
    ['전체 연도',...yearLabels.slice(1).map(y=>'20'+y+'년')]);
  assert.equal(await page.locator('[data-card]').first().getAttribute('data-card'),'later-paper');
  // Native touch sequence on Chromium. WebKit's automation supports a native
  // tap; use its mouse pointer for the captured drag through the same handlers.
  const session=engine===chromium?await context.newCDPSession(page):null;
  for(const size of [{width:390,height:844},{width:820,height:1180},{width:1180,height:820}]){
    await page.setViewportSize(size);
    await rail.locator('[data-lib-year=""]').tap();
    // Catch CSS that renders "20" before each two-digit label on tablets.
    assert.equal(await rail.locator('[data-lib-year="2026"] span').evaluate(el=>getComputedStyle(el,'::before').content.includes('20')),false);
    assert.ok(await rail.locator('.library-year-scroll').evaluate(el=>el.scrollHeight<=el.clientHeight+1));
    const center=async year=>{
      const b=await rail.locator('[data-lib-year="'+year+'"]').boundingBox();
      return {x:Math.round(b.x+b.width/2),y:Math.round(b.y+b.height/2)};
    };
    const all=await center(''),mid=await center('2026'),last=await center('2023');
    const start=async p=>{if(session)await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[p]});
      else{await page.mouse.move(p.x,p.y);await page.mouse.down()}};
    const move=p=>session?session.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[p]}):page.mouse.move(p.x,p.y);
    const end=()=>session?session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]}):page.mouse.up();
    const count=page.locator('#library-result-count'),before=await count.textContent(),scroll=await page.evaluate(()=>scrollY);
    const first=await page.locator('[data-card]').first().elementHandle();
    await start(all);
    await move(last);
    await rail.locator('.year-preview[data-lib-year="2023"]').waitFor();
    await move({x:mid.x+55,y:mid.y});
    await rail.locator('.year-preview[data-lib-year="2026"]').waitFor();
    assert.equal(await count.textContent(),before);
    assert.equal(await first.evaluate(n=>n.isConnected),true);
    assert.equal(await page.evaluate(()=>scrollY),scroll);
    await end();
    await rail.locator('[data-lib-year="2026"][aria-pressed=true]').waitFor();
    await rail.evaluate(el=>el.addEventListener('pointerdown',e=>el.dataset.testPointer=e.pointerId,{once:true}));
    await start(mid);await move(last);
    if(session)await session.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});
    else{
      await rail.evaluate(el=>el.dispatchEvent(new PointerEvent('pointercancel',{pointerId:Number(el.dataset.testPointer),bubbles:true})));
      await end();
    }
    await page.waitForFunction(()=>!document.querySelector('.year-dragging'));
    assert.equal(await rail.locator('[data-lib-year="2026"]').getAttribute('aria-pressed'),'true');
    await rail.locator('[data-lib-year=""]').tap();
    await rail.locator('[data-lib-year=""][aria-pressed=true]').waitFor();
  }
  await session?.detach();
  await page.setViewportSize({width:390,height:844});
  const railBefore=await rail.boundingBox();
  assert.ok(railBefore.x<=10,'year rail is anchored at the viewport edge');
  await page.evaluate(()=>window.scrollBy(0,680));
  const railAfter=await rail.boundingBox();
  assert.ok(Math.abs(railBefore.y-railAfter.y)<1,'year rail stays fixed while results scroll');
  await page.evaluate(()=>window.scrollTo(0,0));
  assert.equal(await rail.locator('[data-lib-year="2014"]').count(),0);
  await page.locator('.library-filters > summary').click();
  const archive=page.locator('#lib-archive-year');
  await archive.selectOption('archive');
  assert.deepEqual(await page.locator('[data-card]').evaluateAll(nodes=>nodes.map(n=>n.dataset.card)),['archive-2014','archive-2012']);
  await archive.selectOption('2012');
  assert.equal(await page.locator('[data-card]').count(),1);
  assert.equal(await rail.locator('[aria-pressed=true]').count(),0);
  assert.equal(await archive.locator('option[value="2027"]').count(),0);
  await archive.selectOption('2028');
  assert.deepEqual(await page.locator('[data-card]').evaluateAll(nodes=>nodes.map(n=>n.dataset.card)),['outside-range']);
  await rail.locator('[data-lib-year="2015"]').tap();
  assert.equal(await archive.inputValue(),'');
  assert.deepEqual(await page.locator('[data-card]').evaluateAll(nodes=>nodes.map(n=>n.dataset.card)),['first-paper']);
  await rail.locator('[data-lib-year="2016"]').tap();
  assert.match(await page.locator('#library-result-count').innerText(),/2016년.*시험지 0개/);
  await rail.locator('[data-lib-year="2027"]').tap();
  assert.deepEqual(await page.locator('[data-card]').evaluateAll(nodes=>nodes.map(n=>n.dataset.card)),['later-paper']);
  await rail.locator('[data-lib-year="2026"]').click();
  await page.locator('[data-card="next-recruitment"]').waitFor();
  await rail.locator('[data-lib-year=""]').click();
  assert.equal(await archive.inputValue(),'');
  await page.locator('.library-filters > summary').click();
  assert.equal(await page.locator('#kind-tabs,#file-kind').count(),0);
  await page.locator('.library-management>summary').click();await page.locator('#manage-originals').click();
  await page.locator('#file-kind').selectOption('기타 자료');assert.equal(await page.locator('#library-results [data-card]').count(),1);
  await page.locator('#scope-back').click();await page.locator('#file-kind').waitFor({state:'detached'});
  await page.locator('[data-lib-sub="행정학"]').click();
  const tabs=page.locator('#lib-subjects');
  assert.deepEqual(await tabs.locator('button').allTextContents(),['전체','국어','영어','행정법','행정학']);
  assert.ok(await tabs.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await page.locator('.library-filters>summary').click();
  assert.equal(await page.locator('#subject,#lib-from,#lib-until,#study-filter,#review-filter,#lib-extra,#lib-order,#lib-theme-panel').count(),0);
  assert.equal(await page.locator('.library-filters>summary').textContent(),'검색 조건');
  assert.deepEqual(await page.locator('[data-lib-year]').allTextContents(),yearLabels);
  await page.locator('[data-lib-year="2026"]').click();await page.locator('#lib-category').selectOption('국가직');await page.locator('#exam').selectOption('국가직');
  await page.locator('#lib-grade').selectOption('9급');
  await page.locator('#lib-question').fill('가상 조건');
  await page.locator('#library-question-form button[type="submit"]').click();
  const count=label=>page.waitForFunction(label=>document.querySelector('#library-result-count')?.textContent.split('  |  ').at(-1)===label,label);
  const questionCount='시험지 66개 · 일치 문항 68개',paperCount=questionCount;
  await count(questionCount+' · 1 / 6쪽');
  assert.ok(await page.locator('.question-copy mark').count());
  assert.equal(await page.locator('.search-question .reading-answer').count(),0);
  assert.equal(await page.locator('.search-question').count(),12);
  assert.equal(await page.locator('.search-print-dock').isVisible(),false);
  await page.locator('#query').fill('공식연습');await count('시험지 1개 · 일치 문항 3개');
  const firstCrop=page.locator('[data-search-crop]').first();await firstCrop.click();
  await page.locator('.search-crops canvas').first().waitFor();
  await firstCrop.click();assert.equal(await page.locator('.search-crops canvas').count(),0);
  await page.locator('#query').fill('');await count(questionCount+' · 1 / 6쪽');
  await page.locator('#select-search-results').click();
  assert.equal(await page.locator('[data-selected-count]').textContent(),'선택 68문항');
  const captures=engine===webkit&&process.env.YU_RELEASE_CAPTURE;
  if(captures){
    await mkdir(captures,{recursive:true});
    await page.locator('.search-question').first().evaluate(el=>el.scrollIntoView({block:'start'}));
    await page.screenshot({path:path.join(captures,'05-question-search-iphone.png')});
  }
  await page.locator('#list-next').click();await count(questionCount+' · 2 / 6쪽');
  assert.equal(await page.locator('[data-search-check]:checked').count(),12);
  await page.locator('[data-search-check]').first().uncheck();await page.locator('#search-selected-only').click();
  assert.equal(await page.locator('[data-selected-count]').textContent(),'선택 67문항');
  await count('선택한 67문항 · 1 / 6쪽');
  await page.locator('.search-question').last().scrollIntoViewIfNeeded();
  const printRect=await page.locator('#print-search-selection').boundingBox(),navRect=await page.locator('nav').boundingBox();
  assert.ok(printRect.y>=0&&printRect.y+printRect.height<=navRect.y);
  await page.locator('#select-search-results').click();
  await page.locator('#print-search-selection').click();await page.locator('#print-search-ready').waitFor();
  assert.ok((await page.locator('.search-print-issues').innerText()).includes('PDF 원본 누락'));
  assert.ok((await page.locator('.search-print-issues').innerText()).includes('영역 확인 필요'));
  await page.locator('#print-search-ready').click();await page.locator('#make-proof').click();
  await page.locator('#proof-canvas canvas').waitFor();
  if(captures){
    await page.locator('#proof-canvas').scrollIntoViewIfNeeded();
    await page.screenshot({path:path.join(captures,'06-selected-questions-a4.png')});
  }
  assert.match(await page.locator('#print-status').innerText(),/3문항/);
  // Only the printable subset gets slots. Viewing explanations before
  // exporting must keep both the rendered proof and the search selection.
  assert.equal(await page.locator('#proof-key,#proof-notes').count(),0);
  await page.locator('#proof-answers').click();
  const grid=page.locator('#mock-answers'),back=page.locator('[data-review-back]');
  await grid.getByRole('button').last().waitFor();assert.equal(await grid.getByRole('button').count(),3);
  await grid.locator('[data-to="3"]').click();
  assert.equal(await page.locator('[data-review-number]').inputValue(),'3');
  await page.locator('.review-solution .reading-answer').waitFor();
  await back.click();await page.locator('.mock-reading[data-overview]').waitFor();
  await back.click();await page.locator('#proof-reading').click();
  await page.locator('.review-solution .reading-answer').waitFor();
  assert.equal(await page.locator('[data-review-number] option').count(),3);
  await back.click();
  await page.locator('#proof-canvas canvas').waitFor();
  const downloading=page.waitForEvent('download');await page.locator('#pdfsave').click();
  const {PDFDocument}=createRequire(import.meta.url)('pdf-lib'),written=await PDFDocument.load(await readFile(await (await downloading).path()));
  assert.ok(written.getPageCount()>=1);assert.ok(Math.abs(written.getPage(0).getWidth()-595.28)<1);
  await page.waitForFunction(()=>document.querySelector('#proof-keep')?.disabled);
  const refs=await page.evaluate(async()=>{const {state}=await import('/proof-src/db.js');return (await state()).worksheets.at(-1).refs});
  assert.deepEqual(refs.map(q=>q.doc+'#'+q.number).sort(),['official#1','official#2','sample-58#1']);
  await page.locator('dialog form button').click();
  assert.equal(await page.locator('[data-selected-count]').textContent(),'선택 68문항');
  await page.locator('#clear-search-selection').click();
  assert.equal(await page.locator('.search-print-dock').isVisible(),false);
  await page.locator('[data-search-view="papers"]').click();await count(paperCount+' · 1 / 2쪽');
  const first=await page.locator('#library-results [data-card]').evaluateAll(nodes=>nodes.map(n=>n.dataset.card));
  await page.locator('#list-next').click();await count(paperCount+' · 2 / 2쪽');
  const second=await page.locator('#library-results [data-card]').evaluateAll(nodes=>nodes.map(n=>n.dataset.card));
  assert.deepEqual([...first,...second].sort(),['official','too-early','too-late','no-date','wrong-theme','different-questions',...Array.from({length:60},(_,i)=>'sample-'+String(i).padStart(2,'0'))].sort());
  await page.evaluate(()=>window.scrollTo(0,1700));
  const y=await page.evaluate(()=>window.scrollY);assert.ok(y>1000,'fixture must scroll');
  await nav(2);await page.locator('#edit-notebook').waitFor();await nav(1);await count(paperCount+' · 2 / 2쪽');
  assert.equal(await page.locator('#lib-grade').inputValue(),'9급');
  assert.equal(await page.locator('#lib-question').inputValue(),'가상 조건');
  assert.equal(await page.locator('[data-lib-year="2026"]').getAttribute('aria-pressed'),'true');assert.equal(await page.locator('#exam').inputValue(),'국가직');
  assert.equal(await page.locator('#lib-category').inputValue(),'국가직');
  assert.equal(await page.locator('.library-filters').evaluate(el=>el.open),true);
  const after=await page.evaluate(()=>window.scrollY);
  const paper=page.locator('[data-doc="sample-58"]');await paper.scrollIntoViewIfNeeded();
  const beforeReader=await page.evaluate(()=>window.scrollY);await paper.click();
  await page.locator('.paper canvas').waitFor();await page.locator('#view-back').click();await count(paperCount+' · 2 / 2쪽');
  const afterReader=await page.evaluate(()=>window.scrollY);
  assert.ok(Math.abs(beforeReader-afterReader)<=4,'reader returned to '+afterReader+' vs '+beforeReader);
  await page.locator('#query').fill('공식연습');await count('시험지 1개 · 일치 문항 3개');
  assert.deepEqual(await page.locator('[data-hit-doc="official"]').evaluateAll(nodes=>nodes.map(n=>n.dataset.hitNumber)),['1','2','3']);
  await page.locator('[data-hit-doc="official"][data-hit-number="2"]').click();await page.locator('#res-number').waitFor();
  assert.equal(await page.locator('#res-number').inputValue(),'2');
  const original=page.locator('[data-reading-number="2"] .reading-original');
  assert.equal(await original.evaluate(n=>n.open),false);
  await original.locator('summary').click();
  assert.ok((await original.locator('.question-read').innerText()).includes('가상 조건 B'));
  await page.locator('dialog form button').click();
  await page.locator('#clear-quick-library').click();await page.waitForFunction(()=>document.querySelector('#lib-question')?.value==='');
  assert.equal(await page.locator('#lib-grade').evaluate(el=>el.selectedIndex),0);
  const cards=()=>page.locator('#library-results [data-card]').evaluateAll(nodes=>nodes.map(n=>n.dataset.card));
  assert.equal(await page.locator('[data-lib-year=""]').getAttribute('aria-pressed'),'true');
  assert.equal(await page.locator('#lib-category').evaluate(el=>el.selectedIndex),0);
  await page.locator('#list-next').click();
  const lastPage=await cards();
  assert.deepEqual(lastPage.slice(-2),['old-year','first-paper'],'newest exam year first');
  assert.equal(lastPage.at(-3),'other-exam','same year ordered by exam before title');
  await page.locator('#lib-question').fill('외부 저장');
  await page.locator('#library-question-form button[type="submit"]').click();await count('시험지 1개 · 일치 문항 1개');
  assert.equal(await page.locator('.question-copy mark').textContent(),'외부 저장');
  await page.locator('[data-search-view="papers"]').click();
  await page.locator('[data-hit-doc="sample-58"][data-hit-number="2"]').click();await page.locator('#res-number').waitFor();
  assert.equal(await page.locator('#res-number').inputValue(),'2');
  await original.locator('summary').click();
  await original.getByText('외부 저장 문항 본문',{exact:true}).waitFor();
  await page.locator('dialog form button').click();
  assert.equal(await page.locator('[data-favorite]').count(),0);
  await count('시험지 1개 · 일치 문항 1개');
  const stored=await page.evaluate(async()=>{
    const {state}=await import('/proof-src/db.js'),s=await state();
    return [s.documents.find(d=>d.id==='sample-58').favorite,s.questions.find(q=>q.id==='sample-58#1').theme,s.bankTags.map(t=>t.theme)];
  });
  assert.deepEqual(stored,[true,'blue',['red','blue','other','blue']]);
  await page.locator('#lib-question').fill('작성 중인 문항 검색어');
  await nav(2);await page.locator('#edit-notebook').waitFor();await nav(1);await count('시험지 1개 · 일치 문항 1개');
  assert.equal(await page.locator('#lib-question').inputValue(),'작성 중인 문항 검색어');
  assert.equal(await page.locator('[data-hit-doc="sample-58"]').count(),1);
  assert.ok(Math.abs(after-y)<=4,'restored scroll '+after+' vs '+y);
  await nav(3);await page.locator('#history-workbook').click();await page.locator('[data-sheet]').first().click();
  await page.locator('#sheet-pdf').waitFor();
  assert.equal(await page.locator('#sheet-answers,#sheet-notes').count(),0);
  await page.locator('[data-serial="2"]').click();
  await page.locator('#sheet-reading').click();
  await page.locator('.mock-reading .reading-answer').waitFor();
  assert.equal(await grid.locator('[data-to="2"]').getAttribute('data-mark'),'오답');
  for(const [i,ref] of refs.entries()){
    await page.locator('[data-review-number]').selectOption(String(i+1));
    await page.locator('.review-solution .reading-answer').waitFor();
    const source=await page.locator('.mock-source').innerText();
    assert.equal(source.split('원문 ').at(-1),ref.number+'번');
    assert.equal(source.split(' · ')[0],(i+1)+'번');
  }
  await page.locator('dialog form button').click();
  assert.equal(await page.locator('[data-serial="2"]').getAttribute('aria-pressed'),'true');
  assert.match(await page.locator('#sheet-checked').innerText(),/저장 전/);
  assert.deepEqual(errors,[]);
  console.log('Library metadata ordering, removed legacy conditions, independent theme tags, internal/external question text, PDF back, pagination, tab scroll and reset passed.');
}finally{await context?.close();await new Promise(resolve=>server.close(resolve))}
