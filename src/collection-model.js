import {b5Types} from './b5-types.js';
import {topicResolver} from './guide-catalog.js';
import {policySubject,reviewInfo} from './source-review.js';
import {isPsatVerbal} from './psat-scope.js';
import {identity,conflict,labeledExamYears} from './exam-identity.js';
import {themes} from './model.js';
import {materialKind} from './materials.js';
import {cropProblem,regionRecord} from './region-records.js';
import {attemptEvidence} from './mock-model.js';
import {validDay} from './study-events.js';
import {inMockExamRange} from './mock-source-scope.js';

const collator=new Intl.Collator('ko',{numeric:true});
export const normalized=value=>String(value??'').normalize('NFKC').toLowerCase().replace(/\s+/g,'');
const unique=values=>[...new Set(values.filter(Boolean))];
const yearOf=value=>/^\d{4}$/.test(String(value||''))?String(value):'';
export function yearInfo(paper,doc){
  const sources=[doc,paper].filter(Boolean);
  const dates=unique(sources.flatMap(s=>[s.date,s.examDate]).filter(validDay).map(d=>d.slice(0,4)));
  const known=unique([...dates,...sources.flatMap(s=>[yearOf(s.heldYear),yearOf(s.originalYear),...labeledExamYears([s.filename,s.title].join(' '))])]);
  const conflict=known.length>1||sources.some(s=>s.heldYearConflict);
  const held=known.length===1&&!conflict?known[0]:'',listed=yearOf(paper?.year)||yearOf(doc?.year);
  const recruitment=unique(sources.map(s=>yearOf(identity(s).recruitmentYear)));
  return {examYear:held||listed,held,listed,recruitment:recruitment.length===1?recruitment[0]:'',...(conflict?{conflict:true}:{})};
}
export function collectionFilters(subject='행정법'){
  return {subject,book:'',themeIds:[],from:'',to:'',yearBasis:'examYear',exams:[],source:'all',query:'',
    collapse:false,unseen:false,unprinted:false,sort:'theme',mode:'all',count:25,draw:'balanced',volume:80};
}
function localKey(d){
  const i=identity(d);
  return JSON.stringify([d.hash,d.subject,i.year,i.exam,i.grade,i.cohort,i.schedule,i.round,i.date,i.recruitmentYear,i.agency,i.rank,i.forms.sort()]);
}
function contentSignature(q,text,subject){
  // Match complete questions with their choices. Circled option numbers bound each local choice.
  const stripNumber=value=>String(value||'').replace(/^\s*(?:문(?:제)?\s*)?\d{1,3}\s*[.)]\s*/,'');
  let stem,choices;
  if(q){
    if(q.visual||q.warnings?.some(v=>/그림|손상|누락/.test(v))||!q.parts[1])return '';
    stem=q.parts.slice(0,3).filter(Boolean).join(' ');
    choices=q.parts.slice(3).filter(Boolean).map(v=>v.replace(/^\s*[①②③④⑤]\s*/,''));
  }else{
    const body=stripNumber(text),markers=[...body.matchAll(/[①②③④⑤]/g)];
    if(body.length<32||markers.length<2||markers.some((m,i)=>m[0]!=='①②③④⑤'[i]))return '';
    stem=body.slice(0,markers[0].index);
    choices=markers.map((m,i)=>body.slice(m.index+1,markers[i+1]?.index??body.length));
  }
  if(!stem.trim()||choices.length<2||choices.some(v=>!v.trim())||/그림|도표|다음\s*표/.test(stem))return '';
  return JSON.stringify([subject,normalized(stripNumber(stem)),...choices.map(normalized)]);
}
const fileUsable=(keys,d)=>Boolean(d?.hash&&(keys?keys.has(d.hash):!d.fileMissing));
export async function collectionIndex(s,subject,{resources,files,readBank,readRegions,links,catalog,progress=()=>{},signal,session=false}){
  const allThemes=catalog||themes({schemaVersion:1,books:s.books,guide:true});
  const knownThemes=new Set(allThemes.filter(t=>t.subject===subject&&t.enabled!==false).map(t=>t.id));
  const docs=s.documents.filter(d=>!d.deleted&&!d.generatedItem&&d.subject===subject&&materialKind(d)==='문제지'&&d.type!=='모의고사');
  const sets=new Map(),questions=new Map(s.questions.map(q=>[q.id,q]));
  const topics=new Map((s.bankTags||[]).map(t=>[t.id,t]));
  const resolve=policySubject(subject)?topicResolver(s,resources,allThemes,{local:questions,tags:topics}):null;
  const virtual=new Map(resources.virtual.map(d=>[d.id,d]));
  const {done,printed}=attemptEvidence(s,resources);
  for(const d of docs){
    const p=resources.paperFor(d),key=p?.id||localKey(d);
    if(!sets.has(key))sets.set(key,{p,docs:[]});sets.get(key).docs.push(d);
  }
  // A byte-identical local original can have a less complete metadata card.
  // Preserve distinct sittings and leave ambiguous multi-form originals independent.
  const byHash=new Map();
  for(const [key,group] of sets){
    if(group.p)continue;
    const d=group.docs[0],dims=identity(d);
    if(!byHash.has(d.hash))byHash.set(d.hash,[]);
    byHash.get(d.hash).push({key,group,dims,score:Object.values(dims).filter(v=>v?.length).length});
  }
  for(const same of byHash.values()){
    if(same.length<2)continue;
    same.sort((a,b)=>b.score-a.score);
    const representatives=[];
    for(const item of same){
      const matches=representatives.filter(other=>other.group.docs.every(d=>{
        const a=identity(d),b=item.dims;
        return !(a.year&&b.year&&a.year!==b.year)&&!conflict(a,b);
      }));
      if(matches.length===1){matches[0].group.docs.push(...item.group.docs);sets.delete(item.key)}
      else representatives.push(item);
    }
  }
  for(const v of resources.virtual)if(v.subject===subject&&!sets.has(v.id))sets.set(v.id,{p:resources.byPaper.get(v.id),docs:[]});
  const rows=[],warnings=[],total=sets.size;
  const classified=new Map(),toInherit=[];
  let index=0;
  for(const source of sets.values()){
    signal?.throwIfAborted();const {p,docs:members}=source;
    const first=(p&&resources.originalFor(p))||members[0],meta=p||first;
    const stored=new Map(),official=new Map();
    if(p)try{for(const q of await readBank(p))official.set(q.number,q)}catch(e){warnings.push(p.title+' · 문항 텍스트를 읽을 수 없습니다.')}
    for(const d of members){signal?.throwIfAborted();stored.set(d.id,{...d,detected:{...await readRegions(d),...d.detected}})}
    const sourceYears=yearInfo(p,first),notes=resources.notesFor(first||p);
    const scopeByOriginal=new Map(members.map(d=>[d.id,inMockExamRange(p,d)])),bankScope=inMockExamRange(p);
    const material=members.map(d=>links?.groupFor(d.id)).filter(Boolean);
    const hasKey=Boolean(p?.answerHash&&(!files||files.has(p.answerHash))||material.some(g=>g.answers?.some(d=>fileUsable(files,d))));
    const hasSolution=material.some(g=>g.solutions?.some(d=>fileUsable(files,d)));
    const count=Math.max(p?.count||0,...members.map(d=>d.count));
    for(let number=1;number<=count;number++){
      const q=official.get(number),officialId=p&&p.id+'-Q'+number,tag=topics.get(officialId);
      const themeIds=new Set(),ids=officialId?[officialId]:[];
      let sourceReview;
      let chosen,chosenQ,chosenRecord,problem,best=-1,text='',review=false;
      for(const d of members){
        if(number>d.count)continue;
        const id=d.id+'#'+number,local=questions.get(id),record=regionRecord(stored.get(d.id),local||{number});
        ids.push(id);
        if(session&&policySubject(subject)){
          const check=reviewInfo(local,d);
          if(!sourceReview||check.blocked||check.checked&&!sourceReview.blocked)sourceReview=check;
        }
        if(local?.classificationNeedsReview)review=true;
        else for(const t of [local?.theme,...(local?.secondary||[])])if(knownThemes.has(t))themeIds.add(t);else if(t)review=true;
        const body=local?.text||record.text||stored.get(d.id).detected[number]?.text||'';
        if(body.length>text.length)text=body;
        const issue=cropProblem(stored.get(d.id),number,record);
        const weight=(fileUsable(files,d)?10:0)+(issue?0:3)+(record.reviewed===true?1:0)+(d.id===first?.id?0.1:0);
        if(weight>best){best=weight;chosen=d;chosenQ=local;chosenRecord=record;problem=issue}
      }
      for(const t of [tag?.theme,...(tag?.secondary||[])])if(knownThemes.has(t))themeIds.add(t);else if(t)review=true;
      const resolvedDoc=chosen||virtual.get(p?.id);
      if(resolve&&resolvedDoc&&!review){
        const verified=resolve(resolvedDoc,number,chosenQ,p?.id);
        if(verified.length||chosenQ?.guideOverride||chosenQ?.editVersions?.theme||chosenQ?.editVersions?.secondary){
          themeIds.clear();
          for(const t of verified)if(knownThemes.has(t.id))themeIds.add(t.id);
        }
      }
      if(!themeIds.size&&!review&&!chosenQ?.guideOverride&&!chosenQ?.editVersions?.theme){
        for(const t of b5Types(chosen||p,number,p?.id))if(knownThemes.has(t.id))themeIds.add(t.id);
      }
      const bankPdf=Boolean(p?.pdfHash&&(!files||files.has(p.pdfHash))),localPdf=fileUsable(files,chosen);
      const crop=localPdf&&!problem;
      const body=q?.parts.some(Boolean)?q.parts.join(' '):text;
      const plain=normalized(body),localText=q&&text?normalized(text):'';
      const signature=contentSignature(q,text,subject);
      const row={id:officialId||(first.id+'#'+number),paper:p,doc:chosen,number,subject,exam:meta.exam||'',title:meta.title,
        form:meta.form||first?.form||first?.forms?.join('·')||'',round:meta.round||first?.round||first?.schedule||'',years:sourceYears,
        bank:Boolean(p),library:Boolean(chosen),mockEligible:chosen?scopeByOriginal.get(chosen.id):bankScope,text:body,excerpt:q?.parts[1]||text,searchText:localText&&!plain.includes(localText)?plain+' '+localText:plain,
        ...(sourceReview?{sourceReview}:{}),...(session&&crop?{examRegions:chosenRecord.regions}:{}),
        sourceIds:ids,themeIds:[...themeIds],concept:tag?.concept||'',detail:q,signature,
        ready:!localPdf&&!bankPdf?'missing':crop?'ready':'region',
        cropMessage:localPdf?(problem||(chosenRecord?.reviewed===false?'자동 인식 · 미리보기로 확인':'')):'',
        answer:q?.answer&&q.status!=='미확보'?q.status:hasKey?'정답 원본 연결':'정답 미등록',
        explanation:Boolean(notes?.get(number)?.size||hasSolution||chosenQ?.solution?.doc||chosenQ?.solution?.text),
        done:ids.some(id=>done.has(id)),printed:ids.some(id=>printed.has(id)),review,bankPdf};
      if(q?.group&&signature&&!review){
        const proof=JSON.stringify([q.group,signature]);
        if(row.themeIds.length){
          if(!classified.has(proof))classified.set(proof,new Map());
          classified.get(proof).set(JSON.stringify([...row.themeIds].sort()),row.themeIds);
        }else if(!chosenQ?.guideOverride&&!chosenQ?.editVersions?.theme)toInherit.push([row,proof]);
      }
      rows.push(row);
    }
    progress(++index,total);
    if(index%12===0)await new Promise(resolve=>setTimeout(resolve,0));
  }
  for(const [row,proof] of toInherit){const choices=classified.get(proof);if(choices?.size===1)row.themeIds=[...choices.values().next().value]}
  return {rows,warnings,examNames:unique(rows.map(r=>r.exam)).sort(collator.compare),mixed:s.documents.filter(d=>!d.deleted&&d.subject===subject&&d.type==='문제·해설 혼합').length};
}
export function filterCollection(index,f,catalog){
  const allowed=new Set(catalog.filter(t=>t.subject===f.subject&&t.enabled!==false&&(!f.book||f.book===t.book)).map(t=>t.id));
  const selected=new Set(f.themeIds),exams=new Set(f.exams),needle=normalized(f.query);
  const matches=[],unclassified=[],pending=[],signatures=new Map();
  const printQuality=r=>(r.ready==='ready'?4:r.ready==='region'?2:0)+(r.answer==='공개 정답'?1:0);
  let unknownYear=0,collapsed=0;
  for(const r of index.rows){
    if(f.mockExamOnly&&!(r.mockEligible??inMockExamRange(r.paper,r.doc,{exam:r.exam,title:r.title})))continue;
    if((isPsatVerbal(r.paper)||isPsatVerbal(r.doc)||isPsatVerbal(r))&&!exams.has(r.exam))continue;
    if(r.subject!==f.subject||f.source==='bank'&&!r.bank||f.source==='library'&&!r.library||exams.size&&!exams.has(r.exam)||
      f.unseen&&r.done||f.unprinted&&r.printed||needle&&!r.searchText.includes(needle))continue;
    const year=r.years[f.yearBasis];
    if((f.from||f.to)&&!year){unknownYear++;continue}
    if(f.from&&year<f.from||f.to&&year>f.to)continue;
    if(!r.themeIds.length||r.review)unclassified.push(r);
    if((selected.size||f.book)&&!r.themeIds.some(id=>allowed.has(id)&&(!selected.size||selected.has(id))))continue;
    if(r.ready!=='ready')pending.push(r);
    if(f.collapse&&r.signature){
      const pos=signatures.get(r.signature);
      if(pos!==undefined){
        if(printQuality(r)>printQuality(matches[pos]))matches[pos]=r;
        collapsed++;continue;
      }
      signatures.set(r.signature,matches.length);
    }
    matches.push(r);
  }
  return {matches,unclassified,pending,unknownYear,collapsed};
}
export function shuffled(rows,random=Math.random){
  const copy=[...rows];
  for(let i=copy.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[copy[i],copy[j]]=[copy[j],copy[i]]}
  return copy;
}
export function sortCollection(rows,f,catalog){
  if(f.sort==='random')return shuffled(rows);
  const order=new Map(catalog.map((t,i)=>[t.id,i])),selected=new Set(f.themeIds);
  const rank=r=>Math.min(Infinity,...r.themeIds.filter(id=>!selected.size||selected.has(id)).map(id=>order.get(id)??Infinity));
  const rankMap=f.sort==='theme'?new Map(rows.map(r=>[r.id,rank(r)])):null;
  const byYear=(a,b)=>collator.compare(a.years[f.yearBasis]||'9999',b.years[f.yearBasis]||'9999');
  const byExam=(a,b)=>collator.compare(a.exam,b.exam)||collator.compare(a.title,b.title);
  return [...rows].sort((a,b)=>(rankMap&&rankMap.get(a.id)-rankMap.get(b.id))||(f.sort==='exam'?byExam(a,b)||byYear(a,b):byYear(a,b)||byExam(a,b))||
    collator.compare(a.form,b.form)||a.number-b.number||collator.compare(a.id,b.id));
}
export function sampleCollection(rows,count,method,themeIds,random=Math.random){
  const pool=shuffled(rows.filter(r=>r.ready!=='missing'),random);
  if(!Number.isSafeInteger(count)||count<1)throw Error('문항 수는 1 이상의 정수로 입력하세요.');
  if(method!=='balanced')return pool.slice(0,count);
  const order=themeIds.length?[...themeIds]:[...new Set(pool.flatMap(r=>r.themeIds.length?r.themeIds:['']))];
  if(!order.length)return pool.slice(0,count);
  const bands=new Map(order.map(id=>[id,[]]));
  for(const r of pool){for(const id of r.themeIds.length?r.themeIds:[''])bands.get(id)?.push(r)}
  const selected=[],used=new Set();
  while(selected.length<count&&bands.size){
    for(const [id,band] of bands){
      while(band.length&&used.has(band.at(-1).id))band.pop();
      if(!band.length){bands.delete(id);continue}
      const r=band.pop();used.add(r.id);selected.push(r);
      if(selected.length===count)break;
    }
  }
  return selected;
}
export function volumeRanges(length,size){
  if(!Number.isSafeInteger(size)||size<1)throw Error('권당 문항 수는 1 이상의 정수로 입력하세요.');
  const ranges=[];for(let i=0;i<length;i+=size)ranges.push({start:i,end:Math.min(i+size,length)});return ranges;
}
export const sourceRef=r=>({doc:r.doc?.id||'',paper:r.paper?.id||'',number:r.number});
