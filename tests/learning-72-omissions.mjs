import test from 'node:test';
import assert from 'node:assert/strict';
import {gradeDrafts,worksheetDraft,worksheetOmissions} from '../src/grade-drafts.js';
import {initial,validate} from '../src/model.js';
import {checkWorksheets,markWorksheet} from '../src/worksheet-model.js';
import {practiceInkSource} from '../src/ink-records.js';
import {blankPositions} from '../src/analysis-policy.js';

const detail=(choice,reason='')=>({choice,reason});
const blank=()=>({choice:0,keys:[4],doubt:false,manual:true,omitted:true});
const cache=()=>gradeDrafts(null,'isolated');
function sample(){
  const hash='b'.repeat(64),created=new Date().toISOString();
  const doc={id:'D',subject:'행정법',count:4,hash,created,title:'연습',type:'기출문제지'};
  const a={id:'A',created,confirmedAt:created,revision:'r1',confirmed:true,wrong:[1,2],uncertain:[3]};
  const b={...a,id:'B',revision:'r2',details:{2:detail(4)}};
  const rows=[blank(),{choice:1,keys:[3],doubt:true,blue:true,manual:true,pencil:true},
    {choice:5,keys:[5],doubt:true},{choice:2,keys:[2],doubt:false}];
  const w={id:hash,hash,created,title:'연습',attempts:[a,b],topicPractice:true,practiceRunId:'run',
    refs:rows.map((_,i)=>({doc:'D',number:i+1})),topicPicks:{attempt:a.id,rows},
    inkPaper:{hash,layout:{version:1,pages:1,targets:[],zones:[],sizes:[4,4,5,4]}}};
  const s={...initial(),worksheets:[w],documents:[doc],sessions:[],events:[],reviews:[],questions:[]};
  const check=()=>{validate(s);checkWorksheets([w],new Map([[doc.id,doc]]))};
  const edit=(id=a.id,c=cache())=>worksheetDraft(structuredClone(w),id,c);
  const save=e=>{
    e.prepareSave(s.worksheets);
    markWorksheet(s,w.id,e.previous.id,e.previous.revision,[...e.wrong],true,[...e.uncertain],undefined,e.details);
    e.saved();check();
  };
  check();
  return {s,w,a,b,rows,edit,save};
}

test('only proven choices are seeded, with the initial grade and all other rounds intact',()=>{
  for(const remove of [false,true]){
    const {s,w,a,b,edit,save}=sample();
    if(remove)a.details={1:detail(0,'단순 실수')};
    else delete w.inkPaper; // before first board opening
    const original=structuredClone(s),e=edit();
    assert.equal(e.dirty(),false);
    assert.deepEqual(e.details,{...a.details,2:detail(1),3:detail(5)});
    assert.deepEqual(edit('B').details,{2:detail(4)});
    assert.deepEqual(edit('new').details,{});
    assert.deepEqual(s,original);
    e.details[1]=detail(0,remove?'':'단순 실수');
    assert.ok(e.dirty());save(e);
    assert.deepEqual(a.parents,['r1']);
    assert.deepEqual(a.details,{...(remove?{}:{1:detail(0,'단순 실수')}),2:detail(1),3:detail(5)});
    assert.deepEqual(worksheetOmissions(w,a),[1]);
    assert.deepEqual([...blankPositions(w,a)],[]); // no legacy manual-key evidence for analysis
    assert.deepEqual(practiceInkSource(w,a,2).mark.keys,[3]);
    assert.equal(practiceInkSource(w,a,3).mark.doubt,true);
    assert.equal(practiceInkSource(w,a,4).mark.choice,2);
    const before=original.worksheets[0];
    assert.equal(a.confirmedAt,before.attempts[0].confirmedAt);
    assert.deepEqual([w.topicPicks,b,s.sessions,s.events,s.reviews],[before.topicPicks,before.attempts[1],[],[],[]]);
  }
});

test('an explicit empty zero stays clean and never borrows the earlier answer',()=>{
  const {w,a,edit,save}=sample();
  a.details={2:detail(0)};
  const e=edit();
  assert.equal(e.dirty(),false);
  assert.deepEqual(e.details[2],detail(0));
  e.details[1]=detail(0,'단순 실수');
  save(e);
  assert.equal(a.details[2],undefined);
  assert.equal(practiceInkSource(w,a,2).mark.choice,0);
  assert.equal(edit().dirty(),false);
});

