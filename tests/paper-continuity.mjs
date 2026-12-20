import test from 'node:test';
import assert from 'node:assert/strict';
import {choiceKey,choicePlan,printedChoices} from '../src/choice-review.js';
import {oxPractice,prioritizeOx} from '../src/ox-model.js';
import {bookmark,finishReview,paperReview,resumeReview,reviewPlace,reviewStorage} from '../src/review-place.js';
import {gradingQueue,changeQueueVisibility} from '../src/grading-queue.js';
import {outputPrintLabel,stampPrints,queueReceipts,printKey,originalKey,editionHint,printQueue,recentPrint,printMarks,setPrinted,clearQueueMark,printedStorage} from '../src/printed-state.js';

function storage(t){
  const data=new Map(),store=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  const win=Object.getOwnPropertyDescriptor(globalThis,'window');
  t.after(()=>{
    if(store)Object.defineProperty(globalThis,'localStorage',store);
    else delete globalThis.localStorage;
    if(win)Object.defineProperty(globalThis,'window',win);
    else delete globalThis.window;
  });
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
    getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,value),removeItem:key=>data.delete(key)
  }});
  Object.defineProperty(globalThis,'window',{configurable:true,value:new EventTarget()});
  return data;
}

const page=(id,start,subject='행정법')=>({id,subject,start,end:start});
test('answer keys follow the published number, never the truth value of an option',()=>{
  const notes=[{options:[{correct:true},{correct:false}]}];
  assert.deepEqual(choiceKey({answer:{answer:'②'},notes}),[2]);
  assert.deepEqual(choiceKey({answer:{answer:'2,4'}}),[2,4]);
  assert.deepEqual(choiceKey({answer:{answer:'2'},notes:[{answer:'3'}]}),[]);
  assert.deepEqual(choiceKey({answer:{answer:'2',status:'검토 필요'}}),[]);
  assert.deepEqual(choiceKey({warning:true,answer:{answer:'2'}}),[]);
  assert.deepEqual(choiceKey({notes}),[]);
});

test('merge the same printed leaf without displaying incidental topics as the selected evidence',()=>{
  const rows=[
    {serial:1,label:'1번',subject:'행정법',picked:4,keys:[3],
      options:[[page('extra',14)],[page('link',12)],[page('key',12)],[page('choice',53),page('choice',54)]]},
    {serial:3,label:'3번',subject:'행정법',flag:true,picked:1,keys:[1],options:[[page('shared',53)]]},
    {serial:4,label:'4번',subject:'행정학',keys:[2],options:[[],[page('other',12,'행정학')]]},
    {serial:5,label:'5번',subject:'행정법',picked:1,keys:[2],options:[[],[]]},
    {serial:6,label:'6번',subject:'행정법',keys:[],topics:[{subject:'행정법',id:'AL-01',number:1}]}
  ];
  const before=structuredClone(rows);
  const {primary,extra,unknown,missing}=choicePlan(rows);
  assert.equal(unknown,1);assert.equal(missing,1);
  assert.equal(primary[0].refs[0].role,'main');
  assert.deepEqual(primary.slice(-4).map(r=>r.page.start),[12,53,54,12]);
  assert.deepEqual(extra.map(r=>r.page.start),[14]);
  assert.deepEqual(primary.at(-4).topics.map(t=>t.id),['key']);
  assert.deepEqual(primary.at(-3).refs.map(r=>r.role),['wrong','flag']);
  assert.equal(primary.at(-1).page.subject,'행정학');
  assert.deepEqual(rows,before);
});

test('OX recognizes distinct study days, an intervening source miss and fingerprint changes',async()=>{
  const history=['2026-12-01T15:10Z','2026-12-02T12:10Z'].map(when=>({when,miss:false}));
  assert.equal(oxPractice(history).streak,1);
  history.push({when:'2026-12-02T15:10Z',miss:false});
  assert.equal(oxPractice(history).rested,true);
  assert.equal(oxPractice(history,'2026-12-02T01:00Z').rested,false);
  assert.equal(oxPractice(history,'2026-12-04T01:00Z').rested,false);
  const result={items:['new','settled','repeat','manual'].map(id=>({id,auto:id!=='manual',manual:id==='manual',date:'2026-12-01',count:1}))};
  const papers=history.map(v=>({subject:'행정학',graded:v.when,wrong:[2],refs:['settled','repeat','manual'].map(fingerprint=>({fingerprint}))}));
  papers.push({...papers[0],subject:'행정법',graded:'2026-12-05',wrong:[1,3]});
  const scored=await prioritizeOx(result,papers,'행정학',x=>x.id);
  assert.deepEqual(scored.items.slice(0,2).map(x=>x.id),['repeat','new']);
  assert.equal(scored.items[0].misses,2);
  assert.equal(scored.items.find(x=>x.manual).rested,true);
  assert.equal(result.items[0].id,'new');
  assert.equal(result.items[0].rested,undefined);
});

