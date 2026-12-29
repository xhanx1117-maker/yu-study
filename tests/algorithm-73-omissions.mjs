import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {chromium,webkit} from 'playwright';
import {testServer} from '../scripts/test-server.mjs';
import {practiceFixture} from '../scripts/practice-fixture.mjs';
import {initial,validate} from '../src/model.js';
import {blankPositions,worksheetChoiceCount,changeStudyModes,analysisArchive} from '../src/analysis-policy.js';
import {markWorksheet,mergeWorksheets} from '../src/worksheet-model.js';
import {gradeDrafts,worksheetDraft,worksheetOmissions} from '../src/grade-drafts.js';
import {changeTrash,notebookIndex,removeEvents,setStatus,trashEntries} from '../src/notebook-model.js';
import {planProgress} from '../src/study-actions.js';
import {paceContext} from '../src/pace-model.js';
import {studyDay,takeChanges} from '../src/study-events.js';
import {practiceGrade} from '../src/topic-practice.js';
import {paperResult} from '../src/workbook-ui.js';
import {dailyPlan} from '../src/daily-plan.js';
import {recommendationData} from '../src/recommendation-focus.js';
import {resourceIndex} from '../src/study-resources.js';

const ids=xs=>xs.map(x=>x.q).sort();
const mistakes=s=>ids(s.reviews.filter(r=>r.outcome==='오답'));
const active=s=>[...recommendationData(s,resourceIndex(s))('행정법',new Date()).active.keys()].sort();
const daily=s=>dailyPlan(s,s.documents).all.filter(r=>r.kind==='wrong').map(r=>r.id).sort();
const detail=(choice,reason='')=>({choice,reason});
const layout=sizes=>({hash:'b'.repeat(64),layout:{version:1,pages:1,sizes,targets:[],zones:[]}});

function sample({origin='diagnosis',choices=[1,0,2],sizes=[4,4,5],copy=false,manual=false,legacy=false,mixed=false}={}){
  const s=initial(),created=new Date().toISOString(),doc={id:'d',subject:'행정법',hash:'a'.repeat(64),
    count:3,created,title:'합성',type:'기출문제지'};
  s.documents.push(doc);
  const refs=choices.map((_,i)=>({doc:'d',number:copy&&i===2?2:i+1,...(copy&&i?{occurrence:'copy'+i}:{})}));
  if(mixed){
    s.documents.push({...doc,id:'e',subject:'영어',hash:'e'.repeat(64)});
    refs[2]={doc:'e',number:2};
  }
  const rows=choices.map((choice,i)=>({choice,keys:[1],doubt:false,...(!choice?{omitted:true}:{}),...(manual&&i===1?{manual:true}:{})}));
  const w={id:'b'.repeat(64),hash:'b'.repeat(64),refs,created,title:'연습',topicPractice:true,practiceRunId:'run',
    practiceOrigin:origin,topicPicks:{attempt:'A',rows,...(legacy?{}:{sizes})},attempts:[]};
  s.worksheets=[w];
  const r=practiceGrade(rows.map((m,i)=>({answers:m.keys,size:sizes[i]})),rows,{scoreBlanks:true});
  const proof=manual&&!legacy?{sheet:w.id,attempt:'A',run:'run',rows:[{n:2,...refs[1],keys:[1],size:4}]}:undefined;
  const a=markWorksheet(s,w.id,'A','',r.wrong,true,[],undefined,r.details,undefined,undefined,proof);
  const at=a.confirmedAt,picks=structuredClone(w.topicPicks);
  const draft=(cache=gradeDrafts())=>worksheetDraft(structuredClone(w),'A',cache);
  function save(d,finish=true){
    d.prepareSave(s.worksheets);
    markWorksheet(s,w.id,'A',d.previous.revision,[...d.wrong],finish,[...d.uncertain],undefined,d.details);
    d.saved();validate(s);
    assert.deepEqual(a.wrong,r.wrong);assert.equal(a.confirmedAt,at);assert.deepEqual(w.topicPicks,picks);
  }
  function edit(choice,flag=false,n=2){
    const d=draft();d.details[n]=detail(choice);
    if(flag)d.uncertain.add(1);
    save(d);
  }
  function progress(subject='행정법',day=studyDay(at)){
    const p=planProgress(s,day,paceContext([]),subject);
    return [p.count,p.missed,p.minutes];
  }
  return {s,w,a,draft,save,edit,progress};
}

