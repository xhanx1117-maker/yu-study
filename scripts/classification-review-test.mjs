import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {chromium,webkit} from 'playwright';
import {PDFDocument,PDFName,StandardFonts} from 'pdf-lib';
import {initial} from '../src/model.js';
import {testServer} from './test-server.mjs';

const engine=process.env.YU_TEST_ENGINE||'chromium';
const legacy='2026 제1회 지방직공무원 시험(시도교육청) 행정학개론-C';
const header='2026년 지방공무원 9급 공개경쟁임용시험 행정학개론 C형';
// A deterministic synthetic text layer, independent of the installed font set.
const pdf=await PDFDocument.create();
const font=await pdf.embedFont(StandardFonts.Helvetica);
const characters=Array.from(new Set(header));
const mapping=new Map(characters.map((c,i)=>[c,i+65]));
const hex=n=>n.toString(16).padStart(2,'0');
pdf.addPage([595,842]).drawText(Array.from(header,c=>String.fromCharCode(mapping.get(c))).join(''),{x:28,y:808,font,size:10});
await pdf.flush();
const cmap='/CIDInit /ProcSet findresource begin\n12 dict begin begincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /FictionalUCS def /CMapType 2 def\n1 begincodespacerange <00> <ff> endcodespacerange\n'+mapping.size+' beginbfchar\n'+
  Array.from(mapping,([c,n])=>'<'+hex(n)+'> <'+c.charCodeAt(0).toString(16).padStart(4,'0')+'>').join('\n')+'\nendbfchar\nendcmap CMapName currentdict /CMap defineresource pop end end';
pdf.context.lookup(font.ref).set(PDFName.of('ToUnicode'),pdf.context.register(pdf.context.flateStream(new TextEncoder().encode(cmap))));
const bytes=Buffer.from(await pdf.save()),hash=createHash('sha256').update(bytes).digest('hex');
const archive=initial();
archive.documents.push({id:'paper',hash,title:legacy+' (보관명)',filename:legacy+'.pdf',subject:'행정학',year:'2026',exam:'제1회 지방직공무원 시험(시도교육청)',form:'C',count:20,session:'paper-session',type:'기출문제지',answerIds:['key']});
archive.documents.push({id:'key',hash:'synthetic-answer',title:'가상 공식 최종 정답',subject:'행정학',year:'2026',exam:'지방직 9급',form:'C',count:20,type:'정답지'});
const special=[
  ['cadet','경찰','2026_경찰간부후보생_제75기_행정학_책형미상_가상보관소_발췌','2026 경찰간부 제75기 행정학'],
  ['fire','소방','2026_소방간부후보생_정규_행정학_책형미상_가상문제지','2026 소방간부 행정학'],
  ['coast','경찰','2026_해양경찰간부후보생_정규_행정학_책형미상_가상문제지','2026 해양경찰간부 행정학'],
  ['promotion','경찰','2026_해양경찰승진_경감_행정학_책형미상_가상문제지','2026 해양경찰승진 경감 행정학']
];
for(const [id,exam,title] of special)archive.documents.push({id,hash:'synthetic-'+id,exam,title,filename:title+'.pdf',year:'2026',subject:'행정학',type:'기출문제지'});
archive.sessions.push({id:'paper-session',doc:'paper',date:'2026-11-30'});
archive.questions.push({id:'paper#4',doc:'paper',number:4,regions:[],theme:null,secondary:[],status:'미복습',memo:''});
archive.events.push({id:'paper-session#4',q:'paper#4',session:'paper-session',number:4,date:'2026-11-30'});

const server=testServer();
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
let context;
try{
  context=await (engine==='webkit'?webkit:chromium).launchPersistentContext('',{headless:true,hasTouch:true,viewport:{width:834,height:1194},...(engine==='chromium'?{executablePath:process.env.YU_BROWSER}:{})});
  const page=await context.newPage();
  page.setDefaultTimeout(15000);
  await page.goto(origin+'/seed.html');
  await page.evaluate(async({archive,bytes,hash})=>{
    const db=await new Promise((resolve,reject)=>{
      const r=indexedDB.open('yu-study-archive');
      r.onupgradeneeded=()=>{r.result.createObjectStore('meta');r.result.createObjectStore('files')};
      r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
    });
    await new Promise((resolve,reject)=>{
      const tx=db.transaction(['meta','files'],'readwrite');
      tx.objectStore('meta').put(archive,'archive');tx.objectStore('files').put(new Blob([new Uint8Array(bytes)],{type:'application/pdf'}),hash);
      tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);
    });
    db.close();
  },{archive,bytes:[...bytes],hash});
  const saved=()=>page.evaluate(async()=>{
    const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('yu-study-archive');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
    const data=await new Promise((resolve,reject)=>{const r=db.transaction('meta').objectStore('meta').get('archive');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
    db.close();return data;
  });
  await page.goto(origin+'/yu-study/');
  await page.getByRole('button',{name:'자료실',exact:true}).click();
  assert.equal(await page.locator('[data-doc="paper"] strong').textContent(),'2026 지방직(시도교육청) 행정학');
  for(const [id,,,want] of special)assert.equal(await page.locator('[data-doc="'+id+'"] strong').textContent(),want);
  assert.deepEqual((await saved()).documents,archive.documents);
  await page.locator('#query').fill('가상보관소');
  await page.locator('[data-doc="cadet"] strong').getByText('2026 경찰간부 제75기 행정학').waitFor();
  await page.locator('#query').fill('');
  await page.locator('.library-management > summary').click();
  await page.locator('#class-preview').click();
  await page.locator('#class-check').click();
  await page.getByText('추천: 2026 지방직 9급 행정학',{exact:true}).waitFor();
  assert.deepEqual((await saved()).documents[0],archive.documents[0]);
  await page.getByRole('button',{name:'추천값으로 편집 열기'}).click();
  assert.equal(await page.locator('#et').inputValue(),'지방직 9급');
  await page.locator('#apply').click();
  await page.locator('#modal').waitFor({state:'hidden'});
  await page.locator('[data-doc="paper"] strong').getByText('2026 지방직 9급 행정학').waitFor();
  const next=await saved(),d=next.documents[0];
  assert.deepEqual([d.id,d.filename,d.hash,d.form,d.year,d.exam,d.subject,d.grade],[archive.documents[0].id,legacy+'.pdf',hash,'C','2026','지방직 9급','행정학','9급']);
  assert.equal(d.title,archive.documents[0].title);
  assert.deepEqual(d.answerIds,['key']);
  assert.deepEqual(next.events,archive.events);
  assert.deepEqual(next.questions,archive.questions);
  await page.locator('[data-doc="paper"]').click();
  await page.getByRole('heading',{name:'2026 지방직 9급 행정학',exact:true}).waitFor();
  console.log('PASS '+engine+': read-only classification preview, explicit save, original PDF metadata and study records preserved.');
}finally{
  await context?.close();server.close();
}
