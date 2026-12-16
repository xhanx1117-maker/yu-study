import {test} from 'node:test';
import assert from 'node:assert/strict';
import {practiceFixture,withLessons} from '../scripts/practice-fixture.mjs';
import {addLessons,validateLessons} from '../src/practice-lessons.js';
import {lessonCaption,optionHtml} from '../src/lesson-text.js';
import {validate,initial} from '../src/model.js';
import {practiceId} from '../src/practice-versions.js';
import {readingNavigation,shelfMarks,keyDisplay} from '../src/reading-navigation.js';
import {selectedFormat,sessionSubjects,sessionSizes} from '../src/session-format.js';

test('only a standalone final goal line in new captions moves to the footer',()=>{
  const note='후보 비교　두 선지를 대조한다.';
  for(const goal of ['1분 5초','1분','45초']){
    assert.deepEqual(lessonCaption(note+'\n목표 '+goal),{note,goal});
    assert.deepEqual(lessonCaption(note+'\r\n목표 '+goal),{note,goal});
  }
  assert.deepEqual(lessonCaption('목표 30초'),{note:'',goal:'30초'});
  assert.deepEqual(lessonCaption(),{note:'',goal:''});
  for(const caption of [note,'공문서 수정 · 기본 · 목표 1분 5초','목표 1분\n추가 설명','목표 수량']){
    assert.deepEqual(lessonCaption(caption),{note:caption,goal:''});
  }
});

test('inline explanations distinguish a position from text and preserve only its own underlines',()=>{
  const q={inline:true,passage:'앞 ①글',prompt:'①  <봄> 한 번\n다시 봄\n② 마지막 봄'};
  const raw=q.passage+'\n\n'+q.prompt;
  q.underlines=[...raw.matchAll(/봄/g)].map(m=>[m.index,m.index+1]);
  assert.equal(optionHtml(q,'<봄> 한 번\n다시 봄','①'),'&lt;<u>봄</u>&gt; 한 번\n다시 <u>봄</u>');
  assert.equal(optionHtml(q,'마지막 봄','②'),'마지막 <u>봄</u>');
  assert.equal(optionHtml(q,'①','①'),'본문 표시 위치');
  assert.equal(optionHtml(q,'다시 봄','①'),'다시 봄');
  assert.equal(optionHtml({...q,inline:false},'<봄>','①'),'&lt;봄&gt;');
});

const {papers}=withLessons(await practiceFixture());
const docs=papers.map(({paper,lessons,lessonHash,pdfHash, paperHash})=>({
  id:practiceId(paper,pdfHash,paperHash),type:'모의고사',subject:paper.subject,count:25,hash:pdfHash,
  practicePaper:paper,practiceHash:paperHash,practiceLessons:lessons,lessonHash
}));
const sheet=(subjects,count=25)=>({numbering:selectedFormat(subjects).numbering,
  refs:subjects.flatMap(doc=>Array.from({length:count},(_,i)=>({doc,number:i+1})))});

