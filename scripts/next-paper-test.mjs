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
    ['home-bank','home-weak','home-next','home-mock']);
  await capture('home');await header.click();
  const root=page.locator('#next-results'),card=root.locator('article').first();
  await page.getByRole('button',{name:'행정법',exact:true}).click();
  const initial=await card.locator('h3').innerText();await capture('recommendation');
  await root.locator('[data-next-mode]').selectOption('challenge');
  await root.getByText('현재 범위에 문항별 난도 근거가 확인된 미풀이 시험지가 없습니다.').waitFor();
  await root.locator('[data-next-mode]').selectOption('weak');
  assert.equal(await card.locator('h3').innerText(),initial);
  await page.reload();await header.click();await page.getByRole('button',{name:'행정법',exact:true}).click();
  assert.equal(await card.locator('h3').innerText(),initial);
  await root.getByText('기본 범위 · 국가직·지방직·서울시 9급',{exact:true}).waitFor();
  assert.equal(await root.getByRole('checkbox',{name:'그 외 시험도 포함'}).isChecked(),false);
  await root.locator('[data-more]').click();
  assert.equal(await root.locator('article').count(),3);
  assert.equal(new Set(await root.locator('article h3').allTextContents()).size,3);
  assert.doesNotMatch(await root.innerText(),/2014 국가직|2027 국가직/);
  assert.ok((await root.locator('article h3').allTextContents()).every(t=>t.includes('행정법')));
  await root.locator('[data-swap]').click();
  assert.notEqual(await card.locator('h3').innerText(),initial);
  const marked=await card.locator('h3').innerText();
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
  assert.equal(await exclusions(),1);
  page.once('dialog',d=>d.accept());
  await page.evaluate(async()=>{const {restore}=await import('/proof-src/backup.js');await restore(new File([window.savedBackup],'test.zip'))});
  assert.equal(await exclusions(),2);
  assert.deepEqual(await snapshot(),before);
  await page.reload();await header.click();await page.getByRole('button',{name:'행정법',exact:true}).click();
  const download=page.waitForEvent('download');await card.locator('[data-pdf]').click();
  assert.match((await download).suggestedFilename(),/\.pdf$/);
  await card.locator('[data-open]').click();await page.locator('.paper canvas').waitFor();
  await page.locator('#view-back').click();await card.locator('h3').waitFor();
  assert.equal(await page.getByRole('button',{name:'행정법',exact:true}).getAttribute('aria-pressed'),'true');
  console.log('PASS',isWebKit?'WebKit':'Chromium','home recommendations without grades, scope, alternate, rotation, exclusion, reopen, release, backup merge/full restore, preserved study history, PDF download and reader.');
}finally{
  await context?.close();
  await new Promise(resolve=>server.close(resolve));
  if(path.dirname(path.resolve(profile))===tmp&&path.basename(profile).startsWith('yu-next-test-'))await rm(profile,{recursive:true,force:true,maxRetries:3,retryDelay:150});
}
