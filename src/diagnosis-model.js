import {passageIndex,repeatedReading,profileCopies} from './transfer-evidence.js';
import {experienced} from './exam-sittings.js';
import {paperKey,versionOf} from './practice-versions.js';
import {paceContext} from './pace-model.js';
import {analysisArchive,evidenceFor,omissionCheck,originalArchive,localStudySource} from './analysis-policy.js';
import {covers} from './subject-grading.js';
import {learningPlan} from './learning-plan.js';
import {isPsatVerbal} from './psat-scope.js';
import {subjects as studySubjects} from './model.js';
import {auditAttempts} from './study-insights.js';
import {studyDay,validDay} from './study-events.js';
import {worksheetDoubts} from './worksheet-model.js';

export const periods=['7일','30일','3개월','전체','오늘','6개월','직접 지정'];
const dayMs=86400000;
const at=day=>Date.parse(day+'T12:00:00Z');
const iso=date=>date.toISOString().slice(0,10);
export function rangeFor(period,today=studyDay(new Date()),custom=[]){
  if(!validDay(today))throw Error('분석 기준일을 확인하세요.');
  if(period==='직접 지정'){
    if(!validDay(custom[0])||!validDay(custom[1])||custom[0]>custom[1])throw Error('시작일과 종료일을 확인하세요.');
    return custom.slice(0,2);
  }
  if(period==='전체')return ['',today];
  const date=new Date(at(today));
  if(period.endsWith('개월')){
    const number=Number.parseInt(period,10),day=date.getUTCDate();
    date.setUTCDate(1);date.setUTCMonth(date.getUTCMonth()-number);
    const last=new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,0)).getUTCDate();
    date.setUTCDate(Math.min(day,last)+1);
  }else date.setUTCDate(date.getUTCDate()-(period==='오늘'?0:Number.parseInt(period,10)-1));
  return [iso(date),today];
}
function lower(rows,day,after=false){
  let lo=0,hi=rows.length;
  while(lo<hi){const mid=Math.floor((lo+hi)/2);if(rows[mid].day<day||after&&rows[mid].day===day)lo=mid+1;else hi=mid}
  return lo;
}
// Equal-length Korean calendar windows. “전체” has no comparable predecessor.
export function previousRange(from,to){
  if(!from)return null;
  const begin=new Date(at(from)-(at(to)-at(from)+dayMs));
  if(!Number.isFinite(+begin)||begin.getUTCFullYear()<1)return null;
  return [iso(begin),iso(new Date(at(from)-dayMs))];
}

