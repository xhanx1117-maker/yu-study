import {searchKey} from './search.js';
import {cropProblem,regionRecord} from './region-records.js';

const noRows=[];
const textOf=record=>typeof record==='string'?record:record?.text||'';

export async function searchLibraryQuestions(documents,archive,resources,query,{active,loadBook,loadRegions,files,regionKeys,scope,selected=[]}){
  const needle=searchKey(query.trim()),hits=new Map(),byId=new Map(),unindexed=new Map(),byDoc=new Map();
  const selectedKeys=new Set(selected.map(ref=>ref.key)),selectedOwners=new Set(selected.map(ref=>ref.owner));
  for(const q of archive.questions||[]){
    if(!byDoc.has(q.doc))byDoc.set(q.doc,new Map());
    byDoc.get(q.doc).set(q.number,q);
  }
  let scanned=0;
  for(const owner of documents){
    if(!active())return;
    const p=resources.paperFor(owner),sourceId=p?.id||owner.id,inScope=!scope||scope.has(owner.id);
    if(!inScope&&!selectedOwners.has(sourceId))continue;
    const members=resources.originalsFor(owner);
    const local=await Promise.all(members.map(async d=>{
      const stored=d.externalRegions||regionKeys?.has('auto-regions:'+d.id+':'+d.hash)?await loadRegions(d):null;
      return {d:stored?{...d,detected:{...stored,...d.detected}}:d,known:byDoc.get(d.id)||new Map()};
    }));
    // One unreadable bank JSON must not hide the text still available in other originals.
    let official=noRows;
    if(p)try{official=await loadBook(p)}catch{unindexed.set(owner.id,1)}
    if(!active())return;
    const bank=new Map(official.map(q=>[q.number,q]));
    const numbers=new Set(bank.keys());
    for(const {d,known} of local){
      for(const n of known.keys())numbers.add(n);
      for(const n of Object.keys(d.detected||{}))numbers.add(Number(n));
    }
    const found=[];let textCount=0;
    for(const n of [...numbers].sort((a,b)=>a-b)){
      if(!Number.isInteger(n)||n<1||owner.count&&n>Math.max(owner.count,p?.count||0))continue;
      const key=p?.id?p.id+'-Q'+n:owner.id+'#'+n,q=bank.get(n);
      const primary=q?.parts?.join(' ')||'',texts=new Map();
      let best=null,quality=-1;
      for(const {d,known} of local){
        const k=known.get(n),record=regionRecord(d,k||{number:n});
        const original=files.has(d.hash),issue=cropProblem(d,n,record);
        const rank=(original?8:0)+(!issue?4:0)+(record.reviewed===true?2:0)+(d.id===owner.id?1:0);
        if(rank>quality){quality=rank;best={doc:d,original,issue,record}}
        for(const t of [textOf(k),textOf(d.detected?.[n])])if(t&&!texts.has(t))texts.set(t,d);
      }
      const all=[primary,...texts.keys()].filter(Boolean);
      if(!all.length)continue;
      textCount++;
      const match=all.find(v=>searchKey(v).includes(needle));
      if((!inScope||!match)&&!selectedKeys.has(key))continue;
      const officialText=primary&&(!match||searchKey(primary).includes(needle));
      const text=officialText?primary:match||texts.keys().next().value||primary;
      const bankFile=!!(p?.pdfHash&&files.has(p.pdfHash));
      const officialCrop=q?.reviewedRegions?.length?{regions:q.reviewedRegions,reviewed:true,text:primary}:null;
      const localCrop=best.original&&!best.issue&&best.record;
      const crop=localCrop||(bankFile&&(!best.original||best.doc.hash===p.pdfHash)&&officialCrop&&!cropProblem({count:p.count},n,officialCrop)?officialCrop:null);
      const sharedForm=crop&&p&&resources.papersForFile?.(localCrop?best.doc.hash:p.pdfHash)?.length>1;
      const ready=crop?(sharedForm?'inspect':'ready'):!best.original&&!bankFile?'missing':best.record?.regions?.length?'region':'inspect';
      const hit={key,owner:sourceId,doc:best.doc,detailDoc:officialText?owner:texts.get(text)||owner,paper:p,number:n,parts:officialText?q.parts:null,
        text,visual:!!q?.visual||/\[\[IMG:|[\uE000-\uF8FF]|(?:그림|도표|공통\s*지문|다음\s*표)/u.test(text)||best.doc.scanned,
        ready,crop,cropHash:localCrop?best.doc.hash:p?.pdfHash,localFile:best.original,officialCrop,titleDoc:owner};
      byId.set(key,hit);
      if(inScope&&match)found.push(hit);
    }
    const unknown=Math.max(0,(Math.max(owner.count||0,p?.count||0))-textCount);
    if(unknown)unindexed.set(owner.id,unknown);
    if(found.length)hits.set(owner.id,found);
    if(++scanned%12===0)await new Promise(resolve=>setTimeout(resolve,0));
  }
  return {hits,byId,unindexed};
}

export function splitLocalChoices(text){
  const marks=[...text.matchAll(/[①②③④⑤]/g)];
  if(marks.length<2||marks.some((m,i)=>m[0]!=='①②③④⑤'[i]))return {body:text,choices:[]};
  return {body:text.slice(0,marks[0].index),choices:marks.map((m,i)=>text.slice(m.index+1,marks[i+1]?.index).trim())};
}
