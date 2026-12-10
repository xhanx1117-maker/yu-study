import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {PDFDocument,degrees,rgb} from 'pdf-lib';
import {chromium,webkit} from 'playwright';
import {testServer} from './test-server.mjs';

// Run with an authorized 2024 국가직 9급 행정학 가 original and a separately
// encoded copy in the fixture directory. Personal study data are never loaded.
const hash=b=>createHash('sha256').update(b).digest('hex');
async function loadFixture(directory){
  if(!directory)return {};
  const get=name=>readFile(path.join(directory,name));
  const p=JSON.parse(await get('paper.json')),bank=await get('bank.pdf'),copy=await get('copy.pdf');
  const variants={copy};
  for(const kind of ['mark','rotate','reorder']){
    const pdf=await PDFDocument.load(copy);
    const first=pdf.getPage(0);
    if(kind==='mark')first.drawRectangle({x:40,y:50,width:12,height:7,color:rgb(0,0,0)});
    if(kind==='rotate')first.setRotation(degrees(180));
    if(kind==='reorder'){pdf.removePage(0);pdf.addPage(first)}
    variants[kind]=Buffer.from(await pdf.save({useObjectStreams:false}));
  }
  assert.notEqual(hash(bank),hash(copy));
  const assets=Object.fromEntries([bank,...Object.values(variants),await get('rows.json'),await get('final.pdf')].map(b=>[hash(b),b.toString('base64')]));
  const copies=Object.fromEntries(Object.entries(variants).map(([k,b])=>[k,hash(b)]));
  return {p,assets,copies};
}
const {p,assets,copies}=await loadFixture(process.env.YU_PAGE_PROOF_INPUT);
const drawings={};
for(const mode of ['same','ink','rotation','order','text']){
  const pdf=await PDFDocument.create();
  for(const label of mode==='order'?['B','A']:['A','B']){
    const page=pdf.addPage([300,400]);
    page.drawText(mode==='text'?label+'0':label,{x:25,y:340,size:16});
    if(mode==='ink'&&label==='B')page.drawRectangle({x:70,y:70,width:16,height:8});
    if(mode==='rotation'&&label==='B')page.setRotation(degrees(90));
  }
  drawings[mode]=Buffer.from(await pdf.save({useObjectStreams:false})).toString('base64');
}
const engine=process.env.YU_TEST_ENGINE==='webkit'?'webkit':'chromium';
const server=testServer({sourceModules:true});await new Promise(r=>server.listen(0,'127.0.0.1',r));
let browser;
try{
  browser=await (engine==='webkit'?webkit:chromium).launchPersistentContext('',{headless:true,viewport:{width:820,height:1180},hasTouch:true,...(engine==='chromium'&&process.env.YU_BROWSER?{executablePath:process.env.YU_BROWSER}:{})});
  const page=await browser.newPage();
  if(process.env.YU_PAGE_PROOF_TRACE)page.on('console',m=>{if(m.type()==='debug')console.error(m.text())});
  await page.goto('http://127.0.0.1:'+server.address().port+'/yu-study/proof.html');
  const result=await page.evaluate(async({p,assets,copies,drawings})=>{
    const {state,transaction,entries,get}=await import('/proof-src/db.js');
    const {resourcesFor,verifyOrders}=await import('/proof-src/resource-store.js');
    const {samePrintedPages}=await import('/proof-src/compare-original-pages.js');
    const samples=Object.fromEntries(Object.entries(drawings).map(([k,v])=>[k,new Blob([Uint8Array.from(atob(v),c=>c.charCodeAt(0))])]));
    const pageComparisons={};
    for(const [k,drawn] of Object.entries(samples))pageComparisons[k]=await samePrintedPages(samples.same,drawn,2,()=>true);
    if(!p)return {pageComparisons};
    const original=await state(),prefix='ordered-paper:1:';
    const doc={id:'fixture-copy',title:p.title,filename:'240323 국가 9급 행정학개론-가.pdf',year:p.year,exam:p.exam,
      subject:p.subject,form:p.form,type:'기출문제지',hash:copies.copy,count:p.count,countKnown:true};
    const trashed={...doc,id:'fixture-trash',hash:p.pdfHash,officialPaperId:p.id,deleted:true};
    const note={id:'fixture-note',kind:'explanation',questionIds:[p.id+'-Q1'],body:'합성 원고',options:[]};
    const question={id:doc.id+'#1',doc:doc.id,number:1,solution:{answer:'4'},wrong:true};
    const seed=async({edit={},papers=[p],manual=question,missing,swappedAsset}={})=>{
      const archive={...original,documents:[{...doc,...edit},trashed],officialPapers:papers,studyNotes:[note],questions:[manual]};
      await transaction(['meta','files'],'readwrite',({meta,files})=>{
        meta.clear();files.clear();meta.put(archive,'archive');
        for(const [id,raw] of Object.entries(assets))if(id!==missing){
          const bytes=Uint8Array.from(atob(id===swappedAsset?assets[copies.copy]:raw),c=>c.charCodeAt(0));
          files.put(new Blob([bytes]),id);
        }
      });
      return state();
    };
    const run=async(options={},control={})=>{
      const s=await seed(options),before=JSON.stringify(s);
      const initial=await resourcesFor(s);
      const r=await verifyOrders(s,{scan:true,...control});
      const after=await state(),index=await resourcesFor(after);
      if(JSON.stringify(after)!==before)throw Error('Study data changed');
      return {initial:initial.holds.has(doc.id),...r,linked:index.local.get(doc.id)?.p.id===p.id,proofs:(await entries(prefix)).length,
        notes:index.notesFor(after.documents[0]).has(1),trash:after.documents[1].deleted};
    };
    console.debug('Checking the original pair');
    const approved=await run();
    const second=await verifyOrders(await state(),{scan:true});
    const duplicateCount=(await entries(prefix)).length;
    const wrongKey={...p,answerHash:'a'.repeat(64)};
    const conflict={...question,solution:{answer:'1'}};
    const ambiguous={...p,id:'PRB-0123456789ABCDEF'};
    const negative={};
    for(const variant of ['mark','rotate','reorder']){
      console.debug(variant);negative[variant]=await run({edit:{hash:copies[variant]}});
    }
    for(const [k,o] of Object.entries({missingKey:{missing:p.answerHash},changedKey:{papers:[wrongKey]},badKeyBytes:{swappedAsset:p.answerHash},
      wrongDay:{edit:{date:'2024-03-22'}},wrongForm:{edit:{form:'나'}},multiple:{papers:[p,ambiguous]},manualKey:{manual:conflict},
      manualLink:{edit:{answerIds:['existing-key']}},optedOut:{edit:{autoLink:false}}}))negative[k]=await run(o);
    let checks=0;negative.canceled=await run({},{active:()=>++checks<12});
    const during=await seed(),archiveBefore=JSON.stringify(during);
    let written;
    let steps=0;
    const concurrent=await verifyOrders(during,{scan:true,active:()=>{
      if(++steps===9)written=transaction(['meta'],'readwrite',({meta})=>meta.put({...during,documents:[{...during.documents[0],answerIds:['manual']},trashed]},'archive'));
      return true;
    }});
    await written;
    const edited=await state();
    if(!written||JSON.stringify(edited)===archiveBefore||edited.documents[0].answerIds?.[0]!=='manual')throw Error('Concurrent edit fixture');
    negative.concurrent={...concurrent,proofs:(await entries(prefix)).length,linked:Boolean((await resourcesFor(edited)).paperFor(edited.documents[0]))};
    await seed();
    return {approved,second,duplicateCount,negative,pageComparisons};
  },{p,assets,copies,drawings});
  assert.deepEqual(result.pageComparisons,{same:true,ink:false,rotation:false,order:false,text:false});
  if(p)await verifyDeviceWorkflow(page,result);
  console.log(JSON.stringify({engine,...result}));
}finally{await browser?.close();await new Promise(r=>server.close(r))}

