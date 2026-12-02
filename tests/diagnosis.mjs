import test from 'node:test';
import assert from 'node:assert/strict';
import {diagnosisIndex,historyCounts,rankedGroups,rangeFor} from '../src/diagnosis-model.js';
import {initial,themes} from '../src/model.js';
import {notebookIndex} from '../src/notebook-model.js';
import {wrongText,studyReport} from '../src/study-report.js';
import {classifyExam} from '../src/exam-catalog.js';
import {materialIndex} from '../src/materials.js';
import {selectMock} from '../src/mock-model.js';
import {localPractice} from '../src/local-practice.js';
import {numberedAnswers} from '../src/answer-lines.js';
import {mergeOutputs,validateOutputs} from '../src/output-log.js';

test('Seoul date windows include both bounds, leap month ends and open history',()=>{
  assert.deepEqual(rangeFor('7일','2026-03-01'),['2026-02-23','2026-03-01']);
  assert.deepEqual(rangeFor('3개월','2024-05-31'),['2024-03-01','2024-05-31']);
  assert.deepEqual(rangeFor('6개월','2024-08-31'),['2024-03-01','2024-08-31']);
  assert.deepEqual(rangeFor('전체','2026-11-30'),['','2026-11-30']);
  assert.throws(()=>rangeFor('직접 지정','2026-11-30',['2026-02-30','2026-11-30']));
});
const raw=(id,number)=>({id,title:'단원 '+id,number});
test('imported textbook sequence follows numbered chapters and themes; subject scope survives identical titles',()=>{
  const book={id:'b',subject:'행정학',title:'가상 목차',parts:[
    {id:'p2',title:'둘째',chapters:[{id:'c3',title:'세번째',themes:[raw('t11','11')]}]},
    {id:'p1',title:'첫째',chapters:[{id:'c2',title:'둘째',themes:[raw('t10','10')]},{id:'c1',title:'첫째',themes:[raw('t3','003'),raw('t2','2')]}]}]};
  const rows=themes({schemaVersion:1,books:[book]});
  assert.deepEqual(rows.map(t=>t.id),['t2','t3','t10','t11']);assert.equal(rows[1].chapterId,'c1');
});
function sample(){
  const s=initial();s.books=[{id:'book',subject:'행정법',title:'가상 교재',themes:[raw('theme','01'),raw('unseen','02')]}];
  s.documents=[{id:'p',subject:'행정법',title:'가상법 시험',count:3},{id:'e',subject:'영어',title:'가상영어',count:2},{id:'gone',subject:'행정법',deleted:true}];
  s.questions=[['p',1,'theme'],['p',2,'theme'],['e',1,'theme'],['gone',1,'theme']].map(([doc,number,theme])=>({id:doc+'#'+number,doc,number,theme,secondary:[],status:'미복습'}));
  s.sessions=[{id:'old',doc:'p'},{id:'recent',doc:'p',grading:{confirmed:true,total:3,wrong:[1],updated:'2026-11-29T15:05:00Z',details:{1:{reason:'시간 부족'}}}},
    {id:'partial',doc:'e',grading:{confirmed:false,total:2,wrong:[1],details:{2:{state:'정답'}},updated:'2026-11-30T00:00:00Z'}}];
  s.events=[['p',1,'old','2026-10-01T01:00:00Z'],['p',1,'recent','2026-11-29T15:05:00Z'],['e',1,'partial','2026-11-30T01:00:00Z'],['gone',1,'old','2026-11-30T01:00:00Z']].map(([doc,n,session,date],i)=>({id:'ev'+i,q:doc+'#'+n,number:n,session,date}));
  s.worksheets=[{refs:[{doc:'p',number:2}],attempts:[{confirmed:true,wrong:[],updated:'2026-11-30T01:00:00Z'}]}];
  return s;
}
test('period/subject control true attempts, distinct repeats, old weakness, dated evidence and unclassified',()=>{
  const s=sample(),model=diagnosisIndex(s,notebookIndex(s));
  const a=model.select('행정법',...rangeFor('오늘','2026-11-30'));
  assert.equal(a.total.wrong,1);assert.equal(a.total.repeated.size,1);assert.equal(a.total.tested,4);assert.equal(a.accuracy,75);
  assert.equal(a.evidence[0].events.length,1);assert.equal(a.evidence[0].count,1);
  assert.equal(rankedGroups(a,'long')[0].unit.theme,'theme');assert.deepEqual(rankedGroups(a,'fresh'),[]);
  assert.equal(a.groups.find(g=>g.unit.theme==='unseen').mastery,'검증 부족');
  const prior=model.select('행정법','2026-09-01','2026-10-05');assert.equal(prior.total.wrong,1);assert.equal(prior.total.repeated.size,0);assert.equal(prior.accuracy,null);
  const english=model.select('영어',...rangeFor('오늘','2026-11-30'));assert.equal(english.total.partial,1);assert.equal(english.accuracy,null);assert.equal(english.groups.length,1);assert.equal(english.groups[0].unit.theme,'');
  const all=model.select('','', '2026-11-30');assert.equal(all.total.wrong,3);assert.equal(all.accuracy,75);
  assert.equal(a,model.select('행정법','2026-11-30','2026-11-30'));
});
test('history totals match diagnosis across date boundaries, subjects and missing or excluded records',()=>{
  const s=sample(), day='2026-11-30';
  s.documents.push({id:'ps',subject:'행정법',officialPaperId:'psat'});
  s.officialPapers=[{id:'psat',subject:'언어논리',track:'psat-verbal'}];
  s.sessions.push({id:'ps-s',doc:'ps',grading:{confirmed:true,total:2,wrong:[1],updated:day}});
  s.reviews.push({q:'e#1',date:'2026-11-28T00:00:00Z',outcome:'정답'});
  const notebook=notebookIndex(s),diag=diagnosisIndex(s,notebook),select=historyCounts(s,notebook.docs);
  const counts=({wrong,tested,correct})=>({wrong,tested,correct});
  for(const subject of ['','행정법','영어'])for(const from of ['',day,'2026-12-01']){
    const expected=diag.select(subject,from,day),actual=select(subject,from,day);
    assert.deepEqual(actual.total,counts(expected.total));
    assert.equal(actual.accuracy,expected.accuracy);
    assert.deepEqual([...actual.days],[...expected.days].map(([k,v])=>[k,counts(v)]));
  }
});
test('additional materials and explicitly listed answer booklets stay distinct; mismatching sitting remains in review',()=>{
  assert.equal(classifyExam('2025 국가직 행정학 출제총평.pdf').type,'추가자료');
  const key={...classifyExam('2025 국가직 9급 행정학 최종 정답 책형 가,나.pdf'),id:'a'};
  assert.deepEqual(key.forms,['가','나']);
  const paper={...classifyExam('2025 국가직 9급 행정학_나.pdf'),id:'p',date:'2025-04-05'};
  assert.equal(materialIndex([paper,key]).groups.get('p').answers.length,1);
  const extra={...paper,id:'p2',date:'2025-10-05'};
  assert.equal(materialIndex([paper,key,extra]).groups.get('p').answers.length,0);
});
test('same-concept selection obeys exact label, recently exported copies, shared PDF and alternate booklet groups',async()=>{
  const s=initial(),ps=['A','B'].map(id=>({id,subject:'행정학',exam:'예시',year:'2026',pdfHash:'shared'}));s.officialPapers=ps;
  s.documents=[{id:'one',officialPaperId:'A',hash:'shared'}];
  const rows=p=>Array.from({length:14},(_,i)=>({id:p.id+'-Q'+(i+1),status:'공개 정답',number:i+1,group:'same-'+i,parts:['','가상 문항 '+i,'','a','b']}));
  s.bankTags=ps.flatMap(p=>rows(p).map((q,i)=>({id:q.id,subject:p.subject,paperId:p.id,group:q.group,theme:'t',concept:i<13?'개념 가':'개념 나'})));
  s.outputLog=[{at:new Date().toISOString(),questions:['B-Q3']}];
  const base={subjects:['행정학'],from:'2020',to:'2026',theme:'t',concept:'개념 가',per:10,excludeIds:new Set(['B-Q1','A-Q2']),excludePrinted:true};
  const r=await selectMock(s,base,rows);assert.equal(r.selected.length,10);assert.deepEqual(new Set(r.selected.map(q=>q.number)),new Set([4,5,6,7,8,9,10,11,12,13]));
  const local=sample();local.documents[0].year='2026';local.documents[0].hash='fake';const areas={1:{regions:[{page:1,x:0,y:0,w:.4,h:.2}]},2:{regions:[{page:1,x:0,y:0,w:.4,h:.2}]},3:{regions:[{page:1,x:0,y:0,w:.4,h:.2}]}};
  const l=await localPractice(local,{subjects:['행정법'],theme:'theme',per:5,excludeIds:new Set(['p#1'])},async()=>areas);assert.deepEqual(l.selected.map(q=>q.id),['p#2']);
});
test('one-line export includes subject, exam, number, classification and dated scope; output merges are idempotent',()=>{
  const event={day:'2026-11-30',kind:'wrong',subject:'행정법',q:'p#17',number:17,doc:'p',year:'2026',exam:'국가직',title:'예시',session:'s',sessionNumber:1,count:1,status:'미복습',secondary:[],primary:{id:'t',label:'41 절차법'}};
  const text=wrongText(studyReport([event],{from:event.day,to:event.day}));assert.match(text,/행정법 \/ 2026 국가직 17번 \/ 미복습 \/ 테마 41 절차법/);
  const e={id:'out',at:'2026-11-30',subjects:['행정법'],type:'문제지',count:4};assert.deepEqual(mergeOutputs([e],[e]),[e]);validateOutputs([e]);assert.throws(()=>validateOutputs([{...e,count:0}]));
});
test('only explicit matching answer rows survive ambiguous, conflicting or prose references',()=>{
  const rows=['문항 번호 1 2 3 4','정답 ③ 1 2 4','2번 정답 ① 3번 정답 ③','5번 ④','문제의 해설은 6번 ② 를 참조합니다','문항 번호 7 8 9','정답 1 2'];
  assert.deepEqual([...numberedAnswers(rows,9)],[[1,'3'],[2,'1'],[4,'4'],[5,'4']]);
});
