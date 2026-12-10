import {test} from 'node:test';
import assert from 'node:assert/strict';
import {packageItems,boundExplanation,replacementKeys,retiredNotes,comparisonDate,sharedDirectionFrom} from '../src/personal-model.js';
import {checkRetirements,mergeRetirements} from '../src/personal-sync.js';

const parts=['지문','부적절한 표현은?','','바른 표현','틀린 표현','','',''];
const source={id:'q',paperId:'p',number:1,subject:'국어',form:'가',parts,answer:'2',answerStatus:'공개 정답'};
const row={kind:'explanation',questionIds:['q'],paperId:'p',number:1,subject:'국어',form:'가',sourceParts:parts,answer:'2',title:'표현 대조',body:'문맥과의 관계',
  options:[{number:1,ox:'O',reason:'지문의 기준을 충족한다.'},{number:2,ox:'X',reason:'지문의 조건과 반대이다.'}],sources:['시험지 지문'],checkedAt:'2026-12-01',asOf:comparisonDate};

test('add-only supplements retain their review date and reject inconsistent dates',()=>{
  const item={...row,asOf:'2026-12-02',checkedAt:'2026-12-02',onlyIfMissing:true};
  const batch={format:'yu-study-personal-explanations',version:1,items:[item],asOf:item.asOf};
  assert.equal(boundExplanation(packageItems(batch)[0],source).asOf,item.asOf);
  assert.throws(()=>packageItems({...batch,asOf:comparisonDate}));
  assert.throws(()=>boundExplanation({...item,checkedAt:'2026-12-01'},source));
});
test('an underline blank requires the printed region, exact source and final key before import',()=>{
  const parts=['정의','밑줄 친 부분에 들어갈 단어는?','','첫째','둘째','셋째','넷째'];
  const s={...source,parts,answerSource:'정답표',sourceFileHash:'c'.repeat(64),answerPdfHash:'d'.repeat(64),
    answerStatus:'검토 필요',warnings:['NO_EMPHASIS'],hasMatchedOriginals:true};
  const n={...row,sourceParts:parts,sourceFileHash:s.sourceFileHash,answerPdfHash:s.answerPdfHash,
    onlyIfMissing:true,originalReviewed:true,answerReviewed:true,originalRegions:[{page:1,x:0,y:0,w:1,h:.3}],
    options:parts.slice(3).map((text,i)=>({number:i+1,ox:i===1?'O':'X',reason:text+' 근거'}))};
  assert.ok(boundExplanation(n,s).answerComparison);
  for(const patch of [{originalRegions:[]},{onlyIfMissing:false},{originalReviewed:false},{answerPdfHash:'e'.repeat(64)}]){
    assert.throws(()=>boundExplanation({...n,...patch},s));
  }
  assert.throws(()=>boundExplanation(n,{...s,hasMatchedOriginals:false}));
  assert.throws(()=>boundExplanation(n,{...s,warnings:['NO_EMPHASIS','NO_STEM']}));
});

test('personal replacement binds the original, key, all choices and fixed comparison date',()=>{
  assert.equal(packageItems({format:'yu-study-personal-explanations',version:1,items:[row],asOf:comparisonDate}).length,1);
  assert.throws(()=>packageItems({format:'yu-study-response',version:1,items:[row],asOf:comparisonDate}));
  const accepted=boundExplanation(row,source);
  assert.equal(accepted.answer,'2');assert.equal(accepted.options[1].ox,'X');assert.equal(accepted.checkedAt,'2026-12-01');
  for(const override of [{asOf:'2026-12-01'},{questionIds:['other']},{form:'나'},{answer:'1'},{options:row.options.slice(0,1)},{sourceParts:parts.toReversed()},{sources:[]}]){
    assert.throws(()=>boundExplanation({...row,...override},source));
  }
  assert.throws(()=>boundExplanation(row,{...source,answerStatus:'가답안'}));
  assert.throws(()=>boundExplanation(row,{...source,crosscheck:'불일치'}));
});
test('an older merged backup cannot resurrect a replaced explanation; divergent edits survive',()=>{
  const newer='a'.repeat(64),old={id:'old',revision:'r1',kind:'explanation'};
  const marker={id:'job',at:'2026-11-30T12:00:00Z',added:[{id:newer,revision:newer}],notes:[{id:old.id,revision:old.revision}],documents:[]};
  checkRetirements([marker]);
  for(const rev of ['r1','edited']){
    const s={studyNotes:[{...old,revision:rev},{id:newer,revision:newer,personalExplanation:true,kind:'explanation',created:marker.at}],personalRetirements:[marker]};
    mergeRetirements(s,{},new Map());assert.equal(s.studyNotes.some(n=>n.id===old.id),rev==='edited');
  }
});

