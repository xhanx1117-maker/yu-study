import {covers} from './subject-grading.js';
import {readingPosition} from './session-format.js';
import {uncertainNumbers} from './paper-grading.js';
import {displayedAnswer,answerWarnings,compactMultiple} from './explanation-presentation.js';

// Only the viewport is filtered. Serial numbers still point to the printed
// worksheet, even when all the visible subjects start again at question 1.
export function readingNavigation(sheet,attempt,start=1){
  const wrong=new Set(attempt?.wrong),flags=new Set(attempt?.uncertain);
  const groups=new Map();
  const all=sheet.refs.map((ref,index)=>{
    const serial=index+1,{subject,number,label}=readingPosition(sheet,serial);
    const item={serial,subject,number,label,mark:wrong.has(serial)?'오답':flags.has(serial)?'△':'',ref};
    if(!covers(sheet,attempt,serial))return item;
    if(!groups.has(subject))groups.set(subject,{subject,serial,filter:'',items:[]});
    groups.get(subject).items.push(item);
    return item;
  });
  const first=groups.has(all[start-1]?.subject)?all[start-1]:groups.values().next().value.items[0];
  let current=groups.get(first.subject);
  current.serial=first.serial;
  function view(){
    const {subject,items,filter,serial}=current;
    const list=filter?items.filter(v=>v.mark===filter):items;
    const index=list.findIndex(v=>v.serial===serial);
    return {subject,items,filter,list,index,item:list[index],wrong:items.filter(v=>v.mark==='오답').length,
      flags:items.filter(v=>v.mark==='△').length};
  }
  function scope(filter){
    if(filter&&!current.items.some(r=>r.mark===filter))return;
    current.filter=filter;
    const {item,list}=view();
    if(!item)current.serial=list[0].serial;
  }
  function select(serial){
    const to=all[serial-1];
    if(!to||to.subject!==current.subject)return;
    if(current.filter&&to.mark!==current.filter)current.filter='';
    current.serial=serial;
  }
  function subject(name){
    if(groups.has(name))current=groups.get(name);
  }
  return {all,subjects:[...groups.keys()],view,scope,select,subject};
}

// In a shelf view the selected subjects can differ from the printed set.
// Carry marks only from a complete block of the same immutable document in
// the same order. Never write these translated positions back to a sheet.
export function shelfMarks(archive,refs,inkSources){
  const parts=new Map(),out={wrong:[],uncertain:[]};
  const wanted=new Set(refs.map(r=>r.doc));
  for(const session of archive.sessions||[]){
    const g=session.grading,date=session.solvedAt||g?.updated||'';
    if(!wanted.has(session.doc)||session.kind==='worksheet'||g?.total!==25||parts.get(session.doc)?.date>date)continue;
    parts.set(session.doc,{start:0,paper:session.id,a:{wrong:g.wrong,uncertain:[...uncertainNumbers(session)],confirmed:g.confirmed,details:g.details},date});
  }
  for(const w of archive.worksheets||[]){
    if(!w.numbering)continue;
    for(let start=0;start<w.refs.length;start+=25){
      const a=w.attempts?.findLast(v=>covers(w,v,start+1));
      if(!a)continue;
      const date=a.updated||a.confirmedAt||w.created||'';
      const doc=w.refs[start].doc;
      if(!wanted.has(doc)||parts.get(doc)?.date>date||w.refs.length<start+25)continue;
      if(w.refs.slice(start,start+25).every((r,i)=>r.doc===doc&&r.number===i+1))
        parts.set(doc,{start,a,date});
    }
  }
  out.confirmed=refs.length>0&&refs.every(r=>parts.get(r.doc)?.a.confirmed);
  for(const [index,r] of refs.entries()){
    const part=parts.get(r.doc);
    if(inkSources){
      const paper=part?part.paper:archive.documents?.find(d=>d.id===r.doc)?.session;
      if(paper)inkSources[index]={paper};
    }
    if(!part)continue;
    for(const mark of ['wrong','uncertain']){
      const source=part.start+r.number;
      if(!part.a[mark]?.includes(source))continue;
      out[mark].push(index+1);
      const choice=part.a.details?.[source]?.choice;
      if(choice)(out.details??={})[index+1]={choice};
    }
  }
  return out;
}

export function keyDisplay(row){
  if(!row)return {symbol:'…',description:'확인 중'};
  const {answer,notes,warning}=row;
  const {numbers,label,value}=displayedAnswer(answer,notes);
  const check=Boolean(warning||label==='검토 필요'||answerWarnings(answer,notes,{screen:true}).length);
  const final=['공개 정답','공식 최종 정답'].includes(label);
  const symbol=check?'확인':numbers.length>1?(final?compactMultiple(numbers):'복수'):numbers[0]||(value?'참고':'–');
  const description=label+(value?' '+value:'')+(check?' · 확인 필요':'');
  return {symbol,description,check};
}
