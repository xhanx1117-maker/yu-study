import {transaction,state} from './db.js';
import {resourcesFor} from './resource-store.js';
import {sheetReadings} from './sheet-readings.js';
import {practiceEntry,practiceIndex,practiceRef} from './topic-practice.js';
import {paperDisplayTitle} from './library-labels.js';
import {reviewInfo,policySubject} from './source-review.js';
import {gradeStamp} from './next-memory.js';
import {recommendationFilter} from './question-scope.js';

function normalize(ref){
  if(typeof ref==='object')return {doc:ref.doc?.id||ref.doc,number:ref.number};
  const i=ref.lastIndexOf('#');
  return {doc:ref.slice(0,i),number:Number(ref.slice(i+1))};
}
async function fileKeys(docs,refs){
  const hashes=new Set(refs.map(r=>docs.get(r.doc)?.hash).filter(Boolean)),found=new Set();
  await transaction(['files'],'readonly',({files},read)=>{
    for(const key of hashes)read(files.getKey(key),v=>{if(v!==undefined)found.add(key)});
  });
  return found;
}

function select(rows,index,origin,card){
  const eligible=[];
  for(const row of rows){
    const {doc}=row,paper=index.paperFor(doc),subject=doc.subject;
    if(policySubject(subject)&&reviewInfo(row.question,doc).blocked)continue;
    if(card&&!row.crop&&!row.text?.trim()&&!row.parts?.some(t=>t?.trim()))continue;
    const item=practiceEntry(row,{doc,paper,subject,title:paperDisplayTitle(doc,paper),year:doc.year,
      form:doc.form||paper?.form||'',agency:doc.exam||paper?.exam||'',sourceId:paper?.id||doc.id});
    if(item.answers.length&&!item.textOnly)eligible.push(item);
  }
  // practiceIndex flags conflicts on these temporary entries, before we
  // keep the first eligible original in the recommendation's own order.
  if(origin==='next')practiceIndex(eligible,{results:new Map()});
  const items=[],seen=new Set();
  for(const item of eligible){
    if(item.conflict||seen.has(item.stable)||item.distinct&&seen.has(item.distinct))continue;
    seen.add(item.stable);if(item.distinct)seen.add(item.distinct);
    items.push(item);
  }
  return items;
}

// Share document reads across the visible cards, never their duplicate groups.
export async function readDrills(archive,sets,{draft,origin,card=false,index,files,signal,prefs=archive.nextPaperPreferences}={}){
  index??=await resourcesFor(archive);
  const docs=new Map([...archive.documents,...index.virtual].map(d=>[d.id,d]));
  if(draft){
    const byStable=new Map();
    for(const d of docs.values())if(!d.deleted)byStable.set(index.paperFor(d)?.id||d.id,d);
    sets=[draft.refs.map(r=>{
      const id=normalize(r.key),stable=normalize(r.stable),d=docs.get(id.doc);
      return d&&!d.deleted?id:{doc:byStable.get(stable.doc)?.id,number:stable.number};
    })];
  }
  const originals=sets.map(refs=>refs.map(normalize));
  files??=await fileKeys(docs,originals.flat());
  const unique=new Map();
  const groups=originals.map(refs=>{
    const keys=new Set();
    for(const r of refs){
      const d=docs.get(r.doc);
      if(!d||d.deleted||card&&d.libraryHidden||!files.has(d.hash)||!Number.isInteger(r.number)||r.number<1||r.number>d.count)continue;
      const key=r.doc+'#'+r.number;
      if(keys.has(key)){
        if(card)return new Set();
        throw Error('같은 문항을 두 번 넣을 수 없어요. 목록을 새로 열어 주세요.');
      }
      keys.add(key);unique.set(key,r);
    }
    return keys;
  });
  const rows=unique.size?await sheetReadings(archive,{refs:[...unique.values()]},{bulkCards:true,signal}):[];
  const byKey=new Map(rows.map(r=>[r.doc.id+'#'+r.number,r]));
  const outside=['next','diagnosis'].includes(origin)&&!draft?recommendationFilter(archive,index):null;
  const grades=card&&gradeStamp(archive);
  return groups.map((keys,i)=>{
    // Check conflicting copies before removing a representative. A saved
    // draft must keep its original ordering, even after a preference change.
    const all=select([...keys].map(key=>byKey.get(key)).filter(Boolean),index,origin,card);
    const items=outside?all.filter(r=>!outside(r.doc,r.number,byKey.get(r.key))):all;
    const original=originals[i];
    if(!card)return {items,original};
    const subject=items[0]?.subject;
    const proof=JSON.stringify([grades,prefs?.filter(p=>p.subject===subject)||[],items.map(item=>{
      const row=byKey.get(item.key);
      return [item.key,item.stable,item.subject,item.doc.hash,item.content,item.size,item.answers,
        row.parts||row.text,row.crop?.question.regions];
    })]);
    return {items,original,excluded:all.length-items.length,preview:{original,refs:items.map(practiceRef),proof}};
  });
}

