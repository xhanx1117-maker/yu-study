import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {chromium,webkit} from 'playwright';
import {testServer} from '../scripts/test-server.mjs';
import {initial} from '../src/model.js';
import {markWorksheet,mergeWorksheets} from '../src/worksheet-model.js';
import {blankPositions,omissionCheck} from '../src/analysis-policy.js';

const engine=process.env.YU_TEST_ENGINE==='webkit'?webkit:chromium;
const executablePath=engine===chromium?process.env.YU_BROWSER:undefined;
const skip=!executablePath&&!existsSync(engine.executablePath())&&'Local browser required';

// Real topic submission, IndexedDB, ZIP and board handlers with synthetic sources.
async function submit(manual){
  let ticket;
  window.yuDevice={platform:'iPad'};
  window.webkit={messageHandlers:{yuPad:{postMessage:async m=>{if(m.action==='open')ticket=m.ticket}}}};
  const db=await import('/proof-src/db.js');
  const {validate}=await import('/proof-src/model.js');
  const {loadLibrary}=await import('/proof-src/export.js');
  const {finishPractice}=await import('/proof-src/topic-practice-store.js');
  const {blankPositions}=await import('/proof-src/analysis-policy.js');
  const {notebookIndex}=await import('/proof-src/notebook-model.js');
  const {dailyPlan}=await import('/proof-src/daily-plan.js');
  const {markWorksheet}=await import('/proof-src/worksheet-model.js');
  const {recommendationData}=await import('/proof-src/recommendation-focus.js');
  const {resourceIndex}=await import('/proof-src/study-resources.js');
  const {revisitPool}=await import('/proof-src/next-revisit.js');
  const {paperResult}=await import('/proof-src/workbook-ui.js');
  const {PDFDocument}=await loadLibrary(),pdf=await PDFDocument.create();
  pdf.addPage([600,800]).drawText('Synthetic test');
  const file=new Blob([await pdf.save()],{type:'application/pdf'}),hash=await db.hash(file);
  const subject='행정법',doc={id:'d',title:'합성',filename:'test.pdf',hash,subject,year:'2025',count:4,
    exam:'국가직',grade:'9급',form:'A',type:'기출문제지',created:new Date().toISOString()};
  const choices=[1,1,0,4],keys={1:[1],2:[2],3:[3],4:[4]};
  const items=choices.map((_,i)=>({doc,number:i+1,title:doc.title,subject,content:hash,size:4,
    answers:manual===i+1?[]:keys[i+1]}));
  await db.change(s=>{
    s.documents.push(doc);
    for(const {number} of items)s.questions.push({id:'d#'+number,doc:'d',number,theme:null,secondary:[],
      reviewed:true,status:'이해 완료',text:'Q'+number+' ① A ② B ③ C ④ D',
      regions:[{page:1,x:.04,y:.1,w:.9,h:.15}],...(manual===number?{}:{solution:{answer:String(number)}})});
  },[[hash,file]]);
  const draft={token:crypto.randomUUID(),subject,marks:Object.fromEntries(choices.map((choice,i)=>[i,{choice}]))};
  const {sheet}=await finishPractice('합성',draft,items,new AbortController().signal,{keys,manual:[manual]});
  const id=sheet.id,attemptId=sheet.topicPicks.attempt;
  async function inspect(){
    const s=await db.state();validate(s);
    const w=s.worksheets[0],a=w.attempts[0],index=resourceIndex(s),now=new Date(Date.now()+2*86400000);
    const plan=recommendationData(s,index)(subject,now);
    const pool=revisitPool({archive:s,papers:s.documents,subject,index,plan,now,files:new Set([hash])});
    return {wrong:a.wrong,blanks:[...blankPositions(w,a)],summary:paperResult(w,a),
      events:s.events.map(e=>e.q),reviews:s.reviews.filter(r=>r.outcome==='오답').map(r=>r.q),
      notebook:notebookIndex(s).rows.map(r=>r.id).sort(),status:s.questions.find(q=>q.number===3).status,
      daily:dailyPlan(s,s.documents).all.map(r=>r.id).sort(),
      failures:pool.history.filter(r=>r.failures).map(r=>r.latest.number).sort(),marked:!!a.keyOnlyBlanks};
  }
  const before=await inspect();
  if(manual===2)return {before};
  const {transferPackage,restore}=await import('/proof-src/backup.js');
  const {blob}=await transferPackage();
  if(!await restore(blob))throw Error('backup restore');
  const restored=await inspect();
  if(!await restore(blob,{merge:true,interactive:false}))throw Error('backup merge');
  const merged=await inspect();
  async function edit(details){
    await db.change(s=>{
      const a=s.worksheets[0].attempts[0];
      markWorksheet(s,id,a.id,a.revision,a.wrong,true,[],undefined,details);
    });
  }
  await edit({2:{choice:1,reason:'단순 실수'}});
  const unrelated=await inspect();
  await edit({2:{choice:1,reason:'단순 실수'},3:{choice:2,reason:''}});
  if(!await restore(blob,{merge:true,interactive:false}))throw Error('older backup merge');
  const corrected=await inspect();
  if(!await restore(blob))throw Error('restore original submission');
  // Supply only the print geometry. Re-entry still reads the saved grade.
  await db.change(s=>{
    const w=s.worksheets[0];
    w.inkPaper={hash:w.hash,layout:{version:1,pages:1,sizes:[4,4,4,4],targets:[],zones:[]}};
  });
  const {openWorkbook}=await import('/proof-src/workbook-board.js');
  const {dispatch}=await import('/proof-src/ipad-board.js');
  async function ask(op,data={}){
    const r=await dispatch(ticket,op,data);
    if(r.startsWith('!:'))throw Error(op+' '+r);
    return r==='ok'?r:JSON.parse(r);
  }
  await openWorkbook({id,attemptId});
  const first=await ask('open');
  await ask('leave',{scope:first.scope,action:'close'});
  await openWorkbook({id,attemptId,undo:true});
  const {scope}=await ask('open');
  const undone=await db.state();
  const retry=await ask('grade',{scope,answers:choices,confirmations:{}});
  await ask('grade',{scope,answers:choices,confirmations:{3:[3]}});
  await ask('leave',{scope,action:'close'});
  return {before,restored,merged,unrelated,corrected,manual:first.manual,mark:first.marks[3],scope:scope===attemptId,
    afterUndo:[undone.events.length,!!undone.worksheets[0].attempts[0].keyOnlyBlanks],
    pending:retry.pending,after:await inspect()};
}

