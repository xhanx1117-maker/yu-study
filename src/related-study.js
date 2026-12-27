import {analysisArchive} from './analysis-policy.js';
import {covers} from './subject-grading.js';
import {searchKey} from './search.js';
import {identity} from './exam-identity.js';
import {studyDay} from './study-events.js';
const generic=new Set('다음 설명 다음에 해당하는 대한 것은 고르면 옳은 옳지 않은 바르게 나열한 연결한 모두 해당하지 관한 내용 설명으로 우리나라 가장 한다 아닌 다음의'.split(' '));
export function topicWords(text){
  return [...new Set((text.normalize('NFKC').toLowerCase().match(/[가-힣a-z]{2,}/g)||[]).map(s=>s.replace(/(?:에서는|으로는|으로|에서|은|는|을|를|의|과|와)$/,'')).filter(w=>w.length>=2&&!generic.has(w)))];
}
export function questionEntry(q){
  return {id:q.id,number:q.number,group:q.group||'',title:q.parts[1].slice(0,140),text:searchKey(q.parts.join(' ')),words:topicWords(q.parts[1]+' '+q.parts[2])};
}
export function relatedEntries(source,entries,tags,limit=5){
  const own=tags.get(source.id),keywords=new Set(source.words),ranked=[];
  for(const {paper,row} of entries){
    if(row.id===source.id||paper.subject!==source.subject||paper.examId===source.examId||source.group&&row.group===source.group)continue;
    const tag=tags.get(row.id),concept=own?.concept&&own.concept===tag?.concept,theme=own?.theme&&own.theme===tag?.theme;
    const shared=row.words.filter(w=>keywords.has(w)),ratio=shared.length/Math.max(1,keywords.size+row.words.length-shared.length);
    if(!concept&&!theme&&(shared.length<2||ratio<.22))continue;
    const reason=concept?'같은 세부 개념 · '+own.concept:theme?'같은 교재 테마':'공통 용어 · '+shared.slice(0,3).join(', ');
    ranked.push({paper,number:row.number,title:row.title,id:row.id,group:row.group||row.id,reason,score:(concept?4:0)+(theme?2:0)+ratio});
  }
  ranked.sort((a,b)=>b.score-a.score||b.paper.year.localeCompare(a.paper.year)||a.id.localeCompare(b.id));
  const used=new Set();
  return ranked.filter(r=>{if(used.has(r.group))return false;used.add(r.group);return true}).slice(0,limit);
}

