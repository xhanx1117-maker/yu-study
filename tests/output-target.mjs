import test from 'node:test';
import assert from 'node:assert/strict';
import {outputTarget,outputBlocked,mergeOutputs,validateOutputs} from '../src/output-log.js';

const created='2026-12-01T03:00:00Z',at='2026-12-10T04:00:00Z';
const doc=id=>({id,title:'같은 제목',hash:id.repeat(64),type:'기출문제지',count:3,subject:'행정법',form:'가',created});
const log=(data={})=>({id:'print',type:'문제지',count:3,subjects:['행정법'],at,...data});
const w=(id,keys,title='맞춤 시험지')=>({id,hash:id,created,title,attempts:[],
  refs:keys.map(([doc,n])=>({doc,number:Number(n)}))});
const fixture=()=>({
  documents:[doc('a'),doc('b')],sessions:[{id:'first',doc:'a'},{id:'later',doc:'a'},{id:'other',doc:'b'}],
  worksheets:[w('s1',['b2','a1','b3']),w('s2',['a3','a2'])]
});
const original=log({originalSession:'first',questions:['a#1','a#2','a#3']});

test('a printed original opens its actual session, never reserving or creating a retest on read',()=>{
  const s=fixture();
  s.documents[0].session='later';
  const before=structuredClone(s);
  const first={kind:'original',doc:'a',number:1,attempt:'first'};
  assert.deepEqual(outputTarget(s,original),first);
  assert.deepEqual(outputTarget(s,{...original,repeatSession:'reserved'}),first);
  assert.deepEqual(outputTarget(s,{...original,repeatSession:'later'}),{...first,attempt:'later'});
  assert.equal(outputTarget(s,{...original,repeatSession:'other'}),null);
  assert.equal(outputTarget(s,{...original,originalSession:'other'}),null);
  assert.equal(outputTarget(s,{...original,questions:['a#1','a#3','a#2']}),null);
  assert.equal(outputTarget(s,{...original,count:4}),null);
  assert.deepEqual(s,before);
  s.sessions[0].kind='worksheet';
  assert.equal(outputTarget(s,original),null);
});

test('explicit worksheet IDs disambiguate matching copies, including partial review and merged queue state',()=>{
  const s=fixture(),e=log({sheetIds:['s1'],questions:['b#2','official-Q2','a#1','b#3']});
  s.worksheets.push(w('s3',['b2','a1','b3']));
  const copy=mergeOutputs([e],[{...e,queue:{hidden:true,revision:'v',parents:[]}}])[0];
  assert.deepEqual(outputTarget(s,copy),{kind:'sheet',id:'s1'});
  assert.deepEqual(outputTarget(s,log({type:'문항별 해설',count:1,sheetIds:['s3']})),{kind:'sheet',id:'s3'});
  assert.equal(outputTarget(s,{...e,sheetIds:['removed']}),null);
  assert.equal(outputTarget(s,{...e,sheetIds:['s2']}),null);
  assert.equal(outputTarget(s,{...e,questions:['a#1','b#2','b#3']}),null);
  assert.equal(outputTarget(s,{...e,sheetIds:undefined,title:'맞춤 시험지'}),null);
  validateOutputs([copy]);
  for(const invalid of [{sheetIds:[]},{sheetIds:['x','x']},{sheetIds:[null]},{sourceKeys:'bad'},{sourceKeys:['']}]){
    assert.throws(()=>validateOutputs([log(invalid)]));
  }
});

test('explicit references count repeated serials even when the legacy exclusion list removes duplicates',()=>{
  const s=fixture(),sheet=w('repeated',['a1','a2','a1']);
  sheet.refs[0].occurrence='m1';sheet.refs[2].occurrence='m2';s.worksheets.push(sheet);
  assert.deepEqual(outputTarget(s,log({questions:['a#1','a#2'],sheetIds:[sheet.id]})),{kind:'sheet',id:sheet.id});
});