test('manual keys apply to the submitted item only, including restore, merge, reopen and regrade',{skip},async t=>{
  const server=testServer({sourceModules:true});
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  t.after(()=>server.close());
  const origin='http://127.0.0.1:'+server.address().port;
  const pdf=fileURLToPath(import.meta.resolve('pdf-lib/dist/pdf-lib.min.js'));
  for(const manual of [2,3])await t.test('key '+manual,async t=>{
    const context=await engine.launchPersistentContext('',{executablePath,serviceWorkers:'block'});
    t.after(()=>context.close());
    const page=context.pages()[0]||await context.newPage();
    await page.clock.setFixedTime(new Date('2026-12-15T04:00:00Z'));
    page.on('dialog',d=>d.type()==='confirm'&&d.message().includes('복원')?d.accept():d.dismiss());
    await page.route('**/*',route=>{
      const u=new URL(route.request().url());
      if(u.origin!==origin)return route.abort();
      if(u.pathname.endsWith('/pdf-lib.min.js'))return route.fulfill({path:pdf,contentType:'application/javascript'});
      if(u.pathname.endsWith('/400.css'))return route.fulfill({body:'',contentType:'text/css'});
      return route.continue();
    });
    await page.goto(origin+'/yu-study/proof.html');
    const r=await page.evaluate(submit,manual);
    const expected={wrong:[2,3],blanks:[3],summary:{missed:1,wrong:1,flags:0},events:['d#2'],
      reviews:['d#2'],notebook:['d#2'],daily:['d#2'],status:'이해 완료',failures:[2],marked:manual===3};
    assert.deepEqual(r.before,expected);
    if(manual===2)return;
    assert.deepEqual(r.restored,expected);
    assert.deepEqual(r.merged,expected);
    assert.deepEqual(r.unrelated,expected);
    assert.deepEqual(r.corrected.wrong,[2,3]);
    assert.deepEqual([r.corrected.marked,r.corrected.blanks,r.corrected.status,r.corrected.failures],
      [false,[],'복습 필요',[2,3]]);
    for(const field of ['events','reviews','notebook','daily'])assert.deepEqual(r.corrected[field],['d#2','d#3']);
    assert.deepEqual([r.manual,r.mark.choice,r.mark.keys,r.mark.omitted],[[3],0,[3],true]);
    assert.equal(r.scope,true);
    assert.deepEqual(r.afterUndo,[0,false]);
    assert.deepEqual(r.pending,[3]);
    assert.deepEqual(r.after,{...expected,marked:false});
  });
});

