import test from 'node:test';
import assert from 'node:assert/strict';
import {initial} from '../src/model.js';
import {markWorksheet} from '../src/worksheet-model.js';
import {saveGrade} from '../src/paper-grading.js';
import {changeStudyModes} from '../src/analysis-policy.js';
import {recommendationData} from '../src/recommendation-focus.js';
import {nextPapers,recommendationQuestion} from '../src/next-paper.js';
import {feedbackPanel} from '../src/recommendation-card.js';
import {revisitPool} from '../src/next-revisit.js';
import {performanceIndex,scopedMastery} from '../src/performance.js';
import {trainingSignals} from '../src/training-signal.js';
import {reviewAdjustment} from '../src/review-plan.js';
import {notebookIndex} from '../src/notebook-model.js';
import {diagnosisIndex} from '../src/diagnosis-model.js';

const at=day=>Date.UTC(2026,10,day,2);
const resources={paperFor:()=>null,notesFor:()=>new Map()};
const theme='topic',concept='빈칸 추론';
function example(t,subject='영어',shared='text'){
  t.mock.timers.enable({apis:['Date'],now:at(1)});
  const s={...initial(),worksheets:[],books:[{id:'book',subject,title:'가상 교재',themes:[{id:theme,title:'단원',number:1}]}]};
  const papers=s.documents;
  const add=year=>{
    const id='exam'+year,hash=year.toString(16).padStart(64,'0');
    const doc={id,hash,subject,year,heldYear:year,exam:'국가직',grade:'9급',type:'기출문제지',count:20,title:year+' 국가직 9급 '+subject};
    papers.push(doc);
    for(let number=1;number<=5;number++){
      const q={id:id+'#'+number,doc:id,number,theme,concept,secondary:[],status:'미복습'};
      if(shared==='text'&&year===2023&&number===1)q.text='[1~5] 다음 글을 읽고 물음에 답하세요.';
      if(shared==='crop'&&year===2023)q.regions=[{page:1,x:0,y:0,w:.4,h:.2,shared:true}];
      s.questions.push(q);
    }
    return doc;
  };
  const a=add(2023),b=add(2024),c=add(2025);
  function submit(day,d,numbers,wrong=[],uncertain=[]){
    t.mock.timers.setTime(at(day));
    const id='sheet'+s.worksheets.length,refs=numbers.map(number=>({doc:d.id,number}));
    s.worksheets.push({id,refs,attempts:[]});
    return markWorksheet(s,id,id+'-attempt','',wrong,true,uncertain);
  }
  function read(profiles=new Map()){
    t.mock.timers.setTime(at(10));
    const before=structuredClone(s),now=new Date(),files=new Set(papers.map(d=>d.hash));
    const plan=recommendationData(s,resources)(subject,now,undefined,profiles);
    const records=[{at:at(1)-1000,hash:a.hash,source:a.officialPaperId||a.id,action:'subset',sheetId:'sheet0',items:[[1,'review']]}];
    let feedback;
    const pool=nextPapers(s,{subject},papers,files,resources,{plan,now,profiles,records,onFeedback:r=>feedback=r});
    const schedule=revisitPool({archive:s,papers,subject,plan,files,index:resources,profiles,now});
    const first=schedule.history.find(r=>r.latest.doc===a.id&&r.latest.number===1);
    const performance=performanceIndex(s,resources);
    const signal=trainingSignals(performance,[{theme,concept}],{subject,profiles})[0];
    const adjustment=reviewAdjustment(s,plan.to,profiles)({doc:a,question:{number:1}},'2026-11-01',plan.to);
    const analysis=diagnosisIndex(s,notebookIndex(s,{resources}),resources,profiles).select(subject,'',plan.to);
    const mastery=scopedMastery(performance,s,{profiles}).find(row=>row.theme===theme);
    assert.deepEqual(s,before);
    return {plan,signal,pool,first,feedback,adjustment,analysis,mastery,performance};
  }
  return {s,a,b,c,submit,read};
}

