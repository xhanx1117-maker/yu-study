import {analysisArchive} from './analysis-policy.js';
import {fingerprint} from './ox-fingerprint.js';
export {fingerprint};
import {oxKey} from './paper-study-model.js';
import {oxOptions,oxSources,sourceText,statementKey} from './ox-model.js';
import {freshRevision,subjects,validTopic,normalize,parseDraft} from './recall-model.js';
import {themes} from './model.js';
import {guidePage,guideBooks} from './guide-catalog.js';
import {pilotCards} from './recall-pilots.js';
import {recallEligible} from './recall-eligibility.js';
import {promptParts} from './recall-prompt.js';

// Use the very same parser and eligibility gate as the card builder. The
// question number, form or a similar-looking choice alone are not an identity.
export function originalParts(row,item){
  if(!row||item.kind!=='ox'||!item.ref)return;
  const exact=oxOptions(row).items.find(x=>oxKey(x.ref)===oxKey(item.ref));
  if(!exact||exact.noteIndex!==item.noteIndex||!recallEligible(exact,row.notes[exact.noteIndex])||
    ['subject','statement','heading','context','reason','answer','verdict'].some(k=>item[k]!==exact[k]))return;
  const parts=sourceText(row);
  if(parts.choices[item.ref.option-1]!==item.statement)return;
  return parts;
}

// A question's main topic is never used as a proxy for its individual choices.
export function recallTopics(s){
  const topics=new Map();
  for(const subject of subjects){
    const law=subject===subjects[0];
    guideBooks[subject].starts.forEach((_,i)=>{
      const number=String(i+1).padStart(law?2:3,'0'),id=(law?'AL-':'PA-')+number;
      topics.set(id,guidePage({subject,id,number,title:pilotCards.find(c=>c.topic===id)?.title||''}));
    });
  }
  for(const t of themes({schemaVersion:1,books:s.books||[]})){
    if(validTopic(t.subject,t.id)&&guidePage(t))topics.set(t.id,guidePage(t));
  }
  return topics;
}
const slot=r=>JSON.stringify([r.doc,r.number]);
export const sourceName=item=>[item.source,item.form&&item.form+'책형',item.ref.number+'번',item.ref.option+'번 선지'].filter(Boolean).join(' · ');
export const scopeTopics=item=>[...new Set(item.pages.filter(p=>p.subject===item.subject).map(p=>p.id))];
export function signals(s,subject){
  s=analysisArchive(s);
  const errors=new Map(oxSources(s,subject).map(x=>[oxKey(x.ref),x])),flags=new Set();
  function uncertain(g,ref){
    if(!g?.confirmed)return;
    for(const n of g.uncertain||[]){
      const r=ref(n);
      if(r)flags.add(slot(r));
    }
  }
  for(const a of s.sessions||[])if(a.kind!=='worksheet')uncertain(a.grading,number=>({doc:a.doc,number}));
  for(const w of s.worksheets||[])for(const g of w.attempts||[])uncertain(g,n=>w.refs[n-1]);
  return item=>{
    const found=errors.get(oxKey(item.ref)),flag=flags.has(slot(item.ref));
    const wrong=found?.auto&&item.ref.option!==item.answer?found.count:0;
    const labels=[wrong>1?'반복 오답 '+wrong+'회':wrong?'내 오답 선지':'',found?.repeat&&'OX 오답',
      found?.manual&&'책갈피',flag&&'△ 문항'].filter(Boolean);
    return {labels,priority:wrong>1?5:found?.repeat?4:wrong?3:found?.manual?2:flag?1:0};
  };
}

const year=v=>Number(v.source.match(/(?:19|20)\d\d/u)?.[0])||0;

