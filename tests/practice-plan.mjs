import test from 'node:test';
import assert from 'node:assert/strict';
import {initial} from '../src/model.js';
import {notebookIndex} from '../src/notebook-model.js';
import {diagnosisIndex} from '../src/diagnosis-model.js';
import {nextPapers} from '../src/next-paper.js';
import {practiceAdvice} from '../src/learning-plan.js';
import {recommendationData} from '../src/recommendation-focus.js';

const now=new Date('2026-12-12T09:00:00Z');
const day='2026-12-12',yesterday='2026-12-11T15:00:00Z';
const paper=(id,year,fields={})=>({id,hash:id,year,heldYear:year,subject:'행정법',count:3,exam:'국가직',
  grade:'9급',title:year+' 국가직 9급 행정법',type:'기출문제지',...fields});
const index={paperFor:d=>d.officialPaperId?{id:d.officialPaperId}:null,notesFor:()=>new Map()};
const topics=['대집행','처분성','신고'];
function sample(){
  const s=initial();
  s.books=[{id:'book',title:'교재',subject:'행정법',themes:topics.map((title,i)=>({id:'t'+i,title,number:i+43}))}];
  s.documents=[paper('old',2026),paper('secondary',2025),paper('main',2024),paper('blank',2023)];
  s.questions=s.documents.flatMap(d=>topics.map((_,i)=>({id:d.id+'#'+(i+1),doc:d.id,number:i+1,
    theme:d.id==='old'?'t'+i:null,secondary:[],status:'미복습'})));
  s.questions.find(q=>q.id==='secondary#1').secondary=['t0'];
  s.questions.find(q=>q.id==='main#2').theme='t0';
  s.sessions=[{id:'a',doc:'old',date:'2026-12-10'},
    {id:'b',doc:'old',date:yesterday,grading:{confirmed:true,wrong:[1,2],total:3,updated:yesterday,details:{1:{reason:'판례 혼동'}}}}];
  s.events=[['a',1,'2026-12-10'],['b',1,yesterday],['b',2,yesterday]].map(([session,number,date])=>
    ({id:session+'#'+number,session,q:'old#'+number,number,date}));
  return s;
}
const rank=(s,options={})=>nextPapers(s,{subject:'행정법'},s.documents,new Set(s.documents.map(d=>d.hash)),index,{now,...options});
const analyze=s=>diagnosisIndex(s,notebookIndex(s),index).select('행정법','2026-12-01',day);

test('one open question per identity, graded evidence and self-reported cause guide the next action',()=>{
  const s=sample(),before=JSON.stringify(s),r=analyze(s),t=r.plan.focus;
  assert.equal(t.label,'43 대집행');
  assert.equal(t.items.length,1);
  assert.equal(t.repeated,1);
  assert.equal(r.plan.active.size,2);
  assert.equal(r.total.wrong,3);
  assert.equal(r.total.tested,3);
  assert.equal(t.rows[0].question.number,1);
  assert.match(practiceAdvice(t),/판례/);
  assert.deepEqual(rank(s,{focusKey:t.key}).map(row=>[row.d.id,row.links[0].kind,row.links[0].number]),
    [['main','주 테마',2],['secondary','보조 테마',1]]);
  assert.equal(JSON.stringify(s),before);
});

test('a later success removes a priority, a subsequent failed review restores it; future evidence does not leak',()=>{
  const s=sample();
  s.reviews=[{q:'old#1',outcome:'정답',date:'2026-12-12T00:10:00Z'}];
  const result=analyze(s);
  assert.equal(result.plan.recovered,1);
  assert.equal(result.plan.focus.label,'44 처분성');
  assert.equal(result.total.wrong,3);
  assert.ok(rank(s).every(item=>!item.matches));
  s.reviews.push({q:'old#1',outcome:'오답',date:'2026-12-12T03:00:00Z'});
  s.reviews.push({q:'old#1',outcome:'정답',date:'2026-12-12T15:00:00Z'});
  assert.equal(analyze(s).plan.focus.label,'43 대집행');
  const today=recommendationData(s,index)('행정법',now,[day,day]);
  assert.equal(today.focus.items[0].misses,1);
  assert.equal(today.focus.repeated,1);
  assert.equal(rank(s,{plan:today})[0].matches,1);
});

test('a marked partial attempt is never the denominator; a worksheet win is not a new unseen item',()=>{
  const s=sample();
  s.sessions[1].grading.confirmed=false;
  s.sessions[1].grading.details[3]={state:'정답'};
  assert.equal(analyze(s).accuracy,null);
  s.worksheets=[{refs:[{doc:'main',number:2},{doc:'old',number:1}],attempts:[{confirmed:true,wrong:[],updated:'2026-12-12T01:00:00Z'}]}];
  assert.equal(analyze(s).plan.recovered,1);
  assert.equal(analyze(s).total.tested,2);
  assert.equal(rank(s).find(x=>x.d.id==='main').previouslySeen,1);
});

test('official theme tags work with no explanations; different catalog IDs and manually cleared topics stay separate',()=>{
  const s=sample();
  s.books.push({id:'book2',title:'다른 교재',subject:'행정법',themes:[{id:'another',title:'대집행',number:43}]});
  s.officialPapers=s.documents.map(d=>({id:d.officialPaperId='p-'+d.id,subject:d.subject}));
  s.questions=s.questions.filter(q=>q.doc==='old');s.questions[0].theme=null;
  s.bankTags=s.documents.map(d=>({id:d.officialPaperId+'-Q1',paperId:d.officialPaperId,number:1,subject:d.subject,
    theme:d.id==='secondary'?'another':'t0',concept:'',group:''}));
  s.questions.push({doc:'blank',id:'blank#1',number:1,theme:null,secondary:[],editVersions:{theme:'local'}});
  assert.deepEqual(rank(s,{focusKey:analyze(s).plan.focus.key}).map(row=>row.d.id),['main']);
  s.bankTags.find(t=>t.paperId==='p-main').group='same';
  s.bankTags[0].group='same';
  assert.deepEqual(rank(s,{focusKey:analyze(s).plan.focus.key}),[]);
});