for(const [subject,kind] of [['영어','text'],['국어','crop']]){
  test(subject+' shared reading does not consume the next independent first try',t=>{
    const {a,b,submit,read}=example(t,subject,kind);
    submit(1,a,[1],[1]);
    submit(2,a,[2,3,4,5]);
    const {first,feedback,plan,signal,adjustment,analysis,mastery,performance}=read();
    assert.equal(first.transfer,0);
    assert.deepEqual(feedback.transfer,{tested:0,secure:0});
    assert.doesNotMatch(feedbackPanel(feedback,1),/다른 날 새 문제로 확인/);
    assert.equal(feedback.selected.missed,1);
    assert.equal(signal.fresh,0);
    assert.equal(signal.improved,false);
    assert.equal(plan.trends.get(theme)?.improved??false,false);
    assert.equal(adjustment.n,0);
    assert.equal(adjustment.peer,1);
    assert.equal(analysis.groups.find(g=>g.unit.theme===theme&&g.unit.concept).mastery,'검증 부족');
    assert.equal(mastery.status,'판단 보류');
    assert.equal(mastery.first,5);
    assert.deepEqual([analysis.total.tested,analysis.total.correct,analysis.total.wrong],[5,4,1]);
    assert.deepEqual(performance.attempts.map(x=>[x.score,x.firstCount]),[[0,1],[100,4]]);
    submit(3,b,[2],subject==='영어'?[1]:[]);
    const later=read();
    assert.deepEqual(later.feedback.transfer,{tested:1,secure:subject==='영어'?0:1});
    assert.equal(later.first.transfer,subject==='영어'?0:1);
  });
}

test('same theme and same numbers on an independent paper still provide evidence',t=>{
  const {a,b,submit,read}=example(t);
  submit(1,a,[1],[1]);
  submit(2,b,[2,3,4,5]);
  const {signal,feedback,first,adjustment,plan}=read();
  assert.equal(first.transfer,4);
  assert.deepEqual(feedback.transfer,{tested:1,secure:1});
  assert.equal(signal.fresh,4);
  assert.equal(plan.trends.get(theme)?.improved,true);
  assert.equal(adjustment.n,4);
  assert.equal(adjustment.peer,1.2);
});

test('full original preserves every first grade and score while limiting repeated context',t=>{
  const {s,a,read}=example(t);
  const id='round';
  s.sessions.push({id,doc:a.id,date:new Date().toISOString()});
  a.session=id;
  saveGrade(s,a,id,[],{finish:true});
  const {performance,analysis,mastery}=read();
  assert.equal(performance.attempts[0].score,100);
  assert.equal(performance.attempts[0].firstCount,20);
  assert.equal(analysis.total.correct,20);
  assert.equal(mastery.first,5);
  assert.equal(mastery.status,'판단 보류');
});

for(const mode of ['reader','key','off','doubt','secondTry']){
  test('no confirmed transfer from '+mode,t=>{
    const {s,a,b,c,submit,read}=example(t);
    submit(1,a,[1],[1]);
    const x=submit(2,mode==='secondTry'?a:b,[1],[],mode==='doubt'?[1]:[]);
    if(mode==='off')changeStudyModes(s,[{id:'sheet:'+x.id,mode:'off'}]);
    if(mode==='reader'||mode==='key')x.answerExposure={1:mode};
    const {feedback,first,signal}=read();
    assert.deepEqual(feedback.transfer,{tested:Number(mode==='doubt'),secure:0});
    assert.equal(first.transfer,0);
    assert.equal(signal.fresh,0);
    if(mode==='off'){
      assert.equal(s.worksheets[1].attempts[0].confirmed,true);
      changeStudyModes(s,[{id:'sheet:'+x.id,mode:'normal',revision:s.studyModes[0].revision}]);
      assert.deepEqual(read().feedback.transfer,{tested:1,secure:1});
    }
    if(mode==='reader'||mode==='key'){
      submit(3,b,[1]);
      assert.equal(read().feedback.transfer.tested,0);
      submit(4,c,[1]);
      assert.equal(read().feedback.transfer.secure,1);
    }
  });
}

test('alternate groups with identical full content preserve a pending miss for a distinct scenario',t=>{
  const {a,b,c,submit,read}=example(t);
  submit(1,a,[1],[1]);submit(2,b,[2]);
  const profiles=new Map([a,b,c].map((doc,i)=>[doc.id,[recommendationQuestion('영어',{
    number:i+1,group:'edition'+i,parts:[i===2?'새 지문':'지문','질문','',...(i===1?['B','A']:['A','B'])]
  })]]));
  const before=read(profiles);
  assert.equal(before.first.transfer,0);
  assert.equal(before.feedback.transfer.tested,0);
  submit(3,c,[3],[1]);
  assert.deepEqual(read(profiles).feedback.transfer,{tested:1,secure:0});
});