test('filtered resume is subject-local, survives a peek at the key, and rejects changed grades and hidden sources',t=>{
  const data=storage(t);
  const docs=[{id:'k'},{id:'e'}];
  const a={id:'id',revision:'rev',confirmed:true,wrong:[1,11,12,18],uncertain:[14]};
  const w={id:'w',numbering:'subjects-3-v1',refs:docs.flatMap(d=>Array.from({length:10},(_,i)=>({doc:d.id,number:i+1}))),attempts:[a]};
  const s={worksheets:[w]},place=reviewPlace(w,a,'filter');
  place.write(12,'wrong','오답');place.tab('translation');
  const old=bookmark(),r=resumeReview(s,docs);
  assert.equal(r.count,3);assert.equal(r.index,2);assert.equal(r.label,'영어 2번');
  assert.equal(r.saved.tab,'translation');
  place.write(2,'','');place.tab('syntax');
  assert.deepEqual(bookmark(),old);
  assert.equal(resumeReview(s,docs.slice(1)),undefined);
  assert.equal(resumeReview(s,docs,{...old,doc:'k'}),undefined);
  a.revision='other';assert.equal(resumeReview(s,docs),undefined);a.revision='rev';
  place.write(18,'wrong','오답');finishReview(old);
  assert.equal(bookmark().serial,18);
  place.finish();assert.equal(bookmark(),undefined);
  data.set(reviewStorage,'[bad');
  assert.equal(bookmark(),undefined);
});

test('original paper resumes △ and errors only with the original confirmed attempt',t=>{
  storage(t);
  const d={id:'paper',count:5,title:'test title',subject:'행정학'};
  const session={doc:d.id,id:'a',grading:{confirmed:true,revision:'r',total:5,wrong:[1],
    details:{3:{state:'정답',uncertain:true,choice:2}}}};
  const {sheet,attempt}=paperReview(d,session);
  reviewPlace(sheet,attempt).write(3,'flag','both');
  const location=resumeReview({sessions:[session]},[d]);
  assert.equal(location.count,2);assert.equal(location.index,2);assert.equal(location.label,'행정학 3번');
  assert.doesNotMatch(localStorage.getItem(reviewStorage),/test title|choice|정답/);
  session.grading.confirmed=false;
  assert.equal(resumeReview({sessions:[session]},[d]),undefined);
});

test('a title, different sequence, number scheme or old edition cannot tag another print',()=>{
  const a={id:'a',hash:'f1',title:'same',practicePaper:{subject:'국어',round:7,series:'demo'}};
  const b={...a,id:'b',hash:'f2',practicePaper:{...a.practicePaper,revision:2}};
  assert.notEqual(originalKey(a),originalKey(b));
  assert.match(editionHint([a,b],[a]),/구판/);
  assert.match(editionHint([a,b],[b]),/2판/);
  const refs=[{doc:'a',number:1},{doc:'b',number:2}];
  const key=printKey({refs});
  assert.equal(key,printKey({refs,title:'renamed'}));
  assert.notEqual(key,printKey({refs:refs.toReversed()}));
  assert.notEqual(key,printKey({refs:refs.map(r=>({...r,doc:'b'}))}));
  assert.notEqual(key,printKey({refs,numbering:'subjects-3-v1'}));
  assert.equal(printKey({refs:[]}),"");
});