import {sourceAnnotations} from './mark-details.js';
import {effectiveQuestion} from './b5-types.js';
// A local edit, including clearing the primary theme, wins over bank defaults.
export function topicFor(subject,id,paper,n,q,tags,themeMap){
  const official=paper&&paper+'-Q'+n,tag=tags.get(official);
  const t=tag?.subject===subject?tag:null;
  const local=themeMap.get(q?.theme)?.subject===subject?q.theme:'';
  const override=Boolean(q?.guideOverride||q?.editVersions?.theme||local&&local!==t?.theme);
  const primary=q?.classificationNeedsReview?'':local||(!override&&t?.theme)||'';
  const theme=themeMap.get(primary)?.subject===subject?primary:'';
  const concept=q?.classificationNeedsReview?'':q?.concept?.trim()||(!override&&t?.concept?.trim())||'';
  return {theme,concept,key:t?.group?subject+'|'+t.group:official||id};
}
const increment=(map,key)=>map.set(key,(map.get(key)||0)+1);
const ratio=(correct,total)=>total?Math.round(100*correct/total):null;
function metrics(){return {wrong:0,tested:0,correct:0,partial:0,reviewed:0,reviewCorrect:0,ids:new Set(),repeated:new Set(),answered:new Set(),reasons:new Map(),last:'',marked:new Set()}}
function count(m,e){
  m.last=e.day;m.answered.add(e.key);
  if(e.uncertain)(m.pendingConfidence??=new Set()).add(e.key);
  else if(e.kind!=='partial')m.pendingConfidence?.delete(e.key);
  if(e.kind==='wrong'){m.wrong++;m.ids.add(e.key);if(e.repeat)m.repeated.add(e.key);if(e.reason)increment(m.reasons,e.reason)}
  if(e.kind==='grade'){m.tested++;m.marked.add(e.key);if(e.correct)m.correct++}
  if(e.kind==='partial')m.partial++;
  if(e.kind==='review'){m.reviewed++;if(e.correct)m.reviewCorrect++}
}
function visitStudyEvents(s,questions,visit,{byPosition=false}={}){
  const annotations=sourceAnnotations(s);
  const sessions=new Map(s.sessions.map(a=>[a.id,a]));
  for(const e of s.events){
    const a=sessions.get(e.session),q=questions.get(e.q);
    if(q)visit(q.doc,e.number,e.date,'wrong',false,a?.grading?.details?.[e.number]?.reason||annotations.get(e.session+'#'+e.number)?.reason||'',e,e.session,
      a?.kind==='worksheet'?'sheet':a?.grading?.confirmed?'graded':a?.grading?'partial':'individual');
  }
  for(const a of s.sessions){
    const g=a.grading;if(!g)continue;
    if(g.confirmed){
      const wrong=new Set(g.wrong);
      for(let n=1;n<=g.total;n++)visit(a.doc,n,a.solvedAt||g.updated,'grade',!wrong.has(n),'',null,a.id,undefined,
        g.details?.[n]?.uncertain===true&&!wrong.has(n));
    }else for(const [n,value] of Object.entries(g.details||{}))if(value.state==='정답')
      visit(a.doc,Number(n),g.updated,'partial',true,'',null,a.id,undefined,value.uncertain===true);
  }
  const submitted=new Set();
  for(const w of s.worksheets||[])for(const a of w.attempts||[])if(a.confirmed){
    submitted.add(a.id);
    // History counts each △ once. Recovery requires confidence in the original
    // question, including any other occurrence on the same sheet.
    const wrong=new Set(a.wrong),first=new Map(),doubts=byPosition?new Set(a.uncertain):worksheetDoubts(w,a);
    w.refs.forEach((r,i)=>{
      if(!covers(w,a,i+1))return;
      // markWorksheet creates one source session for every document.
      if(!first.has(r.doc))first.set(r.doc,i);
      visit(r.doc,r.number,a.confirmedAt||a.updated,'grade',!wrong.has(i+1),'',null,a.id+'/source-'+first.get(r.doc),undefined,
        !wrong.has(i+1)&&doubts.size>0&&doubts.has(byPosition?i+1:r.doc+'#'+r.number),i+1);
    });
  }
  for(const v of s.reviews||[]){
    const q=questions.get(v.q);
    if(!q||!['정답','오답'].includes(v.outcome))continue;
    // A submitted worksheet also writes a review for the notebook. Its grade
    // above already carries the actual uncertainty, assistance and timing.
    if(v.worksheetAttempt&&submitted.has(v.worksheetAttempt))continue;
    visit(q.doc,q.number,v.date,'review',v.outcome==='정답');
  }
}

// An ignored round still establishes exposure. Its score, reason, time spent
// and recurrence must never be included in the next diagnosis or forecast.
export function priorExposure(s,questions,docs,ref,resources){
  const raw=s[originalArchive],past=experienced(s,resources),first=new Map();
  if(raw){
    const omitted=new Set(raw.studyModes.filter(m=>m.mode==='off').map(m=>m.id));
    const originals=new Set(raw.sessions.filter(a=>a.kind!=='worksheet').map(a=>a.id));
    visitStudyEvents(raw,questions,(doc,n,time,kind,ok,reason,ev,session)=>{
      if(!time||!session)return;
      const keyId=originals.has(session)?'paper:'+session:'sheet:'+session.replace(/\/source-\d+$/u,'');
      if(!omitted.has(keyId))return;
      const key=ref(doc,n)?.key,at=Date.parse(time);
      if(key&&Number.isFinite(at)&&(!first.has(key)||at<first.get(key)))first.set(key,at);
    });
  }
  return (r,time)=>past(docs.get(r.doc))||first.has(r.key)&&first.get(r.key)<=Date.parse(time);
}