test('profile-only editions are scoped to the current call, without changing the three-argument contract',t=>{
  const {s,a,b,submit,read}=example(t,'영어','none');
  submit(1,a,[1,2,3,4],[1]);
  submit(2,b,[1,2,3,4]);
  const profiles=new Map([a,b].map(d=>[d.id,[1,2,3,4].map(number=>recommendationQuestion('영어',{
    number,group:d.id+number,parts:['지문 '+number,'질문','','가','나','다','라']
  }))]));
  const analyze=recommendationData(s,resources),now=new Date(at(8));
  const status=p=>p.trends.get(theme)?.improved??false;
  const prior=analyze('영어',now,undefined);
  assert.equal(status(prior),true);
  const {signal,plan,feedback,adjustment,mastery,performance}=read(profiles);
  assert.equal(signal.fresh,0);
  assert.equal(status(plan),false);
  assert.equal(feedback.transfer.tested,0);
  assert.equal(adjustment.n,0);
  assert.equal(mastery.first,8);
  assert.equal(mastery.status,'판단 보류');
  assert.equal(performance.attempts[1].score,100);
  assert.equal(status(analyze('영어',now,undefined,profiles)),false);
  assert.equal(status(analyze('영어',now,undefined,new Map())),true);
  assert.equal(status(prior),true);
  assert.equal(status(analyze('영어',now,undefined)),true);
  for(const row of profiles.get(b.id))row.content+='-distinct';
  assert.equal(status(analyze('영어',now,undefined,profiles)),true);
});

for(const reviewed of [true,false]){
  test('complete local copies require verified text and all choices, reviewed='+reviewed,t=>{
    const {s,a,b,c,submit,read}=example(t,'영어','none');
    for(const q of s.questions){
      q.reviewed=reviewed;
      q.text=q.number+'. 국소 문항의 내용으로 적절한 것은? ① 이름 ② 시기 ③ 장소 ④ '+(q.doc===c.id?'순서':'기타');
    }
    submit(1,a,[1],[1]);
    submit(2,b,[2]);
    const {feedback,first,signal}=read();
    assert.equal(feedback.transfer.tested,Number(!reviewed));
    assert.equal(first.transfer,Number(!reviewed));
    assert.equal(signal.fresh,Number(!reviewed));
    submit(3,c,[3]);
    assert.deepEqual(read().feedback.transfer,{tested:1,secure:1});
  });
}

for(const quality of ['focus','estimate']){
  test('only sufficiently measured slow correct answers lose strong transfer evidence, '+quality,t=>{
    const {s,a,b,submit,read}=example(t,'영어','none');
    // Anchor the comparison in the same classified topic as the later items.
    for(let number=6;number<=12;number++)s.questions.push({id:a.id+'#'+number,doc:a.id,number,theme,concept,secondary:[],status:'미복습'});
    const x=submit(1,a,[1,5,6,7,8,9,10,11,12],[1]),y=submit(2,b,[1,2,3,4]);
    for(const r of [x,y]){
      const count=r===x?9:4,seconds=r===x?30:180;
      r.pace={v:1,seconds:count*seconds,items:Object.fromEntries(
        Array.from({length:count},(_,i)=>[i+1,{quality:r===x?'focus':quality,seconds,choice:1}]))};
    }
    const measured=quality==='focus';
    const {signal,first,feedback,adjustment,analysis}=read();
    assert.equal(signal.improved,!measured);
    assert.equal(first.transfer,measured?0:4);
    assert.equal(feedback.transfer.secure,Number(!measured));
    assert.equal(adjustment.n,measured?0:4);
    assert.equal(analysis.total.correct,12);
  });
}

