import test from 'node:test';
import assert from 'node:assert/strict';
import {oxOptions} from '../src/ox-model.js';
import {recallEligible} from '../src/recall-eligibility.js';
import {newDeck,subjects,validateDeck} from '../src/recall-model.js';
import {
  recallTopics,originalParts,signals,fingerprint,buildCandidates,buildLibrary,
  addCards,preferredSource,scopeTopics,matchesEntry
} from '../src/recall-source.js';
import {filtered,listView,queueIds,recallIndex,studyChoices} from '../src/recall-queue.js';
import {pilotCards} from '../src/recall-pilots.js';
import {guideFocus} from '../src/guide-focus.js';
import {guideBooks,revisedGuideHash,numberedLawHash} from '../src/guide-editions.js';

const [law,admin]=subjects,doc={id:'sheet',hash:'a'.repeat(64),count:25,subject:law,title:'2026 합성 시험지'};
const date='2026-11-30',topics=recallTopics({books:[]});
function question(negative=true){
  const choices=['회의는 오전에 시작되었다.','참석자는 총 일곱 명이었다.','발표자가 두 명이었다.','서기가 회의록을 남겼다.'];
  return {doc,number:25,parts:['','회의에 대한 설명으로 '+(negative?'옳지 않은':'옳은')+' 것은?','',...choices],
    answer:{answer:'2',status:'공개 정답'},notes:[{kind:'explanation',personalExplanation:true,subjects:[law],checkedAt:date,
      sources:['회의록'],answer:'2',law:{status:'검토 완료',checkedAt:date,current:'회의록 확인',atExam:'기록 대조'},
      options:choices.map((_,i)=>({number:i+1,ox:negative===(i===1)?'X':'O',reason:'기록 확인 '+i}))}]};
}
const raw=()=>oxOptions(question()).items.map(x=>({...x,pages:[topics.get('AL-68')]}));
const noHistory=()=>({priority:0,labels:[]});
const build=(items,history=noHistory)=>buildCandidates(items,history);

test('original panel requires the precise question, option, source and reviewed answer',async()=>{
  const row=question(),cards=await build(raw());
  for(const c of cards.values()){
    const full=originalParts(row,c);
    assert.equal(full.stem,row.parts[1]);
    assert.deepEqual(full.choices,row.parts.slice(3));
    assert.equal(full.choices[c.ref.option-1],c.statement);
    for(const key of ['doc','hash','number','option']){
      const ref={...c.ref,[key]:key==='number'||key==='option'?99:'changed'};
      assert.equal(originalParts(row,{...c,ref}),undefined);
    }
    for(const key of ['subject','reason','statement','context','heading','verdict','answer'])
      assert.equal(originalParts(row,{...c,[key]:'changed'}),undefined);
    assert.equal(originalParts(undefined,c),undefined);
  }
  assert.equal(cards.size,4);
});

test('binary answers use the reviewed OX of each option, including a negative stem and a 25th item',async()=>{
  for(const negative of [true,false]){
    const q=question(negative);q.notes[0].options.reverse();
    const items=oxOptions(q).items;
    assert.equal(items.length,4);
    const picked=items.find(x=>x.ref.option===2);
    assert.equal(picked.verdict,negative?'X':'O');
    assert.equal(picked.statement,q.parts[4]);
    assert.equal((await build(items)).size,4);
    q.notes[0].options[0].ox=picked.verdict;
    assert.equal(oxOptions(q).items.length,0);
  }
  for(const change of [
    q=>q.answer.answer='1',q=>q.parts[1]='다음 중 옳은 것은?',
    q=>q.parts[1]='회의에 대한 설명 중 옳은 것을 모두 고른 것은?',
    q=>q.notes[0].law.current='현행법에서는 정답이 바뀌었다.',
    q=>q.notes[0].sourceParts=[...q.parts].reverse(),
    q=>q.notes[0].editedByUser=true,q=>q.notes[0].options[0].reason=''
  ]){
    const q=question();change(q);assert.equal(oxOptions(q).items.length,0);
  }
});

