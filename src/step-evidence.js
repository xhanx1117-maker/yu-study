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
  return validEvidence(fields,steps,spans)?spans:null;
}
