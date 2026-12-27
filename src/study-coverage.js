import {baseAttempt} from './analysis-policy.js';
import {studyDay} from './study-events.js';
import {usableTime} from './pace-model.js';

const day=86400000;
const age=(at,date)=>Math.round((Date.parse(at)-Date.parse(date))/day);
const fraction=()=>({n:0,correct:0});
const count=(r,ok)=>{r.n++;if(ok)r.correct++};
const core=e=>e.kind==='grade'&&e.weight>=.75&&!e.sample?.assisted;
const clean=(e,pace)=>e.correct&&!e.uncertain&&!e.sample?.doubt&&!e.sample?.assisted&&!pace.compare(e)?.slow;

// The next independent first try after the topic was missed is counted once.
// Correcting the original or another copy of it is not a transfer test.
export function achievement(result,all,history,actions=[]){
  const rows=new Map(),targets=new Map(),rounds=new Map();
  // A slow first try still counts in the denominator here. Leave timing
  // to clean() and ask the performance index only about shared context.
  const distinct=history.independent?.(result.to,undefined,{compare:()=>null});
  const shared=new Set(),ungradedReadings=new Set();
  if(distinct)for(const a of history.attempts){
    if(a.day>result.to||result.subject&&a.subject!==result.subject)continue;
    for(const q of a.entries)if(q.first&&!distinct(q))shared.add(q.id);
  }
  const allocate=new Map();
  for(const a of actions)allocate.set(a.subject,(allocate.get(a.subject)||0)+a.minutes);
  function get(s){
    if(!rows.has(s))rows.set(s,{subject:s,minutes:allocate.get(s)||0,first:fraction(),retry:fraction(),
      clean:fraction(),transfer:fraction(),inTime:fraction(),timed:fraction(),recent:[],newTopics:[],better:[]});
    return rows.get(s);
  }
  for(const e of all){
    if(e.day>result.to||!e.session||result.subject&&e.subject!==result.subject)continue;
    const unit=e.groups.at(-1),topic=unit.theme||unit.concept?unit.key:null;
    // A scored batch emits wrong-note events before its ordered grades.
    // Only a separate partial or individual miss adds earlier context here.
    if(e.kind==='wrong'&&topic&&e.weight>=.75&&!['graded','sheet'].includes(e.source)){
      targets.set(topic,e);
      if(e.readingKey)ungradedReadings.add(e.readingKey);
    }
    if(e.kind!=='grade')continue;
    const round=baseAttempt(e.session)+'|'+e.subject;
    const r=rounds.get(round)||{n:0,eligible:true};
    r.n++;if(!core(e)||!e.fresh)r.eligible=false;
    rounds.set(round,r);
    if(!core(e))continue;
    const prior=targets.get(topic);
    const apply=e.fresh&&prior&&prior.day<e.day&&prior.key!==e.key&&!shared.has(e.id)&&
      !ungradedReadings.has(e.readingKey);
    if(apply)targets.delete(topic);
    if(!e.correct&&topic)targets.set(topic,e);
    if(e.day<result.from)continue;
    const row=get(e.subject);
    count(e.fresh?row.first:row.retry,e.correct);
    if(!e.fresh)continue;
    count(row.clean,e.correct&&!e.uncertain&&!e.sample?.doubt);
    if(apply&&age(e.day,prior.day)<=60)count(row.transfer,clean(e,result.pace));
    const pace=result.pace.base.get(e.subject);
    if(usableTime(e.sample)){
      count(row.timed,e.correct);
      if(pace?.goal)count(row.inTime,e.correct&&e.sample.seconds<=pace.goal);
    }
  }
  for(const a of history.attempts){
    if(a.day<result.from||a.day>result.to||result.subject&&a.subject!==result.subject)continue;
    if(!['national','local','creative','mock'].includes(a.kind)||![20,25].includes(a.total)||a.exposure!=='first')continue;
    const r=rounds.get(a.id+'|'+a.subject);
    if(!r?.eligible||r.n!==a.total)continue;
    get(a.subject).recent.push({day:a.day,score:a.score,total:a.total});
  }
  for(const g of result.groups){
    const u=g.unit;
    if(!u.theme||u.concept||result.subject&&u.subject!==result.subject)continue;
    const cur=fraction(),prior=fraction();
    for(const e of u.history){
      const delta=age(result.to,e.day);
      if(!core(e)||!e.fresh||delta<0||delta>=14)continue;
      count(delta<7?cur:prior,clean(e,result.pace));
    }
    if(cur.n<2)continue;
    const earlier=prior.n&&prior.correct/prior.n,latest=cur.correct/cur.n;
    if(cur.n-cur.correct>=2&&(!prior.n||latest+.2<=earlier))get(u.subject).newTopics.push(u.title);
    else if(prior.n>=2&&latest>=earlier+.2&&latest>=.75)get(u.subject).better.push(u.title);
  }
  for(const r of rows.values()){
    r.recent=r.recent.slice(-5);
    const scores=r.recent.map(v=>v.score);
    if(scores.length===5){
      const mean=scores.reduce((a,b)=>a+b,0)/scores.length;
      r.range={low:Math.min(...scores),high:Math.max(...scores),mean:Math.round(mean*10)/10};
    }
  }
  return [...rows.values()];
}

