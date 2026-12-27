import {paceContext,usableTime} from './pace-model.js';
import {passageIndex,repeatedReading,profileCopies} from './transfer-evidence.js';
import {covers} from './subject-grading.js';
import {gradeSummary,uncertainNumbers} from './paper-grading.js';
import {themes} from './model.js';
import {effectiveQuestion,topicLabel} from './b5-types.js';
import {identity,exactLocalPaperKey} from './exam-identity.js';
import {studyDay} from './study-events.js';
import {isPsatVerbal} from './psat-scope.js';
import {topicFor,priorExposure} from './diagnosis-model.js';
import {sheetPosition} from './session-format.js';

export const defaultTargets=Object.freeze({국어:37,영어:30,행정법:18,행정학:17});
export const examKinds=Object.freeze({
  national:'국가직 9급',local:'지방직 9급',seven:'국가직·지방직 7급',other:'기타 기출·시험지',
  creative:'창작 실전 동형',mock:'기출 조합 실전',drill:'취약 유형 집중',review:'오답 재풀이',custom:'기타 맞춤 문제지'
});
export const exposureNames={first:'최초 풀이',repeat:'재풀이',mixed:'일부 재풀이'};
export const round1=n=>Math.round(n*10)/10;
export const percentage=(n,total)=>total?round1(n*100/total):null;
export const average=list=>list.length?round1(list.reduce((n,x)=>n+x,0)/list.length):null;
export function examKind(d,paper){
  if(d.practicePaper)return 'creative';
  if(d.generatedItem?.drill)return 'drill';
  if(d.generatedItem)return 'custom';
  const key=identity(d.classificationLocked?d:{...d,exam:paper?.exam||d.exam,grade:paper?.grade||d.grade});
  const standard=['국가직','지방직'].includes(key.exam);
  if(standard&&key.grade==='7급')return 'seven';
  if(!standard||key.grade!=='9급')return 'other';
  return key.exam==='국가직'?'national':'local';
}

