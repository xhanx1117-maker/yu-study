import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import {testServer} from './test-server.mjs';
import {fixturePaper} from './bulk-fixture.mjs';

const require=createRequire(import.meta.url),Zip=require('jszip'),{PDFDocument}=require('pdf-lib');
const {chromium,webkit}=require('playwright'),engine=process.env.YU_TEST_ENGINE==='webkit'?webkit:chromium;
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');

async function sample(){
  const paper=await fixturePaper(26),pdfHash=hash(paper),zip=new Zip();
  const id='PRB-1111222233334444';
  const choices=['선택 가','선택 나','선택 다','선택 라','선택 마'];
  const rows=Array.from({length:26},(_,i)=>({id:id+'-Q'+(i+1),number:i+1,parts:['','근거를 확인할 수 있는 선택지는?','가상 조건',...choices],
    group:'',status:'사이트 수록 정답',siteAnswer:'1',officialAnswer:'',answer:'1',source:'연습 정답표',warnings:[],visual:true,
    originalRegions:[{page:i+1,x:0,y:0,w:1,h:1}]}));
  const content=JSON.stringify(rows),contentHash=hash(content),p={id,subject:'국어',subjectCode:'VERBAL',subjectName:'언어논리',
    title:'가상 PSAT',exam:'7급 PSAT',examId:'EXM-2024-SAMPLE',sourceExam:'가상 시험',form:'가',year:'2024',
    count:26,available:26,pdfHash,answerHash:'',contentHash,section:'언어논리',track:'psat-verbal',
    sourceUrl:'https://example.org/paper',answerSourceUrl:'https://example.org/key'};
  const n={kind:'explanation',number:1,questionIds:[rows[0].id],stage:'검증 완료',sourceFileHash:pdfHash,sourceContentHash:contentHash,answer:'1',
    title:'근거 읽기',body:'첫 번째 선택지가 제시 조건과 일치한다.',takeaway:'선택지와 조건을 대조한다.',checkedAt:'2026-12-02',
    sources:['가상 문제 및 정답'],originalReviewed:true,originalChoices:choices,originalRegions:rows[0].originalRegions,
    options:choices.map((reason,i)=>({number:i+1,ox:i===0?'O':'X',reason}))};
  zip.file('psat.json',JSON.stringify({format:'yu-study-psat-verbal',version:1,papers:[p]}));zip.file('assets/'+pdfHash,paper);
  zip.file('assets/'+contentHash,content);zip.file('notes/'+id+'.json',JSON.stringify([n]));
  return zip.generateAsync({type:'nodebuffer'});
}
const bytes=process.env.YU_PSAT_PACKAGE?await readFile(process.env.YU_PSAT_PACKAGE):await sample();
const zip=await Zip.loadAsync(bytes),{papers}=JSON.parse(await zip.file('psat.json').async('string'));
const expectedNotes=(await Promise.all(Object.keys(zip.files).filter(k=>/^notes\/[^/]+\.json$/.test(k)).map(async k=>JSON.parse(await zip.file(k).async('string')).length))).reduce((a,b)=>a+b,0);
const expectedQuestions=papers.reduce((a,p)=>a+p.count,0);
const server=testServer({sourceModules:true});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
const tmp=path.resolve(os.tmpdir()),profile=await mkdtemp(path.join(tmp,'yu-psat-test-'));
let ctx;
try{
  ctx=await engine.launchPersistentContext(profile,{headless:true,acceptDownloads:true,hasTouch:true,viewport:engine===webkit?{width:390,height:844}:{width:820,height:1180},serviceWorkers:'block',...(engine===chromium&&process.env.YU_BROWSER?{executablePath:process.env.YU_BROWSER}:{})});
  const page=await ctx.newPage();page.setDefaultTimeout(25000);
  await page.goto(origin+'/yu-study/');await page.getByRole('button',{name:'자료실',exact:true}).first().click();
  const open=async()=>{
    await page.locator('#bring').click();
    await page.locator('#bulk-files').setInputFiles({name:'private.zip',mimeType:'application/zip',buffer:bytes});
    await page.locator('#psat-apply').waitFor();
  };
  if(!process.env.YU_PSAT_PACKAGE){
    const p=papers[0],encoded=await zip.file('assets/'+p.pdfHash).async('base64');
    await page.evaluate(async({p,encoded})=>{
      const {change}=await import('/proof-src/db.js');
      const bytes=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0)),created=new Date().toISOString();
      await change(s=>{
        s.documents.push({id:'older-user-paper',session:'older-session',count:p.count,year:p.year,subject:'영어',exam:p.exam,form:p.form,title:p.title,
          type:'기출문제지',hash:p.pdfHash,created,countLocked:true,classificationLocked:true,favorite:true});
        s.sessions.push({id:'older-session',doc:'older-user-paper',date:created});
      },[[p.pdfHash,new Blob([bytes],{type:'application/pdf'})]]);
    },{p,encoded});
    await open();assert.ok((await page.locator('#modal section').innerText()).includes('신규 시험 0회'));
    await page.locator('#psat-apply').click();await page.locator('#modal').waitFor({state:'hidden'});
    await page.evaluate(async()=>{
      const {state,change}=await import('/proof-src/db.js'),s=await state();
      if(s.documents.length!==1||s.officialPapers?.length)throw Error('기존 PDF 충돌 보존 실패');
      await change(s=>{s.documents[0].subject='국어'});
    });
  }
  await open();let preview=await page.locator('#modal section').innerText();
  assert.ok(preview.includes('신규 시험 '+papers.length+'회'));assert.ok(preview.includes('신규 개인 해설 '+expectedNotes+'문항'),preview.slice(0,800));
  const apply=async()=>{await page.locator('#psat-apply').click();await page.locator('#modal').waitFor({state:'hidden',timeout:60000})};
  await apply();
  const scope=await page.evaluate(async()=>{
    const {state,get}=await import('/proof-src/db.js'),{bankQuestions}=await import('/proof-src/official-bank.js');
    const {resourceIndex}=await import('/proof-src/study-resources.js'),s=await state(),idx=resourceIndex(s);
    let answers=0,linkedNotes=0,official=0,sharedOriginals=0;
    for(const p of s.officialPapers){
      const d=idx.originalFor(p),rows=await bankQuestions(p);
      if(!d||d.track!=='psat-verbal'||p.count!==rows.length||d.hash!==p.pdfHash)throw Error('원본 시험지 연결 오류');
      if(p.officialEvidenceHash&&!await get('files',p.officialEvidenceHash))throw Error('공식 정답 확인 자료 누락');
      for(const q of rows){
        if(!q.answer||!d.detected?.[q.number]?.regions?.length)throw Error('문항 정답 또는 원본 위치 누락');
        answers++;if(q.status==='공개 정답')official++;
        for(const n of idx.notesFor(d).get(q.number)?.values()||[]){
          if(n.sourceFileHash!==p.pdfHash||n.questionIds[0]!==q.id||n.options.length!==5||n.answer!==q.answer)throw Error('선지별 해설 ID·정답 불일치');
          if(n.originalRegions.length>1)sharedOriginals++;
          if(JSON.stringify(d.detected[q.number].regions)!==JSON.stringify(n.originalRegions))throw Error('검증한 원본 지문 위치 불일치');
          linkedNotes++;
        }
      }
    }
    return {answers,linkedNotes,official,sharedOriginals};
  });
  assert.equal(scope.answers,expectedQuestions);assert.equal(scope.linkedNotes,expectedNotes);
  const picked=papers.find(p=>zip.file('notes/'+p.id+'.json'));
  const cardFor=p=>page.locator('.material-card').filter({has:page.getByRole('button',{name:p.title,exact:false})}).first();
  async function showKeys(){
    await page.locator('#res-number').waitFor();
    if(!await page.locator('#mock-answers').isVisible())await page.locator('[data-key-toggle]').click();
  }
  const card=cardFor(picked);
  await card.locator('[data-resource="answers"]').click();await showKeys();await page.locator('.answer-grid button').first().waitFor();assert.equal(await page.locator('.answer-grid button').count(),picked.count);
  const noteRow=JSON.parse(await zip.file('notes/'+picked.id+'.json').async('string'))[0],first=noteRow.number;
  await page.locator('.answer-grid [data-number="'+first+'"]').click();await page.locator('.reading-concept').first().waitFor();
  assert.ok((await page.locator('#res-body').innerText()).includes(noteRow.title));
  await page.locator('.resource-originals > summary').click();
  const dl=page.waitForEvent('download',{timeout:120000});
  const pausedFrames=!process.env.YU_PSAT_PACKAGE;
  let file;
  try{
    if(pausedFrames){
      // Unattached print canvases must finish even if a background WebKit tab receives no display frames.
      await page.evaluate(()=>{
        window.restorePrintFrames=window.requestAnimationFrame;
        window.requestAnimationFrame=()=>0;
        document.querySelector('#res-print-notes').click();
      });
    }else await page.locator('#res-print-notes').click();
    file=await dl;
  }finally{
    if(pausedFrames)await page.evaluate(()=>{
      window.requestAnimationFrame=window.restorePrintFrames;
      delete window.restorePrintFrames;
    });
  }
  const printPages=(await PDFDocument.load(await readFile(await file.path()))).getPageCount();assert.ok(printPages>0);
  const current=page.locator('[data-reading-number="'+first+'"]');
  await page.locator('.resource-originals > summary').click();
  assert.equal(await current.locator('.reading-original').evaluate(el=>el.open),true);
  assert.equal(await page.locator('[data-reading-number]').count(),1);
  await page.locator('[data-reading-original] canvas').first().waitFor();
  await current.locator('[data-original-number]').click();await page.locator('.paper canvas').waitFor();await page.locator('[data-n="'+first+'"]').click();
  page.once('dialog',d=>d.accept());await page.locator('#finish-grade').click();await page.locator('#paper-score').waitFor();
  await page.locator('#view-back').click();await page.locator('#bring').waitFor();
  const fullPrints=[];
  if(process.env.YU_PSAT_PRINT_ALL){
    for(const p of papers){
      const card=cardFor(p);
      await card.locator('[data-resource="answers"]').click();
      await showKeys();
      const buttons=page.locator('.answer-grid button');await buttons.first().waitFor();assert.equal(await buttons.count(),p.count);
      await page.locator('.resource-originals > summary').click();
      if(p.officialEvidenceHash){const event=page.waitForEvent('download');await page.locator('#res-evidence').click();const evidence=await event;
        assert.equal(hash(await readFile(await evidence.path())),p.officialEvidenceHash);}
      const gridEvent=page.waitForEvent('download',{timeout:120000});await page.locator('#res-print').click();const grid=await gridEvent;
      const keyPages=(await PDFDocument.load(await readFile(await grid.path()))).getPageCount();assert.ok(keyPages>0);
      const noteEvent=page.waitForEvent('download',{timeout:120000});await page.locator('#res-print-notes').click();const notes=await noteEvent;
      const notePages=(await PDFDocument.load(await readFile(await notes.path()))).getPageCount();assert.ok(notePages>=p.count);
      fullPrints.push({id:p.id,answers:keyPages,notes:notePages});
      await page.locator('#modal').evaluate(el=>el.close());
    }
  }
  const before=await page.evaluate(async()=>{const {state,change}=await import('/proof-src/db.js');
    await change(s=>{const n=s.studyNotes.find(n=>n.personalExplanation);n.body='사용자가 직접 수정한 해설';n.editedByUser=true;n.revision='user-edited'});
    const s=await state();return {docs:s.documents.map(d=>d.id),events:s.events,questions:s.questions,notes:s.studyNotes.length,keys:s.officialPapers.length}});
  assert.ok(before.events.length>=1);if(!process.env.YU_PSAT_PACKAGE)assert.deepEqual(before.docs,['older-user-paper']);
  await open();preview=await page.locator('#modal section').innerText();assert.ok(preview.includes('신규 시험 0회'));
  assert.ok(preview.includes('신규 PDF 0개'));assert.ok(preview.includes('신규 개인 해설 0문항'));await apply();
  page.once('dialog',d=>d.accept());
  const result=await page.evaluate(async before=>{
    const db=await import('/proof-src/db.js'),{transferPackage,restore}=await import('/proof-src/backup.js');
    const s=await db.state();const same=JSON.stringify(s.documents.map(d=>d.id))===JSON.stringify(before.docs)&&JSON.stringify(s.events)===JSON.stringify(before.events)&&JSON.stringify(s.questions)===JSON.stringify(before.questions);
    const {blob}=await transferPackage();await restore(new File([await blob.arrayBuffer()],'backup.zip'));
    const after=await db.state();return {same,restored:after.studyNotes.some(n=>n.body==='사용자가 직접 수정한 해설')&&after.studyNotes.length===before.notes&&after.events.length===before.events.length,keys:after.officialPapers.length};
  },before);
  assert.ok(result.same);assert.ok(result.restored);assert.equal(result.keys,papers.length);
  console.log(JSON.stringify({engine:engine.name(),papers:papers.length,answers:expectedQuestions,notes:expectedNotes,printPages,official:scope.official,multiRegionNotes:scope.sharedOriginals,printedAll:fullPrints,duplicateSafe:true,graded:true,backup:true}));
}finally{
  await ctx?.close();await new Promise(resolve=>server.close(resolve));
  if(path.dirname(profile)===tmp&&path.basename(profile).startsWith('yu-psat-test-'))await rm(profile,{recursive:true,force:true,maxRetries:5,retryDelay:150});
}