for(const origin of ['diagnosis','theme'])test(origin+' correction and reversal affect only the edited source',()=>{
  const {s,w,a,draft,save,edit,progress}=sample({origin});
  function expect(q,missed,summary){
    assert.deepEqual(ids(s.events),q);assert.deepEqual(mistakes(s),q);
    assert.deepEqual(notebookIndex(s).rows.map(r=>r.id).sort(),q);
    assert.deepEqual(daily(s),q);assert.deepEqual(active(s),q);
    assert.deepEqual([...blankPositions(w,a)],missed);
    assert.deepEqual(worksheetOmissions(w,a),missed);
    assert.deepEqual(paperResult(w,a),{missed:missed.length,wrong:2-missed.length,flags:0});
    assert.deepEqual(progress(),origin==='diagnosis'?summary:[0,0,0]);
    assert.deepEqual(progress('영어'),[0,0,0]);
  }
  const d=draft();assert(!d.dirty());d.details[3]=detail(2,'단순 실수');save(d);
  const kept=structuredClone(s.events[0]);
  expect(['d#3'],[2],[2,1,3]);takeChanges(s);
  edit(2);expect(['d#2','d#3'],[],[3,2,5]);
  const event=s.events.find(e=>e.q==='d#2');assert.equal(event.date,a.confirmedAt);
  assert.deepEqual(takeChanges(s),[{event}]);
  edit(3);assert.deepEqual(takeChanges(s),[]);expect(['d#2','d#3'],[],[3,2,5]);
  edit(0);assert.deepEqual(takeChanges(s),[{withdraw:'wrong:'+event.instance}]);
  expect(['d#3'],[2],[2,1,3]);assert.equal(a.details[3].reason,'단순 실수');
  assert.deepEqual(s.events,[kept]);
});

test('duplicate source keeps the other error and the identity of its event',()=>{
  const {s,edit}=sample({copy:true,sizes:[4,4,4]});
  const event=structuredClone(s.events),review=structuredClone(s.reviews);
  for(const c of [2,0,3,0]){
    edit(c);assert.deepEqual(s.events,event);assert.deepEqual(s.reviews,review);
  }
  const x=sample({choices:[1,0,0],copy:true,sizes:[4,4,4]});
  x.edit(2);x.edit(3,false,3);const first=structuredClone(x.s.events);
  assert.equal(x.s.reviews.find(r=>r.q==='d#2').id,'A/q3');
  x.edit(0);assert.deepEqual(x.s.events,first);assert.deepEqual(mistakes(x.s),['d#2']);
  x.edit(0,false,3);assert.deepEqual(x.s.events,[]);assert.deepEqual(mistakes(x.s),[]);
  const y=sample({choices:[1,2,0],copy:true,sizes:[4,4,4]});
  y.edit(2,false,3);assert.equal(y.s.reviews.find(r=>r.q==='d#2').id,'A/q3');
  y.edit(0,false,3);assert.equal(y.s.reviews.find(r=>r.q==='d#2').id,'A/q2');
  assert.deepEqual(ids(y.s.events),['d#2']);
});

test('trash and purge do not generate another instance on re-entry or combined edits',()=>{
  for(const how of ['trash','purge','restore']){
    const {s,w,edit}=sample();edit(2);
    const event=s.events.find(e=>e.q==='d#2');
    removeEvents(s,[event]);
    if(how!=='trash')changeTrash(s,trashEntries(s).map(t=>t.key),how);
    const saved=structuredClone([s.removedMistakes,s.purgedAttempts,s.mistakeChanges]);
    if(how==='restore'){
      edit(3,true);assert.deepEqual(s.events.find(e=>e.q==='d#2'),event);
    }else{
      edit(0);edit(2);edit(0);edit(2,true);
      assert.deepEqual(ids(s.events),['d#3']);assert.deepEqual(mistakes(s),['d#3']);
      assert.deepEqual(daily(s),['d#3']);assert.deepEqual(active(s),['d#3']);
    }
    assert.deepEqual([s.removedMistakes,s.purgedAttempts,s.mistakeChanges],saved);
    markWorksheet(s,w.id,'B','',[2],true);
    assert.ok(s.events.some(e=>e.q==='d#2'&&e.session==='B/source-0'));
  }
});

