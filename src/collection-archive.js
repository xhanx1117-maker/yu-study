import {versioned} from './replica.js';

export function validateCollections(s){
  const invalid=()=>{throw Error('테마 기출의 저장 조건 또는 문항 순서를 확인하세요.')};
  for(const field of ['collectionPresets','collectionPlans']){
    if(s[field]===undefined)continue;
    if(!Array.isArray(s[field]))invalid();
    const ids=new Set();
    for(const v of s[field]){
      if(!v||typeof v.id!=='string'||!v.id||ids.has(v.id)||typeof v.title!=='string'||!v.title.trim())invalid();
      ids.add(v.id);
      if(field==='collectionPresets'){
        const f=v.filters;
        if(!f||typeof f.subject!=='string'||!Array.isArray(f.themeIds)||!Array.isArray(f.exams)||
           [...f.themeIds,...f.exams].some(x=>typeof x!=='string')||!v.revision||!Array.isArray(v.parents))invalid();
      }else{
        if(!Number.isSafeInteger(v.volume)||v.volume<=0||!Array.isArray(v.refs)||!v.refs.length||!Number.isFinite(Date.parse(v.created)))invalid();
        const seen=new Set();
        for(const ref of v.refs){
          if(!ref||!(ref.doc||ref.paper)||typeof ref.doc!=='string'||typeof ref.paper!=='string'||!Number.isInteger(ref.number)||ref.number<1)invalid();
          const key=JSON.stringify([ref.paper||ref.doc,ref.number]);if(seen.has(key))invalid();seen.add(key);
        }
      }
    }
  }
}
export function mergeCollections(local,incoming,docs,choices){
  if(incoming.collectionPlans){
    const plans=new Map((local.collectionPlans||[]).map(v=>[v.id,v]));
    for(const plan of incoming.collectionPlans){
      const refs=plan.refs.map(r=>({...r,doc:docs.get(r.doc)||r.doc}));
      const prior=plans.get(plan.id);
      if(!prior)plans.set(plan.id,{...plan,refs});
      else if(prior.volume!==plan.volume||prior.refs.length!==refs.length||refs.some((r,i)=>(r.paper||r.doc)!==(prior.refs[i].paper||prior.refs[i].doc)||r.number!==prior.refs[i].number))
        throw Error('같은 문제지 구성에 다른 원문 순서가 있습니다.');
    }
    local.collectionPlans=[...plans.values()];
  }
  if(incoming.collectionPresets){
    const presets=new Map((local.collectionPresets||[]).map(v=>[v.id,v]));
    for(const preset of incoming.collectionPresets)presets.set(preset.id,versioned(presets.get(preset.id),preset,'출제 조건 '+preset.title,choices));
    local.collectionPresets=[...presets.values()];
  }
}
export function keepPreset(s,title,filters){
  const records=s.collectionPresets??=[],old=records.find(v=>v.title===title);
  const updated={id:old?.id||crypto.randomUUID(),title,filters:structuredClone(filters),revision:crypto.randomUUID(),
    parents:old?[...(old.parents||[]),old.revision]:[]};
  if(old)Object.assign(old,updated);else records.push(updated);
  return updated;
}
