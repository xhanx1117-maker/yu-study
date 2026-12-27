import {analysisArchive,originalArchive,omissionCheck,evidenceSample} from './analysis-policy.js';
import {covers} from './subject-grading.js';
import {studyDay} from './study-events.js';
import {gradeSummary,uncertainNumbers} from './paper-grading.js';
import {reviewQueue,reviewEvidence} from './review-plan.js';
import {isPsatVerbal} from './psat-scope.js';

const key=(doc,n)=>doc+'#'+n;
const tomorrow=day=>new Date(Date.parse(day+'T12:00:00Z')+86400000).toISOString().slice(0,10);
const symptoms={correct:0,uncertain:1,wrong:2};

// Keep the source ID + original number throughout. Paper serial numbers may repeat
// the same question. Use the least certain outcome at equal timestamps.
export function dailyPlan(s,visible,today=studyDay(new Date())){
  const sheets=(s[originalArchive]||s).worksheets||[];
  s=analysisArchive(s);
  const omitted=omissionCheck(s);
  const docs=new Map(visible.filter(d=>!d.deleted&&!d.libraryHidden&&!isPsatVerbal(d)).map(d=>[d.id,d]));
  const questions=new Map(s.questions.map(q=>[q.id,q])),wrong=new Map(),last=new Map();
  const within=(d,n)=>d&&Number.isInteger(n)&&n>=1&&n<=d.count;
  const tracked=new Map();
  function track(doc,n,id){
    if(!tracked.has(doc))tracked.set(doc,new Map());
    tracked.get(doc).set(n,id);
  }
  const setLast=(id,kind,date,time=Date.parse(date))=>{
    const past=last.get(id);
    if(Number.isFinite(time)&&(!past||past.time<time||past.time===time&&symptoms[kind]>symptoms[past.kind]))
      last.set(id,{kind,date,time});
  };
  for(const e of s.events){
    const q=questions.get(e.q),doc=docs.get(q?.doc);
    if(!within(doc,q?.number)||omitted(e.session,e.q,e.number))continue;
    const time=Date.parse(e.date);
    if(!Number.isFinite(time))continue;
    const row=wrong.get(e.q)||{id:e.q,question:q,doc,count:0,time:-Infinity,events:[]};
    row.count++;row.events.push(e);
    if(row.time<time){row.time=time;row.latest=e.date}
    if(row.count===1)track(q.doc,q.number,key(q.doc,q.number));
    wrong.set(e.q,row);setLast(e.q,'wrong',e.date,time);
  }
  // Gather flags first. Only inspect later marks for these sources and actual
  // mistakes. No creation of synthetic notebook entries for correct answers.
  const flagged=new Map(),rounds=[];
  function flag(doc,n,date){
    if(!within(docs.get(doc),n))return;
    const id=key(doc,n);
    track(doc,n,id);
    flagged.set(id,{doc:docs.get(doc),number:n,question:questions.get(id)||null});
    setLast(id,'uncertain',date);
  }
  for(const a of s.sessions){
    if(!docs.has(a.doc)||a.kind==='worksheet'||!gradeSummary(a))continue;
    const date=a.solvedAt||a.grading.updated||a.date,flags=uncertainNumbers(a);
    for(const n of flags)flag(a.doc,n,date);
    rounds.push({a,date,flags});
  }
  let pending;
  const held=new Set(),submitted=new Set();
  // Completion is a property of the actual sheet, independent of analytics.
  for(const w of sheets){
    if(w.daily&&w.refs.length&&!w.queue?.hidden&&!w.attempts.at(-1)?.confirmed&&
       w.refs.every(r=>within(docs.get(r.doc),r.number))){
      for(const r of w.refs)held.add(key(r.doc,r.number));
      if(!pending||w.created>pending.created)pending=w;
    }
  }
  for(const w of s.worksheets||[]){
    for(const a of w.attempts)if(a.confirmed){
      submitted.add(a.id);
      const misses=new Set(a.wrong);
      for(const pos of a.uncertain||[]){
        const r=w.refs[pos-1];
        if(r&&!misses.has(pos))flag(r.doc,r.number,a.confirmedAt||a.updated);
      }
    }
  }
  // The mirrored worksheet review has no information about hints. Read
  // the actual graded positions below, once, including helped duplicates.
  for(const r of s.reviews||[]){
    if(r.worksheetAttempt&&submitted.has(r.worksheetAttempt))continue;
    if(r.outcome==='정답'||r.outcome==='오답')setLast(r.q,r.outcome==='정답'?'correct':'wrong',r.date);
  }
  for(const {a,date,flags} of rounds){
    // A long paper may have just one mark. Iterate only the numbers ever
    // flagged or missed, bounded by the actual length of this particular round.
    const numbers=tracked.get(a.doc);if(!numbers)continue;
    const misses=new Set(a.grading.wrong),time=Date.parse(date);
    for(const [n,id] of numbers){
      if(n>a.grading.total||omitted(a.id,id,n))continue;
      const sample=evidenceSample(a.grading,n);
      if(misses.has(n))setLast(id,'wrong',date,time);
      else if(!flags.has(n)&&!sample?.assisted&&!sample?.doubt)setLast(id,'correct',date,time);
    }
  }
  for(const w of s.worksheets||[])for(const a of w.attempts)if(a.confirmed){
    const misses=new Set(a.wrong),flags=new Set(a.uncertain||[]),blocked=new Set(),clear=new Set();
    const date=a.confirmedAt||a.updated;
    w.refs.forEach((r,i)=>{
      if(!covers(w,a,i+1))return;
      const id=key(r.doc,r.number);
      if(!flagged.has(id)||omitted(a.id,id,r.number,i+1))return;
      const sample=evidenceSample(a,i+1);
      if(misses.has(i+1))setLast(id,'wrong',date);
      else if(flags.has(i+1))setLast(id,'uncertain',date);
      else if(sample?.assisted||sample?.doubt)blocked.add(id);
      else clear.add(id);
    });
    for(const id of clear)if(!blocked.has(id))setLast(id,'correct',date);
  }
  const all=[],intake=[];
  for(const [id,item] of flagged){
    const outcome=last.get(id);
    if(outcome?.kind!=='uncertain')continue;
    const due=tomorrow(studyDay(outcome.date));
    all.push({...item,id,kind:'uncertain',due,count:wrong.get(id)?.count||0});
  }
  const rows=[...wrong.values()];
  for(const {row,due,streak,intake:needsReview,stage} of reviewQueue(rows,reviewEvidence(s,rows),today,{archive:s})){
    if(last.get(row.id)?.kind==='uncertain')continue;
    const entry={doc:row.doc,question:row.question,number:row.question.number,id:row.id,
      kind:'wrong',due,count:row.count,streak,stage};
    all.push(entry);if(needsReview)intake.push(entry);
  }
  // Choose the round before grouping for print. A text key would put #10 before #2.
  all.sort((a,b)=>(a.due>b.due)-(a.due<b.due)||b.count-a.count||
    (a.doc.id===b.doc.id?a.number-b.number:a.id.localeCompare(b.id)));
  const due=all.filter(x=>x.due<=today);
  return {all,due,pending,held,intake,flags:all.filter(x=>x.kind==='uncertain'),
    final:all.filter(x=>x.kind==='uncertain'||x.count>1&&!x.streak).sort((a,b)=>b.count-a.count)};
}

