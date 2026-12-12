import test from 'node:test';
import assert from 'node:assert/strict';
import {initial,record,stats,subjects,validate} from '../src/model.js';
import {notebookIndex,filterRows,emptyFilters,groupCounts,changeDocumentSubject,assignTheme,removeEvents,restoreEvents,setStatus,trashEntries,changeTrash,reconcilePurged,sortRows} from '../src/notebook-model.js';
import {datedNotebookRows} from '../src/workbook-selection.js';

function fixture() {
  const s=initial();
  s.books=[{id:'book',title:'가상 교재',subject:'행정학',parts:[{id:'part',title:'PART A',chapters:[{id:'chapter',title:'CHAPTER A',themes:[{id:'a',title:'가상 항목 A',number:'002'},{id:'b',title:'가상 항목 B',number:'010'}]}]}]}];
  subjects.forEach((subject,i)=>{
    const d={id:'d'+i,subject,year:'2025',exam:'가상 시험',title:subject,hash:String(i).repeat(64),count:20};
    s.documents.push(d);
    for(const k of [1,2]){const id=d.id+'-'+k;s.sessions.push({id,doc:d.id});record(s,d,id,[7])}
  });
  return s;
}
test('legacy events join to four subjects without a write; all counts use unique questions',()=>{
  const s=fixture(),before=JSON.stringify(s),{rows}=notebookIndex(s);
  for(const subject of subjects){
    const list=filterRows(rows,{...emptyFilters(),subject,kind:'unassigned'});
    assert.equal(list.length,1);assert.deepEqual(groupCounts(list).get('all'),{unique:1,events:2,repeated:1,learning:1});
  }
  assert.equal(JSON.stringify(s),before);
});
test('recent and oldest sorting respect Korean midnight ties and visible period without mutating rows',()=>{
  const doc={id:'doc',title:'자료 1'};
  const dates=[['2025-01-02','2025-01-05'],['2025-01-01T15:00:00Z'],['2025-01-01T14:59:59Z'],['invalid']];
  const s={documents:[doc],books:[],questions:dates.map((_,i)=>({id:'q'+i,number:i+1,doc:'doc'})),
    events:dates.flatMap((days,i)=>days.map(date=>({date,q:'q'+i})))};
  const {rows}=notebookIndex(s),before=structuredClone(rows);
  const sorted=(input,order)=>sortRows(input,order).map(r=>r.question.number);
  assert.deepEqual(sorted(rows,'recent'),[1,2,3,4]);
  assert.deepEqual(sorted(rows,'oldest'),[4,3,2,1]);
  const visible=datedNotebookRows(rows,['2025-01-01','2025-01-02'],false);
  assert.deepEqual(sorted(visible,'oldest'),[3,1,2]);
  assert.deepEqual(sorted(visible,'recent'),[1,2,3]);
  assert.deepEqual(rows,before);
});
test('hierarchy and multiple themes deduplicate; search and document reclassification use current source',()=>{
  const s=fixture(),d=s.documents[3],id=d.id+'#7';
  assignTheme(s,[id],'a');s.questions.at(-1).secondary=['b'];s.questions.at(-1).text='가상 기출 검색어';
  const f={...emptyFilters(),subject:'행정학',book:'book',part:'part',chapter:'chapter',themeIds:['a','b'],year:'2025',exam:'가상 시험',search:'검색어'};
  const rows=filterRows(notebookIndex(s).rows,f);assert.equal(rows.length,1);assert.equal(groupCounts(rows).get('chapter:chapter').events,2);
  changeDocumentSubject(s,d,'영어');assert.equal(filterRows(notebookIndex(s).rows,f).length,0);assert.equal(s.questions.at(-1).theme,null);
  changeDocumentSubject(s,d,'행정학');assert.deepEqual(s.questions.at(-1).secondary,['b']);assert.equal(s.questions.at(-1).theme,'a');
});
test('single attempt and bulk removal share event source; undo survives backup and re-recording',()=>{
  const s=fixture(),original=structuredClone(s),q=s.questions[0];q.regions=[{page:1,x:.1,y:.2,w:.4,h:.1}];
  removeEvents(s,[s.events[0]]);assert.equal(stats(s).get(q.id),1);
  const batch=s.removedMistakes[0].id;record(s,s.documents[0],original.events[0].session,[7]);restoreEvents(s,batch);assert.equal(stats(s).get(q.id),2);
  const all=[...s.events];removeEvents(s,all);assert.equal(notebookIndex(s).rows.length,0);
  const copy=validate(JSON.parse(JSON.stringify(s)));restoreEvents(copy,copy.removedMistakes[0].id);
  assert.equal(notebookIndex(copy).rows.length,4);assert.equal(copy.events.length,8);assert.deepEqual(copy.documents,original.documents);assert.deepEqual(copy.questions[0].regions,q.regions);
  setStatus(copy,[q.id],'숙지 완료');assert.equal(groupCounts(notebookIndex(copy).rows).get('subject:국어').learning,0);
});

