import {entries,get,putMeta,transaction} from './db.js';
import {bankQuestions} from './official-bank.js';
import {resourceIndex,answerCoverage,orderedQuestionsMatch} from './study-resources.js';

const proofPrefix='ordered-paper:1:',summaryPrefix='paper-answers:1:';
const indexes=new WeakMap();
export async function proofKeys(){return new Set(await entries(proofPrefix))}
export function resourcesFor(s){
  if(!indexes.has(s))indexes.set(s,s.officialPapers?.length?proofKeys().then(keys=>resourceIndex(s,keys)):Promise.resolve(resourceIndex(s)));
  return indexes.get(s);
}
export async function summaries(){return new Map((await entries(summaryPrefix)).map(v=>[v.hash,v]))}
export async function fillSummaries(papers,map,active=()=>true){
  const pending=papers.filter(p=>!map.has(p.contentHash));
  for(let i=0;i<pending.length&&active();i+=6){
    const batch=await Promise.all(pending.slice(i,i+6).map(async p=>{
      try{return {hash:p.contentHash,...answerCoverage(await bankQuestions(p))}}catch{return {hash:p.contentHash,unreadable:true}}
    }));
    for(const item of batch)map.set(item.hash,item);
    await transaction(['meta'],'readwrite',({meta})=>{for(const item of batch)if(!item.unreadable)meta.put(item,summaryPrefix+item.hash)});
  }
}
export async function verifyOrders(s,{scan=false,ids,active=()=>true,progress=()=>{}}={}){
  const resources=await resourcesFor(s);
  const docs=new Map(s.documents.map(d=>[d.id,d]));
  let found=0,checked=0,unreadable=0;
  for(const [id,hold] of resources.holds){
    if(!active())break;
    if(ids&&!ids.has(id))continue;
    const d=docs.get(id);
    let texts={...(d.externalRegions?await get('meta','auto-regions:'+d.id+':'+d.hash):{}),...d.detected};
    if(!Object.keys(texts).length&&scan){
      const snapshot=await get('meta','order-text:1:'+d.hash);
      if(snapshot)texts=snapshot;
      else try{
        const {openPdf,detect}=await import('./pdf.js'),file=await get('files',d.hash);
        if(!file)continue;
        const pdf=await openPdf(file);
        try{const regions=await detect(pdf,Math.max(d.count,...hold.candidates.map(p=>p.count)));texts=Object.fromEntries(Object.entries(regions).map(([n,v])=>[n,v.text||'']))}finally{await pdf.destroy()}
        await putMeta('order-text:1:'+d.hash,texts);
      }catch{unreadable++;continue}
    }
    if(!Object.keys(texts).length)continue;
    for(const p of hold.candidates){
      if(!active())break;
      if(!orderedQuestionsMatch(p,await bankQuestions(p),texts))continue;
      const key=d.hash+'|'+p.contentHash;
      await putMeta(proofPrefix+key,key);found++;
    }
    progress(++checked,resources.holds.size);
  }
  if(found)indexes.delete(s);
  return {found,checked,unreadable};
}
