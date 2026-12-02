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
  await open();let preview=await page.locator('#modal section').innerText();
  assert.ok(preview.includes('신규 시험 '+papers.length+'회'));assert.ok(preview.includes('신규 개인 해설 '+expectedNotes+'문항'),preview.slice(0,800));
  const apply=async()=>{await page.locator('#psat-apply').click();await page.locator('#modal').waitFor({state:'hidden',timeout:60000})};
  await apply();const picked=papers.find(p=>zip.file('notes/'+p.id+'.json'));
  let card=page.locator('.material-card').filter({has:page.getByRole('button',{name:picked.title,exact:false})}).first();
  await card.locator('[data-resource="answers"]').click();await page.locator('.answer-grid button').first().waitFor();assert.equal(await page.locator('.answer-grid button').count(),picked.count);
  const noteRow=JSON.parse(await zip.file('notes/'+picked.id+'.json').async('string'))[0],first=noteRow.number;
  await page.locator('.answer-grid [data-number="'+first+'"]').click();await page.locator('.reading-note').first().waitFor();
  assert.ok((await page.locator('#res-body').innerText()).includes(noteRow.title));
  const dl=page.waitForEvent('download',{timeout:120000});await page.locator('#res-print').click();
  const file=await dl;const printPages=(await PDFDocument.load(await readFile(await file.path()))).getPageCount();assert.ok(printPages>0);
  await page.locator('#res-figure').click();await page.locator('.paper canvas').waitFor();await page.locator('[data-n="'+first+'"]').click();
  await page.locator('#save').click();await page.waitForFunction(()=>document.querySelector('#notice')?.textContent.includes('오답을 저장했습니다'));
  page.once('dialog',d=>d.accept());await page.locator('#finish-grade').click();await page.locator('#paper-score').waitFor();
  await page.locator('#view-back').click();await page.locator('#bring').waitFor();
  const before=await page.evaluate(async()=>{const {state,change}=await import('/proof-src/db.js');
    await change(s=>{const n=s.studyNotes.find(n=>n.personalExplanation);n.body='사용자가 직접 수정한 해설';n.editedByUser=true;n.revision='user-edited'});
    const s=await state();return {docs:s.documents.map(d=>d.id),events:s.events,questions:s.questions,notes:s.studyNotes.length,keys:s.officialPapers.length}});
  assert.ok(before.events.length>=1);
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
  console.log(JSON.stringify({engine:engine.name(),papers:papers.length,answers:expectedQuestions,notes:expectedNotes,printPages,duplicateSafe:true,graded:true,backup:true}));
}finally{
  await ctx?.close();await new Promise(resolve=>server.close(resolve));
  if(path.dirname(profile)===tmp&&path.basename(profile).startsWith('yu-psat-test-'))await rm(profile,{recursive:true,force:true,maxRetries:5,retryDelay:150});
}
