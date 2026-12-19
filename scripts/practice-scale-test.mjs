import {strict as assert} from 'node:assert';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {chromium,webkit} from 'playwright';
import {PDFDocument} from 'pdf-lib';
import {testServer} from './test-server.mjs';
import {practiceFixture} from './practice-fixture.mjs';

const count=Number(process.env.YU_PRACTICE_PAIRS||180);
assert.ok(Number.isInteger(count)&&count>=6&&count<=400);
const webkitTest=process.env.YU_TEST_ENGINE==='webkit';
const server=testServer({sourceModules:true});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
const base='http://127.0.0.1:'+server.address().port+'/yu-study/';
const elapsed=begin=>Math.round(performance.now()-begin);
let context,page;
const result={engine:webkitTest?'webkit':'chromium',pairs:count,questions:count*50,inputBytes:0,loads:[]};
try{
  context=await (webkitTest?webkit:chromium).launchPersistentContext('',{headless:true,serviceWorkers:'block',acceptDownloads:true,
    isMobile:true,hasTouch:true,viewport:{width:1024,height:768},...(!webkitTest?{executablePath:process.env.YU_BROWSER}:{})});
  page=await context.newPage();page.setDefaultTimeout(120000);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  page.on('console',msg=>{if(msg.type()==='error')console.error(msg.text().slice(0,300))});
  const el=q=>page.locator(q),click=q=>el(q).click(),close=async()=>{await click('#modal form button');await el('#modal').waitFor({state:'hidden'})};
  await page.goto(base);
  await click('#home-mock');
  for(let i=0;i<count;i+=50){
    const papers=[],end=Math.min(i+50,count);
    for(let n=i+1;n<=end;n++){
      const set=await practiceFixture(n,'서재 규모 검사용');
      for(const item of set.papers){
        // Vary text and category sizes without including study material.
        for(const q of item.paper.questions){
          const tag=item.paper.subject+' #'+n+'-'+q.number;
          q.prompt+='\n'+(tag+' Test text for storage and scrolling. ').repeat(10);
          q.area='가상 분류 '+(q.number%6);
          q.kind='가상 유형 '+(q.number%13);
          q.solution+=' '+(tag+' Explanation for loading and rendering. ').repeat(4);
          q.optionReasons=q.optionReasons.map(x=>x+' '+(tag+' Placeholder. ').repeat(3));
        }
        item.paperHash=createHash('sha256').update(JSON.stringify(item.paper)).digest('hex');
        papers.push(item);
      }
    }
    const buffer=Buffer.from(JSON.stringify({format:'yu-study-practice',version:2,papers}));
    result.inputBytes+=buffer.length;
    const start=performance.now();
    await el('#mock-draft-file').setInputFiles({name:'synthetic-'+i+'.json',mimeType:'application/json',buffer});
    await page.waitForFunction(n=>document.querySelector('[data-edition]')?.options.length===n,end);
    result.loads.push({through:end,ms:elapsed(start)});
    console.log('Imported',result.loads.at(-1));
  }
  const timings=[];
  for(let n=0;n<3;n++){
    let t=performance.now();
    await click('#brand-home');await el('#home-practice').waitFor();const homeMs=elapsed(t);
    t=performance.now();await click('#home-mock');await el('[data-print-batch]').waitFor();const shelfMs=elapsed(t);
    t=performance.now();await click('[data-print-batch]');await el('[data-batch-build]').waitFor();const chooserMs=elapsed(t);
    assert.equal(await el('.batch-row').count(),Math.min(count,24));
    t=performance.now();await el('.practice-search input').fill(String(count));
    await el('.batch-row').filter({hasText:'제'+count+'회'}).first().waitFor();
    assert.equal(await el('.batch-row').count(),1);
    timings.push({homeMs,shelfMs,chooserMs,filterMs:elapsed(t)});
    if(n!==2)await close();
  }
  result.timings=timings;
  await click('[data-upcoming]');
  assert.equal(await el('[data-paper-id][aria-pressed=true]').count(),6);
  // Bind the downloaded-file path even on hosts with a native share sheet.
  // The shared-file path is exercised separately by learning-loop-test.
  await page.evaluate(()=>Object.defineProperty(navigator,'canShare',{configurable:true,value:()=>false}));
  const t=performance.now();
  await click('[data-batch-build]');await el('[data-batch-grade="2"]').waitFor();
  result.pdfAndStoreMs=elapsed(t);
  const download=page.waitForEvent('download');
  await click('[data-batch-print]');
  const bytes=await readFile(await (await download).path());
  const pdf=await PDFDocument.load(bytes);
  result.outputBytes=bytes.length;
  assert.equal(pdf.getPageCount(),30);
  assert.equal(pdf.getSubject().split('\n').length,150);
  await close();
  const stats=await page.evaluate(async()=>{
    const {state,transaction}=await import('/proof-src/db.js');
    const t=performance.now(),s=await state(),readMs=Math.round(performance.now()-t);
    const fileCount=await transaction(['files'],'readonly',({files},read,done)=>read(files.count(),done));
    return {documents:s.documents.length,sheets:s.worksheets.length,fileCount,readMs,
      pending:s.worksheets.filter(w=>w.attempts.length===0).length};
  });
  result.stats=stats;
  assert.equal(stats.documents,count*2);assert.equal(stats.sheets,3);assert.equal(stats.pending,3);
  assert.equal(stats.fileCount,count*2+3);
  await click('#brand-home');await el('#home-practice').filter({hasText:'국어 4회 · 영어 4회'}).waitFor();
  assert.deepEqual(errors,[]);console.log('PASS '+JSON.stringify(result));
}catch(e){
  console.error(result);
  if(page)console.error(await page.evaluate(()=>[...document.querySelectorAll('#notice,[role=status]')].map(n=>n.textContent.slice(0,120))));
  throw e;
}finally{await context?.close();server.close()}