test('an excluded round, another day and an explicit later mastery are independent',()=>{
  const {s,a,edit,progress}=sample();
  const mode=mode=>changeStudyModes(s,[{id:'sheet:A',mode,revision:s.studyModes?.[0]?.revision}]);
  mode('off');edit(2);
  assert.deepEqual(progress(),[0,0,0]);assert.deepEqual(analysisArchive(s).events,[]);
  assert.deepEqual(analysisArchive(s).reviews,[]);
  assert.deepEqual(daily(s),[]);assert.deepEqual(active(s),[]);
  mode('normal');assert.deepEqual(progress(),[3,2,5]);
  assert.deepEqual(progress('행정법',studyDay(Date.parse(a.confirmedAt)+86400000)),[0,0,0]);
  setStatus(s,['d#2'],'숙지 완료');
  const manual=s.reviews.find(r=>r.status==='숙지 완료');
  edit(0);edit(2);edit(0);
  assert.ok(manual&&s.reviews.includes(manual));
  assert.equal(s.questions.find(q=>q.id==='d#2').status,'숙지 완료');
});

test('a correction across study days leaves a separate paper round intact',t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.now()});
  const {s,w,a,draft,save,edit,progress}=sample();
  t.mock.timers.tick(86400000);
  markWorksheet(s,w.id,'paper','',[2],true);
  const paper=structuredClone(w.attempts[1]),event=structuredClone(s.events.find(e=>e.session==='paper/source-0'));
  const d=draft();d.details[2]=detail(2);save(d,false);
  assert.equal(a.confirmed,true);assert.deepEqual(progress(),[3,2,5]);
  assert.deepEqual(progress('행정법',studyDay(new Date())),[0,0,0]);
  assert.equal(s.events.find(e=>e.session==='A/source-0'&&e.number===2).date,a.confirmedAt);
  assert.deepEqual(ids(s.events),['d#2','d#2','d#3']);
  edit(0,true);
  assert.deepEqual(w.attempts[1],paper);assert.deepEqual(s.events.find(e=>e.q==='d#2'),event);
  assert.deepEqual(mistakes(s),['d#2','d#3']);assert.deepEqual(progress(),[2,1,3]);
});

test('an older edit cannot replace a later review, another subject or a live correction on a sibling',()=>{
  const {s,w,a,draft,save,edit,progress}=sample({choices:[1,0,0],mixed:true});
  a.pace={v:1,seconds:81,items:{2:{quality:'focus',choice:0,seconds:81,doubt:false}}};
  const timing=structuredClone(a.pace);
  edit(2,false,3);
  const kept=structuredClone(s.events[0]),old=structuredClone(s.reviews.find(r=>r.q==='e#2'));
  const d=draft();d.details[2]=detail(2);save(d,false);
  assert.deepEqual(ids(s.events),['d#2','e#2']);
  assert.equal(progress('영어')[1],1);assert.equal(progress()[1],1);
  markWorksheet(s,w.id,'A',a.revision,[2,3],true,[],undefined,{3:detail(2,'단순 실수')});
  assert.equal(a.details[2].choice,2);
  const later={id:'later',q:'d#2',outcome:'정답',date:new Date().toISOString()};
  s.reviews.push(later);edit(0);
  assert.deepEqual(s.events,[kept]);assert.deepEqual(s.reviews.find(r=>r.q==='e#2'),old);
  assert.ok(s.reviews.includes(later));assert.deepEqual(a.pace,timing);
  assert.equal(progress('영어')[1],1);assert.equal(progress()[1],0);
});

test('a hand mark, a verified manual key, an old annotation and a cleared answer are not new attempts',()=>{
  for(const legacy of [true,false]){
    const {s,w,a,edit}=sample({origin:'theme',manual:true,legacy});
    assert.deepEqual([...blankPositions(w,a)],legacy?[]:[2]);
    edit(2);assert.equal(a.keyOnlyBlanks,undefined);edit(0);
    assert.deepEqual(ids(s.events),['d#2','d#3']);assert.equal(a.omissionEdits,undefined);
  }
  const x=sample({choices:[1,2,2]});x.edit(0);assert.deepEqual(ids(x.s.events),['d#2','d#3']);
  const y=sample({legacy:true});y.a.details[2]=detail(2);
  const d=y.draft();d.details[3].reason='시간 부족';y.save(d);
  assert.deepEqual(y.progress(),[2,1,3]);assert.deepEqual(ids(y.s.events),['d#3']);
  const z=sample();z.edit(1);assert.deepEqual(ids(z.s.events),['d#3']);assert.deepEqual(z.progress(),[2,1,3]);
  z.edit(2);assert.deepEqual(ids(z.s.events),['d#2','d#3']);
  z.edit(1);assert.deepEqual(ids(z.s.events),['d#3']);
  const old=sample({legacy:true});old.edit(2);assert.deepEqual(ids(old.s.events),['d#2','d#3']);
  old.edit(0);assert.deepEqual(ids(old.s.events),['d#3']);
});

