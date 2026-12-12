import test from 'node:test';
import assert from 'node:assert/strict';
import {chooseSection,sessionSubjects,roundOutcome} from '../src/mock-session.js';

const opts={subject:'행정법',year:2026,per:4,unseen:true,unprinted:true,expanded:false,target:'국가직'};
const plan={ranked:[{subject:'행정법',theme:'A',items:[{},{}]},{subject:'행정법',theme:'B',items:[{}]}]};
const random=()=>.5;
function row(id,data={}){
  return {id,subject:'행정법',years:{examYear:'2026'},mockEligible:true,doc:{id,title:'국가직',grade:'9급',exam:'국가직'},
    number:1,ready:'ready',answer:'공개 정답',detail:{answer:'3'},themeIds:[id],...data};
}
const pick=(rows,overrides={})=>chooseSection(rows,plan,{...opts,...overrides},random);

test('the configured exam window stays fixed when the study year changes',()=>{
  const rows=['2014','2015','2026','2027'].map(examYear=>row(examYear,{years:{examYear}}));
  assert.deepEqual(pick(rows,{year:2027}).items.map(i=>i.docId).sort(),['2015','2026']);
  assert.equal(pick(rows,{year:2025}).available,1);
});

test('the four paper sections preserve source IDs and do not carry answer text to the shortlist',()=>{
  assert.deepEqual(sessionSubjects,['국어','영어','행정법','행정학']);
  const picked=sessionSubjects.flatMap(subject=>{
    const rows=Array.from({length:24},(_,i)=>row(subject+i,{subject,detail:{answer:'2',parts:['비공개']}}));
    const section=pick(rows,{subject,per:20});
    assert.equal(section.deficit,0);assert.equal(section.publicKeys,20);
    return section.items;
  });
  assert.equal(picked.length,80);assert.equal(new Set(picked.map(r=>r.docId)).size,80);
  assert.ok(!JSON.stringify(picked).includes('비공개'));
});

test('both direct and transitive alternate-form evidence excludes a solved or recently printed question',()=>{
  const rows=[row('a',{done:true,signature:'one'}),row('b',{signature:'one',detail:{answer:'3',group:'G'}}),
    row('c',{detail:{answer:'2',group:'G'}}),row('d',{printed:true,sourceIds:['linked']}),row('e',{sourceIds:['linked']}),row('new')];
  const copy=JSON.stringify(rows),selected=pick(rows);
  assert.equal(selected.solved,1);assert.equal(selected.recent,1);assert.equal(selected.available,1);
  assert.equal(selected.deficit,3);assert.equal(selected.items[0].docId,'new');
  assert.equal(pick(rows,{unseen:false,unprinted:false}).available,3);assert.equal(JSON.stringify(rows),copy);
});

test('mock expansion remains opt-in and cannot admit unverified answer text, stale or hidden material',()=>{
  const rows=[row('n'),row('local',{answer:'정답 원본 연결'}),row('unknown',{answer:'검토 필요'}),row('partial',{ready:'missing'}),
    row('stale',{years:{examYear:'2014'}}),row('future',{years:{examYear:'2027'}}),row('conflict',{years:{examYear:'2024',conflict:true}}),
    ...['군무원 7급','소방간부','국회직 8급','국가직 7급','국가직 7급 PSAT','법원직','경찰간부','군무원 5급'].map(exam=>row(exam,{doc:{id:exam,exam}}))];
  assert.equal(pick(rows).available,2);
  assert.equal(pick(rows,{expanded:true}).available,6);
  assert.equal(pick(rows,{publicOnly:true}).available,1);
  assert.equal(pick(rows,{publicOnly:true,blocked:new Set(['n'])}).available,0);
});

test('open priority themes are sampled first and never leak across subjects or unconfirmed tags',()=>{
  const rows=[row('z'),row('y'),row('x'),row('w'),row('weak',{themeIds:['A']}),row('other',{themeIds:['B']})];
  const section=pick(rows,{per:2});
  assert.equal(section.targeted,1);
  assert.ok(section.items.some(i=>i.docId==='weak'));
  assert.equal(pick(rows,{focus:true}).targeted,2);
  assert.equal(pick([row('r',{review:true,themeIds:['A']})]).weak,0);
  const secondary=row('r',{themeIds:['A'],sourceIds:['r']}),tags=new Map([['r',{theme:'',secondary:['A']}]]);
  assert.equal(pick([secondary],{tags}).weak,0);
  tags.set('r',{theme:'A',secondary:[]});
  assert.equal(pick([secondary],{tags}).weak,1);
  assert.equal(pick([row('r',{subject:'행정학',themeIds:['A']})],{subject:'행정학'}).weak,0);
});

test('confirmed round scores compare the same paper and partial saves never infer correct items',()=>{
  const round={sheet:{attempts:[]},rows:['국어','국어','행정법','행정학'].map(subject=>({source:{subject}}))};
  assert.equal(roundOutcome(round),null);
  round.sheet.attempts.push({wrong:[1,2],confirmed:true},{wrong:[4],confirmed:false});
  const partial=roundOutcome(round);
  assert.equal(partial.score,null);assert.equal(partial.first,null);
  assert.deepEqual(partial.subjects[2].wrong,[4]);
  round.sheet.attempts[1].confirmed=true;
  assert.equal(roundOutcome(round).score,75);
  assert.equal(roundOutcome(round).first,50);
});
test('swap prefers the same primary theme and can return to the exact original',()=>{
  const a=pick([row('first',{themeIds:['A']}),row('second',{themeIds:['C']}),row('third',{themeIds:['A']})],{per:1,editable:true});
  assert.equal(a.items[0].docId,'first');assert.ok(a.editor.change(0));assert.equal(a.items[0].docId,'third');
  assert.ok(a.editor.change(0));assert.equal(a.items[0].docId,'second');
  assert.ok(a.editor.change(0,true));assert.ok(a.editor.change(0,true));assert.equal(a.items[0].docId,'first');
});
test('manual currency checks also block alternate copies and leave original answer data intact',()=>{
  const tagged=(id,lawReview,signature)=>({...row(id,{signature}),doc:{...row(id).doc,lawReview}});
  const rows=[tagged('a','판례 변경 검토 필요','pair'),tagged('b','','pair'),tagged('c','검토 완료'),tagged('d','')];
  const before=structuredClone(rows),a=pick(rows);
  assert.equal(a.available,2);assert.equal(a.held,1);assert.equal(a.checked,1);
  assert.equal(pick(rows,{policy:'all'}).available,3);
  assert.deepEqual(pick(rows,{policy:'checked'}).items.map(r=>r.docId),['c']);
  assert.deepEqual(rows,before);
});
