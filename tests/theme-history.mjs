import test from 'node:test';
import assert from 'node:assert/strict';
import {initial,record,validate} from '../src/model.js';
import {historyCounts,diagnosisIndex} from '../src/diagnosis-model.js';
import {themeHistory,rankedThemes} from '../src/theme-history.js';
import {resourceIndex} from '../src/study-resources.js';
import {saveGrade} from '../src/paper-grading.js';
import {markWorksheet} from '../src/worksheet-model.js';
import {notebookIndex,removeEvents,restoreEvents,trashEntries,changeTrash} from '../src/notebook-model.js';

const day='2026-12-15',today=[day,day],law='행정법',admin='행정학';
const theme=(id,number,title)=>({id,number,title});
function fixture(count=2){
  const s=initial();
  s.books=[
    {id:'law',title:'행정법 교재',subject:law,themes:[theme('A','01','행정조직'),theme('B','02','국가배상'),
      {...theme('off','03','참고'),classificationEnabled:false}]},
    {id:'admin',title:'행정학 교재',subject:admin,parts:[{id:'part',title:'조직론',
      chapters:[{id:'chapter',title:'조직 구조',themes:[theme('C','01','행정조직')]}]}]}
  ];
  const doc=(id,subject,hash)=>({id,subject,hash:hash.repeat(64),title:'2026 국가직 9급 '+subject,
    type:'기출문제지',year:'2026',exam:'국가직',grade:'9급',form:'가',count});
  const a=doc('a',law,'a'),b=doc('b',admin,'b');
  s.documents.push(a,b);
  return {s,a,b};
}
function local(s,d,n,themeId,edits={}){
  const id=d.id+'#'+n;
  let q=s.questions.find(q=>q.id===id);
  if(!q){q={id,number:n,doc:d.id,regions:[],secondary:[],status:'미복습',memo:''};s.questions.push(q)}
  Object.assign(q,{theme:themeId},edits);
}
function grade(s,d,id,wrong,date=day,uncertain=[]){
  const session={id,doc:d.id,date,solvedAt:date};
  s.sessions.push(session);
  const g=saveGrade(s,d,id,wrong,{finish:true,uncertain});
  g.updated='2026-12-20T00:00:00Z'; // A later edit is not another attempt.
}
function index(s,onFocus){
  validate(s);
  const docs=new Map(s.documents.map(d=>[d.id,d])),resources=resourceIndex(s);
  const model=themeHistory(s,docs,resources);
  historyCounts(s,docs,resources,onFocus,model.add);
  return (subject=law,range=today,level)=>model.select(subject,range,level);
}
const row=(group,id)=>group.rows.find(r=>r.theme.id===id);
const counts=({tested,missed,entries,distinct})=>({tested,missed,entries,distinct});
function check(item,tested,missed,entries,distinct){
  assert.deepEqual(counts(item),{tested,missed,entries,distinct});
}

test('inclusive Seoul boundaries and an equal previous window across leap day keep attempts and notebook dates independent',()=>{
  const {s,a}=fixture();
  local(s,a,1,'A');
  grade(s,a,'excluded',[1],'2024-02-26T14:59:59Z');
  grade(s,a,'prior1',[1],'2024-02-26T15:00:00Z');
  grade(s,a,'prior2',[2],'2024-02-28T14:59:59Z');
  grade(s,a,'now1',[1,2],'2024-02-28T15:00:00Z');
  grade(s,a,'now2',[],'2024-03-01T14:59:59Z');
  grade(s,a,'future',[1],'2024-03-01T15:00:00Z');
  s.events.find(e=>e.id==='now1#1').date='2024-03-02';
  const before=structuredClone(s),select=index(s),r=select(law,['2024-02-29','2024-03-01']);
  check(r.total,4,2,1,2);
  check(row(r,'A'),2,1,0,1);
  check(r.unclassified,2,1,1,1);
  assert.deepEqual(r.total.prior,{tested:4,missed:2,distinct:2});
  for(const item of [row(r,'A'),r.unclassified])assert.deepEqual(item.prior,{tested:2,missed:1,distinct:1});
  const all=select(law,['','2024-03-01']);
  check(all.total,10,5,4,2);
  assert.deepEqual(all.total.prior,{tested:0,missed:0,distinct:0});
  const empty=select(law,['2024-03-03','2024-03-03']);
  check(empty.total,0,0,0,0);
  assert.equal(empty.rows.length,0);
  assert.deepEqual(s,before);
});

