import test from 'node:test';
import assert from 'node:assert/strict';
import * as lib from 'ts-fsrs';
import {initial} from '../src/model.js';
import {saveGrade,gradeSummary} from '../src/paper-grading.js';
import {markWorksheet,checkWorksheets} from '../src/worksheet-model.js';
import {subjectStatus} from '../src/subject-grading.js';
import {changeStudyModes} from '../src/analysis-policy.js';
import {examSittings} from '../src/exam-sittings.js';
import {resourceIndex} from '../src/study-resources.js';
import {recommendationData} from '../src/recommendation-focus.js';
import {nextPapers} from '../src/next-paper.js';
import {memorySchedule} from '../src/next-memory.js';
import {revisitPool} from '../src/next-revisit.js';
import {recommendedOrder} from '../src/next-revisit-ui.js';

// Two seconds apart, on different study days in Korea. No assumed exam date.
const midnight=Date.parse('2026-12-15T15:00:00Z');
const now=new Date('2026-12-31T04:00:00Z');
const subjects=['국어','영어'];
function archive(count){
  const s=initial();
  s.documents=subjects.map((subject,i)=>({id:'d'+i,subject,count,hash:String(i).repeat(64),
    title:'2025 국가직 9급 '+subject,year:'2025',type:'기출문제지',exam:'국가직',grade:'9급'}));
  return s;
}
function schedule(s,subject){
  const saved=structuredClone(s),papers=s.documents,files=new Set(papers.map(d=>d.hash));
  const index=resourceIndex(s),plan=recommendationData(s,index)(subject,now);
  const rows=nextPapers(s,{subject},papers,files,index,{now,plan,mode:'auto'});
  const pool=revisitPool({archive:s,subject,papers,files,index,plan,now,lib});
  const order=recommendedOrder(pool,rows,new Set());
  assert.deepEqual(s,saved);
  const one=pool.history.find(r=>r.latest.number===1);
  return {one,order:order.map(r=>r.type),count:pool.history.length};
}

for(const mode of ['direct','same day','overnight','two attempts']){
  test('paper marks and final grade — '+mode,t=>{
    t.mock.timers.enable({apis:['Date'],now:midnight-1000});
    const s=archive(20),d=s.documents[0],wrong=[1,2,3,4,5,6];
    const start=id=>{
      const a={id,doc:d.id,date:new Date().toISOString()};
      s.sessions.push(a);d.session=id;return a;
    };
    const twice=mode==='two attempts';
    if(twice)saveGrade(s,d,start('first').id,wrong,{finish:true});
    if(mode==='same day')t.mock.timers.setTime(midnight);
    const a=start('attempt');
    if(mode==='same day'||mode==='overnight')saveGrade(s,d,a.id,[1],{finish:false});
    t.mock.timers.setTime(midnight+1000);
    saveGrade(s,d,a.id,wrong,{finish:true,expected:a.grading?.revision||'',minutes:25});
    assert.equal(gradeSummary(a).score,70);
    assert.equal(a.grading.minutes,25);
    assert.equal(s.events.filter(e=>e.q==='d0#1').length,twice?2:1);
    const {one,order}=schedule(s,d.subject);
    assert.equal(one.last,'2026-12-16');
    assert.deepEqual([one.failures,one.repeatMiss,order],twice?
      [2,true,['review','retake']]:[1,false,['retake','review']]);
    changeStudyModes(s,[{id:'paper:attempt',mode:'off'}]);
    const remaining=schedule(s,d.subject);
    assert.equal(remaining.count,twice?20:0);
    if(twice)assert.equal(remaining.one.failures,1);
    assert.equal(gradeSummary(a).score,70);
  });
}

test('an intervening notebook retry survives confirmation and paper exclusion',t=>{
  t.mock.timers.enable({apis:['Date'],now:midnight-1000});
  const s=archive(20),d=s.documents[0];
  d.session='attempt';
  s.sessions.push({id:d.session,doc:d.id,date:new Date().toISOString()});
  const saved=saveGrade(s,d,d.session,[1],{finish:false});
  t.mock.timers.setTime(midnight+1000);
  s.reviews.push({id:'retry',q:'d0#1',date:new Date().toISOString(),outcome:'오답'});
  t.mock.timers.setTime(midnight+86400000);
  saveGrade(s,d,d.session,[1],{finish:true,expected:saved.revision});
  const {one}=schedule(s,d.subject);
  assert.deepEqual([one.failures,one.repeatMiss,one.last],[2,true,'2026-12-17']);
  const keys=examSittings(s,d.subject,s.documents,()=>null).sitting(d).keys;
  s.nextPaperPreferences=[{subject:d.subject,keys,mode:'skip'}];
  const excluded=schedule(s,d.subject);
  assert.equal(excluded.one.failures,2);
  assert.deepEqual(excluded.order,[]);
  assert.equal(s.reviews.length,1);
});