test('no exam-only verdicts, older agency assignments, broken OCR or a second stem in the sentence',()=>{
  const x=raw()[0];
  assert.ok(recallEligible(x));
  for(const current of [
    '2014년 당시의 판단을 현재 법에 그대로 옮길 수 없다.',
    '제도가 2017년 신설되었다.', '출제 후 다른 별표로 넘어갔다.',
    '당시 규정은 20명, 현행 조문은 30명을 정한다.',
    '2013년 출제 내용이다. 현행 조문에 주의한다.'
  ])assert.equal(recallEligible(x,{law:{current}}),false);
  assert.equal(recallEligible({...x,subject:admin,statement:'기획재정부장관은 회의를 소집한다.'}),false);
  assert.equal(recallEligible({...x,subject:admin,heading:'2014년 현재 우리나라의 중앙인사기관'}),false);
  assert.equal(recallEligible({...x,subject:admin,statement:'국가정보화 기본법상 의무다.'}),false);
  assert.equal(recallEligible({...x,statement:x.statement+' ※ 다음 사례에서 고르시오. (판례에 의함)'}),false);
  assert.equal(recallEligible({...x,reason:'판독 □ 불가'}),false);
  assert.equal(recallEligible({...x,statement:'이 사례에서 감사했다.'}),false);
  assert.equal(recallEligible({...x,statement:'이 사례에서 감사했다.',context:'위원들은 회의 당일 감사에 나섰다.'}),true);
});

test('keep one statement across different copies, precise source selected, conflicts or stale verdicts suppressed',async()=>{
  const x=raw()[0],copy={...x,statement:'   '+x.statement,ref:{...x.ref,doc:'copy'}};
  assert.equal(await fingerprint(x),await fingerprint(copy));
  const candidates=await build([x,copy],e=>e===copy?{priority:3,labels:['내 오답 선지']}:noHistory());
  assert.equal(candidates.size,1);
  const item=[...candidates.values()][0];
  assert.equal(item.ref.doc,'copy');
  const chosen=preferredSource(item,x.ref);
  assert.equal(chosen.ref.doc,'sheet');
  const {next,added}=addCards(newDeck(),[chosen,item]);
  assert.equal(added,1);assert.equal(addCards(next,[item]).added,0);
  validateDeck({...next,revision:'valid'});
  assert.equal(buildLibrary(next,candidates,topics).get(item.id).ref.doc,'sheet');
  assert.equal((await build([x,{...copy,verdict:'X'}])).size,0);
  const changed=await build([{...x,verdict:'X'}]);
  const lib=buildLibrary(next,changed,topics);
  assert.ok(!lib.has(item.id));
  const ix=recallIndex(next,lib,subjects);
  assert.deepEqual(ix.held,[item.id]);assert.deepEqual(ix.mine,[]);
  assert.equal(queueIds({library:lib,index:ix,deck:next},'today',[],'').length,0);
});

test('recommendations distinguish missing answers, chosen distractors, △ questions, OX misses and bookmarks',async()=>{
  const items=raw(),ref=items[0].ref;
  const state={documents:[doc],sessions:[{doc:doc.id,grading:{confirmed:true,wrong:[25],details:{},uncertain:[25]}},
    {doc:doc.id,grading:{confirmed:false,wrong:[25],details:{25:{choice:4}}}}],worksheets:[]};
  const flag=signals(state,law);
  for(const x of items)assert.deepEqual(flag(x).labels,['△ 문항']);
  state.sessions[0].grading.details[25]={choice:1};
  state.worksheets.push({refs:[{doc:doc.id,number:25}],attempts:[{confirmed:true,wrong:[1],details:{1:{choice:1}}}]});
  state.oxPapers=[{subject:law,graded:'2026-11-12',wrong:[1],refs:[items[2].ref]}];
  state.oxMarks=[{...items[3].ref,keep:true,updated:date}];
  const score=signals(state,law);
  assert.deepEqual(items.map(x=>score(x).priority),[5,1,4,2]);
  assert.equal(score(items[0]).labels[0],'반복 오답 2회');
  assert.equal(score({...items[0],ref:{...ref,hash:'b'.repeat(64)}}).priority,1);
  const candidates=await build(items,score);
  const library=buildLibrary(newDeck(),candidates,topics);
  const index=recallIndex(newDeck(),library,subjects);
  assert.deepEqual(index.suggest.map(id=>library.get(id).ref.option),[1,3,4,2]);
  assert.equal(index.mine.length,0);
});

