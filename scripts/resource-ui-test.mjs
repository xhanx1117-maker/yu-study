import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,readFile} from 'node:fs/promises';
import path from 'node:path';
import {chromium,webkit} from 'playwright';
import {PDFDocument} from 'pdf-lib';
import {fixturePaper} from './bulk-fixture.mjs';
import {testServer} from './test-server.mjs';
import {checkOptionGuides} from './option-guide-check.mjs';

const server=testServer({sourceModules:true});await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port,webKit=process.env.YU_TEST_ENGINE==='webkit';
const browser=await (webKit?webkit:chromium).launchPersistentContext('',{headless:true,viewport:{width:820,height:1180},hasTouch:true,acceptDownloads:true,...(!webKit&&{executablePath:process.env.YU_BROWSER})});
const target=process.env.YU_CAPTURE_DIR;
const hash=b=>createHash('sha256').update(b).digest('hex');
const pdf=await fixturePaper(5),paperId='PRB-1234567890ABCDEF';
const questions=['사업의 성과를 평가하는 지표를 고르시오.','정책 시행 전후의 변화를 비교할 때 확인할 요소는?','비교 집단을 활용하는 이유는?','조직 목표를 확인할 수 있는 지표는?','자료를 해석하는 방법으로 적절한 것은?'].map((t,i)=>({id:paperId+'-Q'+(i+1),number:i+1,parts:['',t,'','비교 조건을 확인한다.','측정값을 생략한다.','모든 환경이 같다고 가정한다.','측정 시점을 기록하지 않는다.',''],answer:'1',source:'가상 정답표',status:['공개 정답','공개 정답','공개 정답','가답안','검토 필요'][i],warnings:[],group:'fixture-'+i}));
const raw=Buffer.from(JSON.stringify(questions));
const p={id:paperId,examId:'EXM-2026-01',subjectCode:'01',subjectName:'행정학개론',subject:'행정학',year:'2026',exam:'국가직 9급',sourceExam:'가상 시험',form:'가',count:5,available:5,title:'2026 행정학 · 정책평가 연습',pdfHash:hash(pdf),contentHash:hash(raw),answerHash:''};
const panels=['home','library','management','notebook','history','reader','grading','answers','explanations','weakness','worksheet','mock','settings','sync','bank','target','notebook-filter','wrong-detail','library-trash','coverage','theme-print','mock-styles','backup'];
try{
  const page=await browser.newPage();page.setDefaultTimeout(20000);
  const errors=[];page.on('pageerror',e=>errors.push(e.stack||e.message));
  await page.goto(origin+'/yu-study/proof.html');
  await page.evaluate(async({p,questions,pdf})=>{
    const {change}=await import('/proof-src/db.js'),{saveGrade}=await import('/proof-src/paper-grading.js');
    const {studyDay}=await import('/proof-src/study-events.js');
    await change(s=>{
      const at=new Date().toISOString(),old=new Date(Date.now()-3*86400000).toISOString();
      const d={id:'paper-old',session:'session-1',hash:p.pdfHash,title:p.title,subject:p.subject,exam:'국가직',grade:'9급',year:p.year,form:p.form,count:5,scanned:true,type:'기출문제지',created:old,filename:'가상 연습.pdf'};
      s.documents.push(d);s.officialPapers=[p];s.sessions.push({id:d.session,doc:d.id,date:old});
      s.books.push({id:'book',title:'정책과 조직',subject:p.subject,parts:[{id:'part-a',title:'정책학',chapters:[{id:'chapter-a',title:'정책 과정',themes:[{id:'policy',title:'정책평가',number:'01'}]}]}]});
      saveGrade(s,d,d.session,[2,3],{finish:true,edits:{2:{state:'오답',choice:3,reason:'시간 부족',note:''}}});for(const q of s.questions)q.theme='policy';
      for(const ev of s.events)ev.date=old;
      s.targetExam={name:'일반행정 연습 일정',day:studyDay(new Date(Date.now()+38*86400000))};
      s.inventoryScope={subject:'행정학',from:2012,to:2017,exams:['국가직 9급']};
      s.inventoryMarks=Object.fromEntries([2013,2016].map(y=>[JSON.stringify(['행정학',String(y),'국가직 9급']),'미등록']));
      s.studyNotes=[{id:'note-2',revision:'note-2',parents:[],created:at,updated:at,kind:'explanation',origin:'사용자',verified:true,questionIds:[p.id+'-Q2'],officialIds:[p.id+'-Q2'],subjects:[p.subject],title:'정책효과와 비교 조건',body:'두 시점의 측정 기준을 먼저 맞추고, 같은 기간에 결과에 영향을 준 외부 변화를 확인합니다.',sources:['사용자가 작성한 연습 자료'],options:[{number:1,ox:'O',reason:'같은 기준으로 측정했는지 확인합니다.'},{number:2,ox:'X',reason:'측정값이 있어야 변화를 비교할 수 있습니다.'},{number:3,ox:'X',reason:'환경 변화가 결과에 영향을 줄 수 있습니다.'},{number:4,ox:'X',reason:'정책의 시행과 측정 시점을 대조합니다.'}],asOf:studyDay(new Date())},
      {id:'card',revision:'card',parents:[],created:old,updated:old,kind:'conceptCard',origin:'사용자',questionIds:[],officialIds:[],subjects:[p.subject],title:'내적 타당성',body:'관찰된 변화의 원인을 정책에 귀속할 수 있는 정도',sources:[]}];
      s.studyNotes[0].law={status:'확인 전',atExam:'시행 전후에 같은 기준을 적용했다.',current:'평가 기준의 변경 여부를 확인한다.'};
    },[[p.pdfHash,new Blob([Uint8Array.from(pdf)],{type:'application/pdf'})],[p.contentHash,new Blob([JSON.stringify(questions)],{type:'application/json'})]]);
  },{p,questions,pdf:[...pdf]});
  await page.goto(origin+'/yu-study/',{waitUntil:'domcontentloaded'});await page.locator('#home-weak').waitFor();
  const nav=async n=>page.locator('[data-menu="'+n+'"]').click();
  const home=async id=>{await nav(0);await page.locator('#'+id).click()};
  const close=async()=>{if(await page.locator('#modal[open]').isVisible())await page.getByRole('button',{name:'닫기',exact:true}).click()};
  const saved=async(page,file)=>{const event=page.waitForEvent('download');await page.locator(file).click();return await event};
  await nav(1);await page.locator('.library-management > summary').click();await page.locator('#inventory').click();
  await page.locator('#holding-sub').selectOption('행정법');await page.locator('#holding-sub').selectOption('행정학');
  assert.deepEqual(await page.locator('.holdings-scroll tbody th').allTextContents(),['2017','2016','2015']);
  const csv=await readFile(await (await saved(page,'#get-csv')).path(),'utf8');
  assert.match(csv,/"2016","국가직 9급","미등록"/);assert.doesNotMatch(csv,/2013/);
  const holdingsPreferences=await page.evaluate(async()=>{
    const archive=await (await import('/proof-src/db.js')).state();
    return [archive.inventoryScope.from,Object.keys(archive.inventoryMarks).length];
  });
  assert.deepEqual(holdingsPreferences,[2012,2]);await close();
  if(process.env.YU_READING_CAPTURE_DIR){
    const directory=process.env.YU_READING_CAPTURE_DIR;await mkdir(directory,{recursive:true});
    await nav(1);await page.locator('[data-resource="answers"]').first().click();
    await page.locator('#res-number').selectOption('2');
    for(const [device,width,height] of [['iphone',390,844],['ipad',820,1180],['ipad-landscape',1180,820]]){
      await page.setViewportSize({width,height});
      for(const mode of ['light','dark']){
        await page.emulateMedia({colorScheme:mode,reducedMotion:'reduce'});
        await page.evaluate(async mode=>(await import('/proof-src/interface.js')).useAppearance(mode),mode);
        const active=page.locator('[data-reading-number="2"]');
        await page.locator('#res-number').selectOption('2');
        await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
        assert.equal(await active.locator('.correct-number').textContent(),'1');
        assert.deepEqual(await page.locator('.option-verdict b').allTextContents(),['O','X','X','X']);
        const note=page.locator('.reading-note');
        await active.locator('[data-lesson="choices"]').click();
        const font=await active.evaluate(el=>['.reading-concept h3','.option-content p'].map(q=>parseFloat(getComputedStyle(el.querySelector(q)).fontSize)));
        assert.ok(font[0]>=15&&font[1]>=14&&font[0]>font[1]);
        assert.equal(await note.locator('.source-line').count(),0);
        assert.ok(await active.evaluate(el=>el.getBoundingClientRect().top>=document.querySelector('.mock-tools').getBoundingClientRect().bottom-1));
        assert.equal(await note.locator('.option-source').count(),0);
        const starts=await note.locator('.option-content').evaluateAll(rows=>rows.map(row=>row.getBoundingClientRect().x));
        assert.ok(Math.max(...starts)-Math.min(...starts)<1);
        const appearance=await note.evaluate(el=>{
          const style=selector=>getComputedStyle(el.querySelector(selector));
          return {yes:style('[data-verdict="O"]').color,no:style('[data-verdict="X"]').color,
            line:style('.reading-options li+li').borderTopColor,body:style('.option-content p').fontSize};
        });
        assert.equal(new Set([appearance.yes,appearance.no,appearance.line]).size,3);
        assert.ok(parseFloat(appearance.body)>=14);
        assert.ok(await page.locator('.modal-panel').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
        await page.screenshot({path:path.join(directory,'explanation-'+device+'-'+mode+'.png'),animations:'disabled'});
      }
    }
    await close();
  }
  const sizes=target?[[390,844,'dark'],[820,1180,'dark'],[1180,820,'dark'],[390,844,'light'],[820,1180,'light'],[1180,820,'light'],[375,715,'light']]:[[820,1180,'dark']];
  for(const [width,height,scheme] of sizes){
    await page.setViewportSize({width,height});await page.emulateMedia({colorScheme:scheme,reducedMotion:'reduce'});
    await page.evaluate(async mode=>(await import('/proof-src/interface.js')).useAppearance(mode),scheme);
    assert.equal(await page.locator('html').evaluate(el=>getComputedStyle(el).colorScheme),scheme);
    const chromeColors=await page.evaluate(()=>{
      const context=document.createElement('canvas').getContext('2d');
      context.fillStyle=getComputedStyle(document.body).backgroundColor;
      return [context.fillStyle,document.querySelector('meta[name="theme-color"]').content];
    });
    assert.equal(chromeColors[0],chromeColors[1],'the browser bar follows the selected screen appearance');
    const shots=new Set();if(target)await mkdir(target,{recursive:true});
    async function shot(name){
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true,name+' viewport overflow');
      const modal=page.locator('#modal[open] .modal-panel');
      if(await modal.count())assert.ok(await modal.evaluate(el=>el.scrollWidth<=el.clientWidth+1),name+' dialog overflows its viewport');
      if(target)await page.screenshot({path:path.join(target,name+'-'+width+(scheme==='light'?'-light':'')+'.png'),animations:'disabled'});
      const captures=webKit&&process.env.YU_RELEASE_CAPTURE;
      const names={home:'01-home',library:'02-library',explanations:'03-explanation',settings:'04-settings'};
      if(captures&&width===820&&scheme==='dark'&&names[name]){
        await mkdir(captures,{recursive:true});
        await page.screenshot({path:path.join(captures,names[name]+'-ipad.png'),animations:'disabled'});
      }
      shots.add(name);
    }
    await nav(0);await page.locator('#home-weak').waitFor();await shot('home');
    await page.locator('#home-target').click();await page.locator('#modal[open] h2').waitFor();await shot('target');await close();
    await nav(1);await page.locator('.library-management > summary').click();await page.locator('#library-bank').click();await page.locator('#bank-search').waitFor();await shot('bank');await nav(0);
    await nav(1);await page.locator('#query').fill('정책평가');await page.locator('[data-card="paper-old"]').waitFor();
    assert.equal(await page.locator('#library-results article').count(),1);await page.locator('[data-resource="answers"]').filter({hasText:/정답·해설/}).waitFor();await shot('library');
    await page.locator('.library-management > summary').click();await page.locator('#resource-audit').click();await page.locator('#res-diagnostic').waitFor();assert.match(await page.locator('#modal').innerText(),/기존 원본 연결 1개/);await shot('management');
    const diagnostic=await saved(page,'#res-diagnostic');
    const report=JSON.parse(await readFile(await diagnostic.path(),'utf8')),entry=report.papers.find(r=>r.bankId===paperId);
    assert.equal(report.version,2);assert.deepEqual(entry.answerNumbers,[1,2,3,4,5]);
    assert.equal(entry.pdfHash,p.pdfHash);assert.equal(entry.bankPdfHash,p.pdfHash);
    assert.deepEqual(report.unlistedBankPapers,[]);assert.deepEqual(report.solutionFiles,[]);
    assert.deepEqual(entry.explanationNumbers,[2]);assert.deepEqual(entry.reviewNumbers,[4,5]);await close();
    await page.locator('[data-resource="answers"]').first().click();await page.locator('#res-number').waitFor();
    if(!await page.locator('#mock-answers').isVisible())await page.locator('[data-key-toggle]').click();
    await page.locator('.resource-key button').first().waitFor();
    const keyButtons=page.locator('.answer-grid.resource-key button');
    assert.deepEqual(await keyButtons.allTextContents(),['11','21','31','41','51']);
    assert.match(await keyButtons.nth(3).getAttribute('aria-label'),/4번 · 가답안/);
    assert.match(await keyButtons.nth(4).getAttribute('aria-label'),/5번 · 검토 필요/);
    const keySources=page.locator('.resource-originals');
    assert.equal(await keySources.evaluate(el=>el.open),false);
    assert.match(await keySources.textContent(),/4번 · 가답안/);
    assert.match(await keySources.textContent(),/5번 · 검토 필요/);
    assert.doesNotMatch(await keySources.textContent(),/가상 정답표|https?:\/\//);
    assert.equal(await page.locator('.answer-grid [data-key-grade="final"]').count(),3);
    assert.deepEqual(await page.locator('.answer-grid button strong').allTextContents(),['1','1','1','1','1']);
    const legible=await keyButtons.evaluateAll(buttons=>buttons.every(button=>{
      const answer=getComputedStyle(button.querySelector('strong')),label=getComputedStyle(button.querySelector('small'));
      const active=button.hasAttribute('aria-current');
      return (active?answer.color===label.color&&answer.color!==getComputedStyle(button).backgroundColor:answer.color!==label.color)&&
        parseFloat(answer.fontSize)>=20&&Number(answer.fontWeight)>=650;
    }));
    assert.ok(legible,'current key has reversed colors and other answers stand out from question numbers');
    assert.equal(await page.locator('#mock-answers [aria-current]').getAttribute('data-number'),'1');
    await shot('answers');
    await page.locator('.resource-originals > summary').click();
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.locator('#res-number').inputValue(),'1','source menu owns focus');
    await page.keyboard.press('Escape');
    await page.locator('.resource-originals:not([open])').waitFor();
    assert.ok(await page.locator('#modal').isVisible());
    if(width===820&&scheme==='dark'){
      await page.locator('.resource-originals > summary').click();
      const dl=await saved(page,'#res-print');
      assert.ok((await PDFDocument.load(await readFile(await dl.path()))).getPageCount()>0);
      await page.locator('.resource-originals > summary').click();
    }
    if(!await keyButtons.first().isVisible())await page.locator('[data-key-toggle]').click();
    await keyButtons.nth(1).click();
    const active=page.locator('[data-reading-number="2"]'),original=active.locator('.review-problem');
    assert.match(await active.innerText(),/정책효과와 비교 조건/);
    const themeStyle=await active.locator('.section-meta [data-book-theme]').evaluate(el=>{
      const style=getComputedStyle(el),parent=getComputedStyle(el.parentElement);
      return [el.textContent,style.color,style.fontSize===parent.fontSize,style.fontWeight===parent.fontWeight,style.opacity];
    });
    assert.deepEqual(themeStyle,['01 정책평가',scheme==='dark'?'rgb(255, 159, 67)':'rgb(152, 68, 0)',true,true,'1']);
    assert.equal(await page.locator('[data-reading-number]').count(),1);
    assert.equal(await page.locator('#res-number').inputValue(),'2');
    assert.equal(await page.locator('#mock-answers [aria-current]').getAttribute('data-number'),'2');
    assert.match(await original.innerText(),/정책 시행 전후의 변화/);
    assert.equal(await active.locator('.reading-answer').isVisible(),true);
    assert.deepEqual(await active.locator('[data-lesson]').allTextContents(),['핵심 해설','선지 분석','관련 개념']);
    assert.equal(await active.locator('[data-lesson=core]').getAttribute('aria-pressed'),'true');
    const left=original.locator('.question-read li[value="2"]');
    await original.locator('.question-read li[value="2"][aria-pressed]').waitFor();
    await left.click();
    assert.equal(await active.locator('[data-lesson=choices]').getAttribute('aria-pressed'),'true');
    assert.deepEqual(await active.locator('.option-verdict span').allTextContents(),['1.','2.','3.','4.']);
    const paired=active.locator('li[data-option="2"] .pair-toggle');
    assert.equal(await left.getAttribute('aria-pressed'),'true');
    assert.equal(await paired.getAttribute('aria-pressed'),'true');
    await paired.click();
    assert.equal(await left.getAttribute('aria-pressed'),'false');
    await paired.click();
    assert.equal(await left.getAttribute('aria-pressed'),'true');
    await active.locator('[data-lesson=law]').click();
    await active.locator('.reading-law').waitFor();
    await page.waitForFunction(()=>document.querySelector('.question-read li[value="2"]').getAttribute('aria-pressed')==='false');
    await active.locator('[data-lesson=choices]').click();
    assert.equal(await active.locator('.option-source').count(),0);
    const optionType=await active.locator('.option-content p').first().evaluate(el=>{
      const reason=getComputedStyle(el);return [reason.fontSize,reason.fontWeight];
    });
    assert.ok(parseFloat(optionType[0])>=14&&Number(optionType[1])>=450);
    await shot('explanations');
    if(width===820&&scheme==='dark'){
      await page.evaluate(()=>{
        window.printedLines=[];
        const paint=CanvasRenderingContext2D.prototype.fillText;
        CanvasRenderingContext2D.prototype.fillText=function(value,...args){
          window.printedLines.push(value);return paint.call(this,value,...args);
        };
      });
      await page.locator('.resource-originals > summary').click();
      const pdf=await saved(page,'#res-print-notes');
      assert.ok((await PDFDocument.load(await readFile(await pdf.path()))).getPageCount()>0);
      const printed=await page.evaluate(()=>window.printedLines.join('\n'));
      for(const line of ['정답 · 공개 정답','내가 고른 3번','시간 부족','비교 조건을 확인한다.','환경 변화가 결과에 영향을 줄 수 있습니다.'])assert.ok(printed.includes(line),line);
      assert.doesNotMatch(printed,/출처 및 검토 정보|사용자 · 검토 완료/);
      assert.equal(await page.locator('#res-related,[data-note-card],#res-exchange,[data-move],.reading-sources').count(),0);
      await page.locator('.resource-originals > summary').click();
    }
    // Only the active question is mounted. When a tab is absent the next
    // item shows its answer and missing-coverage notice, never stale text.
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.locator('#res-number').inputValue(),'3');
    assert.equal(await page.locator('[data-reading-number="2"]').count(),0);
    assert.equal(await page.locator('[data-lesson=core]').getAttribute('aria-pressed'),'true');
    await page.locator('#res-number').selectOption('5');
    assert.ok(await page.locator('[data-review-next]').isDisabled());
    await page.locator('#res-number').selectOption('2');
    assert.equal(await active.locator('[data-lesson=choices]').getAttribute('aria-pressed'),'true');
    await close();
    await page.locator('[data-doc="paper-old"]').click();await page.locator('[data-n="2"]').waitFor();await page.locator('.paper canvas').waitFor();await shot('reader');
    await page.locator('[data-reader-review]').click();
    const review=page.locator('.review-split'),solution=review.locator('.review-solution');
    await solution.locator('.reading-concept').waitFor();
    const resumed=sizes[0][0]!==width||sizes[0][2]!==scheme;
    assert.equal(await solution.locator('[data-lesson][aria-pressed=true]').getAttribute('data-lesson'),resumed?'choices':'core');
    assert.equal(await review.locator('#mock-answers button').count(),2);
    await solution.locator('[data-lesson=choices]').click();
    assert.equal(await review.locator('[data-book-theme]').textContent(),'01 정책평가');
    assert.equal(await solution.locator('.correct-number').textContent(),'1');
    assert.equal(await solution.locator('.reading-concept h3').textContent(),'정책효과와 비교 조건');
    assert.deepEqual(await solution.locator('.option-verdict b').allTextContents(),['O','X','X','X']);
    assert.doesNotMatch(await solution.innerText(),/비교 조건을 확인한다\.|1번 선지/);
    const appearance=await solution.evaluate(el=>{
      const style=q=>getComputedStyle(el.querySelector(q));
      return [style('[data-verdict="O"]').color,style('[data-verdict="X"]').color,style('.reading-options li+li').borderTopWidth];
    });
    assert.notEqual(appearance[0],appearance[1]);assert.notEqual(appearance[2],'0px');
    const options=solution.locator('.reading-options'),law=solution.locator('.reading-law');
    assert.ok(await options.evaluate(el=>el.open));
    assert.equal(await law.isVisible(),false);
    if(width<740||height>width)await solution.scrollIntoViewIfNeeded();
    await shot('wrong-review');
    const size=()=>solution.locator('.option-content p').first().evaluate(el=>parseFloat(getComputedStyle(el).fontSize));
    const initial=await size();
    await review.locator('[data-note-size]').click();assert.ok(await size()>initial);
    assert.ok(await solution.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await options.locator('summary').click();assert.ok(!await options.evaluate(el=>el.open));
    await solution.locator('[data-lesson=law]').click();assert.match(await law.innerText(),/평가 기준의 변경/);
    await review.locator('[data-review-next]').click();
    assert.equal(await solution.locator('.reading-note').count(),0);
    assert.match(await solution.innerText(),/해설 자료 미보유/);
    assert.equal(await solution.locator('[data-lesson=choices],[data-lesson=law],.option-pages').count(),0);
    await review.locator('[data-review-prev]').click();
    assert.equal(await solution.locator('[data-lesson=law]').getAttribute('aria-pressed'),'true');
    await solution.locator('[data-lesson=choices]').click();assert.ok(await options.evaluate(el=>el.open));
    await close();
    await page.locator('#edit-mark').click();await page.locator('#mark-reason').waitFor();await shot('grading');await close();
    await nav(2);await page.getByRole('heading',{name:'오답노트',exact:true}).waitFor();await shot('notebook');
    await page.locator('#filters>summary').click();await page.locator('#group-panel>summary').click();await page.locator('[data-group]').first().waitFor();await shot('notebook-filter');
    await page.locator('#filters>summary').click();await page.locator('#group-panel>summary').click();
    await page.locator('[data-detail]').first().click();await page.locator('#modal[open] h2').waitFor();await shot('wrong-detail');await close();
    await nav(1);await page.locator('#trash').click();await page.locator('#empty-library-trash').waitFor();await shot('library-trash');
    await nav(3);await page.locator('#history-export').waitFor();await shot('history');
    await page.locator('[data-h-sub="행정법"]').click();await page.locator('#history-more-period').selectOption('직접 지정');
    const historyDates=page.locator('#history-dates input');await historyDates.first().fill('2025-01-02');await historyDates.last().fill('2025-01-29');
    await page.locator('#history-dates button').click();await page.locator('#history-export').click();
    assert.equal(await page.locator('#study-period').inputValue(),'직접 날짜 지정');assert.equal(await page.locator('#study-subject').inputValue(),'행정법');
    assert.equal(await page.locator('#study-from').inputValue(),'2025-01-02');assert.equal(await page.locator('#study-to').inputValue(),'2025-01-29');
    await close();
    await historyDates.first().fill('2026-03-01');
    await page.locator('[data-period="7일"]').click();
    await page.locator('#history-more-period').selectOption('직접 지정');
    assert.equal(await historyDates.first().isVisible(),true);
    assert.equal(await historyDates.first().inputValue(),'2025-01-02');
    assert.equal(await historyDates.last().inputValue(),'2025-01-29');
    await home('home-weak');await page.locator('#diag-more > summary').click();await page.getByRole('heading',{name:'다시 풀어 확인한 문항'}).waitFor();await page.locator('#diag-stats').getByText('60%',{exact:true}).waitFor();await shot('weakness');
    await page.locator('#coverage-filter').scrollIntoViewIfNeeded();await shot('coverage');
    await page.locator('[data-subject="영어"]').click();assert.match(await page.locator('#diag-stats .diag-metrics').innerText(),/0문항/);
    await page.locator('[data-subject="행정학"]').click();await page.locator('#diag-more-period').selectOption('오늘');
    assert.match(await page.locator('#diag-stats .diag-metrics').innerText(),/0문항/);
    await page.locator('[data-period="3개월"]').click();await page.locator('[data-rank="0"]').click();
    await page.locator('[data-task="gpt"]').click();await page.locator('#exchange-kind').waitFor();
    assert.equal(await page.locator('#exchange-kind').inputValue(),'diagnosis');assert.match(await page.locator('#exchange-request').inputValue(),/"topicWrong":2/);
    await close();await page.locator('[data-task="collect"]').click();await page.waitForFunction(()=>document.querySelector('#collect-chips')?.textContent.includes('선택 1개'));
    await page.locator('[data-theme-print]').waitFor();await shot('theme-print');
    assert.equal(await page.locator('.round-modes,#collect-count:visible').count(),0);
    assert.equal(await page.locator('#collect-sub').inputValue(),'행정학');assert.equal(await page.locator('#collect-book').inputValue(),'book');
    assert.equal(await page.locator('#collect-from').inputValue(),'');assert.equal(await page.locator('#collect-to').inputValue(),'');
    await home('home-weak');await page.locator('#diag-more-period').selectOption('직접 지정');await page.locator('#diag-dates input').first().fill('2020-01-01');
    await page.locator('#diag-dates input').last().fill('2020-01-02');await page.locator('#diag-dates button').click();
    if(!await page.locator('#diag-more').evaluate(d=>d.open))await page.locator('#diag-more > summary').click();
    await page.locator('#diag-ranking').getByText('이 조건에 해당하는 개념이 없습니다.').waitFor();
    await nav(3);await page.locator('#history-workbook').click();await page.locator('#review-print').waitFor();await shot('worksheet');
    await home('home-mock');await page.locator('[data-workspace="session"]').click();
    assert.equal(await page.locator('#collect-count,[data-workspace="all"],[data-workspace="mock"],select[name=per]').count(),0);
    await shot('mock');
    await page.locator('[data-workspace="legacy"]').click();await page.locator('#mock-form').scrollIntoViewIfNeeded();await shot('mock-styles');await page.locator('#mock-sub').selectOption('행정학');await page.locator('[data-mock-style="3"]').click();await page.locator('#mock-sub').selectOption('all');assert.equal(await page.locator('#mock-sub').inputValue(),'all');
    assert.match(await page.locator('#custom-scope').innerText(),/2025년 이후 국가직·지방직 9급/);
    await page.locator('#mock-sub').selectOption('행정학');
    assert.ok(await page.locator('#custom-scope').isHidden());
    await page.locator('#mock-sub').selectOption('국어');
    assert.ok(await page.locator('#custom-scope').isVisible());
    await page.locator('#mock-sub').selectOption('all');
    await nav(0);assert.equal(await page.locator('#home-notes').count(),0);
    assert.ok(await page.evaluate(async()=>(await (await import('/proof-src/db.js')).state()).studyNotes.some(n=>n.id==='card'&&n.kind==='conceptCard')));
    await nav(4);await page.locator('#appearance').waitFor();await shot('settings');
    await page.locator('#restore').scrollIntoViewIfNeeded();await shot('backup');
    await page.locator('[data-settings-panel="drive"]>summary').click();await page.locator('#drive-client').scrollIntoViewIfNeeded();await shot('sync');
    for(const name of panels)assert.ok(shots.has(name),name);
  }
  // A bulk import may have notes but no saved text or coordinates. Switching
  // rows while the PDF loads must not attach the preceding item's crop.
  await page.goto(origin+'/yu-study/proof.html');
  const recovery=await page.evaluate(async hash=>{
    const {findOriginal,originalChoices,originalPaint}=await import('/proof-src/reading-origin.js');
    const {get}=await import('/proof-src/db.js');
    const doc={id:'old-import',hash,count:5,analysisState:'off'};
    const notes=[{options:[1,2,3,4].map(number=>({number}))}];
    const row={doc,number:2,notes},life=new AbortController();
    const [one,two]=await Promise.all([findOriginal({...row,number:1},life.signal),findOriginal(row,life.signal)]);
    const parse=(text,regions=two.regions)=>originalChoices(row,{text,regions})?.choices;
    const old=await findOriginal({...row,question:{reviewed:true}},life.signal);
    const text='2. Test prompt ? ① One ② Two ③ Three ④ Four';
    const first=await originalPaint(hash,life.signal);
    const scratch=document.createElement('canvas');
    const previous=first.draw(scratch,one.regions[0],720).then(()=>false,e=>e.name==='AbortError');
    const next=await originalPaint(hash,life.signal);
    const reused=first.pdf===next.pdf&&first.signal.aborted&&!next.signal.aborted;
    const fresh=document.createElement('canvas');
    await next.draw(fresh,two.regions[0],720);
    const pixels=fresh.getContext('2d').getImageData(0,0,fresh.width,fresh.height).data;
    const painted=fresh.width>0&&fresh.height>0&&pixels.some((v,i)=>i%4===0&&v<160&&pixels[i+3]);
    const cancelled=await previous;
    life.abort();
    return [one?.text.includes('for question 1'),two?.text.includes('for question 2'),
      !old,!await findOriginal(row,life.signal),!await get('meta','auto-regions:'+doc.id+':'+hash),
      parse(text),!parse(text.replace('2.','1.')),!parse(text.replace('②','③')),!parse(text,[{shared:true}]),
      reused,next.signal.aborted,cancelled,painted];
  },p.pdfHash);
  assert.deepEqual(recovery,[true,true,true,true,true,['One','Two','Three','Four'],true,true,true,true,true,true,true]);
  await checkOptionGuides(page,origin,pdf);
  assert.deepEqual(errors,[]);console.log('PASS resource library, original ID, option guides, note and answer PDF, all '+panels.length+' screens, '+sizes.length+' viewports.');
}finally{await browser.close();await new Promise(r=>server.close(r))}