// Exercise subsequent edits on a new submission, with serials different from source numbers.
function example({repeat=false,prior=false,legacy=false}={}){
  const s=initial(),doc={id:'doc',count:20,subject:'영어',hash:'a'.repeat(64)};
  s.documents.push(doc);
  const refs=[7,repeat?7:2,5].map((number,i)=>({doc:doc.id,number,...(repeat&&i<2?{occurrence:'copy'+i}:{})}));
  const id='b'.repeat(64),run='practice',attempt='round';
  const blank={choice:0,omitted:true,manual:true,doubt:false,keys:[3]};
  const rows=[blank,{choice:1,keys:[2],doubt:false},{...blank,keys:[5]}];
  const w={id,refs,hash:'c'.repeat(64),title:'합성',created:new Date().toISOString(),attempts:[],
    topicPractice:true,practiceRunId:run,topicPicks:{attempt,rows}};
  s.worksheets=[w];
  if(prior)markWorksheet(s,id,'prior','',[1],true);
  const proof={sheet:id,run,attempt,rows:[1,3].map(n=>({n,...refs[n-1],size:n===3?5:4,keys:[...rows[n-1].keys]}))};
  const a=markWorksheet(s,id,attempt,'',[1,2,3],true,[],undefined,undefined,undefined,undefined,legacy?undefined:proof);
  const edit=(wrong,details,finish=true)=>markWorksheet(s,id,a.id,a.revision,wrong,finish,[],undefined,details);
  return {s,w,a,edit};
}
const mistakes=s=>s.events.map(e=>e.q).sort();
test('a real selection replaces just its omission even if wrong numbers did not change',()=>{
  const {s,w,a,edit}=example({prior:true});
  const saved=structuredClone(w.topicPicks),time=a.confirmedAt,earlier=structuredClone(s.events);
  assert.deepEqual(mistakes(s),['doc#2','doc#7']);
  assert.deepEqual([...blankPositions(w,a)],[1,3]);
  const first=a.revision;
  edit([1,2,3],{2:{choice:1,reason:'단순 실수'}});
  assert.deepEqual(s.events,earlier);
  assert.deepEqual([...blankPositions(w,a)],[1,3]);
  assert.throws(()=>markWorksheet(s,w.id,a.id,first,[1,2],true));
  edit([1,2,3],{1:{choice:2,reason:''}});
  assert.deepEqual([...blankPositions(w,a)],[3]);
  assert.deepEqual(mistakes(s),['doc#2','doc#7','doc#7']);
  assert.equal(s.reviews.filter(r=>r.worksheetAttempt===a.id&&r.q==='doc#7'&&r.outcome==='오답').length,1);
  edit([1,2,3],{});
  assert.deepEqual([...blankPositions(w,a)],[3]);
  edit([1,2,3],{3:{choice:1,reason:''}});
  assert.equal(a.keyOnlyBlanks,undefined);
  assert.deepEqual(mistakes(s),['doc#2','doc#5','doc#7','doc#7']);
  assert.equal(a.confirmedAt,time);
  assert.deepEqual(w.topicPicks,saved);
  assert.deepEqual(s.events.slice(0,2),earlier);
});
test('partial changes and a real second round cannot borrow an omission',()=>{
  const {s,w,a,edit}=example();
  edit([1,3],{},false);
  assert.deepEqual(mistakes(s),[]);
  edit([1,3],{});
  assert.deepEqual([...blankPositions(w,a)],[1,3]);
  edit([3],{});
  edit([1,3],{});
  assert.deepEqual([...blankPositions(w,a)],[3]);
  assert.deepEqual(mistakes(s),['doc#7']);
  const retry=markWorksheet(s,w.id,'retry','',[3],true);
  assert.equal(retry.keyOnlyBlanks,undefined);
  assert.deepEqual(mistakes(s),['doc#5','doc#7']);
});
test('a repeated source has a genuine mistake at another print position',()=>{
  const {s,w,a}=example({repeat:true});
  const omitted=omissionCheck(s);
  assert.deepEqual(mistakes(s),['doc#7']);
  assert.deepEqual([...blankPositions(w,a)],[1,3]);
  assert.equal(omitted(a.id,'doc#7',7,1),true);
  assert.equal(omitted(a.id,'doc#7',7,2),false);
  assert.equal(omitted(a.id+'/source-0','doc#7',7),false);
  assert.equal(omitted(a.id+'/source-0','doc#5',5),true);
});
test('legacy manual errors and ambiguous proof stay visible, board picks take precedence',()=>{
  const legacy=example({legacy:true});
  assert.deepEqual(mistakes(legacy.s),['doc#2','doc#5','doc#7']);
  assert.equal(blankPositions(legacy.w,legacy.a).size,0);
  for(const alter of [
    (w,a,p)=>p.attempt='other',(w,a,p)=>p.run='old',(w,a,p)=>p.sheet='other',w=>w.practiceOrigin='next',
    w=>w.topicPicks.rows={...w.topicPicks.rows,length:3},(w,a)=>a.board=true,
    (w,a,p)=>p.rows[0].number=1,(w,a,p)=>p.rows[0].doc='another',(w,a,p)=>p.rows[0].keys=[1],
    (w,a,p)=>p.rows.push(p.rows[0]),(w,a,p)=>p.rows[0].size=2,
    (w,a,p)=>p.rows[0].keys=w.topicPicks.rows[0].keys=[5],
    (w,a,p)=>p.rows[0].keys=w.topicPicks.rows[0].keys=[1,1],
    w=>w.topicPicks.rows[0].omitted=false,w=>w.topicPicks.rows[0].choice=1,
    w=>w.topicPicks.attempt='elsewhere',(w,a)=>a.gradedSubject='국어',(w,a)=>a.boardPicks={1:{choice:2}},
    (w,a)=>a.details={1:{choice:1,reason:''}},(w,a)=>a.confirmed=false
  ]){
    const {w,a}=example();
    alter(w,a,a.keyOnlyBlanks);
    assert.equal(blankPositions(w,a).has(1),false,String(alter));
  }
});
test('restore remaps a valid source only and merge keeps the winning correction',()=>{
  const {w,a,edit}=example();
  const snapshot=JSON.parse(JSON.stringify(w));
  const [mapped]=mergeWorksheets([],[snapshot],new Map([['doc','local']]));
  assert.deepEqual([...blankPositions(mapped,mapped.attempts[0])],[1,3]);
  assert.equal(snapshot.attempts[0].keyOnlyBlanks.rows[0].doc,'doc');
  edit([1,2,3],{1:{choice:2,reason:''}});
  for(const [one,two] of [[w,snapshot],[snapshot,w]]){
    const [sheet]=mergeWorksheets([structuredClone(one)],[structuredClone(two)],new Map());
    assert.deepEqual([...blankPositions(sheet,sheet.attempts[0])],[3]);
    assert.equal(sheet.attempts[0].revision,a.revision);
  }
});