import {analysisArchive,blankPositions,paperOmissions,evidenceSample,gradeWeight,policyKey,modeFactor,localStudySource} from './analysis-policy.js';
export function performanceIndex(s,resources,passage){
  s=analysisArchive(s);
  const docs=new Map(s.documents.map(d=>[d.id,d])),papers=new Map((s.officialPapers||[]).map(p=>[p.id,p]));
  const catalog=new Map(themes({schemaVersion:1,books:s.books||[],guide:true}).filter(t=>t.enabled).map(t=>[t.id,t]));
  const tags=new Map((s.bankTags||[]).map(t=>[t.id,t])),local=new Map(s.questions.map(q=>[q.id,q]));
  const linked=new Map(),items=new Map(),attempts=[],localSource=localStudySource();
  function source(doc){
    if(!doc||doc.deleted)return;
    if(!linked.has(doc.id)){
      const paper=resources?.paperFor?.(doc)||papers.get(doc.officialPaperId);
      const p=doc.practicePaper;
      const key=doc.generatedItem?.drill?doc.generatedItem.noteId:paper?.id||doc.officialPaperId||
        localSource(doc,p?JSON.stringify(['practice',p.series,p.round,p.subject]):exactLocalPaperKey(doc)||doc.id);
      linked.set(doc.id,isPsatVerbal(doc)||isPsatVerbal(paper)?null:{paper,key,kind:examKind(doc,paper)});
    }
    return linked.get(doc.id);
  }
  // A revised practice booklet or duplicate official PDF is not a fresh first try.
  function describe(doc,number){
    const src=source(doc);
    if(!src||!Number.isInteger(number)||number<1||number>doc.count)return;
    const id=doc.id+'#'+number;
    if(items.has(id))return items.get(id);
    const paper=src.paper?.id||doc.officialPaperId||'',tag=tags.get(paper+'-Q'+number);
    const q=effectiveQuestion(doc,number,local.get(id),paper,tag);
    const {theme,concept}=topicFor(doc.subject,id,paper,number,q,tags,catalog);
    const related=q?.editVersions?.secondary||q?.guideOverride||q?.theme||q?.secondary?.length?q.secondary:tag?.secondary;
    const secondary=[...new Set(related||[])].filter(t=>t!==theme&&catalog.get(t)?.subject===doc.subject);
    const key=tag?.group&&tag.subject===doc.subject?JSON.stringify([doc.subject,tag.group]):src.key+'#'+number;
    const data={id,doc:doc.id,number,subject:doc.subject,key,theme,secondary,concept};
    items.set(id,data);return data;
  }
  // Training evidence belongs to a single printed position, not the shared
  // source. Keep it off the grade entries exported by serializeAttempt.
  const trainingHolds=new WeakMap(),focused=new WeakMap();
  const modes=new Map((s.studyModes||[]).map(m=>[m.id,m.mode]));
  function item(doc,number,serial,wrong,flag,grade,blanks){
    const info=describe(doc,number);if(!info)return;
    const detail=grade.details?.[serial],sample=evidenceSample(grade,serial);
    const entry={...info,serial,wrong,flag:!wrong&&flag,choice:detail?.choice||null,
      reason:(wrong||flag)&&detail?.reason||''};
    if(sample?.quality==='focus'&&usableTime(sample))focused.set(entry,sample);
    if(blanks?.has(serial))trainingHolds.set(entry,'omitted');
    else if(!wrong&&!flag&&(sample?.assisted===true||sample?.doubt===true))trainingHolds.set(entry,'unconfirmed');
    return entry;
  }
  function add(a,date,kind,title,entries,minutes,sourceId,sheet=false){
    const day=studyDay(date);
    if(!day||!entries.length||entries.some(e=>!e))return;
    const factor=modeFactor[modes.get(policyKey(a.id,sheet))]??1;
    for(const entry of entries){
      const doc=docs.get(entry.doc),src=source(doc);
      src.weight??=gradeWeight(doc,src.paper);
      if(src.weight*factor<.75&&!trainingHolds.has(entry))trainingHolds.set(entry,'support');
    }
    const subject=entries[0].subject,total=entries.length;
    const wrong=entries.filter(e=>e.wrong).length,flags=entries.filter(e=>e.flag).length;
    const timed=Number.isInteger(minutes)&&minutes>=1&&minutes<=999;
    attempts.push({id:a.id,sourceId,sheet,date,day,title,kind,subject,total,correct:total-wrong,wrong,flags,
      score:percentage(total-wrong,total),minutes:timed?minutes:null,seconds:timed?round1(60*minutes/total):null,
      minutes25:timed?round1(25*minutes/total):null,entries});
  }
  for(const a of s.sessions){
    const d=docs.get(a.doc);
    if(a.kind==='worksheet'||!gradeSummary(a)||!source(d))continue;
    const g=a.grading,wrong=new Set(g.wrong),doubt=uncertainNumbers(a),blanks=paperOmissions(g,d.count);
    const rows=Array.from({length:g.total},(_,i)=>item(d,i+1,i+1,wrong.has(i+1),doubt.has(i+1),g,blanks));
    add(a,a.solvedAt||g.updated||a.date,source(d).kind,d.title,rows,g.minutes,d.id);
  }
  const plans=new Map((s.collectionPlans||[]).map(p=>[p.id,p.mode]));
  for(const w of s.worksheets||[]){
    for(const a of w.attempts||[]){
      if(!a.confirmed)continue;
      const wrong=new Set(a.wrong),flag=new Set(a.uncertain),buckets=new Map(),blanks=blankPositions(w,a);
      for(const [i,r] of w.refs.entries()){
        if(!covers(w,a,i+1))continue;
        const d=docs.get(r.doc),n=i+1,subject=sheetPosition(w,n)?.subject||d?.subject;
        if(!buckets.has(subject))buckets.set(subject,[]);
        const entry=subject===d?.subject?item(d,r.number,n,wrong.has(n),flag.has(n),a,blanks):null;
        buckets.get(subject).push(entry);
      }
      for(const [subject,rows] of buckets){
        if(rows.some(e=>!e))continue;
        const first=docs.get(rows[0].doc);
        const full=first.practicePaper&&rows.length===25&&rows.every((e,i)=>e.doc===first.id&&e.number===i+1);
        const kind=w.training?'drill':w.daily?'review':w.planId?(plans.get(w.planId)==='mock'?'mock':'custom'):
          w.numbering?full?'creative':'mock':w.fromSearch?'custom':'review';
        add(a,a.confirmedAt||a.updated||a.created,kind,w.title,rows,a.minutes?.[subject],w.id,true);
      }
    }
  }
  attempts.sort((a,b)=>Date.parse(a.date)-Date.parse(b.date));
  const seen=new Map(),missed=new Set(),priorMiss=new WeakSet();
  const shared=new WeakSet(),measured=[],repeated=repeatedReading(passage||passageIndex(docs,local,resources));
  const prior=priorExposure(s,local,docs,(doc,n)=>describe(docs.get(doc),n),resources);
  for(const a of attempts){
    const fresh=new Set();
    for(const r of a.entries){
      if(repeated(r))shared.add(r);
      const previous=seen.get(r.key);
      if(missed.has(r.key))priorMiss.add(r);
      r.duplicate=fresh.has(r.key);
      r.first=!previous&&!r.duplicate&&!prior(r,a.date);
      if(r.first&&focused.has(r)&&!['support','omitted'].includes(trainingHolds.get(r))){
        const groups=[{theme:r.theme,key:JSON.stringify([r.subject,r.theme,''])}];
        measured.push({entry:r,kind:'grade',day:a.day,subject:r.subject,fresh:true,groups,sample:focused.get(r)});
      }
      r.repeatedWrong=Boolean(r.wrong&&previous?.misses);
      r.afterWrong=Boolean(previous?.wrong);
      r.afterFlag=Boolean(previous?.flag);
      fresh.add(r.key);
    }
    // Multiple printed occurrences contribute to the score. They are never
    // treated as separate re-tests showing recovery within the same sitting.
    const strongest=new Map();
    for(const r of a.entries){
      const prev=strongest.get(r.key);
      if(!prev||(!prev.wrong&&(r.wrong||r.flag)))strongest.set(r.key,r);
    }
    for(const [key,r] of strongest){
      // The printed score keeps every occurrence. A submitted blank or
      // support-only exercise is not a prior concept failure.
      if(r.wrong&&!trainingHolds.has(r))missed.add(key);
      seen.set(key,{wrong:r.wrong,flag:r.flag,misses:(seen.get(key)?.misses||0)+Number(r.wrong)});
    }
    a.firstCount=a.entries.filter(q=>q.first).length;
    a.exposure=!a.firstCount?'repeat':a.firstCount===a.total?'first':'mixed';
  }
  // Independence is a narrower question than first exposure. Keep this
  // view out of the printed entries and recompute it for the selected end date.
  function independent(to,profiles,comparison){
    const copy=profileCopies(profiles,docs,resources),held=new WeakSet();
    if(copy)for(const a of attempts){
      if(to&&a.day>to)continue;
      for(const q of a.entries)if(copy(q))held.add(q);
    }
    if(measured.length){
      const samples=to?measured.filter(e=>e.day<=to):measured;
      const pace=comparison||paceContext(samples,s.paceTargets);
      for(const e of samples)if(!e.entry.wrong&&!e.entry.flag&&pace.compare(e)?.slow)held.add(e.entry);
    }
    return q=>q.first&&!shared.has(q)&&!held.has(q);
  }
  return {attempts,docs,catalog,describe,seen,trainingHolds,priorMiss,independent};
}
export const inScope=(a,{subject,from,to,kind,exposure}={})=>(!subject||a.subject===subject)&&(!from||a.day>=from)&&
  (!to||a.day<=to)&&(!kind||a.kind===kind)&&(!exposure||a.exposure===exposure);
