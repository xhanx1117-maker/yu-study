import {identity} from './exam-identity.js';

// An occurrence keeps its identity when an active notebook entry moves to the trash.
const pending=new WeakMap();
const koreanDate=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'});
export function studyDay(time){
  const instant=new Date(time);
  return time&&Number.isFinite(instant.valueOf())?koreanDate.format(instant):'';
}
export function validDay(day){
  if(!/^\d{4}-\d\d-\d\d$/.test(day||''))return false;
  const d=new Date(day+'T12:00:00Z');
  return Number.isFinite(+d)&&d.toISOString().slice(0,10)===day;
}
function shift(day,delta){const d=new Date(day+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+delta);return d.toISOString().slice(0,10)}
export function periodRange(preset,now=new Date()){
  const end=studyDay(now);
  if(preset==='어제'){const day=shift(end,-1);return [day,day]}
  if(preset==='이번 달')return [end.slice(0,7)+'-01',end];
  const delta={'오늘':0,'최근 7일':6,'최근 30일':29,'이번 주':(new Date(end+'T12:00:00Z').getUTCDay()+6)%7}[preset];
  return [shift(end,-(delta??0)),end];
}
export function occurrenceId(e){return e.instance?'wrong:'+e.instance:'legacy:'+JSON.stringify([e.id,e.registrationDate||e.date])}
function queue(archive,op){if(!pending.has(archive))pending.set(archive,[]);pending.get(archive).push(op)}
export function recordAdded(s,event){queue(s,{event})}
export function recordWithdrawn(s,event){queue(s,{withdraw:occurrenceId(event)})}
export function completeSession(s,session,when){
  if(session&&!session.solvedAt){session.solvedAt=when;queue(s,{completion:session})}
}
export function takeChanges(s){const ops=pending.get(s)||[];pending.delete(s);return ops}
import {b5Catalog,topicLabel} from './b5-types.js';
function themeMap(books){
  const labels=new Map(b5Catalog.map(t=>[t.id,topicLabel(t)]));
  for(const book of books){
    const add=rows=>{for(const row of rows||[])labels.set(row.id,[row.number,row.title].filter(Boolean).join(' '))};
    add(book.themes);add(book.referenceSections);
    for(const part of book.parts||[])for(const ch of part.chapters||[])add(ch.themes);
  }
  return labels;
}
export function snapshots(s,ops=null){
  const ids=ops&&new Set(ops.map(o=>o.event?.q).filter(Boolean));
  const sessions=ops&&new Set(ops.map(o=>o.event?.session||o.completion?.id).filter(Boolean));
  const docs=sessions&&new Set(s.sessions.filter(a=>sessions.has(a.id)).map(a=>a.doc));
  const documents=new Map((docs?s.documents.filter(d=>docs.has(d.id)):s.documents).map(d=>[d.id,d]));
  const questions=new Map((ids?s.questions.filter(q=>ids.has(q.id)):s.questions).map(q=>[q.id,q]));
  const attempts=new Map(),counts=new Map(),originals=new Map(),labels=themeMap(s.books),examInfo=new Map();
  for(const a of s.sessions){
    if(docs&&!docs.has(a.doc))continue;
    counts.set(a.doc,(counts.get(a.doc)||0)+1);
    if(a.kind!=='worksheet')originals.set(a.doc,(originals.get(a.doc)||0)+1);
    const n=(a.kind==='worksheet'?counts:originals).get(a.doc);
    if(!sessions||sessions.has(a.id))attempts.set(a.id,{a,n});
  }
  function base(kind,id,time,sessionId,legacy){
    if(!time||typeof time!=='string'||(!validDay(time)&&!/(?:Z|[+-]\d\d:?\d\d)$/i.test(time)))return;
    const day=studyDay(time),attempt=attempts.get(sessionId),doc=documents.get(attempt?.a.doc);
    if(!day||!doc)return;
    let info=examInfo.get(doc.id);
    if(!info){
      const key=identity(doc);
      info={subject:key.subject||'미분류',doc:doc.id,title:doc.title||doc.filename||'',year:key.year,
        exam:doc.classificationLocked?doc.exam||'':key.exam||doc.exam||'',grade:key.grade||doc.grade||'',rank:doc.rank||'',
        round:doc.round||'',cohort:key.cohort,form:doc.form||'',...(key.schedule?{schedule:key.schedule}:{}),
        ...(key.recruitmentYear?{recruitmentYear:key.recruitmentYear}:{})};
      examInfo.set(doc.id,info);
    }
    return {id,kind,time:validDay(time)?time:new Date(time).toISOString(),day,...info,session:sessionId,sessionNumber:attempt.n,legacy};
  }
  return {
    wrong(e,legacy=false){
      const row=base('wrong',occurrenceId(e),e.date,e.session,legacy),q=questions.get(e.q);
      if(!q)return;
      if(!row){
        // Retain the fact that the attempt had a wrong answer. With no day
        // this compact record deliberately has no entry in either date index.
        if(legacy)return {id:occurrenceId(e),kind:'undated',doc:q.doc,q:q.id,number:q.number,session:e.session};
        return;
      }
      const theme=id=>({id,label:labels.get(id)||id});
      return {...row,q:q.id,number:q.number,primary:q.theme?theme(q.theme):null,
        secondary:(q.secondary||[]).filter(Boolean).map(theme),status:q.status||'',count:0};
    },
    solved(a,legacy=false){return base('solved','solved:'+a.id,a.solvedAt,a.id,legacy)}
  };
}
export const chronological=(a,b)=>a.day.localeCompare(b.day)||a.time.localeCompare(b.time)||a.sessionNumber-b.sessionNumber||a.id.localeCompare(b.id);
export function rankOccurrences(rows){
  const undated=new Map(),counts=new Map(),changed=[];
  for(const r of rows)if(r.kind==='undated')undated.set(r.q,(undated.get(r.q)||0)+1);
  for(const r of rows.filter(r=>r.kind==='wrong').sort(chronological)){
    const count=(counts.get(r.q)||0)+1,unknown=undated.get(r.q)||0;
    counts.set(r.q,count);
    if(r.count===count&&(r.undatedCount||0)===unknown)continue;
    r.count=count;if(unknown)r.undatedCount=unknown;else delete r.undatedCount;
    changed.push(r);
  }
  return changed;
}
export function summarizeAttempts(rows){
  rankOccurrences(rows);
  const counts=new Map();
  for(const r of rows)if(r.kind==='wrong'||r.kind==='undated')counts.set(r.session,(counts.get(r.session)||0)+1);
  for(const r of rows)if(r.kind==='solved')r.wrongInSession=counts.get(r.session)||0;
}
export function legacyRows(s,knownIds=new Set()){
  const rows=new Map();let context;
  function add(e){
    const id=occurrenceId(e);
    if(knownIds.has(id)||rows.has(id))return;
    context??=snapshots(s);const r=context.wrong(e,true);
    if(r)rows.set(id,r);
  }
  for(const e of s.events)add(e);
  for(const b of s.removedMistakes||[])for(const e of b.events)add(e);
  const purgedSessions=new Set();
  for(const key of s.purgedAttempts||[]){
    try{const [eventId]=JSON.parse(key);purgedSessions.add(eventId.slice(0,eventId.lastIndexOf('#')))}catch{/* older opaque keys have no session */}
  }
  for(const a of s.sessions){
    if(!a.solvedAt||knownIds.has('solved:'+a.id))continue;
    context??=snapshots(s);const r=context.solved(a,true);
    if(r){if(purgedSessions.has(a.id))r.priorCleanup=true;rows.set(r.id,r)}
  }
  const result=[...rows.values()];summarizeAttempts(result);return result;
}