// Alternate subjects within the short set. Reserve a place for both types of
// evidence even with a large backlog of older errors.
export function shortSet(rows,limit=10){
  const groups=new Map();
  for(const row of rows){
    const id=row.kind+'\n'+row.doc.subject;
    if(!groups.has(id))groups.set(id,[]);
    const group=groups.get(id);
    if(group.length<limit)group.push(row);
  }
  const result=[],buckets=[...groups.values()];
  for(let i=0;i<limit;i++){
    let found=false;
    for(const bucket of buckets)if(bucket[i]){
      result.push(bucket[i]);found=true;
      if(result.length>=limit)return result;
    }
    if(!found)break;
  }
  return result;
}

// Sharing one PDF can produce several separately graded rounds. Choose in
// rotation first, then collate by subject within each round for paper use.
export function reviewSelection(rows,{subjects,held=new Set(),limit=10,batch=false}){
  const order=new Map(subjects.map((name,i)=>[name,i]));
  const rank=row=>order.get(row.doc.subject||'미분류');
  const matching=rows.filter(r=>rank(r)!==undefined);
  // Rotate before removing reservations. Building one round at a time must
  // yield the same next items as printing the entire set in one pass.
  const free=shortSet(matching,matching.length).filter(r=>!held.has(key(r.doc.id,r.number)));
  const size=limit>0?limit:free.length;
  const selected=batch?free:free.slice(0,size),rounds=[];
  for(let i=0;i<selected.length;i+=size){
    const round=selected.slice(i,i+size);
    // Decide which questions are due first. Reorder only within this
    // round so passages from the same source are easy to read together.
    const sources=new Map();
    for(const r of round)if(!sources.has(r.doc.id))sources.set(r.doc.id,sources.size);
    round.sort((a,b)=>rank(a)-rank(b)||sources.get(a.doc.id)-sources.get(b.doc.id)||a.number-b.number);
    rounds.push(round);
  }
  return {matching:matching.length,held:matching.length-free.length,remaining:free.length-selected.length,rounds,items:rounds.flat()};
}