test('official tags cover correct answers without a notebook row; a repeated paper does not inflate distinct evidence',()=>{
  const {s,a}=fixture(3);
  const paper={id:'PRB-ABCD0123456789EF',examId:'EXM-2026-A',exam:a.exam,sourceExam:a.exam,year:a.year,
    subject:law,subjectName:law,subjectCode:'L',title:a.title,form:a.form,count:3,available:3,
    pdfHash:a.hash,contentHash:'c'.repeat(64),answerHash:''};
  s.officialPapers=[paper];
  s.bankTags=[1,2,3].map(number=>({id:paper.id+'-Q'+number,paperId:paper.id,subject:law,number,
    group:'',theme:'A',concept:'조직',secondary:['B'],difficulty:'',revision:'initial',parents:[]}));
  const copy={...a,id:'copy',officialPaperId:paper.id};
  s.documents.push(copy);
  grade(s,a,'first',[1],day,[2]);
  grade(s,copy,'second',[]);
  assert.equal(s.questions.length,1);
  const r=index(s)();
  assert.equal(r.rows.length,1);
  check(row(r,'A'),6,1,1,3);
  check(r.unclassified,0,0,0,0);
  local(s,a,1,'B',{secondary:['A']});
  local(s,a,2,null,{editVersions:{theme:{revision:'clear',parents:[]}}});
  local(s,a,3,'A',{classificationNeedsReview:true});
  const revised=index(s)();
  check(row(revised,'B'),1,1,1,1);
  check(row(revised,'A'),3,0,0,3);
  check(revised.unclassified,2,0,0,2);
});

test('partial and manual marks supply notebook evidence only; disabled and cross-subject tags stay unclassified',()=>{
  const {s,a}=fixture(5);
  local(s,a,1,'A',{secondary:['B']});
  local(s,a,2,'off');
  local(s,a,3,'C');
  local(s,a,4,null,{secondary:['A']});
  s.sessions.push({id:'partial',doc:a.id,date:day},{id:'manual',doc:a.id,date:day});
  const draft=saveGrade(s,a,'partial',[1],{uncertain:[2]});
  draft.updated=day;s.events[0].date=day;
  record(s,a,'manual',[1,2,3,4],day);
  s.reviews.push({id:'review',q:'a#1',date:day,outcome:'정답'});
  const r=index(s)();
  assert.equal(r.rows.length,1);
  check(row(r,'A'),0,0,2,0);
  check(r.unclassified,0,0,3,0);
  check(r.total,0,0,5,0);
  grade(s,a,'complete',[1]);
  const graded=index(s)();
  check(graded.total,5,1,6,5);
  check(row(graded,'A'),1,1,3,1);
  check(graded.unclassified,4,0,3,4);
  assert.equal(graded.onlyMisses,true);
  const later=index(s)(law,['2026-12-16','2026-12-16']);
  assert.equal(later.onlyMisses,false);
  assert.equal(later.priorOnlyMisses,true);
});

test('unit view respects actual chapter boundaries and separates numbered bands by book',()=>{
  const {s,a,b}=fixture(4);
  s.books[0].themes.push(theme('t10','010','기속행위'),theme('t11','011','재량행위'));
  s.books.push({id:'other',title:'보충 교재',subject:law,themes:[theme('t1','01','행정조직')]});
  s.books[1].parts[0].chapters[0].themes.push(theme('t15','15','관료제'));
  ['A','t10','t11','t1'].forEach((id,i)=>local(s,a,i+1,id));
  local(s,b,1,'C');local(s,b,2,'t15');
  grade(s,a,'law',[1,2,4]);grade(s,b,'admin',[2]);
  const select=index(s),flat=select(law,today,'unit'),byChapter=select(admin,today,'unit');
  assert.equal(flat.rows.length,3);
  check(row(flat,'A'),2,2,2,2);
  check(row(flat,'t11'),1,0,0,1);
  check(row(flat,'t1'),1,1,1,1);
  assert.equal(byChapter.rows.length,1);
  assert.equal(byChapter.rows[0].unit.title,'조직 구조');
  check(byChapter.rows[0],2,1,1,2);
  check(byChapter.unclassified,2,0,0,2);
  assert.equal(select().rows.length,4);
});

test('rate order controls for exposure; repeated attempts on one original remain a small sample',()=>{
  const {s,a}=fixture(15);
  s.books[0].themes.push(theme('D','04','취소소송'),theme('E','05','행정소송'));
  const repeat={...a,id:'repeat',count:1,hash:'d'.repeat(64),title:'단일 문항',exam:'지방직'};
  s.documents.push(repeat);
  for(let n=1;n<=15;n++)local(s,a,n,n<=6?'A':n<=9?'B':'E');
  local(s,repeat,1,'D');
  grade(s,a,'test',[1,2,3,7,8]);
  for(let i=0;i<4;i++)grade(s,repeat,'retry'+i,[1]);
  const group=index(s)();
  assert.equal(group.onlyMisses,false);
  check(row(group,'D'),4,4,4,1);
  check(row(group,'E'),6,0,0,6);
  assert.deepEqual(rankedThemes(group,'entries').map(r=>r.theme.id),['D','A','B']);
  assert.deepEqual(rankedThemes(group,'rate').map(r=>r.theme.id),['B','A','D','E']);
});

