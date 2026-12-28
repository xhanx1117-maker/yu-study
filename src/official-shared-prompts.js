// In this edition the range tilde is an outline, and the order of the PDF
// text runs is "문 [ 19. 문 20.]". A saved crop alone can lose BOTH clues.
const national2022='bff50267bc396ce1d1932832ed9e729c5690d2e52c9e9942f7c9e1e582a749ca';
const verified=[
  [11,12,'다음 사례에 대한 설명으로 옳지 않은 것을 고르시오. (다툼이 있는 경우 판례에 의함)',{page:2,x:.504,y:.051,w:.479,h:.034}],
  [19,20,'다음 사례에 대한 설명으로 옳은 것을 고르시오. (다툼이 있는 경우 판례에 의함)',{page:3,x:.504,y:.314,w:.479,h:.037}]
];
const known=doc=>(doc?.hash||doc?.pdfHash)===national2022;
export function officialSharedPrompt(doc,number){
  return known(doc)&&Number.isInteger(number)?verified.find(([a,b])=>number>=a&&number<=b)?.[2]||'':'';
}
const promptKey=text=>String(text||'').normalize('NFKC').replace(/[\s.()?]/gu,'');
export function hasPrompt(body,lead){
  const key=promptKey(lead);
  return !!key&&promptKey(body).includes(key);
}
// Reading views need the instruction independently of the previous question.
// Return display copies only. Keep the stored text intact for answer, guide and
// option verification. A different booklet can have the same question numbers.
export function readingParts(doc,number,parts,paperHash){
  if(!Array.isArray(parts)||parts.length<3||!Number.isInteger(number))return parts;
  const source=doc?.hash||doc?.pdfHash?doc:{pdfHash:paperHash};
  if(!known(source))return parts;
  const lead=officialSharedPrompt(source,number),next=officialSharedPrompt(source,number+1);
  if(lead&&!hasPrompt(parts.slice(0,3).join(''),lead.split(' (')[0])){
    const copy=parts.slice();
    copy[0]=[lead,copy[0]].filter(Boolean).join('\n');
    return copy;
  }
  if(!lead&&next){
    const last=parts.findLastIndex((t,i)=>i>=3&&typeof t==='string'&&t.trim());
    const value=parts[last],header=last>=3&&/(?:※\s*)?\[\s*문\s*(\d+)\s*\.?\s*[~～∼–—-]?\s*문\s*(\d+)\s*\.?\s*\]/u.exec(value);
    if(header&&+header[1]===number+1&&+header[2]===number+2&&
      promptKey(value.slice(header.index+header[0].length))===promptKey(next)&&value.slice(0,header.index).trim()){
      const copy=parts.slice();
      copy[last]=value.slice(0,header.index).trimEnd();
      return copy;
    }
  }
  return parts;
}

export function officialPromptAreas(doc){
  const areas=new Map();
  if(known(doc))for(const [a,b,,area] of verified)for(let n=a;n<=b;n++)areas.set(n,{...area});
  return areas;
}

// Reassemble by position, not content-stream order. Never concatenate the
// facing column, even when both instructions sit on the same baseline.
function rowsOf(lines){
  const rows=[];
  for(const part of [...lines].sort((a,b)=>a.base-b.base)){
    const last=rows.at(-1);
    if(last&&part.base-last.base<part.h*.28)last.parts.push(part);
    else rows.push({base:part.base,parts:[part]});
  }
  const out=[];
  for(const {parts} of rows){
    let line;
    for(const p of parts.sort((a,b)=>a.x-b.x)){
      if(!line||p.x-line.right>.04||line.right<=.5&&p.x>=.5){
        line={...p};out.push(line);continue;
      }
      line.str+=(p.x-line.right>p.h*.22?' ':'')+p.str;
      line.right=Math.max(line.right,p.right);
    }
  }
  return out;
}

