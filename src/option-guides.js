import {guidePage,matchesGuidePaper} from './guide-catalog.js';
import {paperGuideIds,numberedGuideIds} from './guide-pins.js';
import {pdfGuidePosition} from './pdf-guide-pins.js';

// Bind to the original slot even in a shuffled practice paper. The displayed
// serial, answer digit and topic of the question cannot identify an option.
function optionSource({doc,number,question,paperHash},note,resources){
  if(!doc||doc.deleted||doc.practicePaper||doc.generatedItem||
     !['행정법','행정학'].includes(doc.subject)||!Number.isInteger(number)||number<1||
     question?.classificationNeedsReview||question?.number!=null&&question.number!==number||
     question?.subject&&question.subject!==doc.subject||
     note?.kind!=='explanation'||note.hiddenAt||note.editedByUser||
     note.subject&&note.subject!==doc.subject||
     note.subjects?.length&&(note.subjects.length!==1||note.subjects[0]!==doc.subject)||
     !Array.isArray(note.options)||![4,5].includes(note.options.length)||
     note.options.some((o,i)=>o?.number!==i+1||typeof o.reason!=='string'||!o.reason.trim()))return;
  const paper=resources?.paperFor?.(doc);
  if(note.officialIds?.length){
    if(!matchesGuidePaper(doc,paper,resources)||paperGuideIds(paper,number,null)===null||
       paperHash!=null&&paperHash!==paper.pdfHash||note.localPaperHash||
       note.sourceFileHash&&![paper.pdfHash,doc.hash].includes(note.sourceFileHash))return;
    const id=paper.id+'-Q'+number;
    if(note.officialIds.length!==1||note.officialIds[0]!==id||
       note.questionIds?.length!==1||note.questionIds[0]!==id)return;
    return [paper.id,paper.contentHash];
  }
  if(!pdfGuidePosition(doc,number)||note.localPaperHash!==doc.hash||
     note.sourceFileHash&&note.sourceFileHash!==doc.hash||note.questionIds?.length!==1)return;
  const id=note.questionIds[0];
  if(id!==doc.id+'#'+number&&!resources?.originalsFor?.(doc)?.some(d=>
    d.hash===doc.hash&&d.subject===doc.subject&&id===d.id+'#'+number))return;
  return ['',doc.hash];
}

// Exact entries in the law index at the end of the administration notebook.
// They supplement a verified topic in the reader only. Never take an
// arbitrary page number from a pin, a handout, or an imported explanation.
const lawIndex=new Map([['PA-149',65],['PA-168',66],['PA-171',66]]);

export function optionPages(cell,subject,topics){
  return parsePages(cell,subject,topics,false);
}

// A suffix is mandatory for a topic spanning multiple printed pages. Reject
// stale or out-of-range references instead of quietly opening the first page.
function parsePages(cell,subject,topics,reading){
  if(!cell||cell==='-'||!['행정법','행정학'].includes(subject))return [];
  const out=[];
  for(const token of cell.split('/')){
    const appendix=reading&&token.endsWith('@');
    const parts=/^(~?)([PA]?)([1-9]\d{0,2})([abc]?)$/.exec(appendix?token.slice(0,-1):token);
    if(!parts)return [];
    const [,principle,cross,number,suffix]=parts;
    // Only an explicit, reviewed cross-subject pin changes volumes.
    // A missing theme must not resolve to the same number in the other book.
    const book=cross==='P'?'행정학':cross==='A'?'행정법':subject;
    if(cross&&book===subject)return [];
    const [id]=numberedGuideIds(book,number),t=guidePage(topics.get(id));
    if(!t||t.id!==id||t.subject!==book)continue;
    if(appendix&&(cross||suffix||!lawIndex.has(id)))return [];
    const index=suffix?'abc'.indexOf(suffix):0;
    if(Boolean(suffix)!==(t.start!==t.end)||t.start+index>t.end)return [];
    const start=appendix?lawIndex.get(id):t.start+index;
    if(!out.some(p=>p.id===id&&p.start===start))
      out.push({...t,start,end:start,...(appendix?{appendix:true}:{}),
        ...(t.id==='AL-75'&&start===67&&t.title?.includes('토지보상법')?{title:'손실보상·결과제거·고충민원'}:{}),
        crossSubject:!!cross,principleOnly:!!principle});
  }
  return out;
}

// Some explanations have a broad topic on the handout and a more specific
// passage elsewhere. Keep both in the reader, without changing the handout,
// a saved OX card, or a topic the user has disabled.
export function readingPages(pages,subject,topics,priorities){
  return pages.map((list,index)=>{
    const ref=list[0]?.optionRef;
    if(!ref||ref.index!==index)return list;
    const cell=priorities[ref.key]?.split(' ')[index];
    const first=parsePages(cell,subject,topics,true);
    if(!first.length)return list;
    const same=(a,b)=>a.id===b.id&&a.start===b.start;
    return [...first.map(p=>{
      const original=list.find(t=>same(t,p));
      if(original&&!p.principleOnly)return original;
      return {...p,optionRef:ref};
    }),
      ...list.filter(t=>!first.some(p=>same(t,p)))];
  });
}

// No network query contains a file, digest, answer or explanation. The same
// static table is cached for offline use, and an edited note stays plain text.
export async function optionIdentity(row,note,resources){
  const source=optionSource(row,note,resources);
  if(!source)return;
  const subject=row.doc.subject;
  const options=note.options.map(o=>[o.number,o.ox,o.reason.normalize('NFC').trim()]);
  const bytes=new TextEncoder().encode(JSON.stringify(['yu.option.v1',subject,...source,row.number,options]));
  const hash=await crypto.subtle.digest('SHA-256',bytes);
  return Array.from(new Uint8Array(hash,0,16),n=>n.toString(16).padStart(2,'0')).join('');
}

export async function optionGuides(row,note,resources,topics,load=()=>import('./option-guide-pins.js')){
  const key=await optionIdentity(row,note,resources);
  if(!key)return [];
  const subject=row.doc.subject;
  const {default:pins}=await load();
  const cells=pins[key]?.split(' ');
  if(cells?.length!==note.options.length)return [];
  return cells.map((cell,index)=>optionPages(cell,subject,topics)
    .map(page=>({...page,optionRef:{key,index}})));
}
