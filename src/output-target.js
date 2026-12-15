import {materialKind} from './materials.js';
import {bookletLabel} from './exam-identity.js';
import {isCourtExam} from './library-labels.js';

export function outputBlocked(entry,blocked,sheets){
  const hidden=key=>blocked.has(key.replace(/(?:#|-Q)\d+$/u,''));
  return Boolean(entry.questions?.some(hidden)||entry.sourceKeys?.some(hidden)||
    entry.sheetIds?.some(id=>sheets?.get(id)?.refs.some(r=>blocked.has(r.doc))));
}

const key=r=>r.doc+'#'+r.number;
const same=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i]);

// Old workbook logs interleaved local keys and official aliases, then removed
// repetitions. Never resolve an absent local key through a different copy.
function references(keys,docs){
  const refs=[],local=keys.some(k=>k.includes('#'));
  for(const k of keys){
    const part=/^(.+)(#|-Q)([1-9]\d*)$/u.exec(k);
    if(!part)return null;
    let doc=part[1];
    if(part[2]==='-Q'){
      if(local)continue;
      const copies=[...docs.values()].filter(d=>d.officialPaperId===doc);
      if(copies.length!==1)return null;
      doc=copies[0].id;
    }
    refs.push({doc,number:Number(part[3])});
  }
  return refs;
}

// A bundle used to log just the concatenated source order. Accept an exact
// partition into saved rounds only when each next round is unambiguous.
function legacyBatch(title,refs,worksheets){
  const m=/^(.+) · (\d+)회분(?: · (\d+)문항)?$/u.exec(title);
  const count=Number(m?.[2]);
  if(!m||count<2||count>refs.length)return null;
  const practice=m[1]==='창작 모의고사'&&Number(m[3])===refs.length;
  const batch=[];
  let offset=0;
  while(batch.length<count){
    const matches=worksheets.filter(w=>(practice?w.numbering:w.daily&&w.title===m[1]+' · 제'+(batch.length+1)+'회 / '+count+'회분')&&
      w.refs.every((r,i)=>r.doc===refs[offset+i]?.doc&&r.number===refs[offset+i]?.number));
    if(matches.length!==1||batch.includes(matches[0]))return null;
    batch.push(matches[0]);offset+=matches[0].refs.length;
  }
  return offset===refs.length?batch:null;
}

// Before source IDs were recorded, only these title formats identified
// worksheet re-downloads and companion exports. Do not guess by substring.
function legacyTitle(entry,worksheets,docs,papers){
  if(!entry.title||entry.method||!entry.subjects?.length)return null;
  const names=new Set(entry.subjects),matches=[];
  const review=title=>entry.type==='문항별 해설'&&['오답','오답·△','△'].some(mark=>
    entry.title===title+' · '+mark+' 해설 '+entry.count+'문항');
  for(const w of worksheets){
    const subjects=new Set(w.refs.map(r=>docs.get(r.doc)?.subject));
    if(w.refs.length<entry.count||[...names].some(s=>!subjects.has(s)))continue;
    if(review(w.title)){matches.push({kind:'sheet',id:w.id});continue}
    if(w.refs.length!==entry.count||subjects.size!==names.size)continue;
    const titles={'문제지':[w.title],'정답표':[w.title+' — 정답표',w.title+' · 정답표'],
      '문항별 해설':['Yu: study 개인 학습 해설 · '+w.title]};
    if(titles[entry.type]?.includes(entry.title))matches.push({kind:'sheet',id:w.id});
  }
  if(entry.type!=='문제지'&&names.size===1)for(const d of docs.values()){
    if(!names.has(d.subject)||entry.count>d.count||materialKind(d)!=='문제지'||Date.parse(d.created)>Date.parse(entry.at))continue;
    const printed=[d,papers.get(d.officialPaperId)].some(p=>{
      if(!p?.title)return false;
      if(entry.type==='정답표')return ['정답표','원문 번호 정답표'].some(t=>entry.title===[p.title,bookletLabel(p.form),t].filter(Boolean).join(' '));
      return ['개인 학습 해설','저장 해설'].some(t=>entry.title==='Yu: study '+t+' · '+[p.title,p.form].filter(Boolean).join(' '));
    });
    if(printed||review(d.title))matches.push({kind:'original',doc:d.id,number:1});
  }
  return matches.length===1?matches[0]:null;
}

export function outputTarget(s,entry,visible=s.documents){
  const docs=new Map(s.documents.map(d=>[d.id,d])),papers=new Map((s.officialPapers||[]).map(p=>[p.id,p]));
  const allowed=new Set(visible.map(d=>d.id));
  const valid=r=>{
    const d=docs.get(r.doc);
    return d?.hash&&!d.deleted&&!d.libraryHidden&&!d.fileMissing&&allowed.has(d.id)&&materialKind(d)==='문제지'&&
      r.number>=1&&r.number<=d.count&&!isCourtExam(d,papers.get(d.officialPaperId));
  };
  const sheets=s.worksheets||[];
  const stored=items=>{
    if(!items.length||items.some(w=>!w?.hash||!w.refs.every(valid)))return null;
    const order=items.flatMap(w=>w.refs);
    if(order.length<entry.count||entry.type!=='문항별 해설'&&order.length!==entry.count)return null;
    if(entry.questions?.length){
      const refs=references(entry.questions,docs);
      if(!refs||!same([...new Set(order.map(key))],refs.map(key)))return null;
    }
    return items.length===1?{kind:'sheet',id:items[0].id}:{kind:'batch',ids:items.map(w=>w.id)};
  };
  if(entry.sheetIds){
    const byId=new Map(sheets.map(w=>[w.id,w]));
    return stored(entry.sheetIds.map(id=>byId.get(id)));
  }
  const refs=references(entry.sourceKeys||entry.questions||[],docs);
  if(!refs||refs.length>entry.count||!refs.every(valid))return null;
  const first=refs[0];
  if(entry.originalSession||entry.repeatSession){
    const sessions=new Map((s.sessions||[]).map(a=>[a.id,a])),a=sessions.get(entry.originalSession),repeat=sessions.get(entry.repeatSession);
    if(!a||a.kind==='worksheet'||entry.type!=='문제지'||refs.length!==entry.count||docs.get(a.doc)?.count!==entry.count||
      refs.some((r,i)=>r.doc!==a.doc||r.number!==i+1)||repeat&&(repeat.doc!==a.doc||repeat.kind==='worksheet'))return null;
    // A reserved repeat ID is not a real attempt yet. Only the grading queue
    // can create one. Viewing an output must never add a study session.
    return {kind:'original',doc:a.doc,number:1,attempt:repeat?.id||a.id};
  }
  const prior=sheets.filter(w=>Date.parse(w.created)<=Date.parse(entry.at));
  if(!first){
    const target=legacyTitle(entry,prior,docs,papers);
    if(target?.kind==='sheet')return stored([prior.find(w=>w.id===target.id)]);
    return target&&valid(target)?target:null;
  }
  if(!entry.sourceKeys&&refs.length===entry.count){
    const exact=prior.filter(w=>w.refs.length===refs.length&&w.refs.every((r,i)=>r.doc===refs[i].doc&&r.number===refs[i].number));
    const named=exact.filter(w=>w.title===entry.title||w.title.replace(/[\\/:*?"<>|]/gu,'_')===entry.title);
    if(named.length===1)return stored(named);
    // The generic workbook filename had no identifying title. Otherwise a
    // mismatched label could be a different assignment of the same questions.
    if(exact.length===1&&(!entry.title||/^Yu-study_오답문제집_\d{4}-\d{2}-\d{2}$/u.test(entry.title)))return stored(exact);
    if(exact.length>1)return null;
    const batch=legacyBatch(entry.title,refs,prior);
    if(batch)return stored(batch);
  }
  return refs.every(r=>r.doc===first.doc)?{kind:'original',...first}:{kind:'sources',refs};
}
