import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,mkdtemp,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {testServer} from './test-server.mjs';

const require=createRequire(import.meta.url),{chromium,webkit}=require('playwright'),{PDFDocument}=require('pdf-lib');
const isWebKit=process.env.YU_TEST_ENGINE==='webkit';
const server=testServer({sourceModules:true});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
const tmp=path.resolve(os.tmpdir()),profile=await mkdtemp(path.join(tmp,'yu-next-test-'));
let context;
try{
  context=await (isWebKit?webkit:chromium).launchPersistentContext(profile,{
    headless:true,serviceWorkers:'block',acceptDownloads:true,hasTouch:true,
    viewport:isWebKit?{width:390,height:844}:{width:820,height:1180},
    ...(!isWebKit&&process.env.YU_BROWSER?{executablePath:process.env.YU_BROWSER}:{})
  });
  const page=await context.newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror',error=>console.error(error.message));
  await context.route(url=>url.protocol.startsWith('http')&&url.origin!==origin,route=>route.abort());
  await page.goto(origin+'/seed.html');
  const fixtures=[];
  for(const [year,form,subject] of [[2026,'가','행정법'],[2026,'나','행정법'],[2025,'가','행정법'],[2024,'가','행정법'],[2023,'가','행정법'],[2025,'가','영어'],[2014,'가','행정법'],[2027,'가','행정법']]){
    const pdf=await PDFDocument.create(),p=pdf.addPage([595,842]);p.drawText('1. Test '+fixtures.length);
    fixtures.push({year,form,subject,bytes:[...await pdf.save()]});
  }
  await page.evaluate(async fixtures=>{
    const {change,digestBytes}=await import('/proof-src/db.js');
    for(const [i,f] of fixtures.entries()){
      const bytes=new Uint8Array(f.bytes),hash=await digestBytes(bytes),id='paper-'+i,session='attempt-'+i;
      const title=f.year+' 국가직 9급 '+f.subject;
      await change(s=>{
        s.documents.push({id,hash,title,filename:title+' '+f.form+'책형.pdf',subject:f.subject,year:String(f.year),heldYear:String(f.year),exam:'국가직',grade:'9급',form:f.form,
          type:'기출문제지',session,created:'2026-01-01T00:00:00Z',count:1,detected:{},tags:[]});
        s.sessions.push({id:session,doc:id,date:'2026-01-01T00:00:00Z'});
      },[[hash,new Blob([bytes],{type:'application/pdf'})]]);
    }
  },fixtures);
  async function capture(label){
    const dir=process.env.YU_NEXT_SCREENS;if(!dir)return;
    await mkdir(dir,{recursive:true});
    const original=page.viewportSize();
    for(const [name,width,height] of [['iphone',390,844],['ipad',820,1180],['ipad-landscape',1180,820]]){
      await page.setViewportSize({width,height});
      await page.evaluate(async()=>{await Promise.allSettled(document.querySelector('#app').getAnimations().map(a=>a.finished));await new Promise(requestAnimationFrame)});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      if(label==='coverage-overview')await page.locator('.theme-coverage').evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
      if(label==='challenge')await page.locator('.practice-details').evaluate(async el=>Promise.allSettled(el.getAnimations({subtree:true}).map(a=>a.finished)));
      await page.screenshot({path:path.join(dir,label+'-'+name+'.png')});
    }
    await page.setViewportSize(original);
  }
  const snapshot=()=>page.evaluate(async()=>{
    const s=await (await import('/proof-src/db.js')).state();
    return [s.sessions,s.events,s.reviews,s.questions,s.documents.map(d=>[d.id,d.hash,d.title,d.studyState])];
  });
  const before=await snapshot();
  await page.goto(origin+'/yu-study/');
  const header=page.getByRole('button',{name:'다음 시험지 추천',exact:true});
  await header.waitFor();
  assert.equal(await page.locator('#home-workbook,#home-print-weak').count(),0);
  assert.equal(await page.getByRole('heading',{name:'복습할 문제'}).count(),0);
  assert.deepEqual(await page.locator('.home-actions button').evaluateAll(buttons=>buttons.map(b=>b.id)),
    ['home-topics','home-next','home-weak','home-mock']);
  assert.equal(await page.locator('#home-topics').innerText(),'테마별 기출');
  await capture('home');await header.click();
  const root=page.locator('#next-results'),card=root.locator('article').first();
  await page.getByRole('button',{name:'행정법',exact:true}).click();
  const initial=await card.locator('h3').innerText();await capture('recommendation');
  await root.locator('[data-next-mode]').selectOption('challenge');
  await root.getByText('난도 근거 부족',{exact:true}).waitFor();
  assert.match(await card.innerText(),/일반 기출 대안/);
  assert.match(await card.locator('h3').innerText(),/행정법/);
  await root.locator('[data-weak]').click();
  assert.equal(await root.locator('[data-next-mode]').inputValue(),'weak');
  await root.locator('[data-next-mode]').selectOption('weak');
  assert.equal(await card.locator('h3').innerText(),initial);
  await page.reload();await header.click();await page.getByRole('button',{name:'행정법',exact:true}).click();
  assert.equal(await card.locator('h3').innerText(),initial);
  await root.getByText('기본 범위 · 국가직·지방직·서울시 9급',{exact:true}).waitFor();
  assert.equal(await root.getByRole('checkbox',{name:'그 외 시험도 포함'}).isChecked(),false);
  await root.locator('[data-more]').click();
  assert.equal(await root.locator('article').count(),3);
  assert.equal(await root.locator('[data-jump]').count(),3);
  await capture('comparison');
  await root.locator('[data-jump="1"]').click();
  assert.ok(await root.locator('article[data-pick="1"]').evaluate(el=>el===document.activeElement));
  assert.equal(new Set(await root.locator('article h3').allTextContents()).size,3);
  assert.doesNotMatch(await root.innerText(),/2014 국가직|2027 국가직/);
  assert.ok((await root.locator('article h3').allTextContents()).every(t=>t.includes('행정법')));
  await root.locator('[data-swap]').click();
  await page.waitForFunction(previous=>{
    const heading=document.querySelector('#next-results article h3');
    return heading&&heading.innerText!==previous;
  },initial);
  assert.notEqual(await card.locator('h3').innerText(),initial);
  const marked=await card.locator('h3').innerText();
  await page.reload();await header.click();await page.getByRole('button',{name:'행정법',exact:true}).click();
  assert.equal(await card.locator('h3').innerText(),marked);
  await card.getByText('추천 조정',{exact:true}).click();
  await card.locator('[data-solved]').click();
  await root.locator('[data-manager] summary').filter({hasText:'1개'}).waitFor();
  const skipped=await card.locator('h3').innerText();
  await card.getByText('추천 조정',{exact:true}).click();
  await card.locator('[data-skip]').click();
  await root.locator('[data-manager] summary').filter({hasText:'2개'}).waitFor();
  await page.reload();
  await header.click();await page.getByRole('button',{name:'행정법',exact:true}).click();
  await root.locator('[data-more]').click();
  assert.ok((await root.locator('article h3').allTextContents()).every(t=>t!==marked&&t!==skipped));
  await root.locator('[data-manager] summary').click();
  assert.match(await root.locator('[data-manager]').innerText(),/이미 푼 시험/);
  await page.evaluate(async()=>{
    const {putMeta}=await import('/proof-src/db.js');
    await putMeta('next-paper:feedback:행정법',[{source:'fixture'}]);
    const {transferPackage}=await import('/proof-src/backup.js');
    window.savedBackup=await (await transferPackage()).blob.arrayBuffer();
  });
  await root.locator('[data-restore]').first().click();
  await root.locator('[data-manager] summary').filter({hasText:'1개'}).waitFor();
  await page.evaluate(async()=>{
    const {restore}=await import('/proof-src/backup.js');
    await restore(new File([window.savedBackup],'test.zip'),{merge:true,interactive:false});
  });
  const exclusions=()=>page.evaluate(async()=>(await (await import('/proof-src/db.js')).state()).nextPaperPreferences.filter(r=>r.mode!=='available').length);
  const feedback=()=>page.evaluate(async()=>await (await import('/proof-src/db.js')).get('meta','next-paper:feedback:행정법'));
  assert.equal(await exclusions(),1);
  assert.deepEqual(await feedback(),[{source:'fixture'}]);
  page.once('dialog',d=>d.accept());
  await page.evaluate(async()=>{const {restore}=await import('/proof-src/backup.js');await restore(new File([window.savedBackup],'test.zip'))});
  assert.equal(await exclusions(),2);
  assert.equal(await feedback(),undefined);
  assert.deepEqual(await snapshot(),before);
  await page.reload();await header.click();await page.getByRole('button',{name:'행정법',exact:true}).click();
  await card.locator('.paper-output-menu summary').click();
  const download=page.waitForEvent('download');await card.locator('[data-pdf]').click();
  assert.match((await download).suggestedFilename(),/\.pdf$/);
  await card.locator('[data-open]').click();await page.locator('.paper canvas').waitFor();
  await page.locator('#view-back').click();await card.locator('h3').waitFor();
  assert.equal(await page.getByRole('button',{name:'행정법',exact:true}).getAttribute('aria-pressed'),'true');
  // The same local trial is read by both the diagnosis and print workflow.
  await page.evaluate(async()=>{
    const {change}=await import('/proof-src/db.js');
    const {saveGrade}=await import('/proof-src/paper-grading.js');
    await change(s=>{
      s.nextPaperPreferences=[];
      s.books.push({id:'textbook',subject:'행정법',title:'가상 목차',themes:[{id:'unit',title:'대집행',number:'43'}]});
      const source=s.documents.find(d=>d.id==='paper-0');
      saveGrade(s,source,source.session,[1],{finish:true});
      Object.assign(s.questions.find(q=>q.doc===source.id),{theme:'unit',text:'1. Test 0',regions:[{page:1,x:0,y:.03,w:1,h:.4}],reviewed:true});
      s.questions.push({doc:'paper-3',number:1,id:'paper-3#1',regions:[],theme:'unit',secondary:[],status:'미복습',memo:''});
    });
  });
  const graded=await snapshot();
  await page.locator('#brand-home').click();await page.locator('#home-weak').click();
  await page.locator('[data-subject="행정법"]').click();
  await page.locator('[data-period="7일"]').click();
  await page.locator('#study-actions .action-first').getByText(/43 대집행/).waitFor();
  assert.equal(await page.locator('#diag-more').evaluate(el=>el.open),false);
  await capture('diagnosis-first');
  await page.locator('#diag-more > summary').click();
  const plan=page.locator('#diag-plan');
  await plan.getByText(/43 대집행/).waitFor();
  assert.equal(await plan.locator('[data-book-theme]').evaluate(el=>getComputedStyle(el).color),'rgb(255, 159, 67)');
  assert.match(await plan.innerText(),/재확인 1문항/);
  await capture('diagnosis-action');
  await page.locator('.score-ledger summary').click();
  assert.match(await page.locator('.score-ledger').innerText(),/일치 1회/);
  const coverage=page.locator('#coverage-summary');
  assert.match(await coverage.innerText(),/학습한 테마 1 \/ 1/);
  await coverage.locator('button[data-level="review"]').click();
  assert.equal(await page.locator('#coverage-list .coverage-row').count(),1);
  await capture('coverage-overview');
  await plan.locator('[data-practice-print]').click();
  await page.locator('#make-proof').click();
  // Save controls appear before the first page finishes rendering. Dismissal
  // is intentionally guarded until rendering and settings persistence finish.
  const proof=page.locator('#modal[open]');
  await proof.locator('section[aria-busy="false"] #proof-canvas canvas').waitFor();
  assert.equal(await proof.locator('#proof-page').innerText(),'1 / 1');
  assert.ok(await proof.locator('#pdfsave').isEnabled());
  await proof.locator('form button').click();
  await proof.waitFor({state:'hidden'});
  await plan.locator('[data-recommend]').click();
  await root.locator('[data-unfocus]').waitFor();
  assert.match(await card.locator('h3').innerText(),/2024/);
  assert.equal(await root.locator('[data-more]').count(),0);
  await card.locator('.practice-details summary').click();
  assert.match(await card.locator('.practice-details').innerText(),/1번.*대집행/s);
  await capture('focused-paper');
  await card.locator('[data-open]').click();await page.locator('.paper canvas').waitFor();
  await page.locator('#view-back').click();await root.locator('[data-unfocus]').waitFor();
  assert.match(await card.locator('h3').innerText(),/2024/);
  await root.locator('[data-unfocus]').click();await root.locator('[data-more]').waitFor();
  await root.locator('[data-next-mode]').selectOption('challenge');
  await root.getByText('개인별 도전',{exact:true}).waitFor();
  assert.match(await card.locator('h3').innerText(),/2024/);
  await card.locator('.practice-details summary').click();
  assert.match(await card.locator('.practice-details').innerText(),/개인 도전/);
  await capture('challenge');
  await root.locator('[data-weak]').click();
  await page.locator('#next-back').click();await plan.waitFor();
  assert.equal(await page.locator('[data-period="7일"]').getAttribute('aria-pressed'),'true');
  assert.equal(await page.locator('#coverage-filter').inputValue(),'review');
  assert.equal(await page.locator('[data-subject="행정법"]').getAttribute('aria-pressed'),'true');
  assert.deepEqual(await snapshot(),graded);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  console.log('PASS',isWebKit?'WebKit':'Chromium','home recommendations without grades, scope, alternate, rotation, exclusion, reopen, release, backup merge/full restore, preserved study history, PDF download and reader.');
}finally{
  await context?.close();
  await new Promise(resolve=>server.close(resolve));
  if(path.dirname(path.resolve(profile))===tmp&&path.basename(profile).startsWith('yu-next-test-'))await rm(profile,{recursive:true,force:true,maxRetries:3,retryDelay:150});
}
