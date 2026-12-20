import test from 'node:test';
import assert from 'node:assert/strict';
import {initial} from '../src/model.js';
import {nextPapers} from '../src/next-paper.js';
import {recommendationData} from '../src/recommendation-focus.js';

const now=new Date('2026-12-12T04:00:00Z');
const subject='행정법',index={paperFor:()=>null,notesFor:()=>new Map()};
function sample(){
  const s=initial(),titles=['국가배상 특례','제3자','다른 주제'];
  s.books=[{id:'book',subject,title:'교재',themes:titles.map((title,i)=>({id:'t'+i,number:i+1,title}))}];
  for(const [id,year,themes] of [['solved',2026,'00112'],['wide',2016,'2222222222'],['priority',2024,'01'],
    ['secondary',2025,''],['repeat',2023,'0000'],['older',2018,'01']]){
    const title=year+' 국가직 9급 행정법',session='trial-'+id;
    s.documents.push({id,year,heldYear:year,session,hash:id,exam:'국가직',grade:'9급',title,count:20,subject,type:'기출문제지'});
    for(let n=1;n<=20;n++)s.questions.push({id:id+'#'+n,doc:id,number:n,theme:n<=themes.length?'t'+themes[n-1]:null,
      secondary:id==='secondary'?['t0','t1']:[],status:'미복습',concept:id==='solved'&&n<3?'서로 다른 개념 '+n:''});
  }
  const date='2026-12-11',session='trial-solved';
  s.sessions=[{id:session,doc:'solved',date,grading:{confirmed:true,wrong:[1,2,3,4,5],total:20,updated:date}}];
  s.events=[1,2,3,4,5].map(number=>({id:'w'+number,q:'solved#'+number,number,date,session}));
  return s;
}
function rank(s,options={}){
  return nextPapers(s,{subject},s.documents,new Set(s.documents.map(d=>d.hash)),index,{now,...options});
}

test('two direct priority themes outrank ten ordinary questions and multiple incidental themes',()=>{
  const s=sample(),copy=JSON.stringify(s),rows=rank(s);
  assert.equal(rows[0].d.id,'priority');
  assert.equal(rows[0].priorityTotal,2);
  assert.equal(rows[0].priorityHits.length,2);
  assert.equal(rows[0].checkLaw,false);
  const repeat=rows.find(r=>r.d.id==='repeat');
  assert.equal(repeat.priorityHits.length,1);
  assert.equal(repeat.matches,4);
  assert.equal(repeat.links[0].pending,2);
  const wide=rows.find(r=>r.d.id==='wide');
  assert.equal(wide.matches,10);
  assert.equal(wide.directCount,1);
  assert.equal(wide.checkLaw,true);
  assert.equal(rows.find(r=>r.d.id==='secondary').priorityHits.length,0);
  assert.equal(JSON.stringify(s),copy);
});

test('closed priorities are not promoted, focused and hidden exclusions remain strict',()=>{
  const s=sample();
  s.reviews=[1,2].map(n=>({id:'r'+n,q:'solved#'+n,date:'2026-12-12',outcome:'정답'}));
  const plan=recommendationData(s,index)(subject,now);
  s.documents.find(d=>d.id==='priority').libraryHidden=true;
  const rows=rank(s);
  assert.equal(rows[0].d.id,'older');
  assert.equal(rows[0].priorityTotal,1);
  const specific=rank(s,{plan,focusKey:plan.ranked.find(t=>t.theme==='t2').key});
  assert.deepEqual(specific.map(r=>r.d.id),['wide']);
  assert.equal(specific[0].priorityTotal,0);
});

test('the same fresh evidence changes automatic priority but keeps explicit training choices available',()=>{
  const s=sample();
  const before=rank(s).find(r=>r.d.id==='repeat');
  assert.equal(before.priorityHits[0].status,'최근 취약');
  const sheet={id:'short',refs:[1,2,3].map(number=>({doc:'older',number})),attempts:[
    {id:'attempt',confirmed:true,wrong:[],uncertain:[],date:'2026-12-12',updated:'2026-12-12'}]};
  // Supply three fresh, unambiguous primary matches for t0.
  for(const r of sheet.refs)s.questions.find(q=>q.id===r.doc+'#'+r.number).theme='t0';
  s.worksheets=[sheet];
  const plan=recommendationData(s,index)(subject,now);
  assert.equal(plan.trends.get('t0')?.status,'회복 중');
  const after=rank(s,{plan}).find(r=>r.d.id==='repeat');
  assert.equal(after.priorityHits.length,0);
  assert.match(after.links[0].trend,/회복 중/);
  assert.ok(after.score<before.score);
  const focusKey=plan.ranked.find(t=>t.theme==='t0').key;
  const manual=rank(s,{plan,focusKey}).find(r=>r.d.id==='repeat');
  assert.ok(manual.matches);
  assert.ok(manual.score>after.score);
});
