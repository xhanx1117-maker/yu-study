import {identity,gradeOf} from './exam-identity.js';
import {materialKind} from './materials.js';
import {studyDay} from './study-events.js';

function dimensions(d){
  const {forms,...scope}=identity(d);
  scope.grade||=gradeOf(d.title);
  return scope;
}
function target(scope){return ['국가직','지방직','서울시','서울시직'].includes(scope.exam)&&scope.grade==='9급'}
function key(d){
  const scope=dimensions(d);
  return scope.year&&scope.exam&&scope.grade?JSON.stringify(scope):d.hash||d.id;
}
const dayNumber=time=>Date.parse(studyDay(time)+'T00:00:00Z')/86400000;
export function nextPapers(s,source,papers,files,index,{expanded=false,now=new Date()}={}){
  const day=dayNumber(now),byDoc=new Map(papers.map(d=>[d.id,d]));
  const knownSittings=new Map();
  for(const d of papers){const exam=index.paperFor(d)?.examId;if(!exam)continue;
    const scope=key(d);if(!knownSittings.has(scope))knownSittings.set(scope,new Set());knownSittings.get(scope).add(exam);
  }
  function sitting(d){
    const scope=key(d),known=knownSittings.get(scope);
    const exam=index.paperFor(d)?.examId||(known?.size===1?[...known][0]:null);
    return exam?JSON.stringify([exam,d.subject]):scope+(known?.size>1?'|'+d.id:'');
  }
  const scopeKey=sitting(source);
  const classified=new Map(),weak=new Map(),covered=new Set(),history=new Map();
  function add(doc,n,tags){
    if(!classified.has(doc))classified.set(doc,new Map());
    const table=classified.get(doc);
    table.set(n,new Set([...(table.get(n)||[]),...tags.filter(Boolean)]));
  }
  for(const q of s.questions||[])add(q.doc,q.number,[q.theme,...(q.secondary||[])]);
  for(const tag of s.bankTags||[]){
    const m=/^(PRB-[A-F0-9]{16})-Q(\d+)$/.exec(tag.id);
    if(m)add(m[1],+m[2],[tag.theme,...(tag.secondary||[])]);
  }
  function mapping(d){
    const local=classified.get(d.id),bank=classified.get(index.paperFor(d)?.id);
    if(!bank||local===bank)return local||bank||new Map();
    const result=new Map(bank);
    for(const [n,t] of local||[])result.set(n,new Set([...(result.get(n)||[]),...t]));
    return result;
  }
  const partial=new Set(),legacy=new Map();
  for(const e of s.events||[]){if(!legacy.has(e.session))legacy.set(e.session,new Set());legacy.get(e.session).add(e.number)}

  for(const a of s.sessions||[]){
    const d=byDoc.get(a.doc);if(!d||d.subject!==source.subject||a.kind==='worksheet')continue;
    const complete=a.grading?a.grading.confirmed:Boolean(a.solvedAt);
    const k=sitting(d);
    if(complete){const when=dayNumber(a.solvedAt||a.grading.updated);history.set(k,Math.max(history.get(k)??-Infinity,when))}
    else if(a.grading?.wrong?.length||Object.keys(a.grading?.details||{}).length||legacy.get(a.id)?.size)partial.add(k);
    const age=day-dayNumber(a.solvedAt||a.date);
    if(!(age>=0&&age<90))continue;
    const misses=new Set(a.grading?.wrong||legacy.get(a.id)||[]);
    for(const [n,tags] of mapping(d)){
      const wrong=misses.has(n),correct=!wrong&&(a.grading?.confirmed||a.grading?.details?.[n]?.state==='정답');
      if(!wrong&&!correct)continue;
      for(const tag of tags){
        if(age<30)covered.add(tag);
        weak.set(tag,(weak.get(tag)||0)+(wrong?(age<30?1:.35)*(d.id===source.id?1.25:1):age<30?-.6:0));
      }
    }
  }
  const best=new Map();
  for(const d of papers){
    if(d.deleted||d.subject!==source.subject||materialKind(d)!=='문제지'||!files.has(d.hash)||d.hash===source.hash)continue;
    const k=sitting(d),eligible=target(dimensions(d));if(k===scopeKey||!expanded&&!eligible)continue;
    const seen=history.has(k),age=day-history.get(k),tags=mapping(d);
    let matches=0,breadth=0,strength=0;
    for(const ts of tags.values()){
      const weight=Math.max(0,...[...ts].map(t=>weak.get(t)||0));
      if(weight){matches++;strength+=Math.min(1,weight/2)}
      if(ts.size&&[...ts].some(t=>!covered.has(t)))breadth++;
    }
    const score=40*Math.min(1,strength/Math.max(1,d.count*.25))+(seen?0:partial.has(k)?12:25)+(eligible?20:0)+15*breadth/Math.max(1,d.count);
    const status=seen?'재풀이':partial.has(k)?'부분 풀이':'완료 기록 없음';
    const item={d,status,matches,score,tier:seen?(age<7?2:1):0,notes:index.notesFor(d).size};
    const old=best.get(k);if(!old||compare(item,old)<0)best.set(k,item);
  }
  function compare(a,b){return a.tier-b.tier||b.score-a.score||b.notes-a.notes||Number(b.d.year||0)-Number(a.d.year||0)||a.d.id.localeCompare(b.d.id)}
  return [...best.values()].sort(compare);
}
