import test from 'node:test';
import assert from 'node:assert/strict';
import {sheetCode} from '../src/paper-code.js';

globalThis.yuDevice={platform:'iPad',build:9};
globalThis.webkit={messageHandlers:{yuPad:{postMessage(){assert.fail('Unexpected native call')}}}};
const {renderRecent}=await import('../src/workbook-ui.js');
delete globalThis.yuDevice;
delete globalThis.webkit;

const documents=['행정법','국어','영어'].map(subject=>({id:subject,subject}));
const refs=(doc='행정법',n=5,offset=0)=>Array.from({length:n},(_,i)=>({doc,number:offset+i+1}));
const time='2026-12-25T15:20:00.000Z';
const round=(id,extra={})=>({id,board:true,created:time,updated:time,confirmed:false,wrong:[],...extra});
const sheet=(id,attempts,extra={})=>({id,title:'행정법 · 테마별 기출',practiceOrigin:'theme',refs:refs(),attempts,...extra});
function render(worksheets,options={}){
  const host={replaceChildren(){this.innerHTML=''}},archive={documents,worksheets};
  const before=structuredClone(archive);
  renderRecent(host,archive,{history:true,...options});
  assert.deepEqual(archive,before);
  assert.equal(host.hidden,!host.innerHTML);
  return [...host.innerHTML.matchAll(/<b>(.*?)<\/b><small>(.*?)<\/small><\/div>(.*?)<\/div>/g)].map(([,title,note,buttons])=>
    ({title,note,actions:[...buttons.matchAll(/data-paper-do="(\w+)"/g)].map(m=>m[1])}));
}

test('two unfinished papers show their Seoul start times without guessing responses or last activity',()=>{
  const rows=render([sheet('a',[round('first')]),sheet('b',[round('second',{
    created:'2026-12-25T15:05:00Z',updated:'2026-12-26T01:00:00Z',details:{2:{choice:1}},boardMinutes:3
  })])]);
  assert.deepEqual(rows.map(r=>r.note),['5문항 · 풀이 중 · 2026-12-26 00:05 시작','5문항 · 풀이 중 · 2026-12-26 00:20 시작']);
  assert.deepEqual(rows.map(r=>r.actions),[['resume'],['resume']]);
  assert.ok(rows.every(r=>r.title==='행정법 · 테마별 기출'));
});

test('equal times use the existing paper codes, and identical reprints stay separate',()=>{
  const a=sheet('a',[round('first')]),b=sheet('b',[round('second')],{refs:refs('행정법',5,5)});
  const docs=new Map(documents.map(d=>[d.id,d]));
  assert.deepEqual(render([a,b]).map(r=>r.title),[a,b].map(w=>w.title+' · '+sheetCode(w,docs)));
  const sheets=[a,sheet('b',[round('other')]),sheet('c',[round('third')])];
  const copies=render(sheets);
  assert.equal(new Set(copies.map(r=>r.title)).size,3);
  assert.ok(copies.every(r=>r.actions.join()==='resume'));
  sheets[2].attempts[0].updated='2026-12-26T12:00:00Z';
  assert.deepEqual(render(sheets),[copies[2],copies[0],copies[1]]);
});

test('round numbers follow the board, counting paper rounds within each language only',()=>{
  const pair=sheet('pair',[
    round('paper',{board:false,gradedSubject:'국어',confirmed:true}),
    round('k2',{gradedSubject:'국어'}),round('e1',{gradedSubject:'영어'}),
    round('k3',{gradedSubject:'국어',updated:'2026-12-26T01:00:00Z'})
  ],{numbering:'subjects-3-v1',title:'국영 모의고사',refs:[...refs('국어',10),...refs('영어',10)]});
  const rows=render([pair]);
  assert.deepEqual(rows.map(r=>r.title),['국영 모의고사 · 국어 · 풀이 3회차','국영 모의고사 · 국어 · 풀이 2회차','국영 모의고사 · 영어']);
  assert.ok(rows.every(r=>r.note.startsWith('10문항 · 풀이 중')));
  assert.deepEqual(render([pair],{subject:'영어'}),[rows[2]]);
  assert.deepEqual(render([pair],{subject:'국어'}),rows.slice(0,2));
});

test('no invented time for missing or date-only records, no paper-only entries or markup injection',()=>{
  for(const created of [undefined,'invalid','2026-12-25','2026-12-25T15:30:00']){
    const [row]=render([sheet('a',[round('one',{created})],{title:'행정법 · 15 행정규칙 <판례> & "사례"'})]);
    assert.equal(row.title,'행정법 · 15 행정규칙 &lt;판례&gt; &amp; &quot;사례&quot;');
    assert.equal(row.note,'5문항 · 풀이 중');
  }
  assert.deepEqual(render([sheet('paper',[round('p',{board:false,confirmed:true,wrong:[4]})])]),[]);
  assert.deepEqual(render([sheet('blank',[])]),[]);
});

test('recommendation retains the pending attempt before the most recent result and preserves omission actions',()=>{
  const done=round('graded',{updated:'2026-12-26T01:00:00Z',confirmed:true,wrong:[1,2],boardPicks:{2:{choice:0,omitted:true}}});
  const paper=sheet('one',[round('open'),done],{practiceOrigin:'next'});
  const rows=render([paper],{history:false,origin:'next'});
  assert.deepEqual(rows.map(r=>r.actions),[['resume'],['undo','more']]);
  assert.equal(rows[1].note,'3 / 5 정답 · 미응답 1');
  assert.deepEqual(render([paper],{origin:'theme'}),[]);
  const old=sheet('old',[round('legacy',{board:false,confirmed:true,wrong:[2]})],
    {topicPractice:true,topicPicks:{attempt:'legacy',rows:[{choice:2},{choice:3},{choice:2},{choice:1},{choice:3}]}});
  assert.deepEqual(render([old])[0],{title:old.title,note:'4 / 5 정답',actions:['new','more']});
});