for(const [i,subject] of subjects.entries()){
  test('split paper crosses midnight — '+subject,t=>{
    t.mock.timers.enable({apis:['Date'],now:midnight-1000});
    const s=archive(10),position=i*10+1,other=subjects[1-i];
    const refs=s.documents.flatMap(d=>Array.from({length:10},(_,n)=>({doc:d.id,number:n+1})));
    const w={id:'d'.repeat(64),hash:'c'.repeat(64),refs,title:'합성',created:new Date().toISOString(),
      numbering:'subjects-3-v1',attempts:[]};
    s.worksheets=[w];
    const a=markWorksheet(s,w.id,'pair','',[position],false,[],undefined,undefined,subject);
    t.mock.timers.setTime(midnight+1000);
    markWorksheet(s,w.id,a.id,a.revision,[position],true,[],undefined,undefined,subject);
    checkWorksheets(s.worksheets,new Map(s.documents.map(d=>[d.id,d])));
    assert.equal(subjectStatus(w,subject),'90점');
    assert.equal(subjectStatus(w,other),'미채점');
    assert.equal(schedule(s,other).count,0);
    assert.equal(s.events.length,1);
    const {one,count}=schedule(s,subject);
    assert.equal(count,10);
    assert.equal(one.latest.session,'pair/source-'+(position-1));
    assert.deepEqual([one.failures,one.repeatMiss,one.last],[1,false,'2026-12-16']);
    changeStudyModes(s,[{id:'sheet:pair',mode:'off'}]);
    assert.equal(schedule(s,subject).count,0);
    assert.equal(s.events.length,1);
  });
}

const wrong={key:'shared',doc:'a',number:1,subject:'영어',session:'r/source-0',
  kind:'wrong',correct:false,weight:1,day:'2026-12-15'};
const grade={...wrong,kind:'grade',day:'2026-12-17'};
const replay=events=>memorySchedule(events,{today:'2026-12-20',lib})[0];
test('only the earlier mirror is skipped, regardless of input order',()=>{
  const review={...wrong,kind:'review',day:'2026-12-16',correct:true};
  const withReview=replay([review,grade]);
  assert.notDeepEqual(withReview,replay([grade]));
  assert.deepEqual(replay([wrong,review,grade]),withReview);
  assert.deepEqual(replay([grade,review,wrong]),withReview);
  assert.equal(replay([wrong,{...review,correct:false},grade]).failures,2);
  assert.equal(replay([wrong,{...wrong,day:grade.day}]).failures,2);
  assert.deepEqual(replay([{...wrong,day:grade.day},grade]),replay([grade]));
  assert.equal(replay([grade,{...wrong,day:'2026-12-18'}]).failures,2);
});

test('shared content cannot merge distinct or ambiguous source answers',()=>{
  for(const fields of [{session:'r/source-1'},{session:'r'},{doc:'b'},{number:2},{subject:'국어'}])
    assert.equal(replay([wrong,{...grade,...fields}]).failures,2,JSON.stringify(fields));
  for(const fields of [{session:''},{session:undefined},{session:' '},{doc:''},{number:0},{number:undefined}])
    assert.equal(replay([{...wrong,...fields},{...grade,...fields}]).failures,2,JSON.stringify(fields));
  for(const fields of [{weight:0},{day:'2026-12-21'},{day:'invalid'},{kind:'partial'}])
    assert.deepEqual(replay([wrong,{...grade,...fields}]),replay([wrong]));
  for(const fields of [{correct:true},{uncertain:true}])
    assert.equal(replay([wrong,{...grade,...fields}]).failures,1);
  assert.deepEqual(replay([wrong,{...grade,key:''}]),replay([wrong]));
  assert.equal(replay([wrong,grade,{...grade,day:'2026-12-18'}]).failures,3);
});
