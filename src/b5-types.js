import {guideRows,officialPins,editionPins} from './b5-data.js';

const groups={W:'쓰기',K:'문법',R:'독해',L:'논리',A:'논증',V:'어휘',D:'회화',G:'문법',E:'독해'};
export const b5Catalog=guideRows.map(([code,title,page])=>{
  const subject='WKRLA'.includes(code[0])?'국어':'영어',partTitle=groups[code[0]];
  const id='b5-'+code,book='b5-'+subject,number=partTitle+' '+code.slice(1);
  return Object.freeze({id,code,title,page,number,subject,book,partId:book+'-'+code[0],partTitle,
    enabled:true,path:subject+' 실전 풀이법 › '+partTitle,guide:true});
});
export const b5ByCode=new Map(b5Catalog.map(t=>[t.code,t]));
export const b5ById=new Map(b5Catalog.map(t=>[t.id,t]));
export const topicLabel=t=>t?[t.number,t.title].filter(Boolean).join(' ')+(t.guide?' · 풀이법 '+t.page+'쪽':''):'';
export const guideSubject=s=>s==='국어'||s==='영어';
// The original books and A4 revisions have identical page locations.
// Adapt the caption only at display time. Imported solutions are hashed.
export const reviewLocation=text=>typeof text==='string'
  ?text.replace(/^(복습 위치[　 ][^\r\n]{1,120} · )B5 (?=\d{1,2}쪽\r?$)/gmu,'$1실전 풀이법 ')
  :text;
const pins=new Map([...officialPins,...editionPins].map(([key,v])=>[key,v.split(' ').map(row=>row.split('/'))]));
// A new edition must provide the whole key, never an incomplete mixture of guesses.
export function validateB5(p){
  if(p.b5Version===undefined&&!p.questions.some(q=>q?.b5!==undefined))return;
  if(p.b5Version!==1)throw Error('풀이법 유형표의 버전을 확인하세요.');
  for(const [i,q] of p.questions.entries()){
    const codes=q?.b5;
    if(!Array.isArray(codes)||!codes.length||codes.length>5||new Set(codes).size!==codes.length||
      codes.some(c=>b5ByCode.get(c)?.subject!==p.subject))
      throw Error(p.subject+' '+(i+1)+'번의 풀이법 주 유형과 보조 유형을 확인하세요.');
  }
}
export function b5Types(doc,number,paperId=doc?.officialPaperId){
  if(!doc||!guideSubject(doc.subject)||!Number.isInteger(number)||number<1)return [];
  const p=doc.practicePaper;
  const ids=doc.generatedItem?.drill&&number===1?doc.generatedItem.b5:p?.b5Version===1?p.questions[number-1]?.b5:
    pins.get(p?doc.practiceHash:paperId)?.[number-1];
  return (ids||[]).map(c=>b5ByCode.get(c)).filter(t=>t?.subject===doc.subject);
}
// Read-time projection also covers pre-update mistakes and correctly answered
// questions. It never rewrites signed paper payloads or an explicit local edit.
export function effectiveQuestion(doc,number,q,paperId=doc?.officialPaperId,tag){
  if(!guideSubject(doc?.subject)||q?.theme||q?.secondary?.length||q?.editVersions?.theme||
    q?.guideOverride||q?.classificationNeedsReview||tag?.theme)return q;
  const [primary,...other]=b5Types(doc,number,paperId);
  return primary?{...q,theme:primary.id,secondary:other.map(t=>t.id)}:q;
}
export function guideCatalog(base,subjects){
  const used=new Set(base.map(t=>t.id));
  return base.concat(b5Catalog.filter(t=>!used.has(t.id)&&(!subjects||subjects.has(t.subject))));
}
export function effectiveMap(s,resources){
  const docs=new Map(s.documents.map(d=>[d.id,d]));
  const tags=new Map((s.bankTags||[]).map(t=>[t.id,t]));
  return new Map(s.questions.map(q=>{
    const doc=docs.get(q.doc),paper=doc&&resources?.paperFor?.(doc)?.id||doc?.officialPaperId;
    return [q.id,effectiveQuestion(doc,q.number,q,paper,tags.get(paper+'-Q'+q.number))];
  }));
}

// The reader and both grading screens must honor an edited or deliberately
// cleared type, even for a previously correct item with a published mapping.
export function guideLookup(s,resources,{
  local=new Map((s.questions||[]).map(q=>[q.id,q])),
  tags=new Map((s.bankTags||[]).map(tag=>[tag.id,tag]))
}={}){
  return (doc,n,copy)=>{
    if(!guideSubject(doc?.subject))return [];
    const paper=resources?.paperFor?.(doc)?.id||doc.officialPaperId;
    const tag=tags.get(paper+'-Q'+n);
    const q=effectiveQuestion(doc,n,local.get(doc.id+'#'+n)||copy,paper,tag);
    if(q?.classificationNeedsReview)return [];
    const specific=q?.guideOverride||q?.editVersions?.theme||q?.theme||q?.secondary?.length;
    const key=specific?q:tag;
    if(!key?.theme)return [];
    return [...new Set([key.theme,...(key.secondary||[])])].map(id=>b5ById.get(id)).filter(t=>t?.subject===doc.subject);
  };
}
