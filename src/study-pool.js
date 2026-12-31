import {analysisArchive,gradeWeight} from './analysis-policy.js';
import {practiceHistory} from './topic-practice.js';
import {performanceIndex} from './performance.js';
import {recommendationYears} from './recommendation-years.js';
import {studyDay} from './study-events.js';
import {recommendationFilter} from './question-scope.js';
import {archiveSittings,dimensions,experienced} from './exam-sittings.js';
import {materialKind} from './materials.js';
import {policySubject,reviewInfo} from './source-review.js';
import {isPsatVerbal} from './psat-scope.js';

const key=(subject,theme,concept='')=>JSON.stringify([subject,theme,concept]);
// A second form of a sitting is never a safe source of "new" exercises
// without a reliable one-to-one mapping. Prefer a different sitting.
export function exercisePool(archive,resources,files,now=new Date()){
  const outside=recommendationFilter(archive,resources);
  const scoped=analysisArchive(archive),history=performanceIndex(scoped,resources);
  const docs=[...archive.documents,...(resources.virtual||[])],lookup=new Map(docs.map(d=>[d.id,d]));
  const sitting=archiveSittings(archive,resources,docs),past=experienced(archive,resources);
  const papers=docs.filter(d=>!d.deleted&&!d.generatedItem&&!d.practicePaper&&!d.libraryHidden&&
    d.type!=='모의고사'&&d.hash&&materialKind(d)==='문제지'&&!isPsatVerbal(d)&&d.count>0&&d.count<=300);
  const years=recommendationYears(papers,d=>resources.paperFor(d),studyDay(now));
  const byId=new Map(archive.questions.map(q=>[q.id,q])),tags=new Map((archive.bankTags||[]).map(t=>[t.id,t]));
  const reserved=new Set(),protectedKeys=new Set(),holds=new Set(),seen=new Set(),usedTopic=new Set(),editions=new Map(),printed=new Set(),excluded=new Set();
  const snapshot=practiceHistory(archive,{includeBlankRuns:true});
  const seenIds=new Set([...snapshot.results.keys(),...archive.events.map(e=>e.q)]);
  // An excluded item is still familiar, but it cannot close a topic gap.
  const learned=scoped===archive?seenIds:new Set([...practiceHistory(scoped,{includeBlankRuns:true}).results.keys(),
    ...scoped.events.map(e=>e.q)]);
  const manual=new Set((archive.nextPaperPreferences||[]).filter(r=>r.mode==='reserved').flatMap(r=>r.keys));
  for(const d of docs){
    if(d.deleted)continue;
    if(manual.size&&sitting(d).keys.some(k=>manual.has(k)))reserved.add(d.id);
    const p=resources.paperFor(d);
    const e=sitting(d).id;editions.set(d.id,e);
    const completed=past(d)||['풀이 완료','복습 필요','복습 완료'].includes(d.studyState);
    for(let n=1;n<=d.count&&n<=300;n++){
      const id=d.id+'#'+n,q=byId.get(id),tag=tags.get((p?.id||d.officialPaperId)+'-Q'+n);
      if(outside(d,n)||policySubject(d.subject)&&reviewInfo(q?.lawReview?q:tag,d).blocked)holds.add(id);
      if(completed){seenIds.add(id);learned.add(id)}
      if(reserved.has(d.id))protectedKeys.add(history.describe(d,n)?.key);
    }
  }
  const included=new Set(scoped.sessions);
  for(const a of archive.sessions)if(a.solvedAt&&a.kind!=='worksheet'&&!a.grading){
    const d=lookup.get(a.doc);
    if(d)for(let n=1;n<=d.count&&n<=300;n++){
      const id=a.doc+'#'+n;
      seenIds.add(id);if(included.has(a))learned.add(id);
    }
  }
  const usedEdition=new Map();
  for(const id of seenIds){
    const i=id.lastIndexOf('#'),doc=lookup.get(id.slice(0,i)),n=Number(id.slice(i+1));
    const r=doc&&history.describe(doc,n);
    if(!r)continue;
    seen.add(r.key);
    if(learned.has(id)){
      if(r.theme)usedTopic.add(key(r.subject,r.theme));
      if(r.concept)usedTopic.add(key(r.subject,r.theme,r.concept));
    }
    const ed=editions.get(doc.id);
    if(!usedEdition.has(ed))usedEdition.set(ed,new Set());
    usedEdition.get(ed).add(doc.id);
  }
  for(const r of archive.outputLog||[])if(r.type==='문제지'&&Date.parse(r.at)<=+now&&+now-Date.parse(r.at)<30*86400000)
    for(const id of r.questions||[])printed.add(id);
  for(const r of archive.nextPaperPreferences||[])if(r.mode!=='available')for(const k of r.keys)excluded.add(k);

  const buckets=new Map(),appearances=new Map(),available=new Set(),unseen=new Map(),catalog=[];
  function appearance(k,ed){
    if(!appearances.has(k))appearances.set(k,new Set());
    appearances.get(k).add(ed);
  }
  function put(k,r){
    if(!buckets.has(k))buckets.set(k,new Map());
    const list=buckets.get(k);
    if(!list.has(r.key)||r.score>list.get(r.key).score)list.set(r.key,r);
  }
  const lastYear=new Map();
  for(const d of papers)if(files.has(d.hash)&&years.has(d.id)&&gradeWeight(d,resources.paperFor(d))>=.9)
    lastYear.set(d.subject,Math.max(lastYear.get(d.subject)||0,years.get(d.id)));
  for(const d of papers){
    const p=resources.paperFor(d),year=years.get(d.id),ed=editions.get(d.id);
    if(!year||!files.has(d.hash)||isPsatVerbal(p))continue;
    const used=usedEdition.get(ed),family=sitting(d);
    const blocked=family.keys.some(k=>excluded.has(k))||used&&(!used.has(d.id)||used.size>1);
    const grade=dimensions(d.classificationLocked?d:{...d,grade:p?.grade||d.grade,exam:p?.exam||d.exam}).grade;
    if(grade==='9급'||grade==='7급')catalog.push({doc:d,year,grade,ed,paper:p,family,used:!!used?.has(d.id)});
    const weight=gradeWeight(d,p);
    if(weight<.8&&grade!=='7급')continue;
    const recent=year>=lastYear.get(d.subject)-4;
    const style=['국어','영어'].includes(d.subject)&&year>=2025;
    const hasKeys=Boolean(p?.answerHash&&files.has(p.answerHash)||resources.hasManualAnswers?.(d)||resources.hasNoteAnswers?.(d));
    for(let n=1;n<=d.count;n++){
      const row=history.describe(d,n);
      if(!row||holds.has(row.id))continue;
      if(weight>=.8&&recent){
        if(row.theme)appearance(key(row.subject,row.theme),ed);
        if(row.concept)appearance(key(row.subject,row.theme,row.concept),ed);
      }
      if(blocked||protectedKeys.has(row.key)||seen.has(row.key)||seenIds.has(row.id))continue;
      if(weight>=.8)available.add(d.subject);
      const printedBefore=printed.has(row.id)||printed.has(p?.id+'-Q'+n);
      const bonus=byId.get(row.id)?.solution?.answer||hasKeys?12:0;
      const score=bonus+weight*8+year*.4+(style?8:0)-(printedBefore?10:0);
      const ref={...row,score,year,recent,ed};
      unseen.set(row.id,ref);
      if(weight<.8)continue;
      if(row.theme)put(key(row.subject,row.theme),ref);
      if(row.concept)put(key(row.subject,row.theme,row.concept),ref);
    }
  }
  for(const [k,b] of buckets)buckets.set(k,[...b.values()].sort((a,b)=>b.score-a.score||a.number-b.number||a.id.localeCompare(b.id)));
  const safe=id=>{
    const i=id.lastIndexOf('#'),d=lookup.get(id.slice(0,i));
    return d&&!d.deleted&&files.has(d.hash)&&!holds.has(id)&&
      (!protectedKeys.size||!protectedKeys.has(history.describe(d,Number(id.slice(i+1)))?.key));
  };
  return {buckets,usedTopic,appearances,available,safe,holds,history,catalog,seen,seenIds,unseen};
}
