import {filenameDate,labeledExamYears} from './exam-identity.js';
import {validDay} from './study-events.js';

const year=value=>/^(?:19|20)\d{2}$/.test(String(value??''))?String(value):'';
const add=(set,value)=>{if(year(value))set.add(String(value))};

function examYears(doc,paper){
  const held=new Set(),listed=new Set(),recruitment=new Set();
  let conflict=false;
  for(const s of new Set([doc,paper].filter(Boolean))){
    if(s.heldYearConflict||s.reviewReasons?.some(r=>/(연도|시행일).*(불일치|충돌)/.test(r)))conflict=true;
    add(held,s.heldYear);add(held,s.originalYear);
    for(const date of [s.examDate,s.date])if(validDay(date))add(held,date.slice(0,4));
    add(listed,s.year);add(recruitment,s.recruitmentYear);
    for(const value of [s.filename,s.title]){
      const label=String(value||'').normalize('NFKC');
      for(const y of labeledExamYears(label))add(held,y);
      for(const m of label.matchAll(/(?:원\s*출제|출제)\s*연도\s*[:：_-]?\s*((?:19|20)\d{2})(?!\d)/gu))add(held,m[1]);
      for(const m of label.matchAll(/(?:선발|채용)\s*연도\s*[:：_-]?\s*((?:19|20)\d{2})|((?:19|20)\d{2})년(?:도)?\s*(?:선발|채용)/gu))add(recruitment,m[1]||m[2]);
      const prefix=label.match(/^\s*((?:19|20)\d{2})(?:년(?:도)?)?[ _.-]*(?=국가|지방|서울|군무원|경찰|경위|해경|해양경찰|소방|국회|법원|교육청|교육행정|인사혁신처|행정사|변호사|비상대비)/u);
      if(prefix)add(listed,prefix[1]);
    }
  }
  // Bank records carry a published examination year and a separate agency examination identifier.
  // A recruitment cohort label alone never establishes when the original was administered.
  const catalogYear=String(paper?.examId||'').match(/^EXM-((?:19|20)\d{2})-/)?.[1];
  if(catalogYear&&paper.year&&String(paper.year)!==catalogYear&&!recruitment.has(catalogYear))conflict=true;
  if(!held.size&&catalogYear===String(paper?.year)&&!recruitment.has(catalogYear))add(held,catalogYear);
  const [actual]=held;
  if(held.size>1||[...listed].some(y=>held.size&&!held.has(y)&&!recruitment.has(y)))conflict=true;
  return {actual,conflict,listed:[...listed].filter(y=>!recruitment.has(y))};
}

// A plain import year can support an existing grade, never a fresh recommendation.
// Keep uncertain metadata on a second copy from reopening the same PDF.
function checkReviewCopy(group,s,asOf){
  if(!s)return;
  if(s.reviewReasons?.length||s.recruitmentYear||s.year&&!year(s.year)||
     s.heldYear&&!year(s.heldYear)||s.originalYear&&!year(s.originalYear))group.uncertain=true;
  const catalog=String(s.examId||'').match(/^EXM-((?:19|20)\d{2})-/)?.[1];
  if(catalog)group.labels.add(catalog);
  for(const field of [s.title,s.filename]){
    const text=String(field||'').normalize('NFKC');
    for(const m of text.matchAll(/(?<!\d)(?:19|20)\d{2}(?!\d)/gu))group.labels.add(m[0]);
  }
  for(const day of [s.date,s.examDate,filenameDate(String(s.filename||''))]){
    if(!day)continue;
    if(typeof day!=='string'||!validDay(day)){group.uncertain=true;continue}
    if(day>asOf||group.day&&group.day!==day)group.uncertain=true;
    group.day=day;
    group.labels.add(day.slice(0,4));
  }
}

export function recommendationYears(documents,paperFor,asOf='2026-12-31',reviewOnly){
  const yearLimit=Number(asOf.slice(0,4));
  const examined=[],files=new Map();
  for(const doc of documents){
    const paper=paperFor(doc),evidence=examYears(doc,paper),hash=doc.hash||paper?.pdfHash;
    const group=files.get(hash)||{years:new Set(),conflict:false};
    if(reviewOnly){
      group.labels??=new Set();
      checkReviewCopy(group,doc,asOf);
      checkReviewCopy(group,paper,asOf);
    }
    // Do not surface a future sitting or another booklet of the same PDF.
    for(const date of [doc.examDate,doc.date,paper?.examDate,paper?.date]){
      if(!validDay(date))continue;
      if(date>asOf)group.conflict=true;
      else if(Number(date.slice(0,4))===yearLimit)group.heldThisYear=true;
    }
    if(hash){
      if(evidence.conflict)group.conflict=true;
      for(const y of [evidence.actual,...evidence.listed])if(y)group.years.add(y);
      files.set(hash,group);
    }
    examined.push({doc,evidence,group});
  }
  const eligible=new Map();
  for(const {doc,evidence,group} of examined){
    const y=Number(evidence.actual);
    if(evidence.conflict||group.conflict||group.years.size>1)continue;
    // From the 2027 cycle a year label alone cannot prove a sitting has
    // happened yet. A dated copy of the same file can establish it.
    if(y>=2015&&y<=yearLimit&&(y<2027||y<yearLimit||group.heldThisYear))eligible.set(doc.id,y);
    if(!reviewOnly||evidence.actual||group.uncertain||evidence.listed.length!==1)continue;
    if(typeof doc.year!=='string'&&typeof doc.year!=='number')continue;
    const label=year(doc.year);
    if(label===evidence.listed[0]&&Number(label)>=2015&&Number(label)<=yearLimit&&
       [...group.labels].every(other=>other===label))reviewOnly.set(doc.id,label);
  }
  return eligible;
}