test('only known four-choice output blocks a new fifth choice, without changing an existing one',()=>{
  const x=sample(),before=structuredClone(x.s);
  assert.throws(()=>x.edit(5),/선택지/);assert.deepEqual(x.s,before);
  x.a.details[2]=detail(5);const d=x.draft();d.details[2].reason='시간 부족';x.save(d);
  assert.equal(x.a.details[2].choice,5);assert.deepEqual(x.progress(),[2,1,3]);
  const five=sample({sizes:[4,5,4]});five.edit(5);assert.deepEqual(five.progress(),[3,2,5]);
  for(const set of [
    w=>{},w=>{w.topicPicks.sizes=[4]},w=>{w.topicPicks.sizes=[4,'4',4]},
    w=>{w.inkPaper=layout([4,5,4]);w.topicPicks.sizes=[4,4,4]}
  ]){
    const y=sample({legacy:true});set(y.w);
    assert.equal(worksheetChoiceCount(y.w,y.a,2),undefined);
    markWorksheet(y.s,y.w.id,'A',y.a.revision,y.a.wrong,true,[],undefined,{...y.a.details,2:detail(5)});
    assert.equal(y.a.details[2].choice,5);assert.deepEqual(ids(y.s.events),['d#3']);
    assert.deepEqual(y.progress(),[2,1,3]);
  }
  const z=sample({legacy:true});z.w.inkPaper=layout([5,4,5]);assert.throws(()=>z.edit(5),/선택지/);
  const old=sample({legacy:true});old.edit(5);old.w.inkPaper=layout([5,5,5]);
  assert.deepEqual(old.progress(),[2,1,3]);assert.deepEqual(ids(old.s.events),['d#3']);
  old.edit(2);assert.deepEqual(old.progress(),[3,2,5]);
});

test('unsaved and stale answers do not mutate the archive, remapped serials retain only the winning edit',()=>{
  for(const mutate of [w=>w.attempts[0].revision='other',w=>w.refs[1].number=1,w=>w.topicPicks.sizes[1]=5,
    w=>w.topicPicks.rows[1].keys=[2],w=>w.practiceRunId='new']){
    const x=sample(),cache=gradeDrafts(),draft=x.draft(cache),saved=structuredClone(x.s);
    draft.details[2]=detail(2);draft.remember();assert.deepEqual(x.s,saved);
    const restored=x.draft(cache);assert(restored.dirty());mutate(x.w);
    const changed=structuredClone(x.s);
    assert.throws(()=>x.save(restored),/다시 여세요/);assert.deepEqual(x.s,changed);
  }
  const {s,w,a,edit}=sample();edit(2);const first=structuredClone(w);edit(0);
  for(const [local,incoming] of [[first,w],[w,first]]){
    const [merged]=mergeWorksheets([structuredClone(local)],[structuredClone(incoming)],new Map());
    assert.equal(merged.attempts[0].revision,a.revision);
    assert.deepEqual([...blankPositions(merged,merged.attempts[0])],[2]);
  }
  const [mapped]=mergeWorksheets([],[first],new Map([['d','local']]));
  assert.deepEqual(mapped.refs.map(r=>r.doc),['local','local','local']);
  assert.deepEqual([...blankPositions(mapped,mapped.attempts[0])],[]);
  assert.deepEqual(ids(s.events),['d#3']);
});