test('inline numbered choices require original PDF and answer sheet review to clear recognized extraction warnings',()=>{
  const printed=['① 첫 ② 둘','부적절한 표현은?','','','','','',''];
  const inline={...source,parts:printed,answerStatus:'검토 필요',warnings:['FEW_CHOICES','ANSWER_RANGE'],answerSource:'정답표',sourceFileHash:'paper',answerPdfHash:'key',hasMatchedOriginals:true,originalRequired:true};
  const checked={...row,sourceParts:printed,originalReviewed:true,answerReviewed:true,sourceFileHash:'paper',answerPdfHash:'key'};
  assert.deepEqual(boundExplanation(checked,inline).answerComparison,{sourceFileHash:'paper',answerPdfHash:'key',checkedAt:row.checkedAt});
  for(const override of [{hasMatchedOriginals:false},{warnings:['ANSWER_CONFLICT']},{answerSource:'가답안'},{parts:parts}]){
    assert.throws(()=>boundExplanation(checked,{...inline,...override}));
  }
  assert.throws(()=>boundExplanation({...checked,options:[row.options[0]]},inline));
});
test('manual crop order and independent final answers are required for local-only papers',()=>{
  const local={...source,parts:undefined,text:'질문 ① 첫 선지 ② 둘째 선지',answerStatus:'공식 최종 정답',sourceFileHash:'file'};
  const item={...row,sourceParts:undefined,sourceText:local.text,sourceChoices:['첫 선지','둘째 선지'],sourceFileHash:'file'};
  assert.ok(boundExplanation(item,local).personalExplanation);
  assert.throws(()=>boundExplanation({...item,sourceChoices:item.sourceChoices.toReversed()},local));
  assert.throws(()=>boundExplanation(item,{...local,answerStatus:'사용자 입력'}));
});

test('a shared printed direction can explain an otherwise empty bank stem only with matching originals and choices',()=>{
  const previous={number:4,parts:['', '④ 이전 선지 ※ 우리말을 영어로 잘못 옮긴 것을 고르시오. [문 5. ～ 문 6.]']};
  const direction=sharedDirectionFrom(previous,5);
  assert.equal(direction.text,'우리말을 영어로 잘못 옮긴 것을 고르시오.');
  const rangeFirst={number:5,parts:['grasp ※ [문 6. ～ 문 7.] '+direction.text]};
  assert.deepEqual(sharedDirectionFrom(rangeFirst,7),{first:6,last:7,text:direction.text});
  assert.equal(sharedDirectionFrom(rangeFirst,8),null);
  for(const part of ['※ [문 6. ～ 문 7.]','※ 두 지시문 [문 6. ～ 문 7.] 서로 다름']){
    assert.equal(sharedDirectionFrom({...rangeFirst,parts:[part]},6),null);
  }
  assert.equal(sharedDirectionFrom(previous,7),null);
  assert.equal(sharedDirectionFrom({...previous,number:3},5),null);
  const printed=['','','','첫째 번역','둘째 번역'];
  const imported={...source,number:5,parts:printed,answerStatus:'검토 필요',answerSource:'정답표',warnings:['NO_STEM'],
    hasMatchedOriginals:true,sourceFileHash:'paper',answerPdfHash:'key',sharedDirection:direction};
  const header={page:1,x:0,y:.2,w:.45,h:.03},question={page:1,x:0,y:.225,w:.45,h:.3};
  const proved={...row,number:5,sourceParts:printed,onlyIfMissing:true,sourceFileHash:'paper',answerPdfHash:'key',
    originalReviewed:true,answerReviewed:true,originalRegions:[header,question],sharedDirection:{...direction,keyPage:2,keyRow:20}};
  assert.deepEqual(boundExplanation(proved,imported).answerComparison.sharedDirection,proved.sharedDirection);
  for(const changes of [{onlyIfMissing:false},{sharedDirection:null},{sharedDirection:{...proved.sharedDirection,first:1}},
    {sharedDirection:{...proved.sharedDirection,text:'다른 공통 지시'}},{originalRegions:[header,header]},{originalRegions:[question]},
    {answerPdfHash:'other'}])assert.throws(()=>boundExplanation({...proved,...changes},imported));
  for(const changes of [{warnings:['NO_STEM','ANSWER_CONFLICT']},{sharedDirection:null},{hasMatchedOriginals:false},
    {answerStatus:'가답안'},{parts:['','','','','']}])assert.throws(()=>boundExplanation(proved,{...imported,...changes}));
});
test('shared old explanations survive until all questions are covered; concepts and memos survive',()=>{
  const canonical=replacementKeys({questions:[{id:'local#1',doc:'local',number:1}]},{local:new Map([['local',{p:{id:'official'}}]])});
  const a={kind:'explanation',questionIds:['local#1'],officialIds:['official-Q1']},b={kind:'explanation',questionIds:['local#1','else']},c={kind:'conceptCard',questionIds:['local#1']};
  assert.deepEqual(retiredNotes([a,b,c],new Set(['official-Q1']),canonical),[a]);
  assert.deepEqual(retiredNotes([a,b,c],new Set(['official-Q1','else']),canonical),[a,b]);
});
