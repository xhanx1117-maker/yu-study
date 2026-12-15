import assert from 'node:assert/strict';
import test from 'node:test';
import {initial} from '../src/model.js';
import {nextPapers,recommendationQuestion} from '../src/next-paper.js';
import {practiceAlternatives,reservePapers} from '../src/recommendation-ranking.js';
import {recommendationSnapshot,recentSnapshots,trackOutcomes} from '../src/recommendation-outcomes.js';
import {recommendationData} from '../src/recommendation-focus.js';

const subject='행정학',now=new Date('2026-12-15T05:00:00Z');
const index={paperFor:()=>null,notesFor:()=>new Map()};
function sample(size=5,subject='행정학',exam='국가직'){
  const s=initial();
  const themes=['정책평가','주민참여','조직문화','예산집행'].map((title,i)=>({title,id:'t'+i,number:i+1}));
  s.books=[{id:'b',subject,title:'연습',themes}];
  for(let i=0;i<size;i++){
    const year=2026-i,id='p'+i,title=year+' '+exam+' 9급 '+subject;
    s.documents.push({id,year,heldYear:year,hash:'file'+i,subject,title,exam,grade:'9급',count:20,type:'기출문제지'});
  }
  return s;
}
function tag(s,i,n,t,fields={}){
  const doc='p'+i;
  const q={id:doc+'#'+n,doc,number:n,theme:'t'+t,secondary:[],status:'미복습',...fields};
  s.questions.push(q);return q;
}
function finish(s,i,date,wrong=[],uncertain=[]){
  const doc='p'+i,id='s'+s.sessions.length;
  const details=Object.fromEntries(uncertain.map(n=>[n,{state:'정답',uncertain:true}]));
  s.sessions.push({id,date,doc,solvedAt:date,grading:{confirmed:true,total:20,updated:date,wrong,details}});
  for(const number of wrong)s.events.push({id:id+'#'+number,session:id,q:doc+'#'+number,number,date});
}
function rank(s,opts={}){
  return nextPapers(s,{subject:s.documents[0].subject},s.documents,new Set(s.documents.map(d=>d.hash)),index,{now,...opts});
}
const sheet=(refs,date,uncertain=[])=>({refs,attempts:[{id:date,confirmed:true,updated:date,wrong:[],uncertain}]});
test('a doubtful first correct answer promotes an unseen theme peer without creating a wrong answer',()=>{
  const s=sample();
  tag(s,1,4,1);tag(s,3,7,1);tag(s,4,8,1,{classificationNeedsReview:true});
  finish(s,1,'2026-12-10',[],[4]);
  const copy=JSON.stringify(s),r=rank(s);
  assert.equal(r[0].d.id,'p3');
  assert.deepEqual(r[0].checks.map(q=>[q.number,q.check]),[[7,'doubt']]);
  assert.equal(r[0].matches,0);
  assert.equal(r[0].priorityTotal,0);
  assert.equal(recommendationData(s,index)(subject,now).active.size,0);
  assert.equal(r.find(x=>x.d.id==='p4').checks.length,0);
  assert.equal(JSON.stringify(s),copy);
});
test('only a subsequent first try at a different question can validate transfer',()=>{
  const s=sample();
  tag(s,1,4,1);tag(s,2,2,1);tag(s,3,7,1);tag(s,4,10,1);
  finish(s,1,'2026-12-10',[],[4]);
  finish(s,1,'2026-12-11');
  const profiles=new Map([['p1',[{number:4,concepts:[],group:'dup'}]],['p2',[{number:2,concepts:[],group:'dup'}]]]);
  const recommended=()=>rank(s,{profiles}).find(r=>r.d.id==='p3');
  assert.equal(recommended().checks.length,1);
  finish(s,2,'2026-12-12');
  assert.equal(recommended().checks.length,1);
  s.worksheets=[sheet([{doc:'p4',number:10}],'2026-12-13')];
  assert.equal(recommended().checks.length,0);
});
test('wait three Korean calendar days after recovery, with no future or partial evidence',()=>{
  const s=sample();
  tag(s,1,1,2);tag(s,2,3,2);tag(s,3,2,2);
  finish(s,1,'2026-12-09',[1]);
  s.reviews=[{date:'2026-12-12T15:00:00Z',q:'p1#1',outcome:'정답'}];
  assert.ok(rank(s).every(r=>!r.checks.length));
  s.reviews[0].date='2026-12-12T14:59:59Z';
  s.sessions.push({doc:'p2',id:'a',date:'2026-12-13',grading:{confirmed:false,wrong:[],updated:'2026-12-13',details:{3:{state:'정답'}}}});
  finish(s,2,'2026-12-16');
  const pick=rank(s).find(r=>r.d.id==='p3');
  assert.equal(pick.checks[0].check,'retry');
  assert.deepEqual(pick.quick,[2]);
  assert.equal(pick.matches,0);
});
test('worksheet △ is resolved by position and not confused with the original number',()=>{
  const s=sample();
  tag(s,3,11,0);tag(s,2,11,2);tag(s,0,1,2);tag(s,1,4,0);
  s.worksheets=[sheet([{doc:'p2',number:11},{doc:'p3',number:11}],'2026-12-14',[2])];
  const rows=rank(s);
  assert.equal(rows[0].d.id,'p1');
  assert.equal(rows.find(r=>r.d.id==='p0').checks.length,0);
  assert.equal(rows.find(r=>r.d.id==='p3').fresh,19);
  s.worksheets[0].attempts[0].confirmed=false;
  assert.ok(rank(s).every(r=>!r.checks.length));
});
test('a nearly exhausted paper can still supply its last useful question without leading the full-paper ranking',()=>{
  const s=sample();
  tag(s,2,1,0);tag(s,2,2,0);tag(s,0,20,0);tag(s,1,3,0);
  finish(s,2,'2026-12-09',[1,2]);
  s.worksheets=[sheet(Array.from({length:19},(_,i)=>({doc:'p0',number:i+1})),'2026-12-13')];
  const rows=rank(s),small=rows.find(r=>r.d.id==='p0');
  assert.equal(rows[0].d.id,'p1');
  assert.equal(small.fresh,1);assert.equal(small.selective,true);
  assert.deepEqual(small.quick,[20]);
  s.questions=s.questions.filter(q=>q.doc!=='p1');
  assert.notEqual(rank(s)[0].d.id,'p0');
  const focusKey=recommendationData(s,index)(subject,now).focus.key;
  assert.equal(rank(s,{focusKey})[0].d.id,'p0');
});
test('count other grade-9 sittings once and only promote genuine coverage gaps',()=>{
  const s=sample();
  tag(s,4,1,0);tag(s,0,2,1);tag(s,0,3,1);tag(s,1,4,1);tag(s,1,5,1);
  finish(s,4,'2026-12-10');
  const gaps=()=>rank(s).find(r=>r.d.id==='p0').gaps;
  assert.equal(gaps().length,0);
  tag(s,2,3,1);
  assert.equal(gaps().length,2);
  assert.equal(gaps()[0].frequency,2);
  s.documents[2].grade='7급';
  assert.equal(gaps().length,0);
  s.documents[2].grade='9급';
  finish(s,2,'2026-12-11');
  assert.equal(gaps().length,0);
});
test('only a clean surplus can be reserved and unique weak themes stay available',()=>{
  const s=sample(9);
  const split=()=>reservePapers(rank(s),now);
  assert.equal(split().reserved.length,0);
  s.targetExam={name:'국가직 9급',day:'2027-04-01'};
  assert.deepEqual(split().reserved.map(r=>r.d.id),['p0','p1']);
  s.outputLog=[{at:'2026-12-10',type:'문제지',questions:['p0#1','p0#1']}];
  const first=split().available.find(r=>r.d.id==='p0');
  assert.equal(first.printed,1);assert.equal(first.fresh,20);
  tag(s,8,1,0);tag(s,1,3,0);
  finish(s,8,'2026-12-09',[1]);
  assert.ok(split().reserved.every(r=>!['p0','p1'].includes(r.d.id)));
  s.targetExam.day='2027-01-14';
  assert.equal(split().reserved.length,0);
});
test('high accuracy requires at least two sessions of distinct questions and confident answers',()=>{
  const s=sample();
  tag(s,1,3,1,{difficulty:'고난도'});tag(s,1,6,3,{difficulty:'고난도'});
  finish(s,3,'2026-12-09');finish(s,3,'2026-12-10');
  assert.equal(rank(s)[0].level,'unknown');
  finish(s,4,'2026-12-11');
  const top=rank(s)[0];
  assert.equal(top.tests,40);
  assert.equal(top.level,'stretch');assert.equal(top.d.id,'p1');
  for(let n=1;n<=15;n++)s.sessions[2].grading.details[n]={state:'정답',uncertain:true};
  assert.equal(rank(s)[0].level,'steady');
});
test('law-review flags prevent targeted use while allowing access to other questions',()=>{
  const s=sample();
  tag(s,1,1,2);tag(s,2,4,2,{lawReview:'법령 개정 검토 필요'});tag(s,2,5,2);
  finish(s,1,'2026-12-10',[1]);
  const pick=rank(s).find(r=>r.d.id==='p2');
  assert.equal(pick.held,1);assert.deepEqual(pick.quick,[5]);
  s.documents[2].lawReview='검토 완료';
  assert.deepEqual(rank(s).find(r=>r.d.id==='p2').quick,[5]);
});
test('prompt hints cannot come from answer choices or unverified figures',()=>{
  const q={number:1,parts:['','주민참여예산에 대한 설명으로 옳은 것은?','','정책평가','정책집행','집행정지','성과주의 예산']};
  assert.deepEqual(recommendationQuestion(subject,q).concepts,['주민참여예산']);
  assert.deepEqual(recommendationQuestion(subject,{...q,visual:true}).concepts,[]);
  const stem={...q,parts:['','행정행위의 부관에 대한 설명으로 옳은 것은?','']};
  assert.deepEqual(recommendationQuestion('행정법',stem).concepts,['행정행위의 부관']);
});
test('feedback only adapts after enough first grades on explicitly recommended originals',()=>{
  const stamp=Date.parse('2026-12-01'),actions=[],s=sample();
  for(let i=0;i<3;i++){
    const item={d:s.documents[i],opportunities:Array.from({length:20},(_,j)=>({number:j+1,signal:j<3?'review':'ordinary'}))};
    actions.push(recommendationSnapshot(item,'open',stamp));
    finish(s,i,'2026-12-0'+(i+2),[1,2],[3]);
    assert.equal(rank(s,{records:actions})[0].feedback.weights.size,i<2?0:1);
  }
  const stats=rank(s,{records:actions})[0].feedback;
  assert.equal(stats.trials,3);assert.equal(stats.all.tested,60);
  assert.deepEqual(stats.selected,{tested:9,missed:6,doubt:3});
  assert.ok(stats.weights.get('review')>0&&stats.weights.get('review')<=.2);
  assert.ok(!JSON.stringify(actions).includes('wrong'));
  assert.equal(rank(s,{records:actions.map(a=>({...a,at:+now}))})[0].feedback.trials,0);
  assert.equal(recentSnapshots([null,{},...Array(60).fill(actions[0])],+now).length,48);
  assert.equal(recentSnapshots(actions,+now+90*86400000).length,0);
  const targeted=trackOutcomes([{...actions[0],sheetId:'specific'}],now);
  targeted.firstGrade(s.documents[0],1,{time:'2026-12-04',correct:false},'other');
  assert.equal(targeted.finish().trials,0);
});
test('a statement in a combination question can establish challenge but not a main subject',()=>{
  const parts=['','다음 진술 중 옳은 것만 모두 고르면?','ㄱ. 정책평가 ㄴ. 예비타당성조사 ㄷ. 조직구조','①','②'];
  const r=recommendationQuestion(subject,{number:1,parts});
  assert.deepEqual(r.concepts,[]);
  assert.ok(r.challenge);
  parts[1]='직위분류제에 대한 설명으로 옳은 것만 모두 고르면?';
  assert.deepEqual(recommendationQuestion(subject,{number:1,parts}).concepts,['직위분류제']);
  parts[1]='행정행위의 하자의 승계에 관한 설명으로 옳은 것은?';
  const law=recommendationQuestion('행정법',{number:1,parts});
  assert.deepEqual(law.concepts,['행정행위의 하자의 승계']);
});
test('confirmed topics can come from a reviewed PDF prompt, never an answer or raw OCR',()=>{
  const s=sample();
  for(const [i,prompt,reviewed] of [[4,'정책평가',true],[2,'정책평가',true],[0,'조직문화',true],[1,'정책평가',false]]){
    tag(s,i,4,0,{theme:'',reviewed,text:'4. '+prompt+'에 대한 설명으로 옳은 것은?\n① 정책평가\n② 조직구조'});
  }
  finish(s,4,'2026-12-10',[],[4]);
  const rows=rank(s);
  assert.equal(rows[0].d.id,'p2');
  assert.equal(rows[0].checks[0].clue,true);
  assert.ok(rows.slice(1).every(r=>!r.checks.length));
});
test('an explicit diagnosis focus only prints questions on that topic',()=>{
  const s=sample();
  tag(s,4,1,0);tag(s,4,2,1);
  tag(s,0,3,0);tag(s,0,4,1);tag(s,0,5,2);tag(s,1,7,2);tag(s,2,18,2);
  finish(s,4,'2026-12-10',[1],[2]);
  const focusKey=recommendationData(s,index)(subject,now).focus.key;
  assert.deepEqual(rank(s)[0].quick,[3,4,5]);
  assert.deepEqual(rank(s,{focusKey})[0].quick,[3]);
  assert.deepEqual(rank(s,{focusKey})[0].opportunities.filter(q=>q.signal!=='ordinary').map(q=>q.number),[3]);
});
test('a confident response on an unrelated subtopic is not evidence of recovery',()=>{
  const s=sample();
  for(const i of [1,2,3,4])tag(s,i,1,0,{concept:i%2?'내적 타당성':'외적 타당성'});
  finish(s,3,'2026-12-10',[],[1]);
  finish(s,4,'2026-12-11');
  const rows=rank(s);
  assert.equal(rows[0].d.id,'p1');
  assert.equal(rows.find(r=>r.d.id==='p2').checks.length,0);
});
test('no old-only library is held back and one short alternative stays within easy reach',()=>{
  const s=sample(10);
  s.targetExam={name:'국가직 9급',day:'2027-04-01'};
  for(const d of s.documents.slice(0,4))d.deleted=true;
  tag(s,9,10,0);tag(s,8,20,0);
  finish(s,9,'2026-12-10',[10]);
  s.worksheets=[sheet(Array.from({length:19},(_,i)=>({doc:'p8',number:i+1})),'2026-12-11')];
  const rows=rank(s);
  assert.equal(reservePapers(rows,now).reserved.length,0);
  assert.equal(rows.at(-1).d.id,'p8');
  const picks=practiceAlternatives(rows);
  assert.equal(picks[0],rows[0]);
  assert.equal(picks[2].d.id,'p8');
  assert.equal(new Set(picks).size,rows.length);
});
test('shared PDF bytes cannot transfer a grade, print, or feedback to another exam',()=>{
  const s=sample(4);
  const [a,b]=s.documents;
  // Independent sittings from the same year. Conflicting years on a PDF
  // follow the existing exclusion rule for uncertain source metadata.
  Object.assign(b,{hash:a.hash,year:a.year,heldYear:a.heldYear,title:a.title});
  const files=new Set(s.documents.map(d=>d.hash));
  const catalog={...index,paperFor:d=>({id:d.id,examId:'exam-'+d.id})};
  const rankFrom=(doc,records=[])=>nextPapers(s,doc,s.documents,files,catalog,{now,records});
  const items=rankFrom({subject});
  assert.equal(items.length,4);
  assert.ok(rankFrom(a).some(r=>r.d===b));
  const action=recommendationSnapshot(items.find(r=>r.d===a),'save',Date.parse('2026-12-05'));
  assert.equal(rankFrom({subject},[action]).find(r=>r.d===b).printed,0);
  finish(s,1,'2026-12-09');
  const rows=rankFrom({subject},[action]);
  assert.equal(rows.find(r=>r.d===a).fresh,20);
  assert.equal(rows[0].feedback.trials,0);
});
test('only the exported subset counts after a virtual bank entry becomes a local document',()=>{
  const record=recommendationSnapshot({d:{id:'bank',hash:'pdf',officialPaperId:'bank'},opportunities:[
    {number:4,signal:'review'},{number:7,signal:'ordinary'}],quick:[4]},'subset',Date.parse('2026-12-01'),'sheet');
  const result=trackOutcomes([record],now),d={id:'local',hash:'pdf',officialPaperId:'bank'};
  for(const n of [4,7])result.firstGrade(d,n,{time:'2026-12-12',correct:true},'sheet');
  assert.equal(result.finish().all.tested,1);
});
test('a sheet assembled from several sources is a single sitting for difficulty',()=>{
  const s=sample();
  const refs=Array.from({length:20},(_,i)=>({doc:'p'+(1+i%2),number:i+1}));
  s.worksheets=[sheet(refs,'2026-12-10')];
  let top=rank(s)[0];
  assert.equal(top.tests,20);assert.equal(top.level,'unknown');
  s.worksheets.push(sheet([{doc:'p3',number:5}],'2026-12-11'));
  top=rank(s)[0];
  assert.equal(top.tests,21);assert.equal(top.level,'stretch');
});
test('feedback remains accessible after the last available original is graded',()=>{
  const s=sample(1);
  const item=rank(s)[0];
  const records=[recommendationSnapshot(item,'open',Date.parse('2026-12-01'))];
  finish(s,0,'2026-12-03');
  let feedback;
  const rows=rank(s,{records,onFeedback:value=>{feedback=value}});
  assert.deepEqual(rows,[]);
  assert.equal(feedback.all.tested,20);
});
test('a prior correct answer cannot erase a later doubt or create a first attempt in a historical range',()=>{
  const s=sample();
  tag(s,4,1,1);tag(s,3,4,1);tag(s,1,5,1);
  finish(s,4,'2026-04-12');
  finish(s,4,'2026-12-04',[],[1]);
  finish(s,3,'2026-12-12');
  const plan=recommendationData(s,index)(subject,now,['2026-12-01','2026-12-07']);
  const old=rank(s,{plan}).find(r=>r.d.id==='p1');
  assert.equal(old.tests,0);assert.equal(old.checks.length,1);
  assert.equal(rank(s).find(r=>r.d.id==='p1').checks.length,0);
});