// The history screen can collect theme observations during the same scan.
// It doesn't build the heavier concept/learning-plan index.
export function historyCounts(s,docs,resources,onFocus,onRecord){
  s=analysisArchive(s);
  const byDay=new Map(), dates=new Map(), subjects=new Map();
  const official=new Map((s.officialPapers||[]).map(p=>[p.id,p]));
  const counts=()=>({wrong:0,tested:0,correct:0});
  const questions=new Map(s.questions.map(q=>[q.id,q]));
  visitStudyEvents(s,questions,(id,number,time,kind,correct,reason,event,session,source,uncertain)=>{
    if(!time)return;
    if(!subjects.has(id)){
      const doc=docs.get(id);
      const paper=doc&&!doc.deleted&&(resources?.paperFor(doc)||official.get(doc.officialPaperId));
      subjects.set(id,doc&&!doc.deleted&&!isPsatVerbal(doc)&&!isPsatVerbal(paper)?doc.subject:null);
    }
    const subject=subjects.get(id);
    if(subject==null)return;
    if(!dates.has(time))dates.set(time,studyDay(time));
    const day=dates.get(time);
    if(!day)return;
    if(!byDay.has(day))byDay.set(day,new Map());
    const groups=byDay.get(day);
    if(!groups.has(subject))groups.set(subject,counts());
    const row=groups.get(subject);
    if(kind==='wrong'&&reason||kind==='grade'&&correct&&uncertain)
      onFocus?.({id,number,day,subject,reason:kind==='wrong'?reason:''});
    if(kind==='wrong')row.wrong++;
    if(kind==='grade'){row.tested++;if(correct)row.correct++}
    if(onRecord&&(kind==='grade'||kind==='wrong'))onRecord(id,number,day,subject,kind,correct);
  },{byPosition:true});
  const ordered=[...byDay].sort(([a],[b])=>a.localeCompare(b));
  return function select(subject,from,to){
    const total=counts(), days=new Map();
    for(const [day,groups] of ordered){
      if(day<from||day>to||subject&&!groups.has(subject))continue;
      const row=counts();
      for(const [key,value] of groups){
        if(subject&&subject!==key)continue;
        row.wrong+=value.wrong;row.tested+=value.tested;row.correct+=value.correct;
      }
      days.set(day,row);
      total.wrong+=row.wrong;total.tested+=row.tested;total.correct+=row.correct;
    }
    return {total,days,accuracy:ratio(total.correct,total.tested)};
  };
}
// Repagination can change a PDF hash even for a solution-only erratum.
// Follow an explicit revision chain per question. Equal titles, themes
// or series/round alone do not prove the printed questions are the same.
function practiceSource(documents){
  const local=localStudySource(),previous=new Map();
  for(const d of documents)if(d.practicePaper&&d.practiceHash)
    previous.set(d.practiceHash,previous.has(d.practiceHash)?null:d);
  const printed=q=>JSON.stringify([q.passage,q.prompt,q.choices,q.inline,q.underlines,q.answer]);
  return (d,n)=>{
    let owner=d;
    while(owner.practicePaper?.replaces){
      const next=owner.practicePaper,old=previous.get(next.replaces),p=old?.practicePaper;
      if(!p||old.subject!==d.subject||next.subject!==d.subject||paperKey(p)!==paperKey(next)||
         versionOf(p)!==versionOf(next)-1)break;
      const a=p.questions?.[n-1],b=next.questions?.[n-1];
      if(a?.number!==n||b?.number!==n||!a.prompt||!a.answer||!Array.isArray(a.choices)||
         !a.choices.length||printed(a)!==printed(b))break;
      owner=old;
    }
    return local(owner);
  };
}