test('a session draft can clear a flagged answer on its first edit without losing the other choice',()=>{
  const {s,w,a,edit,save}=sample();
  const map=new Map(),storage={getItem:k=>map.get(k),setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};
  const tab=()=>gradeDrafts(storage,'local'),c=tab(),before=structuredClone(s);
  const e=edit('A',c);
  e.details[3]=detail(0);e.remember();c.flushPending();
  assert.deepEqual(s,before);
  assert.equal(edit('B',tab()).dirty(),false);
  assert.equal(worksheetDraft({...w,hash:'changed'},'A',tab()).dirty(),false);
  const restored=edit('A',tab());
  assert.ok(restored.dirty());
  assert.deepEqual(restored.details[3],detail(0));
  save(restored);
  assert.equal(map.size,0);
  assert.deepEqual(a.details,{2:detail(1)});
  assert.deepEqual(a.uncertain,[3]);
  assert.deepEqual(practiceInkSource(w,a,3).mark,{choice:0,wrong:false,keys:[],doubt:true});
  assert.equal(edit().dirty(),false);
  assert.equal(edit().details[3],undefined);
});

test('do not seed revised, cleared, split, unrelated or contradictory answers',()=>{
  for(const change of [
    ({a})=>{a.parents=['old'];a.details={}},({a})=>{a.parents=['old']},
    ({a})=>{a.confirmed=false},({a})=>{a.gradedSubject='영어'},({w})=>{w.numbering='subjects-3-v1'},
    ({w})=>{w.topicPicks.attempt='B'},({w})=>{delete w.practiceRunId},({w})=>{delete w.topicPractice},
    ({a})=>{a.board=true},({a})=>{a.boardPicks={}},({rows})=>{rows[1].keys=[1]},
    ({rows})=>{rows[1].keys=[2,2]},({rows})=>{rows[1].choice=5},({rows})=>{rows[1].keys=[5]},
    ({rows})=>{rows[1]=blank()},({rows})=>{rows.pop()}
  ]){
    const data=sample();change(data);
    assert.equal(data.edit().details[2],undefined,String(change));
  }
  const {a,edit,rows}=sample();
  rows[2].doubt=false;
  for(const choice of [0,4]){
    a.details={2:detail(choice,'시간 부족')};
    assert.deepEqual(edit().details,a.details);
    assert.equal(edit().dirty(),false);
  }
});

test('a stale source, owner, key or revision fails before modifying the live comparison',()=>{
  for(const change of [
    ({w})=>{w.hash='new'},({w})=>{w.practiceRunId='different'},({w})=>{w.topicPicks.attempt='B'},
    ({w})=>{w.refs[1].number=3},({w})=>{w.refs[1].doc='E'},({rows})=>{rows[1].keys=[4]},
    ({rows})=>{rows[1].choice=2},({a})=>{a.revision='changed'},({a})=>{a.details={2:detail(4)}}
  ]){
    const data=sample(),e=data.edit();
    e.details[2]=detail(0);change(data);
    const live=structuredClone(data.s);
    assert.throws(()=>data.save(e),/다시 여세요/,String(change));
    assert.deepEqual(data.s,live);
  }
});

test('correct only one printed blank, even for repeated questions or the same source number',()=>{
  const {w,a,rows}=sample();
  w.refs=[{doc:'D',number:1,occurrence:'one'},{doc:'D',number:1,occurrence:'two'},{doc:'E',number:1},w.refs[3]];
  a.wrong=[1,2,3];delete a.uncertain;
  rows[1]=blank();rows[2]=blank();
  for(const choice of [0,-1,1.5,'2',5,6,10,undefined]){
    a.details={1:detail(0,'시간 부족'),2:detail(choice),3:detail(5)};
    assert.deepEqual(worksheetOmissions(w,a),[1,2]);
  }
  a.details[2]=detail(3);
  assert.deepEqual(worksheetOmissions(w,a),[1]);
  assert.deepEqual(worksheetOmissions(w,{...a,id:'other'}),[]);
  assert.deepEqual(worksheetOmissions(w,{...a,confirmed:false}),[]);
});

test('board and split results use their own printed positions, even with an earlier revision',()=>{
  const w={numbering:'subjects-3-v1',refs:Array(40).fill(null),inkPaper:{layout:{sizes:Array(40).fill(4)}}};
  const a={id:'E',confirmed:true,board:true,gradedSubject:'영어',wrong:[21,22],parents:['earlier'],
    boardPicks:{21:blank(),22:blank()},details:{21:detail(3),22:detail(0,'단순 실수')}};
  const ko={...a,id:'K',gradedSubject:'국어',wrong:[1],boardPicks:{1:blank()},details:{}};
  assert.deepEqual(worksheetOmissions(w,a),[22]);
  assert.deepEqual(worksheetOmissions(w,ko),[1]);
  assert.deepEqual(worksheetOmissions(w,{...a,wrong:[1,21,22],boardPicks:{...a.boardPicks,1:blank()}}),[22]);
});