// Vary subject, exam, age and question position independently. The expected
// outcomes refer to visible practice opportunities, never to a numeric score.
const rotations={
  doubt(s,i,n){
    tag(s,i,n+1,0);finish(s,7,'2026-12-03',[],[n]);
    return top=>top.d.id==='p'+i&&top.checks[0].check==='doubt';
  },
  recovery(s,i,n){
    tag(s,i,n+1,0);finish(s,7,'2026-12-03',[n]);
    s.reviews=[{date:'2026-12-04',q:'p7#'+n,outcome:'정답'}];
    return top=>top.d.id==='p'+i&&top.checks[0].check==='retry';
  },
  urgent(s,i,n){
    tag(s,7,n+1,0);tag(s,i,n+2,0);tag(s,(i+1)%6,n+2,1);tag(s,7,n+2,1);
    finish(s,7,'2026-12-03',[n,n+1,n+2]);
    return top=>top.d.id==='p'+i&&top.priorityHits.length===1;
  },
  remaining(s,i,n){
    tag(s,7,n+1,0);tag(s,i,n+2,0);finish(s,7,'2026-12-03',[n,n+1]);
    const refs=Array.from({length:20},(_,k)=>({doc:'p'+i,number:k+1})).filter(q=>q.number!==n+2);
    s.worksheets=[sheet(refs,'2026-12-13')];
    return (top,rows)=>top.fresh===20&&practiceAlternatives(rows).slice(1,3).some(r=>r.d.id==='p'+i&&r.quick.length===1&&r.quick[0]===n+2);
  },
  gap(s,i,n){
    const titles=[i%5,(i+1)%5,(i+2)%5];
    for(const j of titles)tag(s,j,n+1,1);
    finish(s,7,'2026-12-03');
    return top=>titles.some(j=>top.d.id==='p'+j)&&top.gaps.length===1;
  },
  stretch(s,i,n){
    for(const k of [n+1,n+2])tag(s,i,k,2,{difficulty:'고난도'});
    finish(s,7,'2026-12-03');finish(s,6,'2026-12-03');
    return top=>top.d.id==='p'+i&&top.level==='stretch';
  },
  primary(s,i,n){
    tag(s,i,n+1,0);tag(s,(i+1)%6,n+2,1,{secondary:['t0']});finish(s,7,'2026-12-03',[n]);
    return top=>top.d.id==='p'+i&&top.directCount===1;
  },
  resolved(s,i,n){
    tag(s,i,n+1,0);tag(s,(i+1)%6,n+2,1);finish(s,7,'2026-12-03',[],[n]);
    tag(s,6,n+1,0);finish(s,6,'2026-12-05');
    return (top,rows)=>top.d.id==='p0'&&rows.every(r=>!r.checks.length);
  }
};
for(const [name,prepare] of Object.entries(rotations))test('ranking across 120 permutations · '+name,()=>{
  for(const area of ['행정법','행정학'])for(const exam of ['국가직','지방직']){
    for(let i=0;i<6;i++)for(let n=1;n<=20;n+=4){
      const s=sample(8,area,exam);
      tag(s,7,n,0);
      const satisfies=prepare(s,i,n),rows=rank(s);
      assert.ok(satisfies(rows[0],rows),[area,exam,i,n,rows[0]?.d.id].join(' / '));
    }
  }
});
