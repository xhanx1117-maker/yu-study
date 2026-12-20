import {chromium,webkit} from 'playwright';
import {PDFDocument,rgb} from 'pdf-lib';
import {testServer} from './test-server.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const server=testServer({sourceModules:true});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const engine=process.env.YU_TEST_ENGINE==='webkit'?webkit:chromium;
const origin='http://127.0.0.1:'+server.address().port;
let browser;
try{
  browser=await engine.launchPersistentContext('',{headless:true,...(engine===chromium?{executablePath:process.env.YU_BROWSER}:{}),
    hasTouch:true,viewport:{width:1180,height:820},reducedMotion:'reduce'});
  const page=await browser.newPage();
  page.setDefaultTimeout(14000);
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  await page.goto(origin+'/seed.html');
  const paper=await PDFDocument.create(),wide=await PDFDocument.create(),large=await PDFDocument.create();
  wide.addPage([842,595]).drawText('Landscape test',{x:50,y:390});
  for(let i=0;i<22;i++)large.addPage([595,842]);
  for(const [n,color] of [rgb(1,0,0),rgb(0,1,0),rgb(0,0,1)].entries()){
    const p=paper.addPage([728,1031]);
    p.drawRectangle({x:18,y:18,width:692,height:995,borderWidth:4,borderColor:rgb(0,0,0)});
    p.drawRectangle({x:250,y:390,width:200,height:200,color});
    p.drawText('Page '+(n+1),{x:60,y:965,size:24});
  }
  const originals=await Promise.all([paper.save(),wide.save(),large.save()]);
  await page.evaluate(async ([bytes,horizontal,long])=>{
    const {change,hash}=await import('/proof-src/db.js');
    const blob=new Blob([new Uint8Array(bytes)],{type:'application/pdf'});
    const doc={id:'printdoc',hash:await hash(blob),title:'2025 국가직 9급 행정학',subject:'행정학',count:20,
      type:'기출문제지',session:'trial',year:'2025',exam:'국가직',grade:'9급',heldYear:'2025',tags:[],detected:{},scanned:true};
    const wideFile=new Blob([new Uint8Array(horizontal)],{type:'application/pdf'});
    const longFile=new Blob([new Uint8Array(long)],{type:'application/pdf'});
    const id='PRB-0123456789ABCDF3';
    const questions=new Blob([JSON.stringify([1,2].map(n=>({id:id+'-Q'+n,number:n,parts:['','테스트 문항 '+n,'본문','가','나','다','라',''],
      answer:'1',status:'공개 정답',source:'정답표',group:'',warnings:[]})))],{type:'application/json'});
    const pdfHash=await hash(wideFile),contentHash=await hash(questions),longHash=await hash(longFile);
    await change(s=>{
      s.documents.push(doc);s.sessions.push({id:'trial',doc:doc.id,date:new Date().toISOString()});
      s.documents.push({...doc,id:'long',title:'2025 국가직 9급 영어',hash:longHash,subject:'영어',session:'long-trial'});
      s.sessions.push({id:'long-trial',doc:'long',date:new Date().toISOString()});
      s.officialPapers=[{id,pdfHash,contentHash,form:'가',title:'2025 국가직 9급 국어',year:'2025',count:2,available:2,
        subject:'국어',subjectName:'국어',subjectCode:'01',exam:'국가직 9급',examId:'EXM-2025-1',sourceExam:'국가직 9급'}];
    },[[doc.hash,blob],[pdfHash,wideFile],[contentHash,questions],[longHash,longFile]]);
  },originals.map(bytes=>[...bytes]));
  await page.addInitScript(()=>{
    window.printCalls=0;window.print=()=>window.printCalls++;
    window.shares=[];
    Object.defineProperty(navigator,'canShare',{configurable:true,value:({files})=>
      !window.unavailable&&files?.length===1&&files[0].type==='application/pdf'});
    Object.defineProperty(navigator,'share',{configurable:true,value:async({files:[file]})=>{
      window.shares.push(file);
      if(!window.ok)throw new DOMException('cancel','AbortError');
    }});
  });
  const card=page.locator('[data-print-paper="0"]'),action=page.locator('[data-print-pages]');
  const receipts=()=>page.evaluate(async()=>(await import('/proof-src/printed-state.js')).printMarks());
  const marker=page.locator('#modal [data-mark-printed]');
  const logs=()=>page.evaluate(async()=>(await (await import('/proof-src/db.js')).state()).outputLog||[]);
  const close=()=>page.locator('#modal form button').tap();
  const cancelShare=async (entry,original)=>{
    const before=await page.evaluate(()=>window.shares.length);
    await entry.tap();
    await page.getByText('공유가 취소되었습니다.').waitFor();
    assert.deepEqual(await page.locator('#modal .row button:visible').allTextContents(),['인쇄','PDF 파일 저장']);
    assert.equal(await page.evaluate(()=>window.printCalls),0);
    assert.equal(await page.evaluate(()=>window.shares.length),before+1);
    assert.deepEqual(await page.evaluate(async()=>[...new Uint8Array(await window.shares.at(-1).arrayBuffer())]),[...original]);
  };
  const retryShare=async count=>{
    await page.evaluate(()=>window.ok=true);
    await action.tap();
    await page.waitForFunction(async n=>(await (await import('/proof-src/db.js')).state()).outputLog?.length===n,count);
    assert.equal((await logs()).at(-1).method,'pdf-share');
    assert.equal(await marker.getAttribute('aria-pressed'),'false');
    const prior=await receipts();
    assert.equal(prior.length,count-1,'sharing alone cannot confirm printing');
    await marker.tap();
    await page.locator('#modal [data-mark-printed][aria-pressed=true]').waitFor();
    assert.equal((await receipts()).length,count);
    assert.equal((await receipts())[0].attempt,(await logs()).at(-1).originalSession);
    await marker.tap();
    assert.deepEqual(await receipts(),prior);
    await marker.tap();
    assert.equal((await logs()).length,count,'marking must not duplicate the share');
    await page.evaluate(()=>window.ok=false);
    await close();
  };
  await page.goto(origin+'/yu-study/');
  await page.locator('#home-next').tap();
  await page.locator('[data-next-subject="행정학"]').tap();
  await cancelShare(card,originals[0]);
  assert.equal((await logs()).length,0);
  await retryShare(1);
  await page.locator('[data-pick="0"] [data-receipt]').filter({hasText:'지난 출력'}).waitFor();
  const [record]=await logs();
  assert.equal(record.originalSession,'trial');
  assert.equal(record.count,20);assert.equal(record.questions.at(-1),'printdoc#20');
  await page.locator('[data-next-subject="영어"]').tap();
  await cancelShare(card,originals[2]);await close();
  await page.locator('[data-next-subject="행정학"]').tap();
  await page.locator('[data-open="0"]').tap();
  await page.locator('#print-original .print-history').filter({hasText:'지난 출력'}).waitFor();
  await cancelShare(page.locator('#print-original'),originals[0]);
  assert.match(await page.locator('#modal .paper-receipt').innerText(),/지난 출력/);
  await close();
  assert.equal((await logs()).length,1);

  // A cancelled share must not register a virtual paper or start a study session.
  await page.goto(origin+'/yu-study/');
  await page.locator('#home-next').tap();
  await page.locator('[data-next-subject="국어"]').tap();
  const bankDoc=()=>page.evaluate(async()=>{
    const {state}=await import('/proof-src/db.js');
    return (await state()).documents.find(d=>d.officialPaperId==='PRB-0123456789ABCDF3');
  });
  assert.equal(await bankDoc(),undefined);
  await cancelShare(card,originals[1]);
  assert.equal(await bankDoc(),undefined);
  assert.equal((await receipts()).length,1);
  assert.equal((await logs()).length,1);
  await retryShare(2);
  const stored=await bankDoc(),records=await logs();
  assert.ok(stored?.session);assert.equal(records.length,2);
  assert.equal(records.at(-1).originalSession,stored.session);
  assert.deepEqual(records.at(-1).questions,[stored.id+'#1',stored.id+'#2']);

  // File sharing unavailable. Keep PDF export without falling back to printing the page.
  await page.evaluate(()=>window.unavailable=true);
  await page.locator('[data-next-subject="행정학"]').tap();await card.tap();
  await page.getByText('PDF 저장 후 인쇄',{exact:true}).waitFor();
  assert.ok(await page.locator('[data-save-pdf]').isHidden());
  const download=page.waitForEvent('download');await action.tap();
  assert.deepEqual(await readFile(await (await download).path()),Buffer.from(originals[0]));
  assert.equal(await page.evaluate(()=>window.shares.length),2);
  assert.equal(await page.evaluate(()=>window.printCalls),0);
  assert.deepEqual(errors,[]);
  console.log('PASS',engine.name(),'PDF-only print, original bytes, reader, large and landscape papers, cancel, retry, grading, save fallback');
}finally{await browser?.close();server.close()}
