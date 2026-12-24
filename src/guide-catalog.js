// Only page positions and approved edition digests. The actual books stay on the device.
import {b5ById,guideLookup,guideSubject} from './b5-types.js';
import {paperGuideIds,numberedGuideIds,initialGuideTag} from './guide-pins.js';
import {pdfGuidePosition} from './pdf-guide-pins.js';
import {matchesReprint} from './printed-reprints.js';
import {printedEdition} from './verified-editions.js';

import {guideBooks,guideSubjects} from './guide-editions.js';
export {guideBooks,guideSubjects,revisedGuideHash,numberedLawHash,editionSubjects,combinedHash} from './guide-editions.js';
export function guidePage(theme){
  if(!theme||theme.enabled===false||!Object.hasOwn(guideBooks,theme.subject))return;
  const {id,subject}=theme,book=guideBooks[subject];
  if(guideSubject(subject)){
    const t=b5ById.get(id);
    if(t?.subject===subject&&t.guide&&t.code===theme.code)return {...t,start:t.page,end:t.page};
    return;
  }
  const law=subject==='행정법',n=Number(theme.number);
  if(!Number.isInteger(n)||n<1||!book.starts[n-1]||
    id!==(law?'AL-':'PA-')+String(n).padStart(law?2:3,'0'))return;
  const start=book.starts[n-1];
  return {...theme,start,end:book.ends?.[n]||start};
}
export const pageLabel=t=>(t.start===t.end?t.start:t.start+'~'+t.end)+'쪽';
export const topicNumber=t=>[t.crossSubject&&t.subject,t.number].filter(Boolean).join(' ');
export const topicTitle=t=>[t.title,t.appendix&&'법령',t.principleOnly&&'원칙'].filter(Boolean).join(' · ');
export const topicName=t=>[topicNumber(t),topicTitle(t)].filter(Boolean).join(' ');

// Reuse the resource index's page proof for re-issued, byte-different copies.
// A filename or an inferred match by year and form is never sufficient.
export function matchesGuidePaper(doc,paper,resources){
  if(!doc||!paper||doc.deleted||doc.practicePaper||doc.generatedItem||
     doc.subject!==paper.subject||doc.count!==paper.count||
     doc.officialPaperId&&doc.officialPaperId!==paper.id)return false;
  if(doc.bankOnly)return doc.id===paper.id&&doc.contentHash===paper.contentHash&&doc.hash===paper.pdfHash;
  if(doc.hash===paper.pdfHash)return !!paper.pdfHash;
  const match=resources?.local?.get(doc.id);
  if(match?.p!==paper)return false;
  const edition=printedEdition(doc.hash);
  return !!match.verifiedPages||matchesReprint(doc,paper)||edition?.id===paper.id&&edition.pdfHash===paper.pdfHash&&
    edition.contentHash===paper.contentHash&&edition.answerHash===paper.answerHash;
}

// Match the verified paper and the user's own primary tag before considering a bank tag.
// Never infer a subject or attach another book just because its theme number matches.
export function topicResolver(s,resources,catalog,{
  local=new Map((s.questions||[]).map(q=>[q.id,q])),
  tags=new Map((s.bankTags||[]).map(t=>[t.id,t]))
}={}){
  const topics=new Map(catalog.map(t=>[t.id,t])),b5=guideLookup(s,resources,{local,tags});
  return (doc,n,row,paperId)=>{
    if(!doc||doc.deleted)return [];
    if(guideSubject(doc.subject))return b5(doc,n,row);
    const q=local.get(doc.id+'#'+n)||row;
    if(q?.classificationNeedsReview||q?.number!=null&&q.number!==n||q?.subject&&q.subject!==doc.subject)return [];
    const linked=resources?.paperFor?.(doc);
    const paper=paperId||linked?.id||doc.officialPaperId;
    const tag=paper?tags.get(paper+'-Q'+n):undefined;
    const manual=!!(q?.editVersions?.theme||q?.editVersions?.secondary||q?.themesBySubject||q?.guideOverride);
    const chosen=q?.theme||q?.secondary?.length||manual?q:tag;
    if(chosen&&(!chosen.theme||chosen.subject&&chosen.subject!==doc.subject||chosen.classificationNeedsReview))return [];
    const assigned=chosen?[chosen.theme,...(chosen.secondary||[])]:[];
    // A fresh import from the original reviewed catalog has no history or
    // manual fields. Preserve personal revisions, even explicit removals.
    const original=tag&&chosen?.theme===tag.theme&&!chosen?.secondary?.length&&initialGuideTag(linked,n,tag);
    let suggested;
    if(!manual&&(!chosen||original)&&(!linked||linked.id===paper)){
      if(matchesGuidePaper(doc,linked,resources))suggested=paperGuideIds(linked,n,null);
      if(!suggested){
        const cell=pdfGuidePosition(doc,n);
        if(cell)suggested=numberedGuideIds(doc.subject,cell);
      }
    }
    if(suggested?.length===0)return [];
    const ids=suggested?.length&&topics.get(suggested[0])?.enabled!==false&&
      topics.get(suggested[0])?.subject===doc.subject?suggested:assigned;
    return [...new Set(ids)].map(id=>topics.get(id))
      .filter(t=>t?.subject===doc.subject&&t.enabled!==false);
  };
}
export function reviewTopics(items){
  const seen=new Map();
  for(const list of items)for(const t of list||[]){
    const page=guidePage(t);if(page)seen.set(page.id,page);
  }
  return [...seen.values()].sort((a,b)=>guideSubjects.indexOf(a.subject)-guideSubjects.indexOf(b.subject)||a.start-b.start||
    String(a.number).localeCompare(String(b.number),'ko',{numeric:true}));
}
