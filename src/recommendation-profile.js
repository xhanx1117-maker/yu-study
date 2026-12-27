import {repeatedReading} from './transfer-evidence.js';
import {skillKey} from './recommendation-focus.js';
import {studyDay} from './study-events.js';
import {trackOutcomes} from './recommendation-outcomes.js';

const days=(a,b)=>(Date.parse(a)-Date.parse(b))/86400000;

// One primary signal per question. Never infer a shared weakness from a
// secondary tag, an ambiguous stem, or equal display numbers in two books.
function topicOf(row,plan,subject){
  if(!row||row.unclassified||row.hold)return;
  if(row.theme){
    const t=plan?.themeMap?.get(row.theme);
    if(t?.subject!==subject)return;
    const key='theme:'+t.id;
    return {key,label:[t.number,t.title].filter(Boolean).join(' '),kind:'주 테마',
      specific:row.tagConcept?skillKey(t.id,row.tagConcept):''};
  }
  const label=row.tagConcept||(row.concepts?.length===1?row.concepts[0]:'');
  if(!label)return;
  return {key:skillKey('',label),label,kind:row.tagConcept?'세부 개념':'발문 단서'};
}

// Each sitting votes at most once. Compare against *other* recent national
// and local grade-9 papers in the library, including completed originals.
function themeFrequency(reference,topic,identify,year){
  const papers=new Map();
  const latest=Math.max(0,...reference.map(r=>r.year).filter(y=>y<=year));
  for(const {d,year:y,rows} of reference){
    if(y>latest||y<latest-4)continue;
    const id=identify(d);
    for(const [n,row] of rows){
      if(n<1||n>d.count)continue;
      const t=topic(row);
      if(!t)continue;
      if(!papers.has(t.key))papers.set(t.key,new Set());
      papers.get(t.key).add(id);
    }
  }
  return (d,key)=>{
    const refs=papers.get(key);
    return refs?refs.size-Number(refs.has(identify(d))):0;
  };
}

export function practiceProfile({plan,subject,now,records,byDoc,mapping,questionKeys,reference,identify,sessions}){
  const today=studyDay(now),topics=new Map(),questionRefs=new Map();
  const recent=plan?.to?new Date(Date.parse(plan.to)-29*86400000).toISOString().slice(0,10):'';
  function topic(row){
    if(!row)return;
    if(!topics.has(row))topics.set(row,topicOf(row,plan,subject));
    return topics.get(row);
  }
  const frequency=themeFrequency(reference,topic,identify,Number(today.slice(0,4)));
  const outcomes=trackOutcomes(records,now),repeated=repeatedReading(plan?.passage);
  const known=new Map(),attempted=new Set(),checks=new Map(),gradedSessions=new Set();
  let tests=0,confident=0,classified=0;
  const sheetBySession=new Map((sessions||[]).filter(a=>a.kind==='worksheet').map(a=>[a.id,a.worksheetId]));
  for(const e of plan?.observations?.()||[]){
    if(e.day>today||e.day===today&&!(Date.parse(e.time)<=+now))continue;
    // Reuse the same original and its aliases across reviews and retakes.
    // Keep this cache local to one ranking so edits take effect on refresh.
    let ref=questionRefs.get(e.id);
    if(!ref){
      const i=e.id.lastIndexOf('#'),n=Number(e.id.slice(i+1)),d=byDoc.get(e.id.slice(0,i));
      if(!d||d.deleted||d.subject!==subject||!n||n>d.count)continue;
      const row=mapping(d).get(n),t=topic(row),keys=questionKeys(d,n,row);
      let q;
      for(const id of keys)if(known.has(id)){q=known.get(id);break}
      if(!q)q={first:e.session,graded:false};
      for(const id of keys)known.set(id,q);
      if(t)attempted.add(t.key);
      ref={d,n,row,t,q};
      questionRefs.set(e.id,ref);
    }
    const {d,n,row,t,q}=ref;
    // Wrong-note and worksheet events may describe a single graded attempt.
    // A later review or an alternate form never supplies a second first try.
    const fresh=e.kind==='grade'&&e.fresh!==false&&!q.graded&&q.first===e.session;
    const shared=repeated(e);
    if(e.kind==='grade')q.graded=true;
    if(e.day<plan.from)continue;
    const assisted=!!e.sample?.assisted,doubt=e.uncertain||e.sample?.doubt,slow=plan.pace?.compare(e)?.slow;
    const reliable=(e.weight??1)>=.75&&!assisted;
    if(fresh&&!row?.hold&&reliable){
      // Score the recommended position as before, but a familiar reading
      // must not consume the pending check for an independent application.
      const topicKey=!shared&&t&&t.kind!=='발문 단서'&&(t.specific||t.key);
      outcomes.firstGrade(d,n,e,sheetBySession.get(e.session),topicKey,slow);
      if(e.day>=recent){
        // A single worksheet can reference several original exams.
        // Its per-source ids still represent just one graded attempt.
        tests++;gradedSessions.add(e.session.replace(/\/source-\d+$/u,''));
        if(e.correct&&!doubt&&!slow)confident++;
      }
    }
    if(!t)continue;
    if(fresh)classified++;
    if(e.kind==='partial')continue;
    if(!e.correct){q.failed=true;continue}
    const checkKey=t.specific||t.key,passage=plan.passage?.(e.doc,e.number);
    if(doubt||assisted||slow){
      const type=doubt?'doubt':assisted?'assisted':'slow';
      if(!checks.has(checkKey)||reliable||!checks.get(checkKey).core)checks.set(checkKey,{type,day:e.day,kind:t.kind,passage,core:(e.weight??1)>=.75});
      continue;
    }
    // Only a confident first attempt on a different question can close a
    // transfer check. A prompt-only clue cannot confirm a textbook concept.
    if(fresh&&reliable&&!shared)for(const key of new Set([checkKey,t.key])){
      const pending=checks.get(key);
      if(pending&&e.day>pending.day&&pending.kind===t.kind&&(!passage||passage!==pending.passage))checks.delete(key);
    }
    if(q.failed){
      q.failed=false;
      if(!checks.has(checkKey))checks.set(checkKey,{type:'retry',day:e.day,kind:t.kind,passage,core:(e.weight??1)>=.75});
    }
  }
  const level=tests>=20&&gradedSessions.size>=2?
    (confident/tests>=.9?'stretch':confident/tests<.7?'steady':'normal'):'unknown';
  const feedback=outcomes.finish();
  function opportunity(d,number,row,link,challenge){
    const t=topic(row),prior=t&&(checks.get(t.specific)||checks.get(t.key));
    const frequencyCount=t&&link?.kind!=='보조 테마'?frequency(d,t.key):0;
    // After a successful review, wait three calendar days before looking
    // for another application. Doubtful correct answers need no such delay.
    const distinct=prior&&(!prior.passage||prior.passage!==plan.passage?.(d.id,number));
    const check=distinct&&(prior.type!=='retry'||days(plan.to,prior.day)>=3)?prior.type:'';
    const gap=Boolean(t&&classified&&frequencyCount>=2&&!attempted.has(t.key));
    const clue=t?.kind==='발문 단서'||prior?.kind==='발문 단서';
    const signal=link?'review':check?'check':gap?'gap':challenge?.tier>=2?'challenge':'ordinary';
    return {number,signal,check,gap,clue,core:prior?.core,topic:t,frequency:frequencyCount,stretch:challenge?.tier>=2};
  }
  return {opportunity,feedback,level,tests,confident};
}
