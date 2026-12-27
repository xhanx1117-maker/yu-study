import {analysisArchive,blankPositions,paperOmissions,evidenceSample} from './analysis-policy.js';
import {covers} from './subject-grading.js';
import {studyDay} from './study-events.js';
import {isPsatVerbal} from './psat-scope.js';
import {uncertainNumbers} from './paper-grading.js';

// A confirmed worksheet also has source sessions, notebook events and reviews.
// Read it once. Collapse repeated positions in one attempt conservatively.
// Only index originals that have ever had a mistake or an uncertain mark.
export function retestHistory(s,docs,resources){
  s=analysisArchive(s);
  const questions=new Map(s.questions.map(q=>[q.id,q])),sessions=new Map(s.sessions.map(a=>[a.id,a]));
  const byDoc=new Map(),grades=[],times=new Map();
  function add(id,n,date,result){
    const d=docs.get(id);
    if(!date||!d||d.deleted||n<1||n>d.count||isPsatVerbal(d)||isPsatVerbal(resources?.paperFor(d)))return;
    if(!times.has(date))times.set(date,Date.parse(date));
    const time=times.get(date);
    if(!Number.isFinite(time))return;
    if(!byDoc.has(id))byDoc.set(id,new Map());
    const rows=byDoc.get(id);
    if(!rows.has(n))rows.set(n,new Map());
    const evidence=rows.get(n);
    evidence.set(time,Math.max(result,evidence.get(time)??0));
  }
  for(const e of s.events){
    const session=sessions.get(e.session);
    if(session?.kind==='worksheet'||session?.grading)continue;
    add(questions.get(e.q)?.doc,e.number,e.date,2);
  }
  for(const a of s.sessions){
    if(a.kind==='worksheet'||!a.grading?.confirmed)continue;
    const at=a.solvedAt||a.grading.updated;
    const blanks=paperOmissions(a.grading,docs.get(a.doc)?.count);
    for(const n of a.grading.wrong)if(!blanks?.has(n))add(a.doc,n,at,2);
    for(const n of uncertainNumbers(a))add(a.doc,n,at,1);
    grades.push([a.doc,at,a.grading,blanks]);
  }
  for(const r of s.reviews||[]){
    if(r.worksheetAttempt||!['정답','오답'].includes(r.outcome))continue;
    const q=questions.get(r.q);
    if(q)add(q.doc,q.number,r.date,r.outcome==='정답'?0:2);
  }
  for(const w of s.worksheets||[])for(const a of w.attempts)if(a.confirmed){
    const wrong=new Set(a.wrong),flags=new Set(a.uncertain);
    const blanks=blankPositions(w,a);
    w.refs.forEach(({doc,number},i)=>covers(w,a,i+1)&&!blanks.has(i+1)&&!evidenceSample(a,i+1)?.assisted&&
      add(doc,number,a.confirmedAt||a.updated,wrong.has(i+1)?2:flags.has(i+1)?1:0));
  }
  for(const [id,date,g,blanks] of grades)for(const n of byDoc.get(id)?.keys()||[])
    if(n<=g.total&&!blanks?.has(n)&&!evidenceSample(g,n)?.assisted)add(id,n,date,0);
  const changes=[];
  for(const [id,rows] of byDoc)for(const [number,evidence] of rows){
    if(evidence.size<2)continue;
    const events=[];
    let last;
    for(const [time,value] of [...evidence].sort((a,b)=>a[0]-b[0])){
      // A later doubt or mistake supersedes a previous recovery, even if it
      // does not itself count as a consecutive mistake.
      const kind=value===0?(last===2?'correct':last===1?'clear':null):value===2&&last===2?'again':null;
      if(kind||value!==0)events.push({day:studyDay(new Date(time)),kind});
      last=value;
    }
    changes.push({id,number,subject:docs.get(id).subject,events});
  }
  return (subject,[from,to])=>{
    const result={again:[],correct:[],clear:[]};
    for(const {id,number,subject:name,events} of changes){
      if(subject&&name!==subject)continue;
      const last=events.findLast(e=>e.day<=to);
      if(last?.kind&&last.day>=from)result[last.kind].push({id,number,day:last.day});
    }
    for(const bucket of Object.values(result))bucket.sort((a,b)=>b.day.localeCompare(a.day));
    return result;
  };
}

export function timeHistory(attempts,subject){
  const groups=new Map();
  for(const a of attempts)if(a.minutes&&a.timed){
    for(const [name,n] of Object.entries(a.minutes)){
      if(subject&&subject!==name)continue;
      if(!groups.has(name))groups.set(name,[]);
      groups.get(name).push(n);
    }
  }
  return [...groups].map(([name,list])=>({name,count:list.length,latest:list[0],previous:list[1],
    mean:Math.round(10*list.reduce((a,b)=>a+b,0)/list.length)/10}));
}