// Group by the first time the question was actually seen, even outside the
// selected period. Reprints of one question in the same sitting count once.
export function exposureRates(attempts,scope={}){
  const rows=new Map();
  const empty=()=>({correct:0,total:0});
  for(const a of attempts){
    if(!inScope(a,scope))continue;
    if(!rows.has(a.subject))rows.set(a.subject,{subject:a.subject,first:empty(),repeat:empty()});
    const group=rows.get(a.subject),seen=new Map();
    for(const item of a.entries){
      const old=seen.get(item.key);
      if(old){old.wrong||=item.wrong;continue}
      seen.set(item.key,{first:item.first,wrong:item.wrong});
    }
    for(const r of seen.values()){
      const b=r.first?group.first:group.repeat;
      b.total++;if(!r.wrong)b.correct++;
    }
  }
  return [...rows.values()];
}
export function paceSummary(rows,target){
  const total=rows.reduce((n,a)=>n+a.total,0),correct=rows.reduce((n,a)=>n+a.correct,0),timed=rows.filter(a=>a.minutes);
  const questions=timed.reduce((n,a)=>n+a.total,0),minutes=timed.reduce((n,a)=>n+a.minutes,0);
  const per=questions?minutes/questions:null;
  return {count:rows.length,total,correct,accuracy:percentage(correct,total),timed:timed.length,
    timedAccuracy:percentage(timed.reduce((n,a)=>n+a.correct,0),questions),
    seconds:per?round1(per*60):null,minutes25:per?round1(per*25):null,
    target:target||null,delta:per&&target?round1(per*25-target):null};
}
export function performanceGroups(attempts,scope={},size=5,targets=defaultTargets){
  const groups=new Map();
  for(const row of attempts){
    if(!inScope(row,scope))continue;
    const key=[row.subject,row.kind,row.exposure].join('|');
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(row);
  }
  return [...groups.values()].map(rows=>{
    const last=rows.at(-1),{subject,kind,exposure,day}=last,target=targets[subject];
    const recent=paceSummary(rows.slice(-size),target),previous=paceSummary(rows.slice(-2*size,-size),target);
    return {subject,kind,exposure,day,count:rows.length,recent,previous,latestId:last.id,
      accuracyChange:previous.count?round1(recent.accuracy-previous.accuracy):null,
      secondsChange:previous.timed&&recent.timed?round1(recent.seconds-previous.seconds):null};
  }).sort((a,b)=>b.day.localeCompare(a.day));
}
// The principal type owns the denominator. Additional labels remain searchable
// but never multiply a question's weight. A scarce sample is not a low grade.
export const minimumFresh=5;
export function mastery(rows,catalog,holds,priorMiss,independentGrade=q=>q.first){
  const buckets=new Map();
  for(const a of rows){
    const representatives=new Map();
    for(const q of a.entries){
      const key=JSON.stringify([q.subject,q.theme||'']);
      if(!buckets.has(key))buckets.set(key,{subject:q.subject,theme:q.theme||'',items:[]});
      const item={...q,day:a.day,independent:independentGrade(q),held:holds?.has(q),priorMiss:priorMiss?priorMiss.has(q):q.afterWrong};
      buckets.get(key).items.push(item);
      // Preserve each printed grade. Conflicting copies are not a
      // reliable mastery sample, whichever one was printed first.
      if(!q.duplicate)representatives.set(q.key,item);
      else{
        const first=representatives.get(q.key);
        if(!first)continue;
        if(item.held||item.wrong!==first.wrong||item.flag!==first.flag)first.held=true;
      }
    }
  }
  const rate=list=>percentage(list.filter(x=>!x.wrong).length,list.length);
  return [...buckets.values()].map(({subject,theme,items})=>{
    const t=catalog.get(theme),first=items.filter(q=>q.first),again=items.filter(q=>!q.first&&!q.duplicate);
    const eligible=items.filter(q=>!q.held&&!q.duplicate),independent=eligible.filter(q=>q.independent);
    const recovered=eligible.filter(q=>q.priorMiss&&q.afterWrong&&!q.wrong&&!q.flag);
    const accuracy=rate(items),freshAccuracy=rate(first),recent=items.slice(-5);
    const failed=items.filter(q=>q.repeatedWrong&&!q.duplicate).length,flags=items.filter(q=>q.flag).length;
    const firstRate=percentage(independent.filter(q=>!q.wrong&&!q.flag).length,independent.length);
    // Low confidence is a reason to check, not evidence of several errors.
    const sparse=independent.length<minimumFresh||firstRate<75&&independent.filter(q=>q.wrong).length<2;
    const status=!t?'미분류':sparse?'판단 보류':firstRate<50?'집중':firstRate<75?'취약':firstRate<90?'양호':'안정';
    const previous=first.slice(-10,-5),latest=first.slice(-5);
    const strength=eligible.reduce((x,q)=>x+(q.wrong?3:q.flag?1:0)+(q.repeatedWrong&&q.priorMiss?2:0),0);
    return {subject,theme,title:topicLabel(t)||'미분류',...(t?.guide?{code:t.code,page:t.page}:{}),total:items.length,
      wrong:items.filter(q=>q.wrong).length,flags,accuracy,first:first.length,freshAccuracy,confidentFreshAccuracy:firstRate,
      repeats:again.length,duplicates:items.length-again.length-first.length,repeatAccuracy:rate(again),lastRetest:again.at(-1)?.day||null,
      last:items.at(-1).day,repeatedWrong:failed,recovered:recovered.length,recentAccuracy:rate(recent),recentCount:recent.length,
      previousFreshAccuracy:previous.length===5?rate(previous):null,recentFreshAccuracy:rate(latest),
      freshChange:previous.length===5?round1(rate(latest)-rate(previous)):null,status,
      priority:strength?round1((strength/(eligible.length+3))*(1+eligible.slice(-5).filter(q=>q.wrong||q.flag).length/5)):0};
  }).sort((a,b)=>b.priority-a.priority||b.total-a.total||a.title.localeCompare(b.title,'ko'));
}
export function lastRevisionByTheme(index,s,scope={}){
  s=analysisArchive(s);
  const out=new Map(),questions=new Map(s.questions.map(q=>[q.id,q]));
  function visit(theme,day){
    if(theme&&day&&(!scope.to||day<=scope.to)&&(!scope.from||day>=scope.from)&&(!out.has(theme)||out.get(theme)<day))out.set(theme,day);
  }
  for(const a of index.attempts)if(inScope(a,scope))for(const q of a.entries)if(!q.first)visit(q.theme,a.day);
  if(!scope.kind&&!scope.exposure)for(const r of s.reviews||[]){
    const q=questions.get(r.q);if(!q||r.worksheetAttempt)continue;
    const d=index.docs.get(q.doc);
    if(!scope.subject||d?.subject===scope.subject)visit(index.describe(d,q.number)?.theme,studyDay(r.date));
  }
  return out;
}
export function scopedMastery(index,s,scope={}){
  const rows=index.attempts.filter(a=>inScope(a,scope)),d=lastRevisionByTheme(index,s,scope);
  return mastery(rows,index.catalog,index.trainingHolds,index.priorMiss,index.independent?.(scope.to,scope.profiles)).map(t=>({...t,lastReview:d.get(t.theme)||null}));
}
export function targetMap(values={}){
  return Object.fromEntries(Object.entries(defaultTargets).map(([s,v])=>[s,Number.isInteger(values?.[s])&&values[s]>=1&&values[s]<=120?values[s]:v]));
}
export function serializeAttempt(a){
  return {...a,kindLabel:examKinds[a.kind],entries:a.entries.map(({key,...r})=>({...r,
    confidence:r.flag?'uncertain':r.wrong?'incorrect':'unmarked'}))};
}

