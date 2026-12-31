import test from 'node:test';
import assert from 'node:assert/strict';
import {automaticReason,ruleEntry,mergeRules,checkRules,setRule,recommendationFilter} from '../src/question-scope.js';
import {initial,validate} from '../src/model.js';
import {recommendationQuestion} from '../src/next-paper.js';
import {gradeStamp} from '../src/next-memory.js';

const doc={id:'sample',subject:'국어',hash:'c'.repeat(64),form:'나형',title:'가상',count:20};
const cases=[
  ['국어','10. ㉠～㉣의 한자로 적절하지\n 않은 것은?','한자 표기'],
  ['국어','밑줄 친 말의 한자 표기가 옳지 않은 것은?','한자 표기'],
  ['국어','문 12. 밑줄 친 말의 한자 표기로 적절하지 않은 것을 고르시오.','한자 표기'],
  ['국어','한자의 독음으로 옳은 것은?','한자 독음'],
  ['국어','이 상황에 어울리는 사자성어로 가장 적절한 것은?','한자성어'],
  ['국어','다음 시조의 화자에 대한 설명으로 적절한 것은?','고전시가'],
  ['국어','다음 글을 감상한 내용으로 옳지 않은 것은?\n－「관동별곡」－','고전시가'],
  ['국어','다음 글에서 추론할 수 있는 것은? 한자(漢字)와 소리의 관계 ① 한자로 옮긴 것은?',''],
  ['국어','시조의 특징을 설명한 두 관점의 차이는?',''],
  ['국어','밑줄 친 한자어의 문맥적 의미로 적절한 것은?',''],
  ['국어','다음 시를 감상한 내용으로 적절한 것은? ① 「사미인곡」과 달리',''],
  ['영어','우리말을 영어로 잘못 옮긴 것은?','한영 문장 번역'],
  ['영어','다음 중 우리말을 영어로 바르게 옮긴 것을 고르시오.','한영 문장 번역'],
  ['영어','다음 우리말을 영어로 옮긴 것으로 옳지 않은 것은?','한영 문장 번역'],
  ['영어','다음 중 강세가 다른 것은?','철자·강세 암기'],
  ['영어','글의 주제를 영어로 가장 잘 표현한 것은?',''],
  ['영어','밑줄 친 부분 중 어법상 옳지 않은 것은?',''],
  ['영어','밑줄 친 단어와 의미가 가장 가까운 것은?',''],
  ['영어','한자로 적절하지 않은 것은?',''],
  ['행정학','한자의 독음으로 옳은 것은?','']
];
for(const [subject,text,reason] of cases)test(subject+' · '+text.slice(0,36),()=>{
  assert.equal(automaticReason(subject,{text}),reason);
  const [stem,body='']=text.split('?');
  const parts=['',stem+'?',body,'a','b','c','d'];
  assert.equal(recommendationQuestion(subject,{number:10,parts}).scopeReason||'',reason);
});

test('archive, index and last read agree with or without readable question text',()=>{
  const s=initial(),index={paperFor:()=>({id:'bank'})};
  const profiles=new Map([['bank',[{number:10,scopeReason:'한자 표기'}]]]);
  s.bankTags=[{id:'bank-Q6',concept:'고전시가'}];
  s.questions=[{doc:doc.id,number:8,concept:'고전시가',classificationNeedsReview:true}];
  const filter=recommendationFilter(s,index,profiles);
  assert.equal(filter(doc,10),'한자 표기');
  assert.equal(filter(doc,6),'고전시가');
  assert.equal(filter(doc,8),'');
  assert.equal(filter(doc,9,{text:'9. 한자의 독음으로 옳은 것은?'}),'한자 독음');
  assert.equal(filter({...doc,generatedItem:true},10),'');
  assert.equal(filter({...doc,subject:'행정법'},10),'');
});

test('manual scope survives backup, old backups do not resurrect a skip, source identity is strict',()=>{
  const s=initial(),entry=ruleEntry(doc,10),before=gradeStamp(s);
  validate(s);
  const skip=setRule(s,entry,'skip');
  const backup=JSON.parse(JSON.stringify(s));
  validate(backup);
  assert.notEqual(gradeStamp(s),before);
  const reason=recommendationFilter(backup);
  assert.equal(reason({...doc,id:'renamed'},10),'직접 제외');
  for(const change of [{subject:'영어'},{hash:'other'},{form:'가형'}])assert.equal(reason({...doc,...change},10),'');
  assert.equal(reason(doc,6),'');
  assert.equal(ruleEntry(doc,0),null);
  assert.equal(ruleEntry({...doc,practicePaper:true},5),null);
  assert.throws(()=>setRule(s,entry,'available'),/다시/);
  const yes=setRule(s,entry,'available',skip.revision);
  for(const [a,b] of [[s,backup],[backup,s]]){
    const rows=mergeRules(a.questionPreferences,b.questionPreferences);
    assert.deepEqual(rows,[yes]);
    assert.equal(recommendationFilter({questionPreferences:rows})(doc,10,{text:cases[0][1]}),'');
  }
  for(const bad of [{mode:'solved'},{subject:'영어'},{id:'[]',keys:['[]']},{keys:[entry.id,'x']}]){
    assert.throws(()=>checkRules([{...yes,...bad}]));
  }
});