test('explicit marks sort pending prints without changing grades, including undo, batch, and a repeat session',t=>{
  const store=storage(t);
  const rows=[{kind:'sheet',id:'s',at:'2026-12-11'},{kind:'original',doc:'d',attempt:'a',at:'2026-12-12'},
    {kind:'original',doc:'d',attempt:'b',at:'2026-12-13'}];
  const snapshot=structuredClone(rows);
  const old=setPrinted([{sheet:'s',key:'one'}]),pack=setPrinted([{sheet:'s',key:'one'},{doc:'d',attempt:'b',key:'two'}]);
  assert.match(recentPrint(printMarks(),['one','two','extra']),/3회분 중 2회분/);
  assert.equal(printQueue(rows,printMarks()).at(-1).attempt,'a');
  assert.equal(printQueue(rows,printMarks()).at(-1).printed,undefined);
  clearQueueMark(printMarks()[0]);
  assert.equal(printQueue(rows,printMarks()).filter(r=>r.printed).length,1);
  assert.ok(recentPrint(printMarks(),['one']));
  setPrinted([],pack);assert.equal(printMarks().length,1);
  assert.ok(!printQueue(rows,printMarks()).some(r=>r.printed));
  setPrinted([],old);assert.equal(printMarks().length,0);
  assert.deepEqual(rows,snapshot);
  store.set(printedStorage,'[{"key":"x"}]');
  assert.deepEqual(printMarks(),[]);
});

test('a printed worksheet follows one pending attempt, not every future retake',()=>{
  const w={id:'w',title:'모의고사',created:'2026-12-01',attempts:[],refs:[{doc:'d',number:1}]};
  const s={worksheets:[w],sessions:[],documents:[{id:'d',count:1,hash:'h'}]};
  const mark=()=>stampPrints(s,[{key:printKey(w),sheet:w.id,at:'2026-12-20'}])[0];
  const receipts=[mark()];
  function pending(){
    const items=queueReceipts(s,receipts);
    return printQueue(gradingQueue(s,s.documents,items),items);
  }
  assert.ok(pending()[0].printed);
  w.attempts.push({id:'one',confirmed:true});
  assert.deepEqual(pending(),[]);
  receipts.unshift(mark());
  const [again]=pending();
  assert.ok(again.newRound&&!again.partial&&again.printed);
  assert.equal(w.attempts.length,1);
  const hidden=changeQueueVisibility(s,s.documents,[again],true,queueReceipts(s,receipts));
  assert.ok(pending()[0].hidden);
  changeQueueVisibility(s,s.documents,hidden,false,queueReceipts(s,receipts));
  w.attempts.push({id:'two',confirmed:false});
  assert.ok(pending()[0].printed&&pending()[0].partial&&!pending()[0].newRound);
  w.attempts[1].confirmed=true;
  assert.deepEqual(pending(),[]);
  w.attempts.push({id:'three',confirmed:false});
  assert.equal(pending()[0].printed,undefined);
  assert.throws(()=>stampPrints(s,[{sheet:w.id,key:'wrong'}]),/문제지/);
  assert.deepEqual(queueReceipts(s,[{...mark(),key:'wrong'}]),[]);
});

test('printed explanations use only the picked and keyed options, and mark shared choices once',()=>{
  const a={...page('AL-15',12),number:'15',title:'행정규칙'},b={...page('AL-64',53),number:'64',title:'심리'};
  const options=[[a],[],[a],[b]];
  const text=(picked,keys)=>printedChoices({picked,keys,options}).map(r=>r.text);
  assert.deepEqual(text(4,[3]),['내 답 ④　64 심리 · 53쪽','정답 ③　15 행정규칙 · 12쪽']);
  assert.deepEqual(text(1,[3]),['내 답 ① · 정답 ③　15 행정규칙 · 12쪽']);
  assert.deepEqual(text(3,[3]),['내 답 · 정답 ③　15 행정규칙 · 12쪽']);
  assert.deepEqual(text(2,[3]),['정답 ③　15 행정규칙 · 12쪽']);
  assert.deepEqual(text(2,[]),[]);
});

test('unchecking one printed paper updates only its own batch in recent outputs',t=>{
  storage(t);
  const batch={id:'print1',sheetIds:['a','b']};
  setPrinted([{sheet:'b',key:'two',output:'print2'}]);
  setPrinted([{sheet:'a',key:'one',output:'print1'},{sheet:'b',key:'two',output:'print1'}]);
  assert.equal(outputPrintLabel(batch,printMarks()),'2권 출력함');
  clearQueueMark(printMarks()[0]);
  assert.equal(outputPrintLabel(batch,printMarks()),'2권 중 1권 출력');
  clearQueueMark(printMarks()[0]);
  assert.equal(outputPrintLabel(batch,printMarks()),'');
  assert.equal(outputPrintLabel({id:'print2',sheetIds:['b']},printMarks()),'출력함');
});
