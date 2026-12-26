import {inPracticeScope} from './psat-scope.js';
import {materialKind} from './materials.js';
import {cropProblem,regionRecord} from './region-records.js';
import {attemptEvidence} from './mock-model.js';
import {inMockExamRange} from './mock-source-scope.js';

// Only selectable original regions can be printed; one source question may have several booklet IDs.
export async function localPractice(s,f,loadRegions,progress=()=>{},random=Math.random){
  const paperDocs=s.documents.filter(d=>!d.deleted&&!d.generatedItem&&!d.practicePaper&&(!f.mockExamOnly||inMockExamRange(d,f.resources?.paperFor(d)))&&inPracticeScope(d,f.exam)&&inPracticeScope(f.resources?.paperFor?.(d),f.exam)&&materialKind(d)==='문제지'&&f.subjects.includes(d.subject)&&
    !f.resources?.aliases.has(d.id)&&(!f.exam||d.exam===f.exam)&&(!f.examFamily||d.exam?.includes(f.examFamily))&&(!f.from||String(d.year||'')>=f.from)&&(!f.to||String(d.year||'')<=f.to));
  const qs=new Map(s.questions.map(q=>[q.id,q])),tags=new Map((s.bankTags||[]).map(t=>[t.id,t]));
  const {done,printed,reserved}=attemptEvidence(s,f.resources),pools=new Map();
  const normalize=v=>String(v||'').normalize('NFKC').toLowerCase().replace(/\s+/g,'');
  for(const [i,d] of paperDocs.entries()){
    if(reserved.has(d.id))continue;
    progress(i+1,paperDocs.length);
    const regions=await loadRegions(d),doc={...d,detected:{...regions,...d.detected}},p=f.resources?.paperFor(d);
    for(let n=1;n<=d.count;n++){
      const id=d.id+'#'+n,off=p&&p.id+'-Q'+n,q=qs.get(id)||{id,number:n},record=regionRecord(doc,q);
      if(cropProblem(doc,n,record))continue;
      const tag=tags.get(off),theme=q.theme||tag?.theme,concept=tag?.concept,key=tag?.group||off||d.hash+'#'+n;
      if(f.excludeIds?.has(id)||f.excludeIds?.has(off)||f.excludeKeys?.has(key)||f.theme&&f.theme!==theme||
        f.concept&&f.concept!==concept||f.difficulty&&tag?.difficulty!==f.difficulty||
        f.weakTopics&&!f.weakTopics.has(theme)&&!f.weakTopics.has(concept))continue;
      if(f.unseen&&(done.has(id)||done.has(off))||f.excludePrinted&&(printed.has(id)||printed.has(off)))continue;
      if(f.query&&!normalize(record.text+' '+(concept||'')).includes(normalize(f.query)))continue;
      const text=normalize(record.text).replace(/^(?:문제?)?\d{1,3}[.)]/,'');
      const signature=d.subject+'|'+(tag?.group||((text.length>=32)?text:key));
      if(!pools.has(signature))pools.set(signature,{docId:d.id,p:d,number:n,id,key,topic:theme||concept||'',rank:random()});
    }
  }
  const all=[...pools.values()].sort((a,b)=>a.rank-b.rank);
  const selected=f.subjects.flatMap(sub=>all.filter(r=>r.p.subject===sub).slice(0,f.per));
  return {selected,counts:Object.fromEntries(f.subjects.map(sub=>[sub,all.filter(r=>r.p.subject===sub).length]))};
}
