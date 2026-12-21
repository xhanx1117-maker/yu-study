import {covers} from './subject-grading.js';
import {usableRegion} from './region-records.js';
import {validateB5} from './b5-types.js';
import {editionKey,latestPractice,paperKey,validateVersion} from './practice-versions.js';
export {editionKey,paperKey};

export const practiceFormat='yu-study-practice';
const languages=['국어','영어'];
const validText=(t,max)=>typeof t==='string'&&t.trim()&&t.length<=max&&!/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(t);
const choices=list=>Array.isArray(list)&&list.length===4&&list.every(t=>validText(t,2000));
const cropKey=r=>JSON.stringify([r.page,r.x,r.y,r.w,r.h]);
export const practiceName=p=>p.series+' 제'+p.round+'회';

// Character offsets are UTF-16 indices into the same plain text shown in the
// question preview. No authored HTML is needed to preserve the exam markings.
export const practicePrompt=q=>[q.passage,q.prompt].filter(Boolean).join('\n\n');
function validMarks(q){
  const text=practicePrompt(q);
  if(q.inline!==undefined&&(q.inline!==true||!['①','②','③','④'].every(n=>q.prompt.includes(n))))return false;
  if(q.underlines===undefined)return true;
  if(!Array.isArray(q.underlines)||q.underlines.length>32)return false;
  let edge=0;
  for(const range of q.underlines){
    if(!Array.isArray(range)||range.length!==2)return false;
    const [from,to]=range;
    if(!Number.isInteger(from)||!Number.isInteger(to)||from<edge||from>=to||to>text.length||!text.slice(from,to).trim())return false;
    edge=to;
  }
  return true;
}

