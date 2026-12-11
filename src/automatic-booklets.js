import {identity,booklet} from './exam-identity.js';

const clean=text=>String(text??'').normalize('NFC').replace(/\s+/gu,' ').trim();
const sha=/^[0-9a-f]{64}$/;
export function bookletScope(p){
  if(!p?.examId||!p.subject||!p.subjectCode||!booklet(p.form)||!p.year||!p.count||
    p.available!==p.count||![p.pdfHash,p.contentHash,p.answerHash].every(h=>sha.test(h)))return '';
  const i=identity(p);
  // The same signed final table, source subject and explicit sitting must be
  // present before even considering a match. Similar titles are not evidence.
  return JSON.stringify([p.examId,p.subject,p.subjectCode,p.count,p.answerHash,p.sourceExam,p.track,p.section,
    i.exam,i.grade,i.year,i.schedule,i.round,i.date,i.agency,i.cohort,i.rank,i.recruitmentYear]);
}
export function questionEdition(rows,count){
  if(!Array.isArray(rows)||rows.length!==count)return null;
  const byText=new Map(),numbers=new Set();
  for(const q of rows){
    if(!Number.isInteger(q?.number)||q.number<1||q.number>count||numbers.has(q.number)||
        q.status!=='공개 정답'||q.visual||q.warnings?.length||q.answerConflict||/불일치|충돌/.test(q.crosscheck||'')||
        q.parts?.length!==8)return null;
    const [shared,stem,passage,...tail]=q.parts.map(clean),choices=tail.filter(Boolean);
    if(!stem||choices.length<2||new Set(choices).size!==choices.length)return null;
    const answer=String(q.answer||'').normalize('NFKC');
    if(!/^[1-5](?:\s*[,·+/]\s*[1-5])*$/u.test(answer))return null;
    const picks=answer.match(/[1-5]/g).map(n=>Number(n)-1);
    if(new Set(picks).size!==picks.length||picks.some((v)=>v>=choices.length))return null;
    const key=JSON.stringify([shared,stem,passage,[...choices].sort()]);
    // Repeated identical stems/choice sets make a unique number map impossible.
    if(byText.has(key))return null;
    numbers.add(q.number);byText.set(key,{number:q.number,choices,correct:JSON.stringify(picks.map(n=>choices[n]).sort())});
  }
  const canonical=JSON.stringify([...byText].sort(([a],[b])=>a<b?-1:a>b?1:0).map(([text,q])=>[text,q.correct]));
  return {canonical,byText};
}
export function verifiedPermutation(a,b){
  if(!a||!b||a.canonical!==b.canonical)return null;
  return [...a.byText].sort(([,x],[,y])=>x.number-y.number).map(([key,q])=>{
    const next=b.byText.get(key);
    return {from:q.number,to:next.number,choices:q.choices.map(text=>next.choices.indexOf(text)+1)};
  });
}
export async function findAutomaticBooklets(papers,verifiedEdition,active=()=>true){
  const scopes=new Map(),groups=[];
  for(const p of papers){
    const key=bookletScope(p);if(!key)continue;
    if(!scopes.has(key))scopes.set(key,[]);
    scopes.get(key).push(p);
  }
  const candidates=[...scopes.values()].filter(set=>new Set(set.map(p=>booklet(p.form))).size>1);
  for(let i=0;i<candidates.length&&active();i+=4){
    const found=await Promise.all(candidates.slice(i,i+4).map(async set=>{
      const bySignature=new Map();
      // A full question-and-answer signature verifies a reversible mapping for
      // every number and choice, independent of either printed order.
      for(const p of set){
        if(!active())break;
        let signature;
        try{signature=await verifiedEdition(p)}catch{continue}
        if(!signature)continue;
        if(!bySignature.has(signature))bySignature.set(signature,[]);
        bySignature.get(signature).push(p);
      }
      return [...bySignature.values()].filter(group=>group.length>1&&
        new Set(group.map(p=>booklet(p.form))).size===group.length&&
        new Set(group.map(p=>p.pdfHash)).size===group.length&&
        new Set(group.map(p=>p.contentHash)).size===group.length)
        .map(group=>group.sort((a,b)=>a.id.localeCompare(b.id)));
    }));
    if(active())groups.push(...found.flat());
  }
  return groups;
}
