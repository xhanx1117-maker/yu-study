import {identity,gradeOf} from './exam-identity.js';
import {materialKind} from './materials.js';

export function dimensions(d){
  const {forms,...scope}=identity(d);
  scope.grade||=gradeOf(d.title);
  return scope;
}
function key(d){
  const scope=dimensions(d);
  return scope.year&&scope.exam&&scope.grade?JSON.stringify(scope):d.hash||d.id;
}
export function examSittings(s,subject,originals,paperFor){
  const knownSittings=new Map(),knownFiles=new Map(),fileScope=new Map();
  function remember(map,key,exam){
    if(!map.has(key))map.set(key,new Set());
    map.get(key).add(exam);
  }
  // Some catalogs reuse an exam ID for a regular sitting and a later recruitment.
  // Preserve previous preference keys for unambiguous sittings. In a collision,
  // distinguish the published final-key editions before applying a completion or skip.
  const finalEditions=new Map();
  for(const paper of [...(s.officialPapers||[]).filter(p=>p.subject===subject),...originals.map(d=>paperFor(d))]){
    if(paper?.examId&&paper.answerHash)remember(finalEditions,paper.examId,paper.answerHash);
  }
  function officialSitting(d){
    const p=paperFor(d);
    if(!p?.examId)return null;
    return finalEditions.get(p.examId)?.size>1?
      JSON.stringify([p.examId,p.answerHash||p.id||d.hash||d.id]):p.examId;
  }
  for(const d of originals){
    const exam=officialSitting(d);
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
    const exam=officialSitting(d)||(hashIds?.size===1?[...hashIds][0]:null)||(known?.size===1?[...known][0]:null);
    const id=exam?JSON.stringify(['시험',d.subject,exam]):JSON.stringify(['분류',d.subject,scope,known?.size>1?d.hash||d.id:'']);
    const keys=[id];
    if((!known||known.size<=1)&&!(finalEditions.get(paperFor(d)?.examId)?.size>1))keys.push(JSON.stringify(['분류',d.subject,scope,'']));
    if(d.hash&&(!hashIds||hashIds.size===1))keys.push(JSON.stringify(['파일',d.subject,d.hash]));
    const item={id,keys:[...new Set(keys)]};
    identities.set(d.id,item);return item;
  }
  return {sitting,knownFiles};
}

export function archiveSittings(s,resources,documents){
  const papers=new Map((s.officialPapers||[]).map(p=>[p.id,p]));
  const paperFor=d=>resources?.paperFor?.(d)||papers.get(d.officialPaperId);
  const known=new Map(),docs=documents||[...s.documents,...(resources?.virtual||[])];
  return d=>{
    if(!known.has(d.subject))known.set(d.subject,examSittings(s,d.subject,docs.filter(v=>v.subject===d.subject&&materialKind(v)==='문제지'),paperFor));
    return known.get(d.subject).sitting(d);
  };
}

// Prior experience is exposure, never a score or an error. Temporary skips do not count.
export function experienced(s,resources){
  const keys=new Set((s.nextPaperPreferences||[]).filter(r=>r.mode==='solved').flatMap(r=>r.keys));
  if(!keys.size)return ()=>false;
  const sitting=archiveSittings(s,resources);
  return d=>d&&sitting(d).keys.some(k=>keys.has(k));
}

// A manual reservation protects every booklet of the sitting, including
// matches with bank-only originals. It is not an attempt or a wrong answer.
export function practicePolicies(s,resources){
  const reserved=new Set(),solved=new Set(),keys=new Map();
  for(const r of s.nextPaperPreferences||[]){
    if(r.mode==='reserved'||r.mode==='solved')for(const id of r.keys)keys.set(id,r.mode);
  }
  if(!keys.size)return {reserved,solved};
  const docs=[...s.documents,...(resources?.virtual||[])],sitting=archiveSittings(s,resources,docs);
  for(const d of docs){
    if(d.deleted||!d.subject||d.generatedItem||d.practicePaper||materialKind(d)!=='문제지')continue;
    const modes=sitting(d).keys.map(k=>keys.get(k));
    const p=resources?.paperFor?.(d)?.id||d.officialPaperId;
    for(const [mode,set] of [['reserved',reserved],['solved',solved]]){
      if(!modes.includes(mode))continue;
      set.add(d.id);if(p)set.add(p);
    }
  }
  return {reserved,solved};
}