async function roundTrip(){
  window.yuDevice={platform:'iPad'};
  window.webkit={messageHandlers:{yuPad:{postMessage(){}}}};
  document.body.innerHTML='<main id="app"></main><p id="notice"></p><dialog id="modal"><div class="modal-backdrop"></div><div class="modal-panel"><form method="dialog"><button>×</button></form><section></section></div></dialog>';
  const db=await import('/proof-src/db.js');
  const {loadLibrary}=await import('/proof-src/export.js');
  const {finishPractice}=await import('/proof-src/topic-practice-store.js');
  const {worksheetOmissions}=await import('/proof-src/grade-drafts.js');
  const {openSheet}=await import('/proof-src/worksheet-ui.js');
  const {transferPackage,restore}=await import('/proof-src/backup.js');
  const {PDFDocument}=await loadLibrary(),pdf=await PDFDocument.create();
  pdf.addPage([600,800]).drawText('Synthetic');
  const file=new Blob([await pdf.save()],{type:'application/pdf'}),hash=await db.hash(file);
  const subject='행정법',doc={id:'d',title:'합성',filename:'test.pdf',hash,subject,count:3,
    type:'기출문제지',created:new Date().toISOString()};
  const choices=[1,0,2],keys={1:[1],2:[1],3:[1]};
  const items=[3,2,1].map((number,i)=>({doc,number,title:doc.title,subject,content:hash,size:i===2?5:4,answers:[1]}));
  await db.change(s=>{
    s.documents.push(doc);
    for(const {number} of items)s.questions.push({id:'d#'+number,doc:'d',number,theme:null,secondary:[],
      reviewed:true,status:'미복습',text:'Q'+number+' ① A ② B ③ C ④ D',
      regions:[{page:1,x:.04,y:.1,w:.9,h:.15}],solution:{answer:'1'}});
  },[[hash,file]]);
  const draft={token:crypto.randomUUID(),subject,origin:'diagnosis',marks:Object.fromEntries(choices.map((choice,i)=>[i,{choice}]))};
  await finishPractice('합성',draft,items,new AbortController().signal,{keys,manual:[]});
  const {planProgress}=await import('/proof-src/study-actions.js');
  const {paceContext}=await import('/proof-src/pace-model.js');
  const {studyDay}=await import('/proof-src/study-events.js');
  const {worksheets:[original]}=await db.state(),first=original.attempts[0];
  async function read(){
    const s=await db.state(),w=s.worksheets[0],a=w.attempts[0];
    if(a.confirmedAt!==first.confirmedAt||JSON.stringify(w.topicPicks)!==JSON.stringify(original.topicPicks))throw Error('snapshot');
    const p=planProgress(s,studyDay(a.confirmedAt),paceContext([]));
    return [a.wrong,worksheetOmissions(w,a),s.events.map(e=>e.q).sort(),
      s.reviews.filter(r=>r.outcome==='오답').map(r=>r.q).sort(),[p.count,p.missed,p.minutes]];
  }
  await openSheet(original.id,undefined,first.id);
  async function options(){
    const root=document.querySelector('.quick-marks');
    root.open=true;
    await new Promise(resolve=>root.addEventListener('toggle',resolve,{once:true}));
    const count=n=>{
      root.querySelector('[data-quick="'+n+'"]').click();
      return root.querySelectorAll('[data-picked]').length;
    };
    return [count(3),count(2)];
  }
  const before=await read(),limits=await options();
  const pick=()=>document.querySelector('.quick-marks [data-picked="2"]').click();
  const save=()=>document.querySelector('#sheet-confirm').onclick();
  pick();
  const ask=window.confirm;window.confirm=()=>false;
  try{await save()}finally{window.confirm=ask}
  const cancelled=await read();
  await save();
  const corrected=await read(),saved=await transferPackage();
  await options();pick();await save();
  const cleared=await read(),last=await transferPackage();
  if(!await restore(saved.blob))throw Error('restore edit');
  const restored=await read();
  if(!await restore(saved.blob,{merge:true,interactive:false}))throw Error('merge same edit');
  const merged=await read();
  if(!await restore(last.blob))throw Error('restore reversal');
  const final=await read();
  // A pre-size submission must still allow 5, including after saving a reason.
  await db.change(s=>{delete s.worksheets[0].topicPicks.sizes});
  await openSheet(original.id,undefined,first.id);
  const legacyLimits=await options();
  document.querySelector('.quick-marks [data-picked="5"]').click();
  await save();await options();
  document.querySelector('.quick-marks [data-cause="단순 실수"]').click();
  await save();
  const legacy=(await db.state()).worksheets[0].attempts[0].details[2];
  return {before,cancelled,limits,corrected,cleared,restored,merged,final,sizes:original.topicPicks.sizes,
    legacyLimits,legacy,legacyEvents:(await db.state()).events.map(e=>e.q)};
}

