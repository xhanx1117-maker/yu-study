import {practicePrompt} from './practice-paper.js';

// Positions are half-open UTF-16 intervals. Field 0 is the complete prompt,
// including a shared passage. Fields 1–4 refer to separate printed options.
export function validEvidence(fields,steps,spans){
  if(!Array.isArray(spans)||!steps.length||spans.length!==steps.length)return false;
  return spans.every(row=>{
    let field=0,end=0;
    return Array.isArray(row)&&row.length>0&&row.every(range=>{
      if(!Array.isArray(range)||range.length!==3||!range.every(Number.isInteger))return false;
      const [f,a,b]=range,s=fields[f];
      if(!s||f<field||a<0||b<=a||b>s.length||f===field&&a<end||!s.slice(a,b).trim())return false;
      if(/[\uDC00-\uDFFF]/.test(s.charAt(a)+s.charAt(b)))return false;
      field=f;end=b;
      return true;
    });
  });
}

// Resolve locally. A different edition, even one with the same round and
// number, remains ordinary text unless the full reading context matches.
export async function stepEvidence(q,steps,load=()=>import('./step-evidence-index.js')){
  const raw=practicePrompt(q);
  const encoded=new TextEncoder().encode(JSON.stringify([raw,q.choices,q.answer,!!q.inline,steps]));
  const [digest,{default:index}]=await Promise.all([crypto.subtle.digest('SHA-256',encoded),load()]);
  const key=Array.from(new Uint8Array(digest,0,16),v=>v.toString(16).padStart(2,'0')).join('');
  const spans=index[key],fields=q.inline?[raw]:[raw,...q.choices];
  if(!validEvidence(fields,steps,spans))return null;
  // One imported lesson supplied a backstory absent from the option. Correct
  // only that exact edition, keeping the source and its fingerprint intact.
  const labels=key==='dec5a972b4c74361bd365e952bd5ed8c'
    ?steps.map((line,i)=>i===1?'①에서 ‘정한’에 주목한다. 길을 돌아간 것은 미리 정해 둔 약속을 따랐기 때문이다.':line)
    :steps;
  return {spans,labels,key};
}
