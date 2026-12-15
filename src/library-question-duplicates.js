// Compare full text in reading order. Never use search normalization here:
// case, punctuation, word boundaries and the position of each option matter.
const clean=value=>value.normalize('NFC').replace(/\s+/gu,' ').trim();
const printedNumber=/^\s*(?:문\s*제?\s*(\d{1,3})(?:[.)．]|\s|$)|(\d{1,3})\s*[.)．](?!\d))/u;

export function splitLocalChoices(text){
  const marks=[...text.matchAll(/[①②③④⑤]/g)];
  if(marks.length<2||marks.some((m,i)=>m[0]!=='①②③④⑤'[i]))return {body:text,choices:[]};
  return {body:text.slice(0,marks[0].index),choices:marks.map((m,i)=>text.slice(m.index+1,marks[i+1]?.index).trim())};
}

export function questionSignature(hit,record){
  if(hit.visual||hit.text.includes('\uFFFD')||/밑줄\s*(?:친|그은)/u.test(hit.text)&&!hit.text.includes('[[밑줄]]'))return;
  let shared='',stem,passage='',choices;
  if(hit.parts){
    [shared,stem,passage,...choices]=hit.parts.map(clean);
    if(choices.length===5&&!choices[4])choices.pop();
    if(!shared&&record?.regions?.some(r=>r.shared))return;
    if(choices.every((t,i)=>t.startsWith('①②③④⑤'[i])))choices=choices.map(t=>t.slice(1).trim());
  }else{
    // Local text includes the printed number. Strip only a verified prefix,
    // never a number in a date, a decimal, or a question's actual wording.
    if(record?.regions?.some(r=>r.shared)||/[⑥-⑳]/u.test(hit.text))return;
    const parsed=splitLocalChoices(hit.text);
    const prefix=printedNumber.exec(parsed.body);
    stem=clean(prefix&&Number(prefix[1]||prefix[2])===hit.number?parsed.body.slice(prefix[0].length):parsed.body);
    choices=parsed.choices.map(clean);
  }
  if(!stem||choices.length<4||choices.length>5||choices.some(t=>!t))return;
  return JSON.stringify([shared,stem,passage,choices]);
}

// sameAs is a search-local comparison token. Always open, select and print
// the representative's own source key, including across changes of scope.
export function selectionByQuestion(model,refs){
  const selected=new Map();
  for(const ref of refs){
    const id=model.byId.get(ref.key)?.sameAs||ref.key;
    if(!selected.has(id))selected.set(id,ref);
  }
  return selected;
}

const availability={ready:3,inspect:2,region:1,missing:0};
function priority(hit,picked){
  return (picked.has(hit.key)?16:0)+availability[hit.ready]*4+(hit.crop?.reviewed?2:0)+(hit.parts?1:0);
}

// Scope includes the live title filter, which can change without a new scan.
// Keep catalogue order for ties and for the final list, before pagination.
export function representativeQuestions(model,rows,refs){
  const picked=new Set(refs.map(r=>r.key)),best=new Map();
  let duplicates=0;
  for(const {d} of rows){
    for(const h of model.hits.get(d.id)){
      const id=h.sameAs||h.key,prior=best.get(id);
      if(prior)duplicates++;
      if(!prior||priority(h,picked)>priority(prior,picked))best.set(id,h);
    }
  }
  if(!duplicates&&model.hits.size===rows.length)return model;
  const hits=new Map();
  for(const {d} of rows){
    const kept=model.hits.get(d.id).filter(h=>best.get(h.sameAs||h.key)===h);
    if(kept.length)hits.set(d.id,kept);
  }
  return {...model,hits,duplicates};
}