async function pickerFormats({papers}){
  const db=await import('/proof-src/db.js');
  const {markWorksheet}=await import('/proof-src/worksheet-model.js');
  const {openSheet}=await import('/proof-src/worksheet-ui.js');
  const {validate}=await import('/proof-src/model.js');
  const {readDrillPack}=await import('/proof-src/drill-pack.js');
  const [item]=await readDrillPack(JSON.stringify({format:'yu-study-drill',version:1,title:'합성',subject:'국어',
    questions:[{body:'둘째를 고르세요.',choices:['가','나','다','라'],answer:2,b5:['L06'],solution:'둘째는 나입니다.',
      optionReasons:['첫째','둘째','셋째','넷째']}]}));
  const created=new Date().toISOString(),type='모의고사',id='f'.repeat(64);
  const docs=papers.map(({paper,pdfHash,paperHash})=>({id:'practice-'+pdfHash,hash:pdfHash,practicePaper:paper,
    practiceHash:paperHash,count:25,title:paper.subject,subject:paper.subject,type,created}));
  docs.push({id:'drill',hash:'a'.repeat(64),count:1,title:'드릴',type,subject:'국어',created,
    generatedItem:{...item,drill:true,noteId:item.id,prompt:item.body}});
  await db.change(s=>{
    s.documents.push(...docs);
    s.worksheets.push({id,hash:id,title:'교차 확인',created,attempts:[],refs:docs.map(d=>({doc:d.id,number:1}))});
    markWorksheet(s,id,'format','',[1,2,3],true);
    validate(s);
  });
  async function counts(){
    await openSheet(id,undefined,'format');
    const root=document.querySelector('.quick-marks');
    root.open=true;
    await new Promise(resolve=>root.addEventListener('toggle',resolve,{once:true}));
    return [1,2,3].map(n=>{
      root.querySelector('[data-quick="'+n+'"]').click();
      return root.querySelectorAll('[data-picked]').length;
    });
  }
  const standalone=await counts();
  await db.change(s=>{s.worksheets.find(w=>w.id===id).inkPaper={hash:id,layout:{version:1,pages:1,sizes:[5,4,5],targets:[],zones:[]}}});
  const printed=await counts();
  await db.change(s=>{const w=s.worksheets.find(w=>w.id===id);delete w.inkPaper;w.topicPractice=true});
  return [standalone,printed,await counts()];
}

const engine=process.env.YU_TEST_ENGINE==='webkit'?webkit:chromium;
const executablePath=engine===chromium?process.env.YU_BROWSER:undefined;
test('real topic submission, printed answer picker, cancel, correction, withdrawal and standalone ZIP',{
  skip:!executablePath&&!existsSync(engine.executablePath())&&'Local browser required'
},async t=>{
  const server=testServer({sourceModules:true});
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  t.after(()=>server.close());
  const origin='http://127.0.0.1:'+server.address().port;
  const pdf=fileURLToPath(import.meta.resolve('pdf-lib/dist/pdf-lib.min.js'));
  // WebKit needs a disk-backed temporary profile for IndexedDB Blob storage.
  const context=await engine.launchPersistentContext('',{executablePath,serviceWorkers:'block'});
  t.after(()=>context.close());
  const page=context.pages()[0]||await context.newPage();
  page.on('dialog',d=>d.type()==='confirm'&&/이번 회차의 채점 기록|복원/.test(d.message())?d.accept():d.dismiss());
  await page.route('**/*',route=>{
    const u=new URL(route.request().url());
    if(u.origin!==origin)return route.abort();
    if(u.pathname.endsWith('/pdf-lib.min.js'))return route.fulfill({path:pdf,contentType:'application/javascript'});
    if(u.pathname.endsWith('/400.css'))return route.fulfill({body:'',contentType:'text/css'});
    if(/^\/yu-study\/[a-z0-9-]+\.css$/.test(u.pathname))
      return route.fulfill({path:fileURLToPath(new URL('../src/'+u.pathname.split('/').at(-1),import.meta.url))});
    return route.continue();
  });
  await page.goto(origin+'/yu-study/proof.html');
  await page.addStyleTag({url:origin+'/yu-study/interaction.css'});
  const r=await page.evaluate(roundTrip);
  const empty=[[2,3],[2],['d#1'],['d#1'],[2,1,3]];
  const answered=[[2,3],[],['d#1','d#2'],['d#1','d#2'],[3,2,5]];
  assert.deepEqual(r.sizes,[4,4,5]);assert.deepEqual(r.limits,[5,4]);
  assert.deepEqual(r.legacyLimits,[5,5]);assert.deepEqual(r.legacy,detail(5,'단순 실수'));assert.deepEqual(r.legacyEvents,['d#1']);
  for(const k of ['before','cancelled','cleared','final'])assert.deepEqual(r[k],empty,k);
  for(const k of ['corrected','restored','merged'])assert.deepEqual(r[k],answered,k);
  assert.deepEqual(await page.evaluate(pickerFormats,await practiceFixture()),[[4,4,4],[5,4,5],[5,5,5]]);
});