export function recoveryEvidence(s,rows,resources,result){
  s=analysisArchive(s);
  const sittings=new Map();
  function sittingFor(d){
    if(!sittings.has(d.id)){
      const p=resources.paperFor(d);
      sittings.set(d.id,{...identity(p||d),official:p?.examId||''});
    }
    return sittings.get(d.id);
  }
  function different(a,b){
    if(a.official&&b.official)return a.official!==b.official;
    if(a.date&&b.date)return a.date!==b.date;
    if(a.year&&b.year&&a.year!==b.year)return !(a.cohort&&a.cohort===b.cohort&&a.exam===b.exam);
    if(!a.year||a.year!==b.year||!a.exam||!b.exam)return false;
    return ['exam','grade','cohort','schedule','round'].some(k=>a[k]&&b[k]&&a[k]!==b[k]);
  }
  // The diagnosis has scoped, position-aware observations, including first
  // exposures before the window. Do not infer independent success from the
  // older three-argument summary of practice on a shared textbook theme.
  if(result)return independentRecovery(s,rows,result,sittingFor,different);
  const docs=new Map(s.documents.map(d=>[d.id,d])),questions=new Map(s.questions.map(q=>[q.id,q])),tags=new Map((s.bankTags||[]).map(t=>[t.id,t]));
  const keys=(d,n)=>{
    const p=resources.paperFor(d),q=questions.get(d.id+'#'+n),tag=p&&tags.get(p.id+'-Q'+n);
    return [...new Set([q?.theme,tag?.theme,tag?.concept&&'개념/'+tag.concept].filter(Boolean))].map(t=>d.subject+'|'+t);
  };
  const later=new Map(),latest=new Map();
  const canonical=(d,n)=>{const p=resources.paperFor(d),id=p?p.id+'-Q'+n:d.id+'#'+n;return d.subject+'|'+(tags.get(id)?.group||id)};
  function remember(key,date,correct){const prior=latest.get(key);if(!prior||date>=prior.date)latest.set(key,{date,correct})}
  function evidence(d,n,date,correct){
    if(!d||d.deleted||!date)return;
    const p=resources.paperFor(d),exam=sittingFor(d);
    remember(canonical(d,n),date,correct);
    if(!p&&(!d.exam||!d.year))return;
    for(const key of keys(d,n)){
      if(!later.has(key))later.set(key,new Map());
      const group=later.get(key),question=canonical(d,n),prior=group.get(question);
      if(!prior||prior.date<=date)group.set(question,{question,exam,date,correct});
    }
  }
  for(const a of s.sessions)if(a.grading?.confirmed){
    const d=docs.get(a.doc),wrong=new Set(a.grading.wrong);
    for(let n=1;n<=a.grading.total;n++)evidence(d,n,a.grading.updated,!wrong.has(n));
  }
  for(const w of s.worksheets||[])for(const a of w.attempts)if(a.confirmed){
    const wrong=new Set(a.wrong);w.refs.forEach((r,i)=>covers(w,a,i+1)&&evidence(docs.get(r.doc),r.number,a.updated,!wrong.has(i+1)));
  }
  let same=0,transfer=0;
  for(const r of s.reviews){const q=questions.get(r.q),d=q&&docs.get(q.doc);if(d&&!d.deleted&&r.outcome)remember(canonical(d,q.number),r.date,r.outcome==='정답')}
  for(const row of rows){
    const key=canonical(row.doc,row.question.number),r=latest.get(key);if(r?.correct&&r.date>row.latest)same++;
    const d=row.doc,p=resources.paperFor(d),exam=sittingFor(d);
    if((p||d.year&&d.exam)&&keys(d,row.question.number).some(topic=>[...(later.get(topic)?.values()||[])].some(v=>v.question!==key&&v.correct&&v.date>row.latest&&different(v.exam,exam))))transfer++;
  }
  return {same,transfer,total:rows.length};
}

function independentRecovery(s,rows,result,sittingFor,different){
  const docs=new Map(s.documents.map(d=>[d.id,d])),doubts=new Map();
  for(const r of s.reviews||[]){
    if(r.outcome!=='△'||r.worksheetAttempt)continue;
    const day=studyDay(r.date);
    if(day&&day<=result.to&&day>=result.from)doubts.set(r.q,Math.max(doubts.get(r.q)||0,Date.parse(r.date)));
  }
  const originals=new Map(),latest=new Map(),byConcept=new Map();
  for(const e of result.timeline){
    if(e.kind==='partial')continue;
    const time=Date.parse(e.time);
    if(!Number.isFinite(time))continue;
    if(e.kind==='wrong')originals.set(e.id,e);
    const clean=e.correct&&!e.uncertain&&!e.sample?.assisted&&!e.sample?.doubt;
    const state=latest.get(e.key)||{pass:0,blocked:0};
    if(clean){
      state.pass=Math.max(state.pass,time);
      if(e.kind==='grade'&&e.fresh&&e.weight>=.75)state.first=e;
    }else state.blocked=Math.max(state.blocked,time);
    state.blocked=Math.max(state.blocked,doubts.get(e.id)||0);
    latest.set(e.key,state);
  }
  for(const {first:e,blocked} of latest.values()){
    if(!e||Date.parse(e.time)<=blocked)continue;
    const unit=e.groups.at(-1);
    if(!unit.concept||unit.concept==='미분류')continue;
    if(!byConcept.has(unit.key))byConcept.set(unit.key,[]);
    byConcept.get(unit.key).push(e);
  }
  let same=0,transfer=0;
  for(const row of rows){
    const source=originals.get(row.id);if(!source)continue;
    const state=latest.get(source.key);
    if(state.pass>state.blocked)same++;
    const concept=source.groups.at(-1).key;
    if(byConcept.get(concept)?.some(e=>{
      if(e.key===source.key||Date.parse(e.time)<=state.blocked)return false;
      const peer=docs.get(e.doc);
      if(!peer||peer.hash&&peer.hash===row.doc.hash)return false;
      return different(sittingFor(row.doc),sittingFor(peer));
    }))transfer++;
  }
  return {same,transfer,total:rows.length};
}
