import {searchKey} from './search.js';
import {cropProblem,regionRecord} from './region-records.js';
import {readingBookletRows} from './reading-booklet.js';
import {questionSignature} from './library-question-duplicates.js';
export {splitLocalChoices} from './library-question-duplicates.js';

const noRows=[];
const batchSize=6;
const textOf=record=>typeof record==='string'?record:record?.text||'';

export async function searchLibraryQuestions(documents,archive,resources,query,{active,loadBook,loadRegions,files,regionKeys,scope,selected=[]}){
  const needle=searchKey(query.trim()),hits=new Map(),byId=new Map(),unindexed=new Map(),byDoc=new Map();
  const firstByText=new Map();
  const selectedKeys=new Set(selected.map(ref=>ref.key)),selectedOwners=new Set(selected.map(ref=>ref.owner));
  const targets=[],needed=new Set();
  for(const owner of documents){
    if(!active())return;
    const p=resources.paperFor(owner),sourceId=p?.id||owner.id,inScope=!scope||scope.has(owner.id);
    if(!inScope&&!selectedOwners.has(sourceId))continue;
    const originals=resources.originalsFor(owner);
    for(const d of originals)needed.add(d.id);
    targets.push({owner,p,sourceId,inScope,originals});
  }
  for(const q of archive.questions||[]){
    if(!needed.has(q.doc))continue;
    if(!byDoc.has(q.doc))byDoc.set(q.doc,new Map());
    byDoc.get(q.doc).set(q.number,q);
  }
  // Fetch a bounded group of papers together. Consume in catalog order even
  // when IndexedDB returns aliases or official question files out of order.
  let lastYield=performance.now();
  for(let start=0;start<targets.length;start+=batchSize){
    if(!active())return;
    const batch=await Promise.all(targets.slice(start,start+batchSize).map(loadPaper));
    if(!active())return;
    for(const paper of batch)collect(paper);
    if(start+batchSize<targets.length&&performance.now()-lastYield>=8){
      await new Promise(resolve=>setTimeout(resolve,0));
      lastYield=performance.now();
    }
  }
  return {hits,byId,unindexed};

  async function loadPaper(target){
    const {p}=target;
    const originals=Promise.all(target.originals.map(async d=>{
      const stored=d.externalRegions||regionKeys?.has('auto-regions:'+d.id+':'+d.hash)?await loadRegions(d):null;
      return {d:stored?{...d,detected:{...stored,...d.detected}}:d,known:byDoc.get(d.id)||new Map()};
    }));
    // One unreadable bank JSON must not hide the text still available in other originals.
    const questions=p?Promise.resolve().then(()=>loadBook(p)).catch(()=>null):noRows;
    const [local,official]=await Promise.all([originals,questions]);
    return {...target,local,official};
  }
  function collect({owner,p,sourceId,inScope,local,official}){
    if(!official){unindexed.set(owner.id,1);official=noRows}
    const bank=new Map(readingBookletRows(official).map(q=>[q.number,q]));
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
      for(const {d,known} of local){
        for(const t of [textOf(known.get(n)),textOf(d.detected?.[n])])if(t&&t!==primary&&!texts.has(t))texts.set(t,d);
      }
      if(!primary&&!texts.size)continue;
      textCount++;
      const match=primary&&searchKey(primary).includes(needle)?primary:[...texts.keys()].find(v=>searchKey(v).includes(needle));
      if((!inScope||!match)&&!selectedKeys.has(key))continue;
      const officialText=primary&&(!match||primary===match);
      const text=officialText?primary:match||texts.keys().next().value;
      // Only hits and retained selections need crop validation.
      let best=null,quality=-1;
      for(const {d,known} of local){
        const k=known.get(n),record=regionRecord(d,k||{number:n});
        const original=files.has(d.hash),issue=cropProblem(d,n,record);
        const rank=(original?8:0)+(!issue?4:0)+(record.reviewed===true?2:0)+(d.id===owner.id?1:0);
        if(rank>quality){quality=rank;best={doc:d,original,issue,record}}
      }
      const bankFile=!!(p?.pdfHash&&files.has(p.pdfHash));
      const officialCrop=q?.reviewedRegions?.length?{regions:q.reviewedRegions,reviewed:true,text:primary}:null;
      const localCrop=best.original&&!best.issue&&best.record;
      const crop=localCrop||(bankFile&&(!best.original||best.doc.hash===p.pdfHash)&&officialCrop&&!cropProblem({count:p.count},n,officialCrop)?officialCrop:null);
      const sharedForm=crop&&p&&resources.papersForFile?.(localCrop?best.doc.hash:p.pdfHash)?.length>1;
      const ready=crop?(sharedForm?'inspect':'ready'):!best.original&&!bankFile?'missing':best.record?.regions?.length?'region':'inspect';
      const hit={key,owner:sourceId,doc:best.doc,detailDoc:officialText?owner:texts.get(text)||owner,paper:p,number:n,parts:officialText?q.parts:null,
        text,visual:!!q?.visual||/\[\[IMG:|[\uE000-\uF8FF]|(?:그림|도표|공통\s*지문|다음\s*표)/u.test(text)||best.doc.scanned,
        ready,crop,cropHash:localCrop?best.doc.hash:p?.pdfHash,localFile:best.original,officialCrop,titleDoc:owner};
      // Never infer equality from a partial local fallback or a damaged item.
      if((officialText||!q&&texts.size===1)&&!q?.warnings?.length){
        const signature=questionSignature(hit,crop||best.record);
        if(signature){
          const first=firstByText.get(signature);
          if(first)hit.sameAs=first;
          else firstByText.set(signature,key);
        }
      }
      byId.set(key,hit);
      if(inScope&&match)found.push(hit);
    }
    const unknown=Math.max(0,(Math.max(owner.count||0,p?.count||0))-textCount);
    if(unknown)unindexed.set(owner.id,unknown);
    if(found.length)hits.set(owner.id,found);
  }
}
