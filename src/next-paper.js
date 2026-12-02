import {isPsatVerbal} from './psat-scope.js';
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
export function nextPapers(s,source,papers,files,index,{expanded=false,now=new Date(),offered=new Map()}={}){
  const day=dayNumber(now),byDoc=new Map(papers.filter(d=>!isPsatVerbal(d)&&!isPsatVerbal(index.paperFor(d))).map(d=>[d.id,d]));
  const knownSittings=new Map(),knownFiles=new Map(),fileScope=new Map();
  function remember(map,key,exam){
    if(!map.has(key))map.set(key,new Set());
    map.get(key).add(exam);
  }
  const originals=[...byDoc.values()].filter(d=>d.subject===source.subject&&materialKind(d)==='문제지');
  for(const d of originals){
    const exam=index.paperFor(d)?.examId;
    if(exam){remember(knownSittings,key(d),exam);if(d.hash)remember(knownFiles,d.hash,exam)}
    if(!d.hash)continue;
    const candidate=key(d),previous=fileScope.get(d.hash);
    // A fully classified copy supplies the sitting for another copy with missing metadata.
    if(previous===undefined||previous===d.hash||candidate!==d.hash&&candidate<previous)fileScope.set(d.hash,candidate);
  }
  const identities=new Map();
  function sitting(d){
    if(identities.has(d.id))return identities.get(d.id);
    const hashIds=knownFiles.get(d.hash);
    const scope=hashIds?.size>1?key(d):fileScope.get(d.hash)||key(d),known=knownSittings.get(scope);
    const exam=index.paperFor(d)?.examId||(hashIds?.size===1?[...hashIds][0]:null)||(known?.size===1?[...known][0]:null);
    const id=exam?JSON.stringify(['시험',d.subject,exam]):JSON.stringify(['분류',d.subject,scope,known?.size>1?d.hash||d.id:'']);
    const keys=[id];
    if(!known||known.size<=1)keys.push(JSON.stringify(['분류',d.subject,scope,'']));
    if(d.hash&&(!hashIds||hashIds.size===1))keys.push(JSON.stringify(['파일',d.subject,d.hash]));
    const item={id,keys:[...new Set(keys)]};
    identities.set(d.id,item);return item;
  }
  const scopeKey=source.id?sitting(source).id:null;
  const excluded=new Set((s.nextPaperPreferences||[]).filter(r=>r.subject===source.subject&&r.mode!=='available').flatMap(r=>r.keys));
  const classified=new Map(),weak=new Map(),covered=new Set(),completed=new Set();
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
  const partial=new Set(),events=new Map(),repeats=new Map(),repeatTags=new Set();
  for(const e of s.events||[]){
    if(!events.has(e.session))events.set(e.session,new Map());
    events.get(e.session).set(e.number,e);
  }

  for(const a of s.sessions||[]){
    const d=byDoc.get(a.doc);if(!d||d.subject!==source.subject)continue;
    const complete=a.grading?a.grading.confirmed:Boolean(a.solvedAt);
    const k=sitting(d).id,marks=events.get(a.id);
    if(a.kind!=='worksheet'){
      if(complete)completed.add(k);
      else if(a.grading?.wrong?.length||Object.keys(a.grading?.details||{}).length||marks?.size)partial.add(k);
    }
    const age=day-dayNumber(a.solvedAt||a.date);
    const misses=new Set(a.grading?.wrong||marks?.keys()||[]);
    for(const [n,tags] of mapping(d)){
      const wrong=misses.has(n),correct=!wrong&&(a.grading?.confirmed||a.grading?.details?.[n]?.state==='정답');
      const missTime=marks?.get(n)?.date,observedAge=wrong&&missTime?day-dayNumber(missTime):age;
      if((!wrong&&!correct)||!(observedAge>=0&&observedAge<90))continue;
      const itemId=JSON.stringify([index.paperFor(d)?.id||d.id,n]);
      const prior=repeats.get(itemId)||0;if(wrong)repeats.set(itemId,prior+1);
      for(const tag of tags){
        if(observedAge<30)covered.add(tag);
        if(wrong&&prior)repeatTags.add(tag);
        weak.set(tag,(weak.get(tag)||0)+(wrong?(observedAge<30?1:.35)*(d.id===source.id?1.25:1):observedAge<30?-.6:0));
      }
    }
  }
  for(const d of originals){
    if(['풀이 완료','복습 필요','복습 완료'].includes(d.studyState))completed.add(sitting(d).id);
  }
  const goals=[s.targetExam?.name,s.targetExam?.secondary?.name].filter(Boolean);
  const best=new Map();
  for(const d of originals){
    if(d.deleted||!files.has(d.hash)||d.hash===source.hash)continue;
    const {id:k,keys}=sitting(d),scope=dimensions(d),eligible=target(scope);
    if(k===scopeKey||completed.has(k)||keys.some(key=>excluded.has(key))||!expanded&&!eligible)continue;
    const tags=mapping(d);
    let matches=0,breadth=0,strength=0,repeated=0;
    for(const ts of tags.values()){
      const weight=Math.max(0,...[...ts].map(t=>weak.get(t)||0));
      if(weight){matches++;strength+=Math.min(1,weight/2)}
      if([...ts].some(t=>repeatTags.has(t)))repeated++;
      if(ts.size&&[...ts].some(t=>!covered.has(t)))breadth++;
    }
    const targetMatch=scope.exam&&goals.some(name=>name.includes(scope.exam)&&(!gradeOf(name)||scope.grade===gradeOf(name)));
    const lastOffered=offered.get(k);
    const recentOffer=lastOffered&&day-dayNumber(lastOffered)<7?5:0;
    const priority=eligible&&['국가직','지방직'].includes(scope.exam)?3:0;
    const score=40*Math.min(1,strength/Math.max(1,d.count*.25))+(partial.has(k)?12:25)+(eligible?20:0)+priority+
      15*breadth/Math.max(1,d.count)+Math.min(6,2*repeated)+(targetMatch?6:0)-recentOffer;
    const status=partial.has(k)?'부분 풀이':'완료 기록 없음';
    const item={d,id:k,keys,status,matches,repeated,breadth,targetMatch,score,notes:index.notesFor(d).size};
    const old=best.get(k);if(!old||compare(item,old)<0)best.set(k,item);
  }
  function compare(a,b){return b.score-a.score||b.notes-a.notes||Number(b.d.year||0)-Number(a.d.year||0)||a.d.id.localeCompare(b.d.id)}
  const filesShown=new Set();
  return [...best.values()].sort(compare).filter(item=>{
    const hash=item.d.hash;
    if(filesShown.has(hash))return false;
    filesShown.add(hash);return true;
  });
}
