import {samePaper,spaced,subjects,uncertainPick,validTopic} from './recall-model.js';
import {reviewKey} from './recall-review.js';
import {periodRange} from './study-events.js';

const latest=now=>Date.parse(periodRange('최근 30일',now)[0]+'T00:00:00+09:00');

// Shortcuts are local to this archive. Previews never call the scheduler,
// edit an exam grade or interrupt a saved review. Keep no text or PDF data.
export function recentState(previous,event={},now=Date.now()){
  const since=latest(now);
  const rows=Array.isArray(previous?.rows)?previous.rows:[];
  const topics=Array.isArray(previous?.topics)?previous.topics:[];
  const current=[...new Set([...(event.topics||[]),...topics])].filter(t=>subjects.some(s=>validTopic(s,t)));
  const counts=new Map();
  const keep=current.filter(k=>{
    const prefix=k.slice(0,2),n=(counts.get(prefix)||0)+1;
    counts.set(prefix,n);return n<=3;
  });
  const choices=rows.filter(r=>Array.isArray(r)&&r[0]!==event.id&&/^ox-[a-f0-9]{64}$/.test(r[0])&&
    Number.isSafeInteger(r[1])&&r[1]>=since&&['O','X'].includes(r[2])&&['O','X',uncertainPick].includes(r[3]));
  if(event.pick)choices.unshift([event.id,now,event.verdict,event.pick,...(event.proof?[event.proof]:[])]);
  const state={topics:keep,rows:choices.slice(0,500)};
  if(previous?.unavailable)state.unavailable=true;
  const draft=event.draft?{...event.draft,saved:now}:previous?.draft;
  if(draft&&draft.id!==event.finished&&Number.isSafeInteger(draft.saved)&&draft.saved<=now&&now-draft.saved<=maxAge&&
     Array.isArray(draft.rows)&&draft.rows.length<=40&&!(event.id&&!event.pick&&draft.rows.some(r=>r?.[0]===event.id)))
    state.draft=draft;
  return state;
}


// Keep one interrupted set on this device. No original text, answer key,
// schedules or exam grades are serialized. A reveal without a pick is null,
// while an unanswered front is ''. Never regrade a saved response.
const maxAge=7*86400000;
export function practiceSnapshot(v,library){
  if(!v.practice||!v.responses.size||!v.ids.length)return;
  return {id:v.id,subject:v.subject,at:v.at,rows:v.ids.map(id=>{
    const item=library.get(id);
    return [id,reviewKey(item,item.front),v.responses.has(id)?v.responses.get(id):''];
  })};
}
export function resumePractice(ctx,subject='',now=Date.now()){
  const d=ctx.recent?.draft;
  if(!d||!Number.isSafeInteger(d.saved)||d.saved>now||now-d.saved>maxAge||
     typeof d.id!=='string'||!d.id||subject&&subject!==d.subject||d.subject!==''&&!ctx.visible.includes(d.subject)||
     !Array.isArray(d.rows)||d.rows.length>40||!Number.isInteger(d.at)||d.at<0||d.at>=d.rows.length)return;
  const responses=new Map(),ids=[];
  for(const row of d.rows){
    if(!Array.isArray(row)||row.length!==3)return;
    const [id,key,pick]=row,item=ctx.library.get(id);
    if(!item||item.kind!=='ox'||ids.includes(id)||!ctx.visible.includes(item.subject)||
       d.subject&&d.subject!==item.subject||ctx.index.stored.get(id)?.hold||
       key!==reviewKey(item,item.front)||!['',null,'O','X',uncertainPick].includes(pick))return;
    ids.push(id);
    if(pick!=='')responses.set(id,pick);
  }
  if(!responses.size)return;
  return {id:d.id,mode:'preview',practice:true,subject:d.subject,ids,at:d.at,responses};
}

// Store the exact option and displayed cue, never the text or answer.
export function responseProof(item){
  const r=item?.ref;
  if(!r?.hash||!r.number||!r.option||item.kind!=='ox')return '';
  return JSON.stringify([r.hash,r.number,r.option,reviewKey(item,item.front)]);
}