export function diagnosisIndex(s,notebook,resources,profiles,exclude){
  s=analysisArchive(s);
  const evidenceMeta=evidenceFor(s,notebook.docs,resources),source=practiceSource(s.documents);
  const omitted=omissionCheck(s),exposed=new Map();
  const dates=new Map(),events=[],units=new Map(),references=new Map(),papers=new Map((s.officialPapers||[]).map(p=>[p.id,p]));
  const tags=new Map((s.bankTags||[]).map(t=>[t.id,t])),paperByDoc=new Map();
  const questions=new Map(s.questions.map(q=>[q.id,q]));
  const {themeMap}=notebook;
  function unit(subject,theme='',concept=''){
    const key=JSON.stringify([subject,theme,concept]);
    if(!units.has(key)){
      const t=themeMap.get(theme);
      units.set(key,{key,subject,theme,concept,title:concept||(t?[t.number,t.title].filter(Boolean).join(' '):'미분류'),path:t?.path||'',themeTitle:t?[t.number,t.title].filter(Boolean).join(' '):'',sources:new Set(),editions:new Set(),linked:new Set(),history:[],wrongs:[]});
    }
    return units.get(key);
  }
  for(const t of notebook.catalog)if(!t.guide)unit(t.subject,t.id);
  const validTheme=(id,subject)=>themeMap.get(id)?.subject===subject?id:'';
  function levels(subject,id,concept){
    const theme=validTheme(id,subject),main=unit(subject,theme);
    return concept?[main,unit(subject,theme,concept)]:[main];
  }
  for(const t of tags.values()){
    const p=papers.get(t.paperId);if(!p||p.subject!==t.subject||isPsatVerbal(p))continue;
    for(const g of levels(t.subject,t.theme,t.concept)){
      g.sources.add(t.group||t.id);g.editions.add(p.examId||p.id);g.linked.add(t.group?t.subject+'|'+t.group:t.id);
    }
  }
  function ref(doc,n){
    const id=doc+'#'+n;
    if(references.has(id))return references.get(id);
    const d=notebook.docs.get(doc);if(!d||d.deleted)return null;
    if(!paperByDoc.has(doc))paperByDoc.set(doc,resources?.paperFor(d)?.id||d.officialPaperId||'');
    const paper=paperByDoc.get(doc);
    if(isPsatVerbal(d)||isPsatVerbal(papers.get(paper))){references.set(id,null);return null}
    const local=effectiveQuestion(d,n,questions.get(id),paper,tags.get(paper+'-Q'+n));
    const {key:canonical,theme,concept}=topicFor(d.subject,id,paper,n,local,tags,themeMap);
    const key=paper?canonical:source(d,n)+'#'+n;
    const groups=levels(d.subject,theme,concept);
    for(const g of groups)g.linked.add(key);
    const value={id,key,doc,number:n,subject:d.subject,groups};references.set(id,value);return value;
  }
  function add(r,time,kind,correct=false,reason='',event=null,session,source,uncertain=false,serial){
    if(!r||!time||exclude?.(notebook.docs.get(r.doc),r.number))return;
    // Preserve exposure, never turn a submitted blank into a failure or a
    // pass. History and the original retry button still use the raw grade.
    if(!correct&&omitted(session,r.id,r.number,serial)){
      if(kind==='grade'&&(!exposed.has(r.key)||time<exposed.get(r.key)))exposed.set(r.key,time);
      return;
    }
    const clock=typeof time==='string'&&time.endsWith('Z')?time.slice(0,13):time;
    if(!dates.has(clock))dates.set(clock,studyDay(time));
    const day=dates.get(clock);if(day)events.push({...r,day,time,kind,correct,reason,event,session,source,uncertain,...evidenceMeta(r.doc,r.number,session,serial)});
  }
  visitStudyEvents(s,questions,(doc,n,...fields)=>add(ref(doc,n),...fields));
  events.sort((a,b)=>a.day.localeCompare(b.day)||a.time.localeCompare(b.time));
  const seen=new Set(),coreMisses=new Map(),first=new Set(),encountered=new Map();
  const previous=priorExposure(s,questions,notebook.docs,ref,resources);
  const passage=passageIndex(notebook.docs,questions,resources),repeated=repeatedReading(passage);
  const shared=new WeakSet(),copy=profileCopies(profiles,notebook.docs,resources);

  for(const e of events){
    const duplicate=e.kind==='grade'&&copy?.(e);
    if(repeated(e)||duplicate)shared.add(e);
    // The report also needs the context of misses without a submitted grade.
    // Copy only the cached primitive key, never the source or passage index.
    if(e.kind==='grade'||e.kind==='wrong'){
      const reading=passage(e.doc,e.number);
      if(reading)Object.defineProperty(e,'readingKey',{value:reading});
    }
    if(!encountered.has(e.key)&&e.kind!=='review')encountered.set(e.key,e.session);
    if(e.kind==='grade'){
      e.fresh=!first.has(e.key)&&encountered.get(e.key)===e.session&&!previous(e,e.time)&&
        (!exposed.has(e.key)||exposed.get(e.key)>e.time);
      first.add(e.key);
    }
    if(e.kind==='wrong'){
      e.repeat=seen.has(e.key);seen.add(e.key);
      const prior=coreMisses.get(e.key);
      e.coreRepeat=e.weight>=.75&&!!prior&&prior!==e.session;
      if(e.weight>=.75)coreMisses.set(e.key,e.session);
    }
    for(const g of e.groups){g.history.push(e);if(e.kind==='wrong')g.wrongs.push(e)}
  }
  const bookOrder=new Map(notebook.catalog.map((t,i)=>[t.id,i]));
  const subjectOrder=new Map([...new Set([...studySubjects,...[...units.values()].map(g=>g.subject)])].map((sub,i)=>[sub,i]));
  const orderedUnits=[...units.values()].sort((a,b)=>subjectOrder.get(a.subject)-subjectOrder.get(b.subject)||
    (bookOrder.get(a.theme)??1e9)-(bookOrder.get(b.theme)??1e9)||Number(Boolean(a.concept))-Number(Boolean(b.concept)));
  const cache=new Map();
  // Use exactly the same number of Korean calendar days immediately before
  // this window. Read full grades only, without building another topic index.
  function previousGrades(subject,from,to,start){
    const previous=previousRange(from,to);
    if(!previous)return null;
    const [since,end]=previous,subjects=new Map();
    for(let i=lower(events,since);i<start;i++){
      const e=events[i];if(e.kind!=='grade'||subject&&e.subject!==subject)continue;
      if(!subjects.has(e.subject))subjects.set(e.subject,{tested:0,correct:0,marked:new Set()});
      const m=subjects.get(e.subject);
      m.tested++;if(e.correct)m.correct++;m.marked.add(e.key);
    }
    return {from:since,to:end,subjects};
  }
  function select(subject='',from='',to=studyDay(new Date()),recentFrom=''){
    const cacheKey=JSON.stringify([subject,from,to,recentFrom]);if(cache.has(cacheKey))return cache.get(cacheKey);
    const stats=new Map(),subjects=new Map(),days=new Map(),total=metrics(),evidence=new Map();
    const items=orderedUnits.filter(u=>!subject||u.subject===subject);
    for(const u of items){
      const stop=lower(u.history,to,true),last=u.history[stop-1]?.day||'';
      stats.set(u.key,{unit:u,...metrics(),previous:from?lower(u.history,from):0,lastKnown:last,rows:new Map()});
    }
    const start=lower(events,from),stop=lower(events,to,true);
    for(let i=start;i<stop;i++){
      const e=events[i];if(subject&&e.subject!==subject)continue;
      if(!subjects.has(e.subject))subjects.set(e.subject,metrics());
      if(!days.has(e.day))days.set(e.day,metrics());
      count(subjects.get(e.subject),e);count(days.get(e.day),e);count(total,e);
      for(const u of e.groups)count(stats.get(u.key),e);
      if(e.kind!=='wrong')continue;
      const row=notebook.byId.get(e.id);if(!row)continue;
      if(!evidence.has(e.id))evidence.set(e.id,{...row,events:[],count:0,latest:''});
      const scoped=evidence.get(e.id);scoped.events.push(e.event);scoped.count++;scoped.latest=e.time;
      for(const u of e.groups)stats.get(u.key).rows.set(e.id,scoped);
    }
    const pace=paceContext(events.slice(0,stop),s.paceTargets);
    const cutoff=at(to)-30*dayMs, recent=iso(new Date(at(to)-6*dayMs));
    for(const g of stats.values()){
      const wrongs=g.unit.wrongs,first=wrongs[0]?.day||'',lastWrong=wrongs[lower(wrongs,to,true)-1]?.day;
      g.lastWrong=g.wrong?lastWrong:'';
      g.accuracy=ratio(g.correct,g.tested);
      g.fresh=Boolean(g.wrong&&first>=recent&&first<=to);
      g.long=Boolean(g.wrong&&first&&lastWrong&&at(lastWrong)-at(first)>=30*dayMs);
      g.stale=Boolean(g.lastKnown&&at(g.lastKnown)<=cutoff);
      // The history totals include retries. Only first, independent grades
      // can establish that a topic was learned on different questions.
      let independent=0,clear=0;
      for(let i=g.previous;i<g.unit.history.length;i++){
        const e=g.unit.history[i];
        if(e.day>to)break;
        if(e.kind!=='grade'||!e.fresh||shared.has(e)||e.weight<.75||e.sample?.assisted)continue;
        independent++;
        if(e.correct&&!e.uncertain&&!e.sample?.doubt&&!pace.compare(e)?.slow)clear++;
      }
      g.mastery=independent<3?'검증 부족':g.wrong||g.pendingConfidence?.size?'복습 권장':
        clear/independent>=.9?'정답 근거 충분':'추가 점검';
    }
    const timeline=events.slice(start,stop).filter(e=>!subject||e.subject===subject);
    const result={subject,from,to,total,subjects,days,timeline,pace,groups:[...stats.values()],evidence:[...evidence.values()],accuracy:ratio(total.correct,total.tested)};
    let plan,audit,prior;
    Object.defineProperty(result,'prior',{get:()=>prior===undefined?(prior=previousGrades(subject,from,to,start)):prior});
    Object.defineProperty(result,'audit',{get:()=>audit??=auditAttempts(events,start,stop,subject)});
    Object.defineProperty(result,'plan',{get:()=>plan??=learningPlan(result,events,start,stop,recentFrom)});
    cache.set(cacheKey,result);if(cache.size>12)cache.delete(cache.keys().next().value);
    return result;
  }
  // Reuse the same normalized, chronological attempts for the recommendation
  // screen. Earlier attempts are needed to distinguish a first try from a retry.
  function observations(subject,to){
    return events.slice(0,lower(events,to,true)).filter(e=>!subject||e.subject===subject);
  }
  return {select,observations,passage};
}

