import {entries,get,putMeta,transaction} from './db.js';
import {bankQuestions} from './official-bank.js';
import {bookletLabel} from './exam-identity.js';
import {resourceIndex,answerCoverage,orderedQuestionsMatch,matchesPrintedQuestion} from './study-resources.js';

const proofPrefix='ordered-paper:1:',summaryPrefix='paper-answers:1:';
const indexes=new WeakMap();
export async function proofKeys(){return new Set(await entries(proofPrefix))}
export function resourcesFor(s){
  if(!indexes.has(s))indexes.set(s,s.officialPapers?.length?proofKeys().then(keys=>resourceIndex(s,keys)):Promise.resolve(resourceIndex(s)));
  return indexes.get(s);
}
// A shared catalog PDF is fine unless two official forms give different content
// at the same number. Compare only those printed numbers with the actual crop.
export async function verifyPrintCrops(resources,rows,signal){
  const groups=new Map();
  for(const {doc,question} of rows){
    const paper=resources.paperFor(doc);
    if(!paper||doc.hash!==paper.pdfHash||resources.papersForFile(doc.hash).length<2)continue;
    if(!groups.has(paper))groups.set(paper,new Map());
    groups.get(paper).set(question.number,question);
  }
  const normalize=text=>String(text||'').normalize('NFKC').replace(/\s+/g,'');
  const signature=row=>JSON.stringify(row.parts.map(normalize));
  for(const [paper,crops] of groups){
    signal.throwIfAborted();
    const selected=new Map((await bankQuestions(paper)).filter(q=>crops.has(q.number)).map(q=>[q.number,q]));
    for(const peer of resources.papersForFile(paper.pdfHash)){
      if(peer.id===paper.id)continue;
      signal.throwIfAborted();
      for(const other of await bankQuestions(peer)){
        const q=selected.get(other.number);
        if(!q||signature(q)===signature(other))continue;
        const crop=crops.get(q.number);
        if(matchesPrintedQuestion(q,crop.text,normalize)&&!matchesPrintedQuestion(other,crop.text,normalize))continue;
        if(crop.reviewed===true&&!matchesPrintedQuestion(other,crop.text,normalize))continue;
        throw Error([paper.title,bookletLabel(paper.form),'원문 '+q.number+'번'].filter(Boolean).join(' · ')+
          '의 내용이 같은 PDF를 쓰는 다른 공식 책형과 다릅니다. 이 책형의 원본에서 해당 문항 영역을 확인한 뒤 다시 출력하세요.');
      }
    }
  }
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
