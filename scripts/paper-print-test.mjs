import {chromium,webkit} from 'playwright';
import {PDFDocument,rgb} from 'pdf-lib';
import {testServer} from './test-server.mjs';
import assert from 'node:assert/strict';
import {writeFile,mkdir} from 'node:fs/promises';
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
  },[[...await paper.save()],[...await wide.save()],[...await large.save()]]);
  await page.addInitScript(()=>{
    window.printCalls=0;window.shares=0;
    Object.defineProperty(navigator,'canShare',{configurable:true,value:()=>true});
    Object.defineProperty(navigator,'share',{configurable:true,value:async()=>{window.shares++;throw new DOMException('cancel','AbortError')}});
    window.print=()=>{
      window.printCalls++;
      if(window.nothing)return;
      if(window.denied)throw Error('disabled');
      window.framesAtPrint=[...document.querySelectorAll('#yu-print-pages img')].map(e=>{
        const c=document.createElement('canvas');c.width=c.height=2;
        const pen=c.getContext('2d');pen.drawImage(e,e.naturalWidth/2,e.naturalHeight/2,2,2,0,0,2,2);
        return [...pen.getImageData(0,0,1,1).data].slice(0,3);
      });
      dispatchEvent(new Event('beforeprint'));
    };
  });
  await page.goto(origin+'/yu-study/');
  await page.locator('#home-next').tap();
  await page.locator('[data-next-subject="행정학"]').tap();
  const card=page.locator('[data-print-paper="0"]');
  const logs=()=>page.evaluate(async()=>(await (await import('/proof-src/db.js')).state()).outputLog||[]);
  const close=()=>page.locator('#modal form button').tap();
  const done=()=>page.evaluate(()=>dispatchEvent(new Event('afterprint')));
  await card.tap();
  await page.waitForFunction(()=>window.printCalls===1);
  assert.equal(await page.evaluate(()=>window.shares),0);
  assert.deepEqual(await page.evaluate(()=>window.framesAtPrint),[[255,0,0],[0,255,0],[0,0,255]]);
  await page.emulateMedia({media:'print'});
  assert.equal(await page.locator('body > :visible:not(#yu-print-pages)').count(),0);
  assert.equal(await page.locator('#yu-print-pages img:visible').count(),3);
  if(engine===chromium){
    const result=await page.pdf({preferCSSPageSize:true,printBackground:true});
    const pdf=await PDFDocument.load(result);
    if(process.env.YU_PRINT_PROOF){
      await mkdir(process.env.YU_PRINT_PROOF,{recursive:true});
      await writeFile(process.env.YU_PRINT_PROOF+'/tap.pdf',result);
    }
    assert.equal(pdf.getPageCount(),3);
    for(const p of pdf.getPages())assert.ok(Math.abs(p.getWidth()-595)<2&&Math.abs(p.getHeight()-842)<2);
  }
  await done();await page.emulateMedia({media:'screen'});
  await page.locator('[data-print-record]').waitFor();
  await close();
  assert.equal((await logs()).length,0);
  assert.equal(await page.locator('#yu-print-pages').count(),0);
  await page.evaluate(()=>window.nothing=true);
  await card.tap();
  await page.getByText(/인쇄창이 안 보이면/).waitFor();
  assert.equal(await page.locator('[data-print-record]').count(),0);
  // iPad may still be waiting for permission when the retry hint is visible.
  // A late snapshot must never print the application underneath the dialog.
  const latePreview=async()=>{
    await page.emulateMedia({media:'print'});
    assert.equal(await page.locator('#app:visible').count(),0,'background cannot reach the printer');
    assert.equal(await page.locator('body > :visible:not(#yu-print-pages)').count(),0);
    assert.equal(await page.locator('#yu-print-pages img:visible').count(),3);
    assert.ok(await page.locator('#yu-print-pages img').evaluateAll(imgs=>imgs.every(i=>i.complete&&i.naturalWidth>0)));
    if(engine===chromium){
      const bytes=await page.pdf({preferCSSPageSize:true,printBackground:true});
      assert.equal((await PDFDocument.load(bytes)).getPageCount(),3);
    }
    await page.emulateMedia({media:'screen'});
  };
  await latePreview();
  await done();
  await latePreview();
  assert.equal((await logs()).length,0);
  await page.evaluate(()=>window.nothing=false);
  await page.locator('[data-paper-print]').tap();
  await page.waitForFunction(()=>window.printCalls===3);
  assert.equal(await page.locator('#yu-print-pages').count(),1);
  await done();
  await page.locator('[data-print-record]').tap();
  await page.getByText('인쇄 기록을 저장했어요.').waitFor();
  assert.equal(await page.locator('#yu-print-pages').count(),0);
  const list=await logs();
  assert.equal(list.length,1);assert.equal(list[0].originalSession,'trial');
  assert.equal(list[0].method,'print-request');
  assert.equal(list[0].count,20);assert.equal(list[0].questions.at(-1),'printdoc#20');
  await close();
  await page.evaluate(()=>window.denied=true);
  await card.tap();await page.getByText(/인쇄 옵션을 열 수 없어요/).waitFor();
  await page.emulateMedia({media:'print'});
  assert.equal(await page.locator('#yu-print-pages').count(),0);
  assert.equal(await page.locator('#app:visible').count(),0,'a failed request must not expose study data');
  await page.emulateMedia({media:'screen'});
  await page.locator('[data-print-pages]').tap();
  await page.getByText('공유가 취소되었습니다.').waitFor();
  await close();
  assert.equal(await page.evaluate(()=>window.shares),1);
  assert.ok(await page.locator('#app').isVisible());
  await page.evaluate(()=>window.denied=false);
  // A packet exceeding the pixel budget keeps its PDF without invoking share or print.
  await page.locator('[data-next-subject="영어"]').tap();await card.tap();
  await page.getByText(/쪽수가 많은 시험지/).waitFor();
  assert.equal(await page.evaluate(()=>window.printCalls),4);
  assert.equal(await page.evaluate(()=>window.shares),1);
  await close();
  await page.locator('[data-next-subject="행정학"]').tap();
  await page.locator('[data-open="0"]').tap();
  await page.locator('#print-original').tap();
  await page.waitForFunction(()=>window.printCalls===5);
  await done();await close();
  assert.equal((await logs()).length,1);
  assert.equal(await page.evaluate(()=>window.shares),1);
  // Cancelling a virtual bank document must not materialize a real study session.
  await page.goto(origin+'/yu-study/');
  await page.locator('#home-next').tap();
  await page.locator('[data-next-subject="국어"]').tap();
  const bankDoc=()=>page.evaluate(async()=>{
    const {state}=await import('/proof-src/db.js');
    return (await state()).documents.find(d=>d.officialPaperId==='PRB-0123456789ABCDF3');
  });
  assert.equal(await bankDoc(),undefined);
  await card.tap();
  await page.waitForFunction(()=>window.printCalls===1);
  assert.equal(await page.evaluate(()=>window.framesAtPrint.length),1);
  assert.ok(await page.evaluate(()=>{
    const img=document.querySelector('#yu-print-pages img');return img.naturalWidth>img.naturalHeight;
  }));
  await page.emulateMedia({media:'print'});
  assert.equal(await page.locator('#yu-print-pages img:visible').count(),1);
  if(engine===chromium){
    const bytes=await page.pdf({preferCSSPageSize:true,printBackground:true});
    if(process.env.YU_PRINT_PROOF)await writeFile(process.env.YU_PRINT_PROOF+'/landscape.pdf',bytes);
    const pdf=await PDFDocument.load(bytes);
    console.log('landscape preview',pdf.getPage(0).getSize());
    assert.equal(pdf.getPageCount(),1);assert.ok(pdf.getPage(0).getWidth()>pdf.getPage(0).getHeight());
  }
  await done();await page.emulateMedia({media:'screen'});await close();
  assert.equal(await bankDoc(),undefined);
  assert.equal((await logs()).length,1);
  await card.tap();await page.waitForFunction(()=>window.printCalls===2);await done();
  await page.locator('[data-print-record]').tap();
  await page.getByText('인쇄 기록을 저장했어요.').waitFor();
  const stored=await bankDoc(),records=await logs();
  assert.ok(stored?.session);assert.equal(records.length,2);
  assert.equal(records.at(-1).originalSession,stored.session);
  assert.deepEqual(records.at(-1).questions,[stored.id+'#1',stored.id+'#2']);
  assert.equal(await page.evaluate(()=>window.shares),0);
  await close();
  console.log('PASS landscape, oversized fallback, bank print cancellation and grading link');
  assert.deepEqual(errors,[]);
  console.log('PASS',engine.name(),'full paper, page order, no automatic sharing, cancel, silent failure, retry, record, fallback, reader');
}finally{await browser?.close();server.close()}
