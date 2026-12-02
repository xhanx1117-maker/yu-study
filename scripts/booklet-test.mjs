import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,mkdir} from 'node:fs/promises';
import path from 'node:path';
import {chromium,webkit} from 'playwright';
import {initial,record} from '../src/model.js';
import {themeFixture,readPrintedPages} from './theme-fixture.mjs';
import {testServer} from './test-server.mjs';

const fixture=await themeFixture(),s=initial(),assets=[];
s.books=fixture.s.books;
s.books[1].parts[0].chapters[0].title='CHAPTER 2 · 아주 긴 가상 단원명으로 교재와 과목의 선택 항목 너비를 확인합니다';
const [base]=fixture.s.officialPapers;
const first=fixture.s.documents.find(d=>d.year==='2023'),second=fixture.s.documents.find(d=>d.year==='2025');
const stored=[first,second].map(({officialPaperId,...d},i)=>({...d,id:'private-'+i,session:'prior-'+i,
  form:i?'마':'',grade:i?'7급':'9급',exam:i?'지방직 7급':d.exam,countLocked:true,classificationLocked:true}));
s.documents=[...stored,{...stored[1],id:'trash-other',deleted:true,session:'trash-session'}];
s.sessions=s.documents.map(d=>({id:d.session,doc:d.id,date:d.created}));
record(s,stored[0],stored[0].session,[7]);
Object.assign(s.questions[0],{theme:'law-2',memo:'기존 수동 기록',reviewed:true,regions:stored[0].detected[7].regions});
s.officialPapers=[];
const hash=data=>createHash('sha256').update(data).digest('hex');
for(const [i,form] of ['가','나','다'].entries()){
  const d=i===2?second:first,p={...base,id:'PRB-100000000000000'+(i+1),form,title:d.title,
    year:d.year,exam:d.exam,examId:'EXM-'+d.year+'-01',sourceExam:d.exam,pdfHash:d.hash};
  const numbers=Array.from({length:i===2?12:13},(_,n)=>i===2?n+14:n+1);
  const rows=numbers.map(number=>({id:p.id+'-Q'+number,number,parts:['','Source '+d.year+' / Question '+number,'','A','B','C','D',''],
    answer:String(number%4+1),source:'검증용 정답',status:'공개 정답',warnings:[],group:'item-'+d.year+'-'+number}));
  const bytes=Buffer.from(JSON.stringify(rows));p.contentHash=hash(bytes);p.available=rows.length;
  assets.push({key:p.contentHash,data:[...bytes],type:'application/json'});s.officialPapers.push(p);
}
assets.push(...fixture.assets.filter(a=>[first.hash,second.hash].includes(a.key)));
const seed=async(page,data,files)=>page.evaluate(async({data,files})=>{
  const {change}=await import('/proof-src/db.js');
  await change(()=>data,files.map(a=>[a.key,new Blob([Uint8Array.from(a.data)],{type:a.type})]),true);
},{data,files});
const snapshot=page=>page.evaluate(async()=>(await import('/proof-src/db.js')).state());
const server=testServer({sourceModules:true});await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port,webKit=process.env.YU_TEST_ENGINE==='webkit';
const contexts=[],engine=webKit?webkit:chromium;
async function openDevice(){
  const context=await engine.launchPersistentContext('',{headless:true,...(!webKit&&{executablePath:process.env.YU_BROWSER}),
    viewport:{width:1024,height:715},acceptDownloads:true,hasTouch:true,reducedMotion:'reduce'});
  contexts.push(context);return context.newPage();
}
let page;
try{
  page=await openDevice();page.setDefaultTimeout(20000);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin+'/yu-study/proof.html');await seed(page,s,assets);
  const aborted=await page.evaluate(async()=>{
    const {state}=await import('/proof-src/db.js'),{registerBankPapers}=await import('/proof-src/official-bank.js');
    const papers=(await state()).officialPapers;
    try{await registerBankPapers([papers[0],{...papers[2],contentHash:'stale'}]);return false}
    catch(e){return e.message.includes('변경')}
  });
  assert.ok(aborted);assert.deepEqual((await snapshot(page)).documents,s.documents);
  await page.goto(origin+'/yu-study/',{waitUntil:'domcontentloaded'});
  const el=selector=>page.locator(selector);
  await el('[data-menu="2"]').click();await el('#filters > summary').click();await el('.theme-options > summary').click();await el('#group-panel > summary').click();
  for(const mode of ['dark','light']){
    await page.evaluate(async value=>(await import('/proof-src/interface.js')).useAppearance(value,false),mode);
    for(const [width,height] of [[320,568],[390,844],[844,390],[820,1180],[1024,715],[1180,820]]){
      await page.setViewportSize({width,height});
      for(const value of ['','ch-2']){
        await el('#f-chapter').selectOption(value);
        const result=await page.evaluate(()=>{
          const filter=document.querySelector('#filters'),panel=filter.getBoundingClientRect();
          const selects=[...filter.querySelectorAll('.filter-grid select')].map(e=>e.getBoundingClientRect());
          const gap=parseFloat(getComputedStyle(filter.querySelector('.filter-grid')).columnGap);
          return {overflow:document.documentElement.scrollWidth>innerWidth+1,contained:selects.every(a=>a.left>=panel.left&&a.right<=panel.right+1&&a.height>=43.5),
            separated:selects.every((a,i)=>selects.slice(i+1).every(b=>a.bottom<=b.top+1||b.bottom<=a.top+1||a.right+gap<=b.left+1||b.right+gap<=a.left+1))};
        });
        assert.deepEqual(result,{overflow:false,contained:true,separated:true},mode+' '+width+' '+value+' '+JSON.stringify(result));
      }
    }
  }
  if(process.env.YU_CAPTURE_DIR){
    await mkdir(process.env.YU_CAPTURE_DIR,{recursive:true});await page.setViewportSize({width:1024,height:715});
    await page.evaluate(async()=>(await import('/proof-src/interface.js')).useAppearance('dark',false));
    await page.screenshot({path:path.join(process.env.YU_CAPTURE_DIR,'notebook-filter.png')});
  }
  await el('[data-menu="0"]').click();await el('#home-mock').click();await el('[data-workspace="legacy"]').click();
  assert.equal(await el('#mock-sub').inputValue(),'행정법');await el('#mock-form button').click();
  await el('#mock-status').getByText('행정법 25 / 25문항').waitFor();
  const selection=await el('#mock-list details:first-of-type p').allTextContents();
  const expected=selection.slice(1).map(text=>{
    const [,year,form,number]=text.match(/^\d+\. (\d{4}) .*? · (\S+)책형 (\d+)번$/);
    return {year,form,number:+number};
  });
  assert.equal(expected.length,25);
  await page.evaluate(()=>{document.querySelector('#mock-print').click();document.querySelector('#mock-cancel').click()});
  await el('#mock-status').getByText(/25문항.*취소/).waitFor();assert.deepEqual(await el('#mock-list details:first-of-type p').allTextContents(),selection);
  await el('#mock-print').click();await el('#make-proof').click();
  await page.waitForFunction(()=>document.querySelector('#print-status')?.textContent.startsWith('25문항 · '),null,{timeout:90000});
  await el('#proof-keep').click();await page.getByText('보관됨 · 맞춤 문제지에서 채점').waitFor();
  const beforeGrade=await snapshot(page),sheet=beforeGrade.worksheets[0],docFor=id=>beforeGrade.documents.find(d=>d.id===id);
  assert.deepEqual(sheet.refs.map(r=>({year:docFor(r.doc).year,form:docFor(r.doc).form,number:r.number})),expected);
  const pages=await page.evaluate(readPrintedPages,sheet.hash);
  assert.deepEqual(pages.questions,expected.map(r=>r.year+'#'+r.number));
  await el('#modal form button').click();await el('[data-menu="3"]').click();await el('#history-workbook').click();await el('[data-sheet]').click();
  const wrong=[expected.findIndex(r=>r.year===first.year)+1,expected.findIndex(r=>r.year===second.year)+1];
  for(const n of wrong){const b=el('[data-serial="'+n+'"]');assert.ok((await b.innerText()).includes(expected[n-1].form+'책형'));await b.click()}
  page.once('dialog',d=>d.accept());await el('#sheet-confirm').click();await el('#sheet-score').getByText(/92점/).waitFor();
  const download=page.waitForEvent('download');await el('#sheet-pdf').click();assert.equal(hash(await readFile(await (await download).path())),sheet.hash);
  const after=await snapshot(page);
  assert.deepEqual(after.events.map(e=>e.q).sort(),[s.events[0].q,...wrong.map(n=>sheet.refs[n-1].doc+'#'+sheet.refs[n-1].number)].sort());
  assert.deepEqual(after.questions.find(q=>q.id===s.questions[0].id),s.questions[0]);
  for(const d of s.documents)assert.deepEqual(after.documents.find(x=>x.id===d.id),d);

  const copy=await page.evaluate(async()=>{
    const {state}=await import('/proof-src/db.js'),{registerBankPaper,registerBankPapers}=await import('/proof-src/official-bank.js');
    const papers=(await state()).officialPapers;
    const [all,again]=await Promise.all([registerBankPapers(papers),registerBankPaper(papers[1])]);
    if(new Set(all.values()).size!==papers.length||all.get(papers[1].id)!==again)throw Error('Booklet IDs must remain independent and stable.');
    const {transferPackage}=await import('/proof-src/backup.js');
    const pkg=await transferPackage();return {hashes:pkg.manifest.files,zip:[...new Uint8Array(await pkg.blob.arrayBuffer())]};
  });
  assert.equal(copy.hashes.filter(k=>k===first.hash).length,1);
  const receiver=await openDevice();await receiver.goto(origin+'/yu-study/proof.html');
  const original=structuredClone(s);delete original.officialPapers;
  await seed(receiver,original,assets.filter(a=>a.type==='application/pdf'));
  await receiver.evaluate(async bytes=>{
    const {restore}=await import('/proof-src/backup.js');
    await restore(new File([Uint8Array.from(bytes)],'fixture.zip'),{merge:true,interactive:false});
  },copy.zip);
  const merged=await snapshot(receiver);
  assert.deepEqual(merged.worksheets[0].refs,sheet.refs);
  assert.deepEqual(merged.events.map(e=>e.q).sort(),after.events.map(e=>e.q).sort());
  assert.deepEqual(merged.questions.find(q=>q.id===s.questions[0].id),s.questions[0]);
  assert.equal(merged.documents.filter(d=>d.officialPaperId).length,3);assert.equal(merged.documents.length,s.documents.length+3);
  const guarded=await receiver.evaluate(async()=>{
    const {state,get,change,hash}=await import('/proof-src/db.js');
    const {resourcesFor,verifyPrintCrops}=await import('/proof-src/resource-store.js');
    const bank=(await state()).officialPapers,rows=JSON.parse(await (await get('files',bank[1].contentHash)).text());
    rows[0].parts[1]='Different printed stem for this variant';const blob=new Blob([JSON.stringify(rows)]),key=await hash(blob);
    await change(a=>{a.officialPapers[1].contentHash=key},[[key,blob]]);
    const archive=await state(),resources=await resourcesFor(archive),signal=new AbortController().signal;
    const question={number:1,text:'1. Source 2023 / Question 1 A B C D',reviewed:false};
    const verify=p=>verifyPrintCrops(resources,[{doc:resources.originalFor(p),question}],signal);
    await verify(bank[0]);try{await verify(bank[1]);return false}catch(e){return /나책형.*원문 1번/.test(e.message)}
  });
  assert.equal(guarded,true);
  assert.deepEqual(errors,[]);console.log(JSON.stringify({engine:webKit?'WebKit':'Chromium',questions:25,printedPages:pages.pages,physicalOrder:true,
    grade:92,sharedSourceForms:2,oldHistoryPreserved:true,merged:true,filterWidths:6,appearances:2}));
}catch(e){
  if(page)console.error(await page.locator('#notice,#mock-status,#print-status').allTextContents());
  throw e;
}finally{await Promise.all(contexts.map(context=>context.close()));server.close()}