test('multi-theme selection deduplicates one option, no representative fallback, preview mutates nothing',async()=>{
  const [x,y,z]=raw();x.pages.push(topics.get('AL-31'));y.pages=[];y.topic=topics.get('AL-68');
  z.pages=[topics.get('PA-145')];
  assert.deepEqual(scopeTopics(y),[]);assert.deepEqual(scopeTopics(z),[]);
  const candidates=await build([x,y,z]),d=newDeck(),library=buildLibrary(d,candidates,topics);
  const index=recallIndex(d,library,subjects),ctx={index,library,deck:d};
  const v=listView('topics',law,['AL-31','AL-68']);v.kind='ox';
  const ids=filtered(ctx,v);
  assert.equal(ids.length,1);
  assert.equal(ids[0],await fingerprint(x));
  assert.ok(matchesEntry(library.get(ids[0]),'회의는오전'));
  assert.deepEqual(studyChoices(ctx,ids).fresh,ids);
  assert.deepEqual(queueIds(ctx,'preview',ids,law),ids);
  assert.deepEqual(queueIds(ctx,'due',ids,law),[]);
  assert.deepEqual(d,newDeck());
});

test('card search handles numeric paper keys, unrelated rows, cases and exact topic labels',async()=>{
  const items=raw();
  items[2].context='담당자가 보관한 기록';
  const candidates=await build(items);
  const index=recallIndex(newDeck(),candidates,subjects);
  const v=listView('all',law);
  const find=query=>{v.query=query;return filtered({index,library:candidates},v)};
  assert.deepEqual(find('없는 검색어'),[]);
  assert.deepEqual(find('보관한 기록'),[await fingerprint(items[2])]);
  assert.deepEqual(find('회의 록을 남겼다'),[await fingerprint(items[3])]);
  assert.equal(find('68 행정심판').length,4);
  const ox={...candidates.values().next().value,answer:759,source:'',reason:''};
  assert.equal(matchesEntry(ox,'759'),false);
  assert.equal(matchesEntry({...ox,kind:'short',answer:'759'},'759'),true);
});

test('pilot cards and manual cards use the correct local topic, page, edition and answer form',async()=>{
  assert.equal(topics.size,252);
  const library=buildLibrary(newDeck(),new Map(),topics);
  assert.equal(library.size,16);
  for(const s of subjects)for(const kind of ['short','cloze'])
    assert.equal(pilotCards.filter(c=>c.kind===kind&&c.subject===s).length,4);
  for(const item of library.values()){
    const [page]=item.pages,choice={recallLine:item.line};
    assert.equal(page.id,item.topic);assert.equal(page.subject,item.subject);
    assert.ok(page.start>=topics.get(item.topic).start&&page.start<=topics.get(item.topic).end);
    for(const hash of [guideBooks[item.subject].hash,revisedGuideHash[item.subject],...(item.subject===law?[numberedLawHash]:[])]){
      assert.ok((await guideFocus(hash,page,item.pages,choice))?.pages.get(page.start)?.length);
      assert.equal(await guideFocus(hash,{...page,start:page.start+1},item.pages,choice),undefined);
    }
    assert.equal(await guideFocus(revisedGuideHash[item.subject===law?admin:law],page,item.pages,choice),undefined);
    assert.equal(await guideFocus('a'.repeat(64),page,item.pages,choice),undefined);
  }
  const mine={...pilotCards[0],id:'mine-example',priority:0};
  const userView=buildLibrary({cards:[mine]},new Map(),topics).get(mine.id);
  assert.equal(userView.line,undefined);assert.equal(userView.pages[0].id,mine.topic);
});
