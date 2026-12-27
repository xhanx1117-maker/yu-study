import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {b5ByCode} from '../src/b5-types.js';
import {gradedKorean,koreanRoute} from '../src/korean-lesson.js';
import {readings} from '../src/korean-lesson-cues.js';
import {stepEvidence} from '../src/step-evidence.js';
import {guideSteps} from '../src/guide-focus.js';
import * as table from '../src/guide-steps.js';
import editions from '../src/lesson-start-index.js';
import index from '../src/step-evidence-index.js';

const codes=['L05','L06','L07','A04'];
const mark={choice:1,keys:[2],wrong:true};
function fixture(){
  const q={number:1,answer:'2',b5:['L06'],prompt:'초록 표를 받았다. 명단에 있으면 입장한다. 입장을 보장하려면 무엇을 더해야 하는가?',
    choices:['명단에 있으면 초록 표를 받는다.','초록 표를 받으면 명단에 있다.','입장하면 명단에 있다.','명단에 없으면 대기한다.']};
  const steps=['입장 직전에 명단에 있어야 규칙을 쓸 수 있다.','이미 받은 표에서 명단으로 가는 조건을 찾는다.','표를 받았으므로 명단에 있고, 따라서 입장한다.'];
  const doc={id:'sample',subject:'국어',count:1,practicePaper:{subject:'국어',questions:[q]},
    practiceLessons:{cards:[{number:1,answer:'2',steps}]}};
  return {doc,number:1,answer:{answer:q.answer,status:'창작 모의고사 정답'}};
}

test('a matching key and an actual choice are required, including correct and doubtful submissions',()=>{
  const row=fixture(),before=structuredClone(row);
  assert.equal(gradedKorean(row,mark),true);
  assert.equal(gradedKorean(row,{...mark,doubt:true}),true);
  assert.equal(gradedKorean(row,{...mark,choice:2,wrong:false}),true);
  for(const m of [undefined,{},...[
    {choice:0},{choice:5},{choice:'1'},{keys:[]},{keys:[1]},{keys:[2,3]},{keys:undefined},{keys:{0:2,length:1}},
    {wrong:false},{omitted:true}
  ].map(change=>({...mark,...change}))])assert.equal(gradedKorean(row,m),false);
  for(const mutate of [
    r=>r.doc.subject='영어',r=>r.doc.practicePaper.subject='영어',r=>r.doc.deleted=true,
    r=>r.doc.practiceLessons=null,r=>r.doc.practiceLessons.cards[0].answer='1',
    r=>r.doc.practiceLessons.cards[0].number=2,r=>r.doc.practicePaper.questions[0].number=2,
    r=>r.answer.status='직접 확인',r=>r.answer.answer='1',r=>r.keyHint='확인',r=>r.warning='확인'
  ]){
    const bad=fixture();mutate(bad);assert.equal(gradedKorean(bad,mark),false);
  }
  assert.deepEqual(row,before);
});

test('original reader checks the exact round, its document and its confirmed grade',()=>{
  const row=fixture(),grading={total:1,confirmed:true,wrong:[1],details:{1:{choice:1,state:'오답'}}};
  const a={id:'a',doc:'sample',grading},b={id:'b',doc:'sample',grading:{...grading,confirmed:false}};
  const archive={sessions:[a,b]},before=structuredClone(archive);
  assert.equal(gradedKorean(row,undefined,archive,'a'),true);
  for(const id of ['b','unknown'])assert.equal(gradedKorean(row,mark,archive,id),false);
  for(const other of [{...a,doc:'other'},{...a,kind:'worksheet'},...[
    {total:2},{wrong:[]},{details:{}},{details:{1:{choice:0,state:'오답'}}},{details:{1:{choice:2,state:'오답'}}}
  ].map(g=>({...a,grading:{...grading,...g}}))])
    assert.equal(gradedKorean(row,undefined,{sessions:[other]},'a'),false);
  assert.deepEqual(archive,before);
});