// Recheck the original pool, including rejected copies. A new key on a
// previously empty copy can invalidate the representative shown on screen.
export async function recheckDrill(preview){
  const archive=await state();
  const [now]=await readDrills(archive,[preview.original],{origin:'next',card:true});
  if(now.preview.proof!==preview.proof)return;
  return {archive,items:now.items,original:preview.refs};
}

function reviewCounts(item,preview,schedule){
  const keys=new Set(preview.refs.map(r=>r.doc+'#'+r.number));
  // Transfer questions can occur before a final overdue review. Match by
  // source and printed number, not by slicing the last N positions.
  const kept=schedule.due.filter(r=>keys.has(r.latest.doc+'#'+r.latest.number));
  const topics=kept.filter(r=>r.priorRisk&&r.topic).map(r=>{
    const unit=r.latest.groups.at(-1);
    return (unit.concept||unit.themeTitle||'').replace(/^\d+[. ]+/,'').trim();
  }).filter(Boolean);
  return {...item,preview,refs:preview.refs,count:kept.length,transfer:keys.size-kept.length,
    misses:kept.filter(r=>r.miss).length,uncertain:kept.filter(r=>r.rating<3&&!r.miss).length,
    repeat:kept.filter(r=>r.repeatMiss).length,urgent:kept.some(r=>r.urgent),topics:[...new Set(topics)].slice(0,2)};
}

// Only replace entries in the draw's local arrays. The ranking cache and
// original full-paper actions keep their own references.
export async function prepareCards(archive,order,ranked,{schedule,limit,pace,...options}){
  const check=sets=>readDrills(archive,sets,{...options,origin:'next',card:true});
  if(order[0]?.type==='review'){
    const refs=order[0].refs;
    let [{preview,excluded}]=await check([refs]);
    // Only a late scope rejection frees a seat. Missing answers, conflicts
    // and unavailable files keep their existing fail-closed semantics.
    if(excluded){
      const key=ref=>{const r=normalize(ref);return r.doc+'#'+r.number};
      const used=new Set(refs.map(key));
      const spare=[];
      for(const r of schedule.due){
        const {doc,number}=r.latest,id=key({doc,number});
        if(used.has(id))continue;
        used.add(id);spare.push({doc,number});
        if(spare.length===16)break;
      }
      if(spare.length){
        const [pool]=await check([spare]);
        const extra=pool.preview.refs.slice(0,excluded);
        if(extra.length){
          const [next]=await check([[...refs,...extra]]);
          const kept=new Set(next.preview.refs.map(key));
          if(preview.refs.every(r=>kept.has(key(r))))preview=next.preview;
        }
      }
    }
    if(preview.refs.length)order[0]=reviewCounts(order[0],preview,schedule);
    else order.shift();
  }
  if(order[0]?.type||!limit)return;
  const slots=[];
  for(const [i,r] of ranked.slice(0,limit).entries()){
    if(r.quick.length&&r.quick.length<r.d.count)slots.push(i);
  }
  if(!slots.length)return;
  const checked=await check(slots.map(i=>ranked[i].quick.map(number=>({doc:ranked[i].d.id,number}))));
  for(const [j,i] of slots.entries()){
    const item=ranked[i],{preview}=checked[j],quick=preview.refs.map(r=>r.number);
    const seconds=pace?.base.get(item.d.subject)?.seconds;
    const estimate=item.estimate&&{...item.estimate,quick:seconds&&quick.length?Math.max(1,Math.ceil(quick.length*seconds/60)):0};
    const shown={...item,quick,preview,estimate,selective:item.selective&&quick.length>0};
    if(quick.length!==item.quick.length){
      const kept=new Set(quick),included=q=>kept.has(q.number);
      for(const name of ['links','checks','gaps','challenges'])shown[name]=item[name].filter(included);
      const direct=new Set(shown.links.filter(q=>q.direct).map(q=>q.key));
      shown.matches=shown.links.length;
      shown.directCount=direct.size;
      shown.priorityHits=item.priorityHits.filter(q=>direct.has(q.key));
      shown.challengeCount=shown.challenges.length;
      shown.difficult=item.opportunities.filter(q=>included(q)&&q.stretch).length;
      const strongest=shown.challenges.reduce((a,b)=>!a||a.tier<b.tier?b:a,null);
      shown.challengeTier=strongest?.tier||0;
      shown.challengeReason=strongest?.reason||'';
    }
    ranked[i]=shown;
  }
}
