import {entries,get,putMeta,transaction} from './db.js';
import {bankQuestions} from './official-bank.js';
import {currentAnswerSummary} from './official-corrections.js';
import {bookletLabel} from './exam-identity.js';
import {resourceIndex,answerCoverage,orderedQuestionsMatch,matchesPrintedQuestion} from './study-resources.js';
import {reviewedOriginal,originalPageKey,agreesWithFinalKey} from './original-page-proof.js';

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
export async function summaries(){return new Map((await entries(summaryPrefix)).filter(currentAnswerSummary).map(v=>[v.hash,v]))}
export async function fillSummaries(papers,map,active=()=>true){
  const pending=[...new Map(papers.filter(p=>!map.has(p.contentHash)).map(p=>[p.contentHash,p])).values()];
  for(let start=0;start<pending.length&&active();start+=48){
    const visible=pending.slice(start,start+48);
    // One readonly transaction for the displayed cards. The audit also calls
    // this with a whole catalog, so bound the number of outstanding requests.
    await transaction(['meta'],'readonly',({meta},read)=>{
      for(const paper of visible)read(meta.get(summaryPrefix+paper.contentHash),stored=>{
        if(stored&&currentAnswerSummary(stored)&&(!stored.review||Number.isInteger(stored.present)))map.set(paper.contentHash,stored);
      });
    });
    const missing=visible.filter(p=>!map.has(p.contentHash));
    for(let i=0;i<missing.length&&active();i+=6){
      const batch=await Promise.all(missing.slice(i,i+6).map(async p=>{
        try{
          const rows=await bankQuestions(p);
          return {hash:p.contentHash,present:rows.filter(q=>q.answer).length,...answerCoverage(rows)};
        }catch{return {hash:p.contentHash,unreadable:true}}
      }));
      for(const item of batch)map.set(item.hash,item);
      const writes=batch.filter(item=>!item.unreadable);
      if(writes.length)await transaction(['meta'],'readwrite',({meta})=>{
        for(const item of writes)meta.put(item,summaryPrefix+item.hash);
      });
    }
  }
}
async function savePageProof(id,key,active){
  return transaction(['meta','files'],'readwrite',({meta,files},read,done)=>{
    read(meta.get('archive'),current=>{
      if(!current||!active())return;
      read(meta.getAll(IDBKeyRange.bound(proofPrefix,proofPrefix+'\uffff')),stored=>{
        if(stored.includes(key)||!active())return;
        const index=resourceIndex(current,new Set(stored)),hold=index.holds.get(id);
        const doc=current.documents.find(d=>d.id===id);
        const paper=hold?.candidates.length===1&&hold.candidates[0];
        if(!paper||!doc||originalPageKey(doc,paper)!==key||!agreesWithFinalKey(doc,reviewedOriginal(paper),current.questions||[]))return;
        const required=[doc.hash,paper.pdfHash,paper.contentHash,paper.answerHash];
        let found=0;
        for(const asset of required)read(files.getKey(asset),present=>{
          if(present&&++found===required.length&&active()){meta.put(key,proofPrefix+key);done(true)}
        });
      });
    });
  });
}
export async function verifyOrders(s,{scan=false,ids,active=()=>true,progress=()=>{}}={}){
  const resources=await resourcesFor(s);
  const docs=new Map(s.documents.map(d=>[d.id,d]));
  let found=0,checked=0,unreadable=0;
  for(const [id,hold] of resources.holds){
    if(!active())break;
    if(ids&&!ids.has(id))continue;
    const d=docs.get(id);
    if(hold.candidates.some(reviewedOriginal)){
      if(!scan)continue;
      const paper=hold.candidates.length===1&&hold.candidates[0],key=paper&&originalPageKey(d,paper);
      progress(++checked,resources.holds.size);
      if(!key||!agreesWithFinalKey(d,reviewedOriginal(paper),s.questions||[]))continue;
      try{
        const {compareReviewedOriginal}=await import('./compare-original-pages.js');
        if(await compareReviewedOriginal(d,paper,asset=>get('files',asset),active)&&active()&&await savePageProof(id,key,active))found++;
      }catch{unreadable++}
      continue;
    }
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
