import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdtemp,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {testServer} from './test-server.mjs';

const require=createRequire(import.meta.url),{chromium,webkit}=require('playwright'),{PDFDocument}=require('pdf-lib');
const engine=process.env.YU_TEST_ENGINE||'chromium',server=testServer({sourceModules:true});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
const origin='http://127.0.0.1:'+server.address().port;
const temp=path.resolve(os.tmpdir()),dir=await mkdtemp(path.join(temp,'yu-round-'));
const browser=await (engine==='webkit'?webkit:chromium).launchPersistentContext(dir,{serviceWorkers:'block',viewport:{width:390,height:844},
  ...(engine==='chromium'&&process.env.YU_BROWSER?{executablePath:process.env.YU_BROWSER}:{})});
try{
  await browser.route(url=>url.origin!==origin,r=>r.abort());
  const page=await browser.newPage();page.setDefaultTimeout(35000);
  const pdf=await PDFDocument.create();pdf.addPage([595,842]).drawText('Question one');pdf.addPage([595,842]).drawText('Question two');
  await page.goto(origin+'/seed.html');
  const sheetId=await page.evaluate(async bytes=>{
    const {change,hash}=await import('/proof-src/db.js'),{storeWorksheet}=await import('/proof-src/worksheet-ui.js');
    const file=new Blob([new Uint8Array(bytes)],{type:'application/pdf'}),key=await hash(file);
    await change(s=>{
      s.documents.push({id:'prior',title:'기존 기출',hash:key,subject:'행정법',type:'기출문제지',count:2,countKnown:true,exam:'국가직 9급'});
      s.questions.push({id:'prior#1',doc:'prior',number:1,regions:[],theme:null,secondary:[],status:'미복습',memo:'보존',
        difficulty:'고난도',text:'원문 1번',solution:{answer:'2',text:'저장된 문항 해설'}});
    },[[key,file]]);
    return storeWorksheet('행정법 제1회',file,[{doc:'prior',number:1},{doc:'prior',number:2}]);
  },[...await pdf.save()]);
  await page.goto(origin+'/yu-study/');await page.locator('#home-mock').click();
  const box=page.locator('#round-workspace');
  await box.locator('[data-round="0"]').waitFor();
  const law=box.locator('[data-folder="행정법"]');
  assert.equal(await law.locator('small').textContent(),'1');
  assert.equal(await box.locator('[data-level]').count(),0);
  await law.click();await box.locator('[data-round="0"]').click();
  await box.locator('[data-list]').click();
  assert.equal(await law.getAttribute('aria-pressed'),'true');
  await box.locator('[data-round="0"]').click();
  await box.getByText('원문 1번',{exact:true}).waitFor();await box.getByText('정답·해설',{exact:true}).click();
  const preview=page.locator('#modal .mock-reading');
  await preview.locator('.review-solution').filter({hasText:'저장된 문항 해설'}).waitFor();
  assert.equal(await preview.locator('[data-review-number]').inputValue(),'1');
  await preview.locator('[data-note-size]').click();assert.ok(await preview.evaluate(e=>e.classList.contains('larger')));
  await preview.locator('[data-review-back]').click();await page.locator('#modal').waitFor({state:'hidden'});
  await box.locator('[data-number]').selectOption('1');await box.getByText('정답·해설',{exact:true}).click();
  await preview.locator('.review-solution').filter({hasText:'정답 미확보'}).waitFor();
  assert.equal(await preview.locator('[data-review-number]').inputValue(),'2');
  assert.doesNotMatch(await preview.locator('.review-solution').innerText(),/저장된 문항 해설/);
  await preview.locator('[data-review-back]').click();await page.locator('#modal').waitFor({state:'hidden'});
  await box.locator('[data-paper]').click();await page.getByText('1 / 2쪽',{exact:true}).waitFor();
  await page.locator('[data-next]').click();await page.getByText('2 / 2쪽',{exact:true}).waitFor();
  await page.locator('[data-stored-key]').click();
  const key=page.locator('.mock-reading[data-overview] #mock-answers');
  await key.locator('[data-missing]').waitFor();
  assert.deepEqual(await key.locator('b').allTextContents(),['2','–']);
  await key.locator('[data-to="1"]').click();
  await page.locator('.review-solution').filter({hasText:'저장된 문항 해설'}).waitFor();
  await page.locator('[data-review-back]').click();
  await key.locator('[data-to="2"]').click();
  await page.locator('.review-solution').filter({hasText:'정답 미확보'}).waitFor();
  assert.match(await page.locator('.review-solution').innerText(),/해설 연결 확인/);
  assert.match(await page.locator('.mock-source').innerText(),/^2번 .*원문 2번/);
  assert.doesNotMatch(await page.locator('.review-solution').innerText(),/저장된 문항 해설/);
  await page.locator('[data-review-back]').click();await page.locator('[data-review-back]').click();
  await page.locator('[data-stored-reading]').click();
  await page.locator('.review-solution').filter({hasText:'저장된 문항 해설'}).waitFor();
  await page.locator('[data-review-back]').click();
  assert.equal(await page.locator('[data-page]').innerText(),'2 / 2쪽');
  assert.equal(await page.evaluate(async()=>((await (await import('/proof-src/db.js')).state()).outputLog||[]).length),0);
  await page.evaluate(()=>Object.defineProperty(navigator,'canShare',{configurable:true,value:()=>false}));
  await page.locator('[data-print]').click();
  const downloading=page.waitForEvent('download');
  assert.equal(await page.locator('[data-save-pdf]').isVisible(),false);
  await page.getByRole('button',{name:'PDF 저장 후 인쇄',exact:true}).click();
  assert.match((await downloading).suggestedFilename(),/\.pdf$/i);
  await page.waitForFunction(async()=>(await (await import('/proof-src/db.js')).state()).outputLog?.at(-1)?.method==='pdf-export');
  await page.getByRole('button',{name:'닫기',exact:true}).click();await box.locator('[data-grade]').click();
  await page.locator('[data-serial="2"]').click();
  page.once('dialog',d=>d.accept());await page.locator('#sheet-confirm').click();await page.locator('#sheet-score').filter({hasText:'50점'}).waitFor();
  const saved=await page.evaluate(async id=>{
    const s=await (await import('/proof-src/db.js')).state(),sheet=s.worksheets.find(w=>w.id===id);
    return {sheets:s.worksheets.length,wrong:sheet.attempts[0].wrong,confirmed:sheet.attempts[0].confirmed,
      events:s.events.map(e=>e.q),memo:s.questions.find(q=>q.id==='prior#1').memo,output:s.outputLog.at(-1).questions};
  },sheetId);
  assert.deepEqual(saved,{sheets:1,wrong:[2],confirmed:true,events:['prior#2'],memo:'보존',output:['prior#1','prior#2']});
  console.log('PASS',engine,'round filters, source preview, explanation enlargement, PDF paging/printing, original IDs and retained grading');
}finally{
  await browser.close();await new Promise(ok=>server.close(ok));
  if(path.dirname(dir)===temp&&path.basename(dir).startsWith('yu-round-'))await rm(dir,{recursive:true,force:true,maxRetries:3,retryDelay:150});
}

// Verify the combined paper and its saved grading in the same browser engine.
await import('./mock-session-test.mjs');