test('legacy logs resolve original numbers and unique saved worksheet order, never just a partial source match',()=>{
  const s=fixture();
  assert.deepEqual(outputTarget(s,log({questions:['b#2','paper-Q2','a#1','b#3']})),{kind:'sheet',id:'s1'});
  assert.deepEqual(outputTarget(s,log({title:'Yu-study_오답문제집_2026-12-10',questions:['b#2','a#1','b#3']})),{kind:'sheet',id:'s1'});
  assert.equal(outputTarget(s,log({title:'다른 출력물',questions:['b#2','a#1','b#3']})).kind,'sources');
  assert.deepEqual(outputTarget(s,log({questions:['b#3','b#1'],count:2})),{kind:'original',doc:'b',number:3});
  assert.deepEqual(outputTarget(s,log({questions:['b#3','a#1'],count:2})),{kind:'sources',refs:[{doc:'b',number:3},{doc:'a',number:1}]});
  assert.equal(outputTarget(s,log({questions:['b#2','gone#1','b#3']})),null);
  assert.equal(outputTarget(s,log({questions:['a#4'],count:1})),null);
  s.documents[0].officialPaperId='paper';
  assert.deepEqual(outputTarget(s,log({questions:['paper-Q3'],count:1})),{kind:'original',doc:'a',number:3});
  s.documents[1].officialPaperId='paper';
  assert.equal(outputTarget(s,log({questions:['paper-Q3'],count:1})),null);
});

test('old re-download and companion formats require one matching source, subject, date and count',()=>{
  const s=fixture(),title=s.worksheets[0].title;
  for(const e of [log({title}),log({type:'정답표',title:title+' — 정답표'}),
    log({type:'문항별 해설',title:'Yu: study 개인 학습 해설 · '+title}),
    log({type:'문항별 해설',title:title+' · 오답·△ 해설 3문항'})])
    assert.deepEqual(outputTarget(s,e),{kind:'sheet',id:'s1'});
  assert.equal(outputTarget(s,log({title,subjects:['영어']})),null);
  assert.equal(outputTarget(s,log({title,at:'2026-11-01'})),null);
  assert.equal(outputTarget(s,log({title,method:'print-request'})),null);
  assert.equal(outputTarget(s,log({title:'같은 제목'})),null);
  s.worksheets.push(w('s3',['a1','a2','a3']));
  assert.equal(outputTarget(s,log({title})),null);
  const key=log({title:'같은 제목 가책형 정답표',type:'정답표'});
  assert.equal(outputTarget(s,key),null);
  assert.deepEqual(outputTarget(s,{...key,sourceKeys:['b#1']}),{kind:'original',doc:'b',number:1});
  s.documents[0].form='나';
  assert.deepEqual(outputTarget(s,key),{kind:'original',doc:'b',number:1});
});

test('ordered bundles preserve the correct rounds and exclude missing or hidden sources',()=>{
  const s=fixture();
  s.worksheets.forEach((w,i)=>{w.daily=true;w.title='복습지 · 제'+(i+1)+'회 / 2회분'});
  const e=log({title:'복습지 · 2회분',count:5,questions:['b#2','a#1','b#3','a#3','a#2']});
  const batch={kind:'batch',ids:['s1','s2']};
  assert.deepEqual(outputTarget(s,e),batch);
  assert.deepEqual(outputTarget(s,{...e,sheetIds:batch.ids}),batch);
  assert.equal(outputTarget(s,{...e,sheetIds:['s2','s1']}),null);
  const sheets=new Map(s.worksheets.map(w=>[w.id,w])),blocked=new Set(['a']);
  for(const row of [e,log({type:'정답표',count:5,sheetIds:batch.ids}),log({sourceKeys:['a#3']})]){
    assert.equal(outputBlocked(row,blocked,sheets),true);
    assert.equal(outputTarget(s,row,[s.documents[1]]),null);
  }
  for(const prop of ['deleted','libraryHidden','fileMissing']){
    const copy=structuredClone(s);copy.documents[0][prop]=true;
    assert.equal(outputTarget(copy,e),null);
    assert.equal(outputTarget(copy,original),null);
  }
  s.documents[0].exam='법원직 9급';
  assert.equal(outputTarget(s,e),null);
});