async function verifyDeviceWorkflow(page,result){
  assert.equal(result.approved.initial,true);
  assert.equal(result.approved.found,1);assert.equal(result.approved.linked,true);assert.equal(result.approved.proofs,1);
  assert.equal(result.approved.notes,true);assert.equal(result.approved.trash,true);
  assert.equal(result.second.found,0);assert.equal(result.duplicateCount,1);
  for(const [name,r] of Object.entries(result.negative)){
    assert.equal(r.found,0,name);assert.equal(r.proofs,0,name);assert.equal(r.linked,false,name);
  }
  await page.goto('http://127.0.0.1:'+server.address().port+'/yu-study/');
  await page.locator('[data-menu="1"]').first().click();
  await page.locator('.library-management > summary').click();
  await page.locator('#resource-audit').click();
  await page.locator('#res-recheck').click();
  await page.getByText(/순서 일치 1건/).waitFor();
  const download=page.waitForEvent('download');await page.locator('#res-diagnostic').click();
  const report=JSON.parse(await readFile(await (await download).path(),'utf8'));
  const card=report.papers.find(d=>d.id==='fixture-copy');
  assert.equal(card.bankId,p.id);assert.equal(card.pdfHash,copies.copy);assert.equal(card.verifiedOriginalPages,2);
  assert.deepEqual(card.answerNumbers,Array.from({length:20},(_,i)=>i+1));assert.deepEqual(card.explanationNumbers,[1]);
  result.uiReview={verifiedOriginalPages:card.verifiedOriginalPages,answerCount:card.answerNumbers.length,readableSeedNotes:card.explanationNumbers.length};
}