test('synthetic premise question uses all three verified steps, never just the round, number or topic',async()=>{
  const row=fixture(),q=row.doc.practicePaper.questions[0],{steps}=row.doc.practiceLessons.cards[0];
  const digest=createHash('sha256').update(JSON.stringify([q.prompt,q.choices,q.answer,false,steps])).digest('hex').slice(0,32);
  const clause='명단에 있으면 입장한다.',at=q.prompt.indexOf(clause);
  const spans=[[[0,at,at+clause.length]],[[0,0,4]],[[2,0,q.choices[1].length]]];
  const load=async()=>({default:{[digest]:spans}});
  const guide=await stepEvidence(q,steps,load),topic=b5ByCode.get('L06');
  const mock={...table,links:{[digest]:table.stages.L06.map(i=>[i])}};
  const before=structuredClone({guide,steps,q});
  const route=koreanRoute(topic,guide,undefined,mock);
  assert.equal(q.prompt.slice(...guide.spans[0][0].slice(1)),clause);
  assert.match(route.first,/결론/);assert.match(route.stop,/가정/);
  assert.equal(await stepEvidence(q,steps),null);
  for(const altered of [{prompt:q.prompt+'!'},{answer:'1'},{choices:q.choices.toReversed()},{inline:true}])
    assert.equal(await stepEvidence({...q,...altered},steps,load),null);
  assert.equal(await stepEvidence(q,steps.toReversed(),load),null);
  assert.equal(koreanRoute(topic,guide,['L02','different'],mock),undefined);
  assert.equal(koreanRoute(topic,guide,undefined,{...mock,links:{[digest]:mock.links[digest].toReversed()}}),undefined);
  for(const bad of [null,[],[table.stages.E01[0]],[table.stages.L05[1]],[999999]]){
    const links={[digest]:[mock.links[digest][0],bad,mock.links[digest][2]]};
    assert.equal(koreanRoute(topic,guide,undefined,{...mock,links}),undefined);
  }
  assert.equal(koreanRoute(topic,guide,undefined,table),undefined);
  assert.deepEqual({guide,steps,q},before);
});

test('published cues have matching evidence, topic, page and distinct stopping criteria',()=>{
  const stops=new Set();
  for(const [key,[code,first,stop]] of readings){
    const topic=b5ByCode.get(code),guide={key,spans:index[key]},edition=editions[key];
    assert.equal(edition[0],code);
    const original=structuredClone({guide,edition,lines:guideSteps(key,guide.spans.length,table)});
    assert.equal(original.lines.length,3);
    assert.ok(original.lines.some(lines=>lines.some(([id,page])=>id===topic.id&&page===topic.page)));
    assert.deepEqual(koreanRoute(topic,guide,edition,table),{first,stop});
    assert.doesNotMatch(first+stop,/[①②③④]|정답은|[1-4]번 선지/);
    assert.ok(first.trim()&&stop.trim()&&!stops.has(stop));stops.add(stop);
    for(const other of [undefined,b5ByCode.get('E01'),{...topic,enabled:false},{...topic,id:'b5-K01'}])
      assert.equal(koreanRoute(other,guide,edition,table),undefined);
    assert.equal(koreanRoute(topic,guide,undefined,table),undefined);
    assert.equal(koreanRoute(topic,guide,edition,null),undefined);
    assert.equal(koreanRoute(topic,{key,spans:[]},edition,table),undefined);
    assert.deepEqual({guide,edition,lines:guideSteps(key,guide.spans.length,table)},original);
  }
});

test('a mixed or partial guide link cannot silently become a primary method',()=>{
  const counts={},targets=new Set(),enabled=new Set();
  for(const code of codes){
    const topic=b5ByCode.get(code);counts[code]=[0,0];
    for(const [key,spans] of Object.entries(index)){
      const guide={key,spans},lines=guideSteps(key,spans.length,table);
      if(lines.flat().some(line=>line[0]===topic.id))targets.add(key);
      if(!koreanRoute(topic,guide,editions[key],table))continue;
      assert.ok(targets.has(key)&&!enabled.has(key));enabled.add(key);
      counts[code][readings.has(key)?0:1]++;
      if(!readings.has(key)){
        assert.equal(editions[key],undefined);
        assert.deepEqual(table.links[key],table.stages[code].map(i=>[i]));
      }
    }
  }
  assert.deepEqual(counts,{L05:[1,1],L06:[4,3],L07:[4,0],A04:[3,3]});
  assert.equal(targets.size-enabled.size,21);
});