// A missing separator is safe only for two explicit 문 labels. A numeric
// pair alone can be an exhibit or a year, not a group of questions.
const range=/^[※*]?\s*[\[【(]\s*(문(?:제|항)?)?\s*(\d{1,3})\s*\.?\s*([~∼〜–—-])?\s*(문(?:제|항)?)?\s*(\d{1,3})\s*\.?\s*[\]】)]\s*/u;
const marker=/^(?:문(?:제|항)?\s*)?(\d{1,3})\s*[.)](?!\d)/u;
const clean=s=>s.normalize('NFKC').replace(/\s+/gu,' ').replace(/\s+([.)?])/gu,'$1').replace(/\(\s+/gu,'(').trim();
function instruction(text){
  if(/^다음.{0,125}(?:고르시오\.?|고르면\?|것은\?)(?:\s*\(다툼[^()]{1,48}\))?$/u.test(text))return true;
  // Test the compact form only. Keep the source wording, including negation.
  return /^(?:밑줄친부분(?:중|에)|빈칸에)[가-힣]{1,45}것을고르시오\.?$/u.test(text.replace(/\s/gu,''));
}
export function sharedPromptsFromLines(pages,{areas=new Map(),count=300}={}){
  const prompts=new Map(),ambiguous=new Set();
  for(const [index,lines] of pages.entries()){
    const rows=rowsOf(lines);
    for(const [i,head] of rows.entries()){
      const start=clean(head.str),m=range.exec(start);
      if(!m||!m[3]&&!(m[1]&&m[4]))continue;
      const a=+m[2],b=+m[5];
      if(a<1||b<=a||b>300||b>count)continue;
      let prompt=start.slice(m[0].length),end=head,right=head.right,first;
      for(let j=i+1;j<rows.length;j++){
        const line=rows[j];
        if(line.base-end.base>2.2*head.h)break;
        if((line.x<.5)!==(head.x<.5))continue;
        if(Math.abs(line.x-head.x)>.1)break;
        const text=clean(line.str),number=marker.exec(text);
        if(number){if(+number[1]===a&&line.base>end.base+head.h*.5)first=line;break}
        if(range.test(text)||instruction(clean(prompt))&&!/^[.(]/u.test(text))break;
        prompt+=' '+text;right=Math.max(right,line.right);end=line;
        if(prompt.length>170)break;
      }
      prompt=clean(prompt);
      // Keep shared reading passages, tables and case details as original
      // crops. Only detach an unambiguous instruction immediately above a body.
      if(!first||!instruction(prompt))continue;
      const x=Math.max(0,head.x-.026),y=Math.max(0,head.base-1.25*head.h);
      const area={page:index+1,x,y,w:Math.min(1,right+.008)-x,h:(end.base+first.base)/2-.35*head.h-y};
      for(let n=a;n<=b;n++){
        if(prompts.has(n)||ambiguous.has(n)){
          ambiguous.add(n);prompts.delete(n);areas.delete(n);continue;
        }
        prompts.set(n,prompt);areas.set(n,{...area});
      }
    }
  }
  return prompts;
}

export async function officialSharedPrompts(pdf,{signal,areas,count}={}){
  const {textContent}=await import('./pdf.js'),pages=[];
  for(let n=1;n<=pdf.numPages;n++){
    signal?.throwIfAborted();
    const page=await pdf.getPage(n);
    try{
      const view=page.getViewport({scale:1}),{items}=await textContent(page);
      const lines=[];
      if(items.some(i=>/[\[［【(]/u.test(i.str)))for(const i of items){
        if(!i.str?.trim()||!i.transform)continue;
        const [x,y]=view.convertToViewportPoint(i.transform[4],i.transform[5]);
        lines.push({x:x/view.width,base:y/view.height,right:(x+i.width)/view.width,h:i.height/view.height,str:i.str.trim()});
      }
      pages.push(lines);
    }finally{page.cleanup()}
  }
  return sharedPromptsFromLines(pages,{areas,count});
}
