import test from 'node:test';
import assert from 'node:assert/strict';
import {noteSections} from '../src/note-lesson.js';
import {readingContent,originalQuestionHtml} from '../src/question-reading.js';
import {reviewItems} from '../src/reading-position.js';

const note=(body,extra={})=>({title:'개념',body,...extra});
const option={number:3,ox:'X',reason:'지문 <표> 확인'};
const sections=(subject,...notes)=>noteSections(subject,readingContent({},notes));

test('only standalone headings split a note and all retained text is escaped',()=>{
  const body='본문에서 전체 해석을 본다.\n빠른 풀이\n조건 1\n구문·어휘\nif <A>\n전체 해석\n번역\n헷갈릴 때\n조건 2';
  const {labels,content}=sections('영어',note(body));
  assert.equal(labels.core,'핵심 풀이');
  assert.match(content.core,/본문에서 전체 해석을 본다/);
  assert.match(content.core,/조건 1/);
  assert.doesNotMatch(content.core,/조건 2|번역|if/);
  assert.match(content.syntax,/if &lt;A&gt;/);
  assert.match(content.translation,/번역/);
  assert.match(content.detail,/조건 2/);
  assert.equal(content.choices,'');
  const korean=sections('국어',note('설명\n표현\n형태\n전체 해석'));
  assert.match(korean.content.core,/표현\n형태\n전체 해석/);
  assert.equal(korean.content.translation+korean.content.syntax,'');
});

test('option articles preserve their original note indices and subject-specific tabs use actual material',()=>{
  const {labels,content}=sections('행정법',note('먼저 읽기'),note('두 번째',{options:[option],
    law:{atExam:'옛 규정',current:'현행 규정'},takeaway:'요점'}));
  assert.equal(labels.law,'판례·법령');
  assert.match(content.law,/출제 당시.*옛 규정.*현행·검토 기준.*현행 규정/s);
  assert.equal(content.choices.match(/<article /g).length,2);
  assert.match(content.choices,/<article [^>]*><\/article><article .*data-option="3".*지문 &lt;표&gt; 확인/s);
  assert.match(content.detail,/요점/);
  const admin=sections('행정학',note('적용',{takeaway:'비교할 개념'}));
  assert.equal(admin.labels.law,'관련 개념');
  assert.match(admin.content.law,/비교할 개념/);
  assert.equal(admin.content.choices+admin.content.detail,'');
});

test('incomplete transcriptions keep original option numbers and preserve the authoritative text',()=>{
  const html=originalQuestionHtml(['','판단 기준','','원문 하나'],[{originalChoices:['다른 표현','','셋','넷']}]);
  assert.match(html,/value="1".*원문 하나.*value="3".*셋.*value="4".*넷/s);
  assert.doesNotMatch(html,/value="2"|다른 표현/);
});

test('review uses the source document and the printed number independently of the filtered position',()=>{
  const sheet={numbering:'four-subject-v1',refs:Array.from({length:100},(_,i)=>({doc:'a'+i,number:12}))};
  const entries=reviewItems(sheet,[{serial:73,mark:'wrong'},{serial:98,mark:'flag'}],new Map());
  assert.deepEqual(entries.map(i=>[i.serial,i.subject,i.number,i.ref.number,i.mark]),
    [[73,'행정법',23,12,'오답'],[98,'행정학',23,12,'△']]);
  const one=reviewItems({refs:sheet.refs},[{serial:7,mark:'wrong',heading:'행정학 7번'}],
    new Map([[7,{doc:{subject:'행정학'}}]]));
  assert.equal(one[0].label,'행정학 7번');assert.equal(one[0].subject,'행정학');
});