test('a stem clue is weaker than a recorded concept, and an uncertain tag alone proves nothing',()=>{
  const s=sample();
  const tag='계고의 효력';
  s.questions.find(q=>q.id==='old#1').concept=tag;
  s.questions.find(q=>q.id==='secondary#2').concept=tag;
  Object.assign(s.questions.find(q=>q.id==='blank#1'),{concept:tag,classificationNeedsReview:true});
  const profiles=new Map([['main',[{number:1,concepts:[tag]}]]]);
  const list=rank(s,{focusKey:analyze(s).plan.focus.key,profiles});
  assert.equal(list.length,2);
  const concept=list.find(row=>row.d.id==='secondary').links.find(hit=>hit.number===2);
  const clue=list.find(row=>row.d.id==='main').links.find(hit=>hit.number===1);
  assert.equal(concept.kind,'세부 개념');
  assert.equal(clue.kind,'발문 단서');
  assert.equal(clue.label,tag);
  assert.ok(concept.strength>clue.strength);
});

test('upcoming primary and secondary targets rotate by date; hidden, cleanup and solved editions stay out',()=>{
  const s=sample();
  s.events=[];s.sessions=[];
  s.documents=[paper('older',2022,{exam:'지방직',title:'2022 지방직 9급'}),paper('newer',2026),
    paper('education',2023,{title:'2023 지방직(시도교육청) 9급',exam:'지방직'}),
    paper('hidden',2024,{libraryHidden:true}),paper('trash',2025,{deleted:true}),paper('extra',2020,{exam:'입법고시'}),
    paper('psat',2021,{title:'2021 7급 PSAT 언어논리',grade:'7급'})];
  s.targetExam={name:'국가직 9급',day:'2027-05-10',secondary:{name:'지방직 9급',day:'2027-04-01'}};
  assert.deepEqual(rank(s,{expanded:true}).map(row=>row.d.id),['older','newer']);
  s.targetExam.secondary.day='2026-12-01';
  assert.equal(rank(s)[0].d.id,'newer');
  s.sessions=[{id:'s',doc:'older',solvedAt:day}];
  const pair={id:'known',options:[{id:'newer'},{id:'older'}]};
  assert.deepEqual(rank(s,{booklets:new Map([['older',pair],['newer',pair]])}),[]);
});

test('no cross-subject inferences or invented success with scarce evidence',()=>{
  const s=sample();
  s.documents[0].subject='영어';s.sessions[1].grading.confirmed=false;
  const r=recommendationData(s,index)('영어',now);
  assert.equal(r.focus.label,'미분류');
  assert.equal(r.recovered,0);
  assert.equal(r.focus.group.tested,0);
  assert.equal(analyze(s).plan.focus,undefined);
  assert.ok(rank(s).every(row=>row.matches===0));
});

test('ordinary misses expire after 30 days but unresolved repeats remain eligible for 90 days',()=>{
  const s=sample();
  s.events.forEach(e=>e.date=e.session==='a'?'2026-09-14':'2026-10-31');
  s.sessions[1].grading.updated='2026-10-31';
  const profile=()=>recommendationData(s,index)('행정법',now);
  assert.equal(profile().active.size,1);
  assert.equal(profile().focus.repeated,1);
  assert.ok(rank(s)[0].matches);
  s.events[0].date='2026-09-13';
  assert.equal(profile().active.size,0);
  assert.equal(rank(s)[0].matches,0);
  s.events[1].date='2026-11-13';
  assert.equal(profile().active.size,1);
  s.questions[0].status='숙지 완료';
  const mastered=profile();
  assert.equal(mastered.active.size,0);
  assert.equal(mastered.recovered,0);
  assert.equal(mastered.mastered,1);
});

test('variety and pending coach tasks adjust only eligible original papers, without changing the grade',()=>{
  const s=sample();
  s.documents=[paper('a',2026),paper('b',2025),paper('c',2024),paper('d',2023,{exam:'지방직',title:'2023 지방직 9급 행정법'})];
  s.sessions=['a','b'].map(doc=>({doc,id:doc,solvedAt:day,grading:{total:3,confirmed:true,wrong:[],updated:day}}));
  s.questions=[];s.events=[];
  const suggestions=rank(s);
  assert.equal(suggestions[0].d.id,'d');
  assert.equal(suggestions[0].balance,true);
  s.studyNotes=['a','c'].map(hash=>({title:'실전 점검',kind:'reviewPlan',coach:{type:'paper',day,
    paperRef:JSON.stringify([hash,'행정법',hash==='a'?2026:2024,'국가직','',3])}}));
  assert.deepEqual(rank(s).map(row=>row.d.id),['c','d']);
  s.studyNotes[1].coach.completedAt=now.toISOString();
  assert.equal(rank(s)[0].d.id,'d');
  assert.equal(analyze(s).accuracy,100);
});

test('diagnosis handed to recommendations keeps the exact selected period and no automatic switch of topic',()=>{
  const s=sample();
  const specific=recommendationData(s,index)('행정법',now,['2026-12-10','2026-12-10']);
  const choice=rank(s,{plan:specific,focusKey:specific.focus.key});
  assert.deepEqual(choice.map(x=>x.d.id),['main','secondary']);
  const absent=analyze(s).plan.ranked.find(t=>t.theme==='t1');
  assert.deepEqual(rank(s,{focusKey:absent.key}),[]);
});