export function rankedGroups(result,mode){
  if(mode==='priority')return result.plan.ranked.filter(t=>t.theme||t.concept).map(t=>t.group);
  const candidates=result.groups.filter(g=>g.unit.theme||g.unit.concept);
  const primary=candidates.filter(g=>!g.unit.concept);
  // Prefer precise concepts. Keep a theme row for wrong questions with no finer tag.
  const hasConcept=new Map();
  for(const g of candidates)if(g.unit.concept&&g.wrong){
    const key=JSON.stringify([g.unit.subject,g.unit.theme]);hasConcept.set(key,(hasConcept.get(key)||0)+g.wrong);
  }
  const keyOf=g=>JSON.stringify([g.unit.subject,g.unit.theme]);
  const partial=new Set(primary.filter(g=>g.wrong>(hasConcept.get(keyOf(g))||0)).map(keyOf));
  const pool=mode==='under'||mode==='unseen'||mode==='stale'?primary.concat(candidates.filter(g=>!g.unit.theme&&g.unit.concept)):
    candidates.filter(g=>g.unit.concept?!partial.has(keyOf(g)):partial.has(keyOf(g)));
  const scoring={top:g=>g.wrong,repeat:g=>g.repeated.size,fresh:g=>g.fresh?g.wrong:0,long:g=>g.long?g.wrong:0,
    stale:g=>g.stale?(at(result.to)-at(g.lastKnown))/dayMs:0,under:g=>g.unit.editions.size&&g.marked.size<3?g.unit.editions.size:0,
    unseen:g=>g.marked.size<3?3-g.marked.size:0};
  const score=scoring[mode]||scoring.top;
  return pool.filter(g=>score(g)>0).sort((a,b)=>score(b)-score(a)||b.wrong-a.wrong);
}