// Each sitting contributes one representative form. A form already used in
// this library outranks an untouched alternate. Only exact canonical group
// matches carry evidence across forms, never equal printed numbers alone.
export function coverageIndex(archive,pool,observations,pace,at=studyDay(new Date())){
  const history=pool.history,byKey=new Map(),grouped=new Map(),prefs=new Map(),first=new Map();
  for(const m of archive.nextPaperPreferences||[])for(const k of m.keys)prefs.set(k,m);
  for(const e of observations){
    if(e.day>at||!e.session||e.kind!=='grade')continue;
    const d=history.docs.get(e.doc),r=d&&history.describe(d,e.number);
    if(!r)continue;
    let row=byKey.get(r.key);
    if(!row){row={tries:new Set(),dates:new Set(),last:''};byKey.set(r.key,row)}
    const id=baseAttempt(e.session);
    if(e.fresh)first.set(r.key,e.day);
    row.tries.add(id);
    row.last=e.day;
    const independent=!e.sample?.assisted&&e.mode!=='practice';
    if(!clean(e,pace)||!independent){
      row.dates.clear();row.failedDay=e.day;
    }else if(row.failedDay!==e.day)row.dates.add(e.day);
  }
  for(const row of pool.catalog){
    const {doc:d,ed}=row;
    const old=grouped.get(ed);
    const score=Number(row.used)*100+Number(!d.bankOnly)*5+Number(!!row.paper);
    if(!old||old.score<score||old.score===score&&d.id.localeCompare(old.doc.id)<0)
      grouped.set(ed,{...row,score});
  }
  const list=[...grouped.values()].sort((a,b)=>b.year-a.year||a.doc.title?.localeCompare(b.doc.title,'ko')||a.ed.localeCompare(b.ed));
  const items=[],sittings=[],unique=new Set();
  for(const r of list){
    const {doc,year,grade,family,ed}=r;
    const preference=family.keys.map(k=>prefs.get(k)).find(Boolean);
    const mode=preference?.mode||'available';
    const paper={...family,subject:doc.subject,year,grade,mode,revision:preference?.revision,doc:doc.id,
      title:doc.title||r.paper?.title||doc.filename||doc.subject,done:0,total:0};
    for(let number=1;number<=doc.count;number++){
      const q=history.describe(doc,number);
      if(!q||unique.has(q.key))continue;
      const log=byKey.get(q.key);
      const seen=!!(log||mode==='solved'||pool.seen.has(q.key)||pool.seenIds.has(q.id));
      const ready=pool.safe(q.id)&&mode==='available';
      const times=(log?.tries.size||0)+Number(mode==='solved');
      const stable=!!log&&log.dates.size>=2;
      const refresher=seen&&ready&&log&&age(at,log.last)>=60&&!stable;
      unique.add(q.key);
      items.push({...q,year,grade,ed,seen,twice:times>=2,stable,first:first.get(q.key),last:log?.last,
        available:ready&&!seen&&pool.unseen.has(q.id),refresher:!!refresher,mode});
      paper.total++;if(seen)paper.done++;
    }
    if(paper.total)sittings.push(paper);
  }
  return {items,sittings,at};
}
export function coverageSlice(index,{subject,grade='9급',period='recent',theme=''}={}){
  const {at}=index;
  const scope=r=>(!subject||subject===r.subject)&&(!grade||r.grade===grade);
  const scoped=index.items.filter(scope);
  const years=[...new Set(scoped.map(r=>r.year))].sort((a,b)=>b-a);
  const included=y=>period==='all'||(period==='recent'?y>=years[0]-4:y===Number(period));
  const range=scoped.filter(r=>included(r.year));
  const themes=[...new Set(range.map(r=>r.theme).filter(Boolean))];
  const selected=theme?range.filter(r=>r.theme===theme):range;
  const total=selected.length,done=selected.filter(r=>r.seen).length;
  const left=total-done,twice=selected.filter(r=>r.twice).length,stable=selected.filter(r=>r.stable).length;
  const newItems=selected.filter(r=>r.available).sort((a,b)=>b.year-a.year||a.number-b.number);
  const review=selected.filter(r=>r.refresher).sort((a,b)=>a.last.localeCompare(b.last));
  const recent=selected.filter(r=>r.first&&age(at,r.first)>=0&&age(at,r.first)<28);
  const active=new Set(recent.map(r=>r.first));
  const days=left&&recent.length>=20&&active.size>=4?Math.ceil(left*28/recent.length):0;
  const estimate=days&&days<=365?new Date(Date.parse(at)+days*day).toISOString().slice(0,10):'';
  const papers=index.sittings.filter(r=>scope(r)&&included(r.year));
  return {years,themes,total,done,left,twice,stable,newItems,review,estimate,papers};
}
