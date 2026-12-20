import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {chromium,webkit} from 'playwright';
import {PDFDocument} from 'pdf-lib';
import {testServer} from './test-server.mjs';
import {initial,record} from '../src/model.js';

const digest=content=>createHash('sha256').update(content).digest('hex');
const now='2026-12-11T00:00:00Z',assets=[];
const asset=(content,type)=>{const key=digest(content);assets.push({key,type,bytes:[...content]});return key};
const pdf=async variant=>{const p=await PDFDocument.create();p.addPage([600+variant,800]);return asset(await p.save(),'application/pdf')};
const officialKey=await pdf(9);
const archive=initial();
archive.officialPapers=[];
archive.studyNotes=[];
for(const [i,form] of ['가','다','나'].entries()){
  const id='PRB-0123456789ABCDF'+i,paperHash=await pdf(i);
  const parts=i===1?[['질문 B','라','다','다'],['질문 A','나','가','가']]:i===2?
    [['서로 다른 회차 질문 B','다','라','다'],['서로 다른 회차 질문 A','가','나','가']]:
    [['질문 A','가','나','가'],['질문 B','다','라','다']];
  const rows=parts.map(([stem,a,b,correct],n)=>({id:id+'-Q'+(n+1),number:n+1,parts:['','가상 '+stem,'제시된 보기',a,b,'','',''],
    answer:String(a===correct?1:2),status:'공개 정답',source:'정답표',group:'',warnings:[]}));
  const exam='국가직 7급',title='2019 국가직 7급 행정학 '+(i===2?'하반기':'정규')+' '+form;
  archive.officialPapers.push({id,year:'2019',form,count:2,available:2,exam,examId:'EXM-2019-1',subject:'행정학',subjectCode:'50',subjectName:'행정학',sourceExam:exam,title,
    ...(i===2?{schedule:'하반기'}:{}),pdfHash:paperHash,answerHash:officialKey,contentHash:asset(Buffer.from(JSON.stringify(rows)),'application/json')});
  if(i===1)continue;
  const doc={id:'paper-'+i,title,hash:paperHash,officialPaperId:id,year:'2019',exam,subject:'행정학',form,count:2,countKnown:true,type:'문제지',created:now,session:'session-'+i};
  archive.documents.push(doc);
  archive.sessions.push({id:doc.session,doc:doc.id,date:now});
  if(i===0)record(archive,doc,doc.session,[1]);
  if(i===0)for(const q of rows){
    const n='note-'+q.number;
    archive.studyNotes.push({id:n,revision:n,parents:[],kind:'explanation',questionIds:[q.id],title:'가상 개념',body:'보존할 문항해설',
      answer:q.answer,options:[],sources:['https://example.test/keep-provenance'],asOf:'2026-12-11',origin:'사용자',created:now,updated:now});
  }
}
const server=testServer({sourceModules:true});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port,engine=process.env.YU_TEST_ENGINE==='webkit'?webkit:chromium;
let context;
try{
  context=await engine.launchPersistentContext('',{headless:true,hasTouch:true,viewport:{width:820,height:1180},reducedMotion:'reduce',
    ...(engine===chromium?{executablePath:process.env.YU_BROWSER}:{})});
  const page=await context.newPage();
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin+'/yu-study/proof.html');
  const before=await page.evaluate(async({archive,assets})=>{
    const {change,state}=await import('/proof-src/db.js');await change(()=>archive,assets.map(a=>[a.key,new Blob([Uint8Array.from(a.bytes)],{type:a.type})]),true);return state();
  },{archive,assets});
  await page.goto(origin+'/yu-study/');
  await page.locator('[data-menu="1"]').click();
  const cards=page.locator('#library-results [data-card]'),regular=page.locator('[data-card="paper-0"]');
  await page.waitForFunction(()=>document.querySelectorAll('#library-results [data-card]').length===2&&document.querySelector('[data-card="paper-0"] [data-card-status]')?.hidden);
  assert.equal(await cards.count(),2);
  assert.equal(await regular.locator('.material-title small').count(),0);
  if(process.env.YU_PAPER_CAPTURE)await page.screenshot({path:process.env.YU_PAPER_CAPTURE+'/'+engine.name()+'-shelf.png'});
  assert.equal(await regular.locator('.material-title').evaluate(el=>getComputedStyle(el).userSelect),'none');
  assert.equal(await regular.evaluate(el=>getComputedStyle(el).userSelect),'none');
  assert.notEqual(await page.locator('.library-query input').evaluate(el=>getComputedStyle(el).userSelect),'none');
  assert.notEqual(await page.locator('h1').evaluate(el=>getComputedStyle(el).userSelect),'none');
  await regular.locator('[data-card-more]').click();
  await page.getByText('검증된 다른 책형').waitFor();
  assert.equal(await page.locator('[data-open-booklet]').count(),2);
  assert.match(await page.locator('#modal').innerText(),/공식 정답 2\/2 · 해설 2\/2/);
  await page.locator('#modal form button').click();
  const client=engine===chromium?await context.newCDPSession(page):null;
  const touch=(x,y,kind='touchStart')=>client.send('Input.dispatchTouchEvent',{type:kind,touchPoints:kind==='touchEnd'?[]:[{x,y}]});
  let box=await regular.locator('.material-title').boundingBox();
  if(engine===chromium){
    await touch(box.x+20,box.y+12);
    await touch(box.x+20,box.y+60,'touchMove');
    await page.waitForTimeout(550);
    await touch(0,0,'touchEnd');
    assert.equal(await page.locator('#modal[open]').count(),0);
    await regular.scrollIntoViewIfNeeded();box=await regular.locator('.material-title').boundingBox();
    await touch(box.x+20,box.y+12);
    await page.getByRole('heading',{name:'자료실 동작'}).waitFor();await touch(0,0,'touchEnd');
  } else{
    await regular.locator('.material-title').dispatchEvent('pointerdown',{pointerId:33,pointerType:'touch',isPrimary:true,button:0});
    await page.getByRole('heading',{name:'자료실 동작'}).waitFor();
    await regular.locator('.material-title').dispatchEvent('pointerup',{pointerId:33,pointerType:'touch',isPrimary:true,button:0});
  }
  assert.equal(await page.evaluate(()=>getSelection().isCollapsed),true);
  await page.locator('[data-library-toggle="favorite"]').tap();
  await regular.locator('.library-favorite').waitFor();
  assert.equal(await page.locator('#modal[open]').count(),0);
  await regular.locator('[data-card-more]').click();await page.locator('[data-card-menu]').click();
  await page.locator('[data-library-toggle="libraryHidden"]').tap();
  await regular.waitFor({state:'hidden'});
  await page.locator('.library-management > summary').click();await page.locator('#library-hidden').click();
  await page.locator('h1').getByText('숨긴 시험지').waitFor();
  await regular.locator('[data-card-more]').click();await page.locator('[data-card-menu]').click();
  await page.locator('[data-library-toggle="libraryHidden"]').tap();
  await regular.waitFor({state:'hidden'});
  await page.locator('.library-management > summary').click();await page.locator('#library-hidden').click();
  await regular.locator('[data-card-more]').click();await page.locator('[data-card-menu]').click();
  page.once('dialog',async d=>{assert.match(d.message(),/고유 오답 1문항/);await d.accept()});
  await page.locator('[data-library-toggle="deleted"]').click();
  await regular.waitFor({state:'hidden'});
  await page.locator('#trash').click();
  await regular.locator('[data-restore-one]').click();
  await regular.waitFor({state:'hidden'});
  const after=await page.evaluate(async()=> (await import('/proof-src/db.js')).state());
  assert.deepEqual(after.events,before.events);
  assert.deepEqual(after.sessions,before.sessions);
  assert.deepEqual(after.questions,before.questions);
  assert.deepEqual(after.studyNotes,before.studyNotes);
  assert.equal(after.documents.find(x=>x.id==='paper-0').favorite,true);
  assert.equal(after.documents.find(x=>x.id==='paper-0').deleted,false);
  assert.deepEqual(errors,[]);
  console.log('PASS: verified automatic booklets, compact ready card, other booklet access, card hold/favorite, hide/unhide, trash/restore, immutable notes and study history.');
}finally{await context?.close();server.close()}

await import('./library-cleanup-test.mjs');