test('large legacy collection keeps all filter matches, numeric theme order and recent attempt ordering',()=>{
  const s=initial(),catalog={id:'t',title:'가상 연습',subject:'행정법',themes:[{id:'two',title:'둘',number:'2'},{id:'ten',title:'열',number:'10'}]};
  s.books.push(catalog);
  for(let i=0;i<40;i++){
    const doc={id:'source-'+i,subject:'행정법',year:i%2?2025:'2024',exam:'연습',title:'자료 '+i,count:64};
    s.documents.push(doc);
    const session={id:'attempt-'+i,doc:doc.id,date:'2025-01-01'};s.sessions.push(session);
    for(let n=1;n<=64;n++){
      const id=doc.id+'#'+n;
      s.questions.push({id,doc:doc.id,number:n,theme:n%2?'ten':'two',secondary:[],regions:[],text:'지문 '+n,status:'미복습',memo:''});
      s.events.push({id:session.id+'#'+n,q:id,session:session.id,number:n,date:n===64?'2025-03-01':'2025-01-01'});
    }
  }
  const idx=notebookIndex(s),base={...emptyFilters(),subject:'행정법',year:'2025',book:'t'};
  const ordered=filterRows(idx.rows,{...base,sort:'theme'});assert.equal(idx.rows.length,2560);assert.equal(ordered.length,1280);
  assert.equal(ordered[0].linked[0].id,'two');assert.equal(ordered.at(-1).linked[0].id,'ten');
  assert.equal(filterRows(idx.rows,{...base,sort:'recent'})[0].question.number,64);
  assert.equal(filterRows(idx.rows,{...base,search:'지문 64'}).length,20);
});

test('permanent removal targets exact archived occurrences and an older transfer cannot reinstate them',()=>{
  const s=fixture(),legacy=s.events[0];delete legacy.instance;
  const freshBackup=structuredClone(s),unrelated=s.events[2],q=s.questions[0];
  q.memo='retained';setStatus(s,[q.id],'부분 이해');
  removeEvents(s,[legacy,unrelated]);
  const oldTrash=structuredClone(s),items=trashEntries(s),target=items.find(i=>i.event.id===legacy.id);
  const metadata=structuredClone([s.documents,s.books,s.questions,s.reviews]);
  changeTrash(s,[target.key],'purge');
  assert.deepEqual([s.documents,s.books,s.questions,s.reviews],metadata);
  assert.equal(trashEntries(s).length,1);assert.throws(()=>changeTrash(s,[target.key],'restore'));
  for(const stale of [freshBackup,oldTrash]){
    const incoming=reconcilePurged(stale,s.purgedAttempts);
    assert.ok(!incoming.events.some(e=>e.id===legacy.id));
    assert.ok(!trashEntries(incoming).some(r=>r.event.id===legacy.id));
    validate(incoming);
  }
  changeTrash(s,trashEntries(s).map(e=>e.key),'restore');
  record(s,s.documents[0],legacy.session,[legacy.number]);
  assert.ok(s.events.find(e=>e.id===legacy.id).instance);
  assert.equal(reconcilePurged(s,s.purgedAttempts).events.length,8);
  assert.deepEqual(validate(JSON.parse(JSON.stringify(s))).purgedAttempts,s.purgedAttempts);
});