test('mixed worksheet serials, duplicated originals, △, and review rows keep their separate meanings',()=>{
  const {s,a,b}=fixture();
  local(s,a,1,'A');local(s,a,2,'B');local(s,b,1,'C');
  const sheet={id:'e'.repeat(64),hash:'f'.repeat(64),created:day,title:'복습지',attempts:[],refs:[
    {doc:b.id,number:1},{doc:a.id,number:1,occurrence:'first'},
    {doc:a.id,number:2},{doc:a.id,number:1,occurrence:'again'}]};
  s.worksheets=[sheet];
  const attempt=markWorksheet(s,sheet.id,'complete','',[2,4],true,[1,3]);
  attempt.confirmedAt=day;attempt.updated='2026-12-20';
  markWorksheet(s,sheet.id,'draft','',[1],false,[]);
  for(const e of [...s.events,...s.reviews])e.date=day;
  const select=index(s),lawRows=select(),adminRows=select(admin);
  check(lawRows.total,3,2,1,2);
  check(row(lawRows,'A'),2,2,1,1);
  check(row(lawRows,'B'),1,0,0,1);
  assert.equal(adminRows.rows.length,1);
  assert.equal(row(adminRows,'C').theme.chapterId,'chapter');
  check(row(adminRows,'C'),1,0,1,1);
  check(select(law,['2026-12-20','2026-12-20']).total,0,0,0,0);
});

test('legacy grades use their update date; one doubtful print position marks only one correct answer',()=>{
  const {s,a}=fixture(1);
  local(s,a,1,'A');
  s.sessions.push({id:'original',doc:a.id,grading:{total:1,wrong:[],confirmed:true,updated:day}});
  s.worksheets=[{id:'e'.repeat(64),hash:'f'.repeat(64),title:'오답 누적',created:day,
    refs:['first','second'].map(occurrence=>({doc:a.id,number:1,occurrence})),
    attempts:[{id:'old',revision:'initial',wrong:[],uncertain:[2],confirmed:true,updated:day}]}];
  const flags=[],r=index(s,v=>flags.push(v))();
  check(row(r,'A'),3,0,0,1);
  assert.deepEqual(flags.map(r=>[r.subject,r.day,r.id,r.number]),[[law,day,'a',1]]);
});

test('one △ counts once in history but prevents recovery of the original in either worksheet position',()=>{
  for(const flagged of [1,2,0]){
    const {s,a}=fixture(1),prior='2026-12-14';
    local(s,a,1,'A');
    grade(s,a,'previous',[1],prior);
    s.worksheets=[{id:'e'.repeat(64),hash:'f'.repeat(64),title:'오답 누적',created:day,
      refs:['first','second'].map(occurrence=>({doc:a.id,number:1,occurrence})),
      attempts:[{id:'retry',revision:'initial',wrong:[],uncertain:flagged?[flagged]:[],confirmed:true,updated:day}]}];
    const flags=[],r=index(s,v=>flags.push(v))();
    check(row(r,'A'),2,0,0,1);
    assert.equal(flags.length,flagged?1:0);
    const result=diagnosisIndex(s,notebookIndex(s),resourceIndex(s)).select(law,prior,day);
    assert.equal(result.total.pendingConfidence?.has('a#1')??false,Boolean(flagged));
    assert.equal(result.plan.active.has('a#1'),Boolean(flagged));
    assert.equal(result.plan.recovered,flagged?0:1);
  }
});

test('notebook trash, restore and purge leave scores intact; trashed papers and PSAT stay outside history',()=>{
  const {s,a}=fixture(1);
  const psat={...a,id:'psat',exam:'7급 PSAT',hash:'f'.repeat(64)};
  s.documents.push(psat);
  local(s,a,1,'A');local(s,psat,1,'A');
  grade(s,a,'attempt',[1]);grade(s,psat,'other',[1]);
  const current=()=>index(s)().total;
  check(current(),1,1,1,1);
  removeEvents(s,s.events.filter(e=>e.session==='attempt'));
  check(current(),1,1,0,1);
  restoreEvents(s,s.removedMistakes[0].id);
  check(current(),1,1,1,1);
  removeEvents(s,s.events.filter(e=>e.session==='attempt'));
  changeTrash(s,trashEntries(s).map(r=>r.key),'purge');
  check(current(),1,1,0,1);
  a.deleted=true;
  check(current(),0,0,0,0);
  a.deleted=false;
  check(current(),1,1,0,1);
});
