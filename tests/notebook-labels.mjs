import test from 'node:test';
import assert from 'node:assert/strict';
import {noteLabel,noteSource} from '../src/notebook-labels.js';

const doc={id:'fictional',subject:'행정법',type:'기출문제지',year:'2024',exam:'지방직 9급',form:'나',
  title:'2024_지방직9급_정규_행정법총론_나형_순수문제지',detected:{4:{text:'원문 검사용'}}};
const base={doc,question:{number:4,text:'목록 밖의 문제 내용',status:'미복습'},count:1,
  linked:[{id:'AL-19',number:'19',subject:'행정법',title:'가상 테마'}]};
test('short source label keeps the sitting and item, never the file name, raw stem or type',()=>{
  const snapshot=structuredClone(base),v=noteLabel(base);
  assert.equal(v.title,'가상 테마');
  assert.equal(v.source,'2024 지방직 9급 · 행정법 4번');
  assert.equal(v.status,'');
  assert.match(v.reference,/^\d+(?:~\d+)?쪽$/);
  assert.doesNotMatch(JSON.stringify(v),/문제지|정규|나형|내용|원문|_/);
  assert.deepEqual(base,snapshot);
  assert.equal(noteSource({...doc,exam:'국가직 7급',schedule:'추가'},3).exam,'2024 국가직 7급 추가');
  assert.equal(noteSource({...doc,exam:'소방간부',grade:'',title:'소방간부'},2).exam,'2024 소방간부');
});

test('fallback is the item identity, and only confirmed page references are printed',()=>{
  const noTheme=noteLabel({...base,linked:[]});
  assert.equal(noTheme.title,'2024 지방직 9급 · 행정법 4번');
  assert.equal(noTheme.source,'');assert.equal(noTheme.reference,'');
  const custom=noteLabel({...base,linked:[{id:'custom',number:'19',title:'내 테마',subject:'행정법'},...base.linked]});
  assert.equal(custom.reference,'');assert.equal(custom.more,1);
  assert.equal(noteSource({subject:'영어',practicePaper:{round:3}},8).exam,'모의고사 3회');
  assert.equal(noteSource({subject:'국어',generatedItem:{drill:true}},1).exam,'약점 훈련');
});

test('repeat, mastery, period and scheduled review stay distinct',()=>{
  const v=noteLabel({...base,count:2},{late:0});
  assert.equal(v.status,'오답 2회');assert.ok(v.repeat&&v.due);
  assert.equal(noteLabel({...base,count:2,matchedEvents:[{}]}).status,'기간 내 1회 · 누적 2회');
  const known=noteLabel({...base,count:4,question:{...base.question,status:'숙지 완료'}},{late:0});
  assert.ok(!known.due&&!known.repeat);
  assert.equal(known.status,'숙지 완료');
});
