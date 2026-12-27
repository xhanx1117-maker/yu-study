import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewedCues} from '../src/recall-cues.js';
import {cueKey,masked,promptParts} from '../src/recall-prompt.js';
import {fingerprint,matchesEntry,searchText} from '../src/recall-source.js';
import {previewScore,topicIds} from '../src/recall-queue.js';

async function fixture(heading,front,context=''){
  const item={kind:'ox',heading,front,statement:front,subject:'행정학',verdict:'X',context,pages:[]};
  return Object.freeze({...item,id:await fingerprint(item)});
}
function withCue(t,item,cue){
  const k=cueKey(item);
  assert.ok(!reviewedCues.has(k));
  reviewedCues.set(k,cue);
  t.after(()=>reviewedCues.delete(k));
}

test('a checked subject appears in the question and search without rewriting the original',async t=>{
  const item=await fixture('추가경정예산','본예산과 별개로 작성한 예시 문장이다.');
  withCue(t,item,{text:'추가경정예산은'});
  const shown=promptParts(item);
  assert.equal(shown.text,'추가경정예산은 '+item.statement);
  assert.ok(shown.edited);
  assert.equal(shown.title,undefined);
  assert.equal(masked(item),shown.text);
  assert.ok(matchesEntry(item,searchText('추가경정예산은 본예산과')));
  assert.ok(matchesEntry(item,searchText(item.statement)));
  assert.equal(await fingerprint(item),item.id);
  const other=await fixture('다른 개념',item.statement);
  assert.equal(other.id,item.id);
  assert.equal(promptParts(other).text,item.statement);
  assert.equal(promptParts(other).title,'다른 개념');
  assert.equal(promptParts({...item,id:null}).text,item.statement);
  assert.equal(promptParts({...item,kind:'short'}).text,item.statement);
});

test('ambiguous choices keep the case and the condition on both sides of a card',async t=>{
  const item=await fixture('사례','두 사람이 참석했다.','갑과 을이 회의에 왔다.');
  withCue(t,item,{label:'회의 참석자',text:'이 사례에서는'});
  const p=promptParts(item);
  assert.equal(p.context,item.context);
  assert.equal(p.label,'회의 참석자');
  assert.equal(p.text,'이 사례에서는 두 사람이 참석했다.');
  assert.ok(matchesEntry(item,searchText('회의 참석자')));
  assert.ok(matchesEntry(item,searchText('갑과 을')));
  const single=await fixture('서로 다른 두 회의가 열렸다.','오전에 참석했다.');
  withCue(t,single,{label:'두 회의'});
  assert.equal(promptParts(single).context,single.heading);
  const compared=await fixture('비교','첫날과 같았다.');
  withCue(t,compared,{title:'회의의 참석 인원 비교'});
  assert.equal(promptParts(compared).title,'회의의 참석 인원 비교');
  assert.ok(promptParts(compared).framing);
});

test('corrections require the exact reviewed lead. An unfamiliar heading is never guessed',async t=>{
  const item=await fixture('회의 일정','오전에는 회의가 있었다.');
  withCue(t,item,{from:'오전에는',text:'회의 첫날 오전에는'});
  assert.equal(promptParts(item).text,'회의 첫날 오전에는 회의가 있었다.');
  const alternate=promptParts({...item,front:'오후에는 회의가 있었다.'});
  assert.equal(alternate.text,'오후에는 회의가 있었다.');
  assert.equal(alternate.title,item.heading);
  const full=await fixture('회의 일정','회의 일정은 두 차례 바뀌었다.');
  assert.equal(promptParts(full).title,'');
  assert.equal(masked({kind:'cloze',front:'[[두 명]]이 [[서울]]에서 만났다.'}),'(　　)이 (　　)에서 만났다.');
});

test('a compound, an object or a later reference does not supply the OX subject',async()=>{
  for(const text of ['결산서와 함께 표시되었다.','중간결산 옆에 표시되었다.','결산이월 옆에 표시되었다.',
    '결산을 가리키는 표식이다.','왼쪽에는 결산이 표시되었다.','결산 이월 옆에 표시되었다.',
    '결산란 옆에 표시되었다.','결산가 옆에 표시되었다.']){
    const item=await fixture('결산',text);
    const shown=promptParts(item);
    assert.equal(shown.title,'결산',text);
    assert.equal(shown.text,text);
    assert.deepEqual(promptParts({...item,verdict:'O',answer:2,reason:'other'}),shown);
    assert.equal(await fingerprint(item),item.id);
  }
});

test('a complete leading subject stays single across quotes and wrapped spacing',async()=>{
  for(const [heading,text] of [['결산','결산은 표시되었다.'],['결산','「결산」이 표시되었다.'],
    ['회의 일정','회의일정은 표시되었다.'],['회의 일정','회의\n일정은 표시되었다.'],
    ['결산','결산이란 표식이다.'],['표시','표시란 표식이다.'],
    ['표시','표시가 남아 있다.'],['표시','표시는 남아 있다.']]){
    const item=await fixture(heading,text,'본문');
    const p=promptParts(item);
    assert.equal(p.title,'',text);
    assert.equal(p.context,'본문');
    assert.equal(p.text,text);
  }
});

test('review data contains only presentation fields and well formed references',()=>{
  assert.ok(reviewedCues.size);
  for(const [key,cue] of reviewedCues){
    assert.match(key,/^[a-f0-9]{24}$/);
    assert.ok(cue.text||cue.title||cue.label);
    for(const [field,value] of Object.entries(cue)){
      assert.ok(['text','title','label','from'].includes(field));
      assert.equal(value,value.trim());
      assert.doesNotMatch(value,/\[\[|\]\]|<|>|정답|오답/u);
    }
  }
});

test('quick start and the list share one ordered set of cards across adjacent topics',()=>{
  const index={topics:new Map([['PA-128',['a','b']],['PA-145',['c','b']],['AL-68',['d']]])};
  assert.deepEqual(topicIds(index,new Set(['PA-145','PA-128'])),['c','b','a']);
  assert.deepEqual(topicIds(index,['PA-128','PA-145']),['a','b','c']);
  assert.deepEqual(topicIds(index,new Set(['PA-003'])),[]);
});

test('preview counts picks once and excludes opened answers, missing cards, cloze and short answers',()=>{
  const library=new Map([['one',{kind:'ox',verdict:'O'}],['two',{kind:'ox',verdict:'O'}],
    ['three',{kind:'ox',verdict:'X'}],['four',{kind:'short'}],['five',{kind:'cloze'}]]);
  const run={ids:[...library.keys(),'other'],responses:new Map([['one','O'],['two','X'],['three',null],['four',null],['five',null]])};
  const copy=structuredClone(run);
  assert.deepEqual(previewScore(run,library),{wrong:['two'],unsure:[],answered:2,skipped:1});
  assert.deepEqual(run,copy);
  assert.deepEqual(previewScore({ids:['three'],responses:new Map()},library),{wrong:[],unsure:[],answered:0,skipped:1});
});
