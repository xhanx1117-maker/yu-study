import {studyDay} from './study-events.js';

// Conservative opt-in API. A missing observation (especially help or prior
// exposure) is unknown. The caller must resolve duplicates and source mappings
// across the whole archive, including attempts excluded from statistics.
const named=v=>typeof v==='string'&&!!v.trim();
const validDate=v=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&/(Z|[+-]\d\d:\d\d)$/.test(v);
const usable=r=>named(r?.subject)&&named(r.source)&&named(r.attempt)&&validDate(r.time)&&
  r.verified===true&&r.firstFinal===true&&r.original===true&&r.conflict===false&&
  r.manual===false&&r.help===false&&r.exposedBeforeAnswer===false&&r.omitted===false;
const clean=r=>usable(r)&&r.correct===true&&r.doubt===false;
const year=r=>Number.isInteger(r.year)&&r.year>=1900&&r.year<=new Date(r.time).getUTCFullYear()+1;
const facts=['skill','condition','exception','basisVersion'];
const samePoint=(a,b)=>facts.every(k=>named(a[k])&&a[k]===b[k]);
const fingerprints=['editionFamily','body','choiceSet'];
const distinct=(a,b)=>a.source!==b.source&&year(a)&&year(b)&&a.year!==b.year&&
  fingerprints.every(k=>named(a[k])&&named(b[k])&&a[k]!==b[k])&&
  named(a.passage)&&named(b.passage)&&(a.passage==='none'||a.passage!==b.passage);
const day=r=>studyDay(r.time);

export function pointProgress(miss,observations){
  if(!usable(miss)||miss.correct!==false||!Array.isArray(observations))return {stage:'unknown'};
  const ordered=observations.filter(r=>r?.subject===miss.subject&&validDate(r.time)&&day(r)>day(miss))
    .sort((a,b)=>Date.parse(a.time)-Date.parse(b.time));
  let recovery,transfer;
  const attempts=new Set([miss.attempt]),failed=new Set();
  for(const r of ordered){
    // The same confirmed answer can be projected from both a worksheet
    // and its source history. It must not advance more than one stage.
    if(attempts.has(r.attempt))continue;
    if(r.source===miss.source&&usable(r)&&r.correct===false){
      recovery=transfer=undefined;
      failed.add(day(r));
      attempts.add(r.attempt);
      continue;
    }
    if(!clean(r)||failed.has(day(r)))continue;
    if(!recovery){
      if(r.source!==miss.source||!named(miss.edition)||r.edition!==miss.edition||
         !named(miss.keyRevision)||r.keyRevision!==miss.keyRevision)continue;
      recovery=r;
      attempts.add(r.attempt);
    }else if(!transfer&&day(r)>day(recovery)&&r.firstExposure===true&&r.exposureChecked===true&&
      r.independent===true&&distinct(miss,r)&&samePoint(miss,r)){
      transfer=r;
      attempts.add(r.attempt);
    }
  }
  return transfer?{stage:'confirmed',recovery:recovery.attempt,transfer:transfer.attempt}:
    recovery?{stage:'recovered',recovery:recovery.attempt}:{stage:'practice'};
}

// A chapter match or even two wrong answers is not evidence of confusing
// two rules. Only verified, directional evidence can propose a pair.
export function contrastSuggestion(subject,selected,pairs,events){
  if(!['행정법','행정학'].includes(subject))return;
  const themes=new Set(selected),candidates=[];
  const ids=new Set(),ambiguous=new Set();
  for(const pair of pairs){
    if(ids.has(pair.id))ambiguous.add(pair.id);
    ids.add(pair.id);
  }
  for(const p of pairs){
    if(!named(p.id)||ambiguous.has(p.id)||p.subject!==subject||p.verified!==true||!named(p.rule)||!named(p.version)||
      !named(p.a)||!named(p.b)||p.a===p.b||!themes.has(p.a)||!themes.has(p.b))continue;
    const attempts=new Map(),conflicts=new Set();
    for(const r of events){
      if(r.subject!==subject||r.pair!==p.id||r.version!==p.version||!validDate(r.time)||!named(r.attempt)||
        r.withdrawn!==false||r.verified!==true||r.conflict!==false)continue;
      const direction=r.from===p.a&&r.to===p.b?1:r.from===p.b&&r.to===p.a?-1:0;
      if(!direction)continue;
      if(r.kind!=='explicit'&&!(r.kind==='choice'&&usable(r)&&r.correct===false&&r.positivePrompt===true&&
        r.answerPoint===r.from&&r.pickedPoint===r.to&&r.choiceVerified===true))continue;
      const prior=attempts.get(r.attempt);
      if(prior&&prior.direction!==direction)conflicts.add(r.attempt);
      const time=Date.parse(r.time);
      if(!prior||prior.time<time)attempts.set(r.attempt,{direction,time});
    }
    for(const k of conflicts)attempts.delete(k);
    if(!attempts.size)continue;
    const rows=[...attempts.values()];
    candidates.push({id:p.id,both:new Set(rows.map(r=>r.direction)).size===2,count:rows.length,
      latest:rows.reduce((v,r)=>Math.max(v,r.time),0)});
  }
  return candidates.sort((a,b)=>Number(b.both)-Number(a.both)||b.count-a.count||b.latest-a.latest||
    (a.id<b.id?-1:a.id>b.id?1:0))[0];
}