// Use one observation per recorded sitting for the same source, including
// repeated positions in a single print. Only compare matched questions.
export function reviewComparison(attempts,scope={}){
  const map=new Map(),result=new Map();
  for(const a of attempts){
    if(!inScope(a,scope))continue;
    const marks=new Map();
    for(const q of a.entries){
      const score=q.wrong?0:q.flag?1:2;
      if(!marks.has(q.key)||score<marks.get(q.key))marks.set(q.key,score);
    }
    for(const [key,outcome] of marks){
      const old=map.get(key);
      if(!old){map.set(key,{subject:a.subject,before:outcome});continue}
      old.after=outcome;
    }
  }
  for(const {before,after,subject} of map.values()){
    if(after==null)continue;
    if(!result.has(subject))result.set(subject,{subject,count:0,beforeCorrect:0,afterCorrect:0,improved:0,regressed:0,stillWrong:0,uncertain:0});
    const r=result.get(subject);r.count++;
    if(before)r.beforeCorrect++;
    if(after)r.afterCorrect++;
    if(!before&&after===2)r.improved++;
    if(before&&!after)r.regressed++;
    if(!before&&!after)r.stillWrong++;
    if(after===1)r.uncertain++;
  }
  return [...result.values()].map(r=>({...r,before:percentage(r.beforeCorrect,r.count),after:percentage(r.afterCorrect,r.count)}));
}

export function markSummary(rows){
  const groups=new Map();
  for(const a of rows){
    if(!groups.has(a.subject))groups.set(a.subject,{subject:a.subject,wrong:0,uncertain:0,withoutReason:0,
      recordedChoice:0,wrongReasons:{},uncertainReasons:{}});
    const g=groups.get(a.subject);
    for(const q of a.entries){
      if(!q.flag&&!q.wrong)continue;
      if(q.wrong)g.wrong++;else g.uncertain++;
      if(q.choice)g.recordedChoice++;
      const reasons=q.wrong?g.wrongReasons:g.uncertainReasons;
      if(!q.reason){g.withoutReason++;continue}
      if(!Object.hasOwn(reasons,q.reason))Object.defineProperty(reasons,q.reason,{value:0,enumerable:true,writable:true});
      reasons[q.reason]++;
    }
  }
  return [...groups.values()];
}