// A flagged multiple-choice question doesn't identify a particular option.
// Use only an actual O/X or △ response, never a reveal or a sibling choice.
export function practicePools(ctx,subject='',now=Date.now(),observed){
  const {index,library,visible}=ctx;
  const bySubject=new Map(visible.filter(s=>!subject||subject===s).map(s=>[s,[]]));
  const recent=[],since=latest(now);
  const picks=new Map((ctx.recent?.rows||[]).map(r=>[r[0],r]));
  const retired=new Map((ctx.deck?.cards||[]).filter(c=>c.removed).map(c=>[c.id,c]));
  const unanswered=new Set();
  for(const id of index.all){
    const item=library.get(id),pool=bySubject.get(item.subject);
    if(!pool||item.kind!=='ox')continue;
    pool.push(id);
    const active=index.stored.get(id),old=retired.get(id);
    const log=active?.log||old?.savedReview?.log;
    const last=log?.findLast(a=>['O','X',uncertainPick].includes(a[2]));
    const preview=picks.get(id);
    const proof=last||preview?responseProof(item):'';
    const row=preview&&(!preview[4]||preview[4]===proof)?preview:null;
    const card=active||old,stamp=card?.responseProof;
    const valid=last&&card.subject===item.subject&&card.verdict===item.verdict&&
      stamp?.time===last[0]&&stamp?.key===proof&&proof;
    // An old preview or an unverifiable retired log is not evidence that
    // the current option has never been answered. Leave it in the fallback.
    if(!active&&!old?.hold&&!preview&&!last&&!ctx.recent?.unavailable&&item.ref?.hash&&item.ref.number&&item.ref.option)
      unanswered.add(id);
    const rated=valid||(active&&!stamp)?last:undefined;
    const usePreview=row&&row[2]===item.verdict&&(!rated||row[1]>rated[0]);
    const [time,pick]=usePreview?[row[1],row[3]]:[rated?.[0],rated?.[2]];
    if(time>=since&&time<=now&&pick!==item.verdict){
      recent.push({id,time});
      if(proof&&(usePreview?row[4]===proof:valid))observed?.add(id);
    }
  }
  recent.sort((a,b)=>b.time-a.time);
  return {bySubject,recent:recent.map(x=>x.id),unanswered};
}

// Prefer different source questions before reusing a sibling. Sample each
// subject independently so an uneven archive cannot dominate a mixed set.
export function practiceIds(ctx,pools,key,rng=Math.random,preferUnanswered=false){
  const group=id=>samePaper(ctx.library.get(id)?.ref);
  if(key==='recent')return spaced(pools.recent.slice(0,40),group);
  const mixed=key==='mixed',lists=mixed?[...pools.bySubject.values()]:[pools.bySubject.get(key)||[]];
  if(mixed&&lists.length!==2)return [];
  const size=Math.min(20,...lists.map(a=>a.length));
  if(!size)return [];
  const first=[],ids=[];
  for(const list of lists){
    const seen=new Set();
    let taken=0;
    const tiers=preferUnanswered?[list.filter(id=>pools.unanswered.has(id)),list.filter(id=>!pools.unanswered.has(id))]:[list];
    for(const [i,tier] of tiers.entries()){
      if(taken===size)break;
      const batch=preferUnanswered&&!i?first:ids,extra=[];
      for(const id of spaced(tier,group,'',true,rng)){
        const source=group(id);
        if(source&&seen.has(source)){extra.push(id);continue}
        batch.push(id);seen.add(source);
        if(++taken===size)break;
      }
      const remaining=extra.slice(0,size-taken);
      batch.push(...remaining);taken+=remaining.length;
    }
  }
  if(!first.length)return spaced(ids,group,'',true,rng);
  const a=spaced(first,group,'',true,rng);
  return [...a,...spaced(ids,group,group(a.at(-1)),true,rng)];
}