test('profile keys are authoritative and later arrivals cannot change an earlier plan or date window',async t=>{
  const {s,a,b,submit}=example(t,'영어','none');
  a.officialPaperId='bank-a';b.officialPaperId='bank-b';
  submit(1,a,[1,2,3,4],[1]);
  submit(2,b,[1,2,3,4]);
  const analyze=recommendationData(s,resources),now=new Date(at(9));
  const profiles=new Map(),range=['2026-11-01','2026-11-02'];
  const rows=[1,2,3,4].map(number=>({number,content:'complete-'+number}));
  const late=Promise.resolve().then(()=>{
    profiles.set('bank-a',rows);
    profiles.set('bank-b',rows);
  });
  const old=analyze('영어',now,range,profiles);
  assert.equal(old.trends.get(theme).improved,true);
  await late;
  assert.equal(old.trends.get(theme).improved,true);
  const wrongKeys=new Map([[a.id,rows],[b.id,rows]]);
  assert.equal(analyze('영어',now,range,wrongKeys).trends.get(theme).improved,true);
  assert.equal(analyze('영어',now,range,profiles).trends.has(theme),false);
  assert.equal(analyze('영어',now,range).trends.get(theme).improved,true);
  const index=performanceIndex(s,resources),targets=[{theme,concept}];
  const recent=trainingSignals(index,targets,{from:'2026-11-02',to:'2026-11-02',profiles})[0];
  assert.equal(recent.fresh,0);
  assert.equal(recent.wrong,0);
  const earlier=analyze('영어',now,['2026-11-01','2026-11-01'],profiles);
  assert.equal(earlier.observations().filter(e=>e.kind==='grade').length,4);
  assert.equal(earlier.trends.has(theme),false);
});

test('an excluded worksheet cannot clear a pending miss or add a new peer',t=>{
  const {s,a,b,c,submit,read}=example(t);
  submit(1,a,[1],[1]);
  const off=submit(2,b,[2,3,4,5]);
  changeStudyModes(s,[{id:'sheet:'+off.id,mode:'off'}]);
  submit(3,c,[1],[1]);
  const result=read();
  assert.deepEqual(result.feedback.transfer,{tested:1,secure:0});
  assert.equal(result.adjustment.n,1);
  assert.equal(result.analysis.total.wrong,2);
  assert.equal(result.analysis.total.tested,2);
  assert.equal(result.signal.fresh,0);
  assert.equal(s.worksheets.length,3);
});

for(const variant of ['one','two','four','different','official','noHash','separateBlocks']){
  test('reading context across copies of a local PDF: '+variant,t=>{
    const {s,a,b,c,submit,read}=example(t,'영어','none');
    const count=variant==='one'?1:variant==='two'?2:4;
    const last={...c,id:'fourth',hash:'d'.repeat(64)};
    s.documents.push(last);
    for(const q of s.questions.filter(q=>q.doc===c.id))s.questions.push({...q,doc:last.id,id:last.id+'#'+q.number});
    const docs=[a,b,c,last];
    for(const [i,d] of docs.entries()){
      if(variant!=='different')Object.assign(d,{year:a.year,heldYear:a.year,title:a.title,hash:a.hash});
      if(variant==='official')d.officialPaperId='catalog-'+i;
      if(variant==='noHash')d.hash='not-verified';
      for(const q of s.questions.filter(q=>q.doc===d.id)){
        if(q.number===1)q.text=variant==='separateBlocks'?'[1~2] 다음 글을 읽고 답하시오.':'[1~4] 다음 글을 읽고 답하시오.';
        if(variant==='separateBlocks'&&q.number===3)q.text='[3~4] 이어지는 글을 읽고 답하시오.';
      }
    }
    for(let i=0;i<4;i++)submit(i+1,docs[Math.min(i,count-1)],[i+1],i===0?[1]:[]);
    const result=read(),independent=['different','official','noHash'].includes(variant)?3:variant==='separateBlocks'?1:0;
    assert.equal(result.signal.fresh,independent);
    assert.equal(result.plan.trends.get(theme)?.improved??false,independent===3);
    assert.equal(result.adjustment.n,independent);
    if(variant!=='noHash'){
      assert.equal(result.first.transfer,independent);
      assert.equal(result.feedback.transfer.secure,Number(independent>0));
    }
    assert.deepEqual(result.performance.attempts.map(a=>a.score),[0,100,100,100]);
    assert.deepEqual(result.performance.attempts.map(a=>a.entries[0].doc),[0,1,2,3].map(i=>docs[Math.min(i,count-1)].id));
    assert.deepEqual([result.analysis.total.tested,result.analysis.total.correct,result.analysis.total.wrong],[4,3,1]);
  });
}