export async function buildCandidates(items,signalFor,{signal,progress=()=>{},yieldFrame=async()=>{}}={}){
  const groups=new Map(),conflicts=new Set();
  for(const item of items){
    if(!recallEligible(item))continue;
    const key=statementKey(item),old=groups.get(key);
    if(old&&old[0].verdict!==item.verdict)conflicts.add(key);
    if(old)old.push(item);else groups.set(key,[item]);
  }
  for(const key of conflicts)groups.delete(key);
  const sources=[...groups.values()],cards=new Map();
  for(let i=0;i<sources.length;i+=256){
    signal?.throwIfAborted();
    const batch=sources.slice(i,i+256);
    const ids=await Promise.all(batch.map(rows=>fingerprint(rows[0])));
    for(const [j,entries]of batch.entries()){
      const choices=entries.map(item=>({...item,...signalFor(item)}));
      choices.sort((a,b)=>b.priority-a.priority||Number(!!b.pages?.length)-Number(!!a.pages?.length)||
        year(b)-year(a)||b.checkedAt.localeCompare(a.checkedAt)||oxKey(a.ref).localeCompare(oxKey(b.ref)));
      const item=choices[0],labels=[...new Set(choices.flatMap(x=>x.labels))];
      cards.set(ids[j],{...item,id:ids[j],kind:'ox',front:item.statement,labels,choices});
    }
    progress(i+batch.length,sources.length);
    await yieldFrame();
  }
  return cards;
}
export function preferredSource(entry,ref){
  if(!ref||!entry?.choices)return entry;
  const exact=entry.choices.find(x=>oxKey(x.ref)===oxKey(ref));
  if(!exact)return entry;
  return {...entry,...exact,front:exact.statement,priority:entry.priority,labels:entry.labels};
}
export function savedCard(item,now=Date.now(),previous){
  const {id,kind,subject}=item;
  if(kind==='ox'&&previous?.removed&&previous.id===id&&(previous.savedReview||previous.hold||previous.report)){
    if(previous.kind!==kind||previous.subject!==subject||previous.verdict!==item.verdict)
      throw Error('이전 암기 기록과 판정이 달라 등록하지 않았어요. 원문과 해설을 확인해 주세요.');
    const {savedReview,removed,...card}=previous;
    return {...card,...freshRevision(previous),ref:item.ref,priority:item.priority||0,
      ...(savedReview?{log:savedReview.log,schedule:savedReview.schedule}:{})};
  }
  return {id,kind,subject,created:now,log:[],priority:item.priority||0,...freshRevision(previous),
    ...(kind==='ox'?{verdict:item.verdict,ref:item.ref}:{})};
}
export function addCards(deck,items,now=Date.now()){
  const cards=new Map(deck.cards.map(c=>[c.id,c]));
  let added=0;
  for(const entry of items){
    const c=cards.get(entry.id);
    if(c&&!c.removed)continue;
    cards.set(entry.id,savedCard(entry,now,c));added++;
  }
  return {added,next:{...deck,cards:[...cards.values()]}};
}
export function buildLibrary(deck,candidates,topics){
  const library=new Map(candidates);
  for(const c of pilotCards){
    const t=topics.get(c.topic);
    library.set(c.id,{...c,priority:0,labels:['필기노트'],pages:t?[{...t,start:c.line[1],end:c.line[1]}]:[]});
  }
  for(const c of deck.cards){
    if(c.removed){
      if(c.hold)library.delete(c.id);
      continue;
    }
    if(c.kind==='ox'){
      const entry=library.get(c.id);
      if(entry?.verdict===c.verdict&&entry.subject===c.subject)library.set(c.id,preferredSource(entry,c.ref));
      else library.delete(c.id);
    }else if(c.id.startsWith('mine-')){
      const t=topics.get(c.topic);
      library.set(c.id,{...parseDraft(c),id:c.id,priority:c.priority,labels:['직접 작성'],pages:t?[t]:[]});
    }else if(library.get(c.id)?.subject!==c.subject||library.get(c.id)?.kind!==c.kind)library.delete(c.id);
  }
  return library;
}
export const searchText=s=>normalize(s).toLowerCase().replace(/\s+/gu,'');
// Library entries are projections, replaced (not mutated) whenever a card
// is edited or its preferred exam changes. Keep search text only while in use.
const searchCache=new WeakMap();
export function matchesEntry(e,query){
  if(!query)return true;
  // An OX card's answer field is the original multiple-choice key, not
  // searchable text. Search the case and the exact option-level topics.
  let fields=searchCache.get(e);
  if(!fields){
    const prompt=promptParts(e);
    fields=[e.front,prompt.edited&&prompt.text,prompt.title,prompt.label,e.heading,e.context,e.source,e.extra,e.reason,
      e.kind==='ox'?'':e.answer,...e.pages.map(t=>t.number+(t.title||''))]
      .filter(t=>typeof t==='string'&&t).map(searchText);
    searchCache.set(e,fields);
  }
  return fields.some(t=>t.includes(query));
}

// Look up just the references needed to resume a small session. Browsing themes
// resolves the full book, in bounded batches, via the same verified materials.
export async function scanSources(s,{signal,progress=()=>{},only}={}){
  if(only&&!only.length)return new Map();
  const [{resourcesFor},{sheetReadings},{oxPageLinks},{priorities}]=await Promise.all([
    import('./resource-store.js'),import('./sheet-readings.js'),import('./choice-index.js'),import('./guide-priorities.js')
  ]);
  const index=await resourcesFor(s),docs=[...s.documents,...index.virtual];
  const targets=only&&new Set(only.map(r=>JSON.stringify([r.hash,r.number])));
  const hashes=only&&new Set(only.map(r=>r.hash));
  const refs=[];
  for(const d of docs){
    if(!subjects.includes(d.subject)||d.deleted||d.generatedItem||d.practicePaper||!d.hash||hashes&&!hashes.has(d.hash))continue;
    for(const number of index.notesFor(d).keys()){
      if(!Number.isInteger(number)||number<1||number>d.count)continue;
      if(targets&&!targets.has(JSON.stringify([d.hash,number])))continue;
      refs.push({doc:d.id,number});
    }
  }
  let last=performance.now(),read=0;
  async function yieldFrame(){
    if(performance.now()-last<14)return;
    await new Promise(r=>setTimeout(r,0));last=performance.now();
    signal?.throwIfAborted();
  }
  // Preserve canonical order even if the last paper finishes first. Do not
  // hold every full reading row during the subsequent fingerprint pass.
  const bySerial=new Array(refs.length);
  if(refs.length)await sheetReadings(s,{refs},{signal,bulkCards:true,consume:async group=>{
    const batch=[];
    for(const row of group){
      const entries=oxOptions(row).items.filter(item=>recallEligible(item,row.notes[item.noteIndex]));
      if(entries.length){bySerial[row.serial-1]=entries;batch.push(...entries)}
    }
    if(batch.length)await oxPageLinks(s,batch,group,signal,priorities);
    read+=group.length;
    progress(.8*read/refs.length);
    await yieldFrame();
  }});
  const items=bySerial.flat();
  const tags=Object.fromEntries(subjects.map(subject=>[subject,signals(s,subject)]));
  const result=await buildCandidates(items,x=>tags[x.subject](x),{signal,yieldFrame,progress:(i,n)=>progress(.8+.2*i/n)});
  signal?.throwIfAborted();
  return result;
}