test('lessons bind full sets, exact hashes, original UTF-16 quotations and answer identity',()=>{
  const s={...initial(),documents:docs};
  validate(s);
  for(const edit of [
    d=>d.lessonHash='x',d=>d.practiceLessons=null,d=>d.practiceLessons.cards.pop(),
    d=>d.practiceLessons.pdfHash=docs[0].hash,d=>d.practiceLessons.paperHash=docs[0].practiceHash,
    d=>d.practiceLessons.header='unverified',d=>d.practiceLessons.cards[0].answer='4',
    d=>d.practiceLessons.cards[1].number=1,d=>d.practiceLessons.cards[0].links[0].at++,
    d=>d.practiceLessons.cards[0].focus.quote='other',d=>d.practiceLessons.cards[1].rival=3,
    d=>d.practiceLessons.cards[0].reasons.length=3,d=>d.practiceLessons.cards[0].missed=true,
    d=>d.practiceLessons.cards[0].translation[0].ko='',d=>d.practiceLessons.cards[0].lex[0].pop(),
    d=>d.practiceLessons.cards[0].sources=[{publisher:'a',title:'b',kind:'c',url:'javascript:alert(1)',relationship:'d',support:'e',limit:'f',location:'g',checked:'h'}]
  ]){
    const changed=structuredClone(s);
    edit(changed.documents[1]);assert.throws(()=>validate(changed),/해설/);
  }
  assert.throws(()=>validateLessons({practiceLessons:docs[0].practiceLessons}),/해설/);
});
test('stale packages are additive and an incompatible layer cannot overwrite a prior lesson',()=>{
  const {lessonHash,practiceLessons,...plain}=docs[0];
  const existing=structuredClone(plain);existing.title='사용자 제목';
  assert.equal(addLessons(existing,docs[0]),true);
  assert.equal(addLessons(existing,plain),false);
  assert.equal(addLessons(existing,docs[0]),false);
  assert.throws(()=>addLessons(existing,docs[1]),/서로 다른/);
  assert.throws(()=>addLessons(existing,{...docs[0],lessonHash:'4'.repeat(64)}),/서로 다른/);
  assert.deepEqual(existing,{...docs[0],title:'사용자 제목'});
});
test('every subject and paper size keeps filters, answer keys and serials isolated',()=>{
  for(const size of sessionSizes){
    const w=sheet(sessionSubjects,size);
    const marks={wrong:[1,size+2],uncertain:[size+1,2*size+1]};
    const read=readingNavigation(w,marks,size+1);
    assert.equal(read.view().item.label,'영어 1번');
    assert.equal(read.view().item.serial,size+1);
    read.scope('△');assert.equal(read.view().list.length,1);
    read.subject('국어');read.scope('오답');
    assert.equal(read.view().item.serial,1);
    read.select(size+2);assert.equal(read.view().item.serial,1);
    read.subject('행정법');assert.equal(read.view().item.label,'행정법 1번');
    read.subject('행정학');read.scope('△');assert.equal(read.view().filter,'');
    assert.equal(read.view().items.at(-1).number,size);
    read.subject('영어');assert.equal(read.view().filter,'△');
    read.select(size+2);assert.equal(read.view().filter,'');
    assert.equal(read.view().item.label,'영어 2번');
    read.subject('국어');assert.equal(read.view().filter,'오답');
    assert.deepEqual(marks,{wrong:[1,size+2],uncertain:[size+1,2*size+1]});
  }
  const legacy=readingNavigation({refs:sheet(['국어','영어']).refs},null,26);
  assert.equal(legacy.view().item.label,'26번');
});
test('shelf projects only full ordered documents and retains individual paper grades',()=>{
  const k=sheet(['국어']),e=sheet(['영어']),both=sheet(['국어','영어']);
  const grade=(time,wrong,uncertain=[])=>({wrong,uncertain,confirmed:true,updated:'2026-01-0'+time});
  const archive={worksheets:[{...both,attempts:[grade(1,[1,26],[27])]},
    {...e,attempts:[grade(2,[2],[4])]}, {...e,refs:[...e.refs].reverse(),attempts:[grade(3,[7])]}]};
  assert.deepEqual(shelfMarks(archive,k.refs),{wrong:[1],uncertain:[],confirmed:true});
  assert.deepEqual(shelfMarks(archive,both.refs),{wrong:[1,27],uncertain:[29],confirmed:true});
  archive.sessions=[{doc:'영어',grading:{...grade(4,[6]),total:25,details:{8:{state:'정답',uncertain:true}}}}];
  assert.deepEqual(shelfMarks(archive,e.refs),{wrong:[6],uncertain:[8],confirmed:true});
  assert.deepEqual(shelfMarks(archive,[{doc:'새 판본',number:1}]),{wrong:[],uncertain:[],confirmed:false});
});
test('the quick key shows conflicts, multiple answers and unavailable items without guessing',()=>{
  const display=(answer,notes=[])=>keyDisplay({answer,notes});
  assert.equal(display({answer:'③'}).symbol,'3');
  assert.equal(display({answer:'1, 2'}).symbol,'복수');
  assert.equal(display({answer:'①, ③',status:'공개 정답'}).symbol,'1·3');
  assert.equal(display({answer:'1, 2, 3',status:'공개 정답'}).symbol,'복수');
  assert.equal(display({answer:'1, 2',status:'검토 필요'}).symbol,'확인');
  assert.equal(display({answer:'1'},[{answer:'3'}]).check,true);
  assert.equal(display({answer:'1'},[{answer:'3'}]).symbol,'확인');
  assert.equal(display({status:'검토 필요'}).symbol,'확인');
  assert.equal(display({}).symbol,'–');
  assert.equal(keyDisplay().symbol,'…');
});