export function validatePractice(p){
  if(!p||!validText(p.series,40)||/[\r\n\\/:*?"<>|]/.test(p.series)||!Number.isInteger(p.round)||p.round<1||p.round>9999||
    !languages.includes(p.subject)||!Number.isInteger(p.pages)||p.pages<1||p.pages>50||
    !Array.isArray(p.questions)||p.questions.length!==25)throw Error('창작 모의고사는 과목별로 25문항과 회차 정보가 필요합니다.');
  validateVersion(p);
  validateB5(p);
  const common=new Map(),bodies=new Set(),stems=new Set();
  for(const [i,q] of p.questions.entries()){
    const invalid=()=>{throw Error(p.subject+' '+(i+1)+'번의 문항·선지·정답·해설 또는 인쇄 영역을 확인하세요.')};
    if(!q||q.number!==i+1||!validText(q.kind,60)||q.area!==undefined&&!validText(q.area,40)||!validText(q.prompt,8000)||
      !choices(q.choices)||new Set(q.choices.map(t=>t.trim().normalize('NFKC'))).size!==4||
      !['1','2','3','4'].includes(q.answer)||!validText(q.solution,4000)||!choices(q.optionReasons)||
      !Array.isArray(q.regions)||!q.regions.length||q.regions.length>6||
      !q.regions.every(r=>usableRegion(r)&&r.page<=p.pages&&(r.shared===undefined||r.shared===true)))invalid();
    const body=q.regions.filter(r=>!r.shared),shared=q.regions.filter(r=>r.shared);
    if(!body.length||shared.length>1||Boolean(shared.length)!==Boolean(q.passage)||q.passage&&!validText(q.passage,8000)||!validMarks(q))invalid();
    const signature=JSON.stringify([q.passage||'',q.prompt,q.choices]).normalize('NFKC').replace(/\s/g,'');
    if(stems.has(signature))invalid();
    stems.add(signature);
    for(const r of body){
      const key=cropKey(r);
      if(bodies.has(key)||common.has(key))invalid();
      bodies.add(key);
    }
    if(shared.length){
      const key=cropKey(shared[0]);
      if(bodies.has(key))invalid();
      const group=common.get(key)||{text:q.passage,start:i,end:i-1};
      if(group.text!==q.passage||group.end!==i-1)invalid();
      group.end=i;common.set(key,group);
    }
  }
  for(const g of common.values())if(g.end<=g.start)throw Error(p.subject+' '+(g.start+1)+'번과 함께 읽는 공통 지문의 연결을 확인하세요.');
  return p;
}

export function practiceQuestion(d,n){
  const q=d?.practicePaper?.questions?.[n-1];
  return q?{...q,practice:true,variant:'창작 모의고사',sources:[practiceName(d.practicePaper)]}:d?.generatedItem;
}

export function practiceDocuments(docs){
  return [...latestPractice(docs).values()].filter(d=>!d.deleted&&!d.libraryHidden&&d.subject===d.practicePaper.subject&&d.count===25);
}

export function practiceEditions(s,receipts=[]){
  const docs=practiceDocuments(s.documents);
  if(!docs.length)return [];
  const status=new Map(),byKey=new Map();
  const sheets=new Set(receipts.map(r=>r.sheet).filter(Boolean));
  const issued=new Set(receipts.map(r=>r.output).filter(Boolean));
  for(const d of docs){
    const item={date:'',label:'사용 전',state:'new',completed:false};
    status.set(d.id,item);byKey.set(paperKey(d.practicePaper),item);
  }
  const past=new Map();
  for(const d of s.documents)if(d.practicePaper&&!status.has(d.id)&&!d.deleted)
    past.set(d.id,byKey.get(paperKey(d.practicePaper)));
  function note(id,date,state,label,link){
    const item=status.get(id);
    if(!item){
      if(state==='done'&&past.get(id))past.get(id).previous=true;
      return;
    }
    if(state==='done')item.completed=true;
    if(date>=item.date)Object.assign(item,{date,label,state,link});
  }
  for(const w of s.worksheets||[]){
    if(!w.numbering)continue;
    const totals=new Map();
    for(const [index,r] of w.refs.entries())if(status.has(r.doc)||past.has(r.doc)){
      const part=totals.get(r.doc)||{numbers:new Set(),wrong:0,start:index+1,grade:w.attempts.findLast(a=>covers(w,a,index+1))};
      part.numbers.add(r.number);if(part.grade?.wrong.includes(index+1))part.wrong++;
      totals.set(r.doc,part);
    }
    for(const [id,part] of totals)if(part.numbers.size===25){
      const a=part.grade;
      if(w.attempts.some(v=>v.confirmed&&covers(w,v,part.start))){
        if(status.has(id))status.get(id).completed=true;
        else if(past.get(id))past.get(id).previous=true;
      }
      note(id,a?.confirmedAt||a?.updated||w.created,a?.confirmed?'done':a?'draft':'ready',
        a?.confirmed?(25-part.wrong)*4+'점'+(sheets.has(w.id)?' · 재출력':''):a?'채점 중':sheets.has(w.id)?'출력함':'채점 전',{sheet:w.id});
    }
  }
  for(const e of s.outputLog||[]){
    if(e.type!=='문제지'||e.count<25||!e.questions)continue;
    const printed=new Map();
    for(const key of e.questions){
      const id=key.split('#')[0];
      if(status.has(id)&&!status.get(id).date)printed.set(id,(printed.get(id)||0)+1);
    }
    const label=issued.has(e.id)?'출력함':e.method==='pdf-export'?'PDF 저장':e.method==='pdf-share'?'PDF 공유':e.method==='print-request'?'인쇄 요청':'PDF 준비';
    for(const [id,n] of printed)if(n===25)note(id,e.at,'printed',label);
  }
  for(const a of s.sessions||[])if(a.kind!=='worksheet'&&a.grading?.total===25)
    note(a.doc,a.solvedAt||a.grading.updated,a.grading.confirmed?'done':'draft',a.grading.confirmed?(25-a.grading.wrong.length)*4+'점':'채점 중',{session:a.id});
  for(const item of status.values())if(item.previous&&!item.date)item.label='이전 판 응시';
  const result=new Map();
  for(const d of docs){
    const p=d.practicePaper,key=editionKey(p);
    if(!result.has(key))result.set(key,{key,title:practiceName(p),papers:new Map(),status});
    result.get(key).papers.set(d.subject,d);
  }
  return [...result.values()].sort((a,b)=>a.title.localeCompare(b.title,'ko',{numeric:true}));
}

export function practiceStatus(entry){
  return [...entry.papers].map(([name,d])=>name+' · '+entry.status.get(d.id).label).join('   /   ');
}

export function practiceSection(d){
  if(!d?.practicePaper||d.deleted||d.libraryHidden||d.subject!==d.practicePaper.subject||d.count!==25)
    throw Error('보관한 창작 모의고사의 과목과 문항 수를 확인하세요.');
  const p=validatePractice(d.practicePaper),types=new Map();
  let passages=0;
  const items=p.questions.map((q,i)=>{
    types.set(q.kind,(types.get(q.kind)||0)+1);
    let length=0;
    if(q.passage&&q.passage!==p.questions[i-1]?.passage){
      passages++;length=1;
      while(p.questions[i+length]?.passage===q.passage)length++;
    }
    return {docId:d.id,p:d,number:q.number,...(length?{passageLength:length}:{})};
  });
  return {subject:d.subject,available:25,solved:0,recent:0,held:0,deficit:0,possible:1<<25,weak:0,
    publicKeys:0,pending:0,types,origins:new Map([[practiceName(p),25]]),items,passages,creative:25};
}
