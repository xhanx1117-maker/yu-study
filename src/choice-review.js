import {displayedAnswer,answerWarnings} from './explanation-presentation.js';
import {guidePage,guideSubjects,topicName,pageLabel} from './guide-catalog.js';

// A correct option on a negative stem is a false statement. Never infer a
// chosen number or an answer key from the O/X verdict on an explanation.
export function choiceKey(row){
  const {answer,notes=[]}=row;
  if(row.warning||answer?.status==='검토 필요'||answerWarnings(answer,notes,{screen:true}).length)return [];
  const {numbers,label}=displayedAnswer(answer,notes);
  if(label==='검토 필요')return [];
  return numbers.map(Number);
}

const pageId=page=>page.subject+'#'+page.start;
const pageOrder=(a,b)=>guideSubjects.indexOf(a.page.subject)-guideSubjects.indexOf(b.page.subject)||
  a.page.start-b.page.start;
const roles=['wrong','flag','answer','main','related'];

// The printed annotations and the on-screen page list use the same option
// numbers. Do not turn an unlinked selection into a reference to a whole topic.
function targets({picked,keys=[],flag,options=[]}){
  const result=[];
  if(Number.isInteger(picked)&&picked>0)result.push({number:picked,
    role:flag||keys.includes(picked)?'flag':'wrong',pages:options[picked-1]||[]});
  for(const number of keys)if(number!==picked)result.push({number,role:'answer',pages:options[number-1]||[]});
  return result;
}
export function printedChoices(row){
  const groups=new Map();
  for(const {number,role,pages} of targets(row)){
    if(!pages.length)continue;
    const who=role==='answer'?'정답':row.keys?.includes(number)?'내 답 · 정답':'내 답';
    const mark='①②③④⑤'[number-1]||number;
    const key=JSON.stringify(pages.map(p=>[p.subject,p.id,p.start,p.end,!!p.principleOnly]).sort());
    if(!groups.has(key))groups.set(key,{pages,labels:[]});
    groups.get(key).labels.push(who+' '+mark);
  }
  return [...groups.values()].map(({labels,pages})=>({kind:'reference',
    text:labels.join(' · ')+'　'+pages.map(p=>topicName(p)+' · '+pageLabel(p)).join('　/　')}));
}

// One physical page can contain several topics, and one topic can occupy more
// than one page. Retain the link to each verified leaf and its printed serial.
export function choicePlan(rows){
  const byPage=new Map();
  let exact=0,missing=0,unknown=0;
  function add(page,role,row,n){
    const k=pageId(page);
    let entry=byPage.get(k);
    if(!entry){
      entry={page,topics:[],refs:[],direct:new Set()};byPage.set(k,entry);
    }
    if(role!=='related')entry.direct.add(page.id);
    if(!entry.topics.some(t=>t.id===page.id))entry.topics.push(page);
    if(!entry.refs.some(x=>x.serial===row.serial&&x.role===role&&x.choice===n))
      entry.refs.push({role,serial:row.serial,label:row.label,choice:n,...(page.principleOnly?{principleOnly:true}:{})});
  }
  for(const row of rows){
    const {picked,options=[],keys=[]}=row;
    const taken=new Set();
    function mark(n,list,role){
      for(const p of list){add(p,role,row,n);taken.add(p.id);exact++}
    }
    for(const {number,role,pages} of targets(row)){
      mark(number,pages,role);
      if(number===picked&&!pages.length&&['행정법','행정학'].includes(row.subject))unknown++;
    }
    const topics=(row.topics||[]).map(guidePage).filter(Boolean);
    // An unmapped choice never borrows a neighbouring option's topic.
    if(!taken.size&&!topics.length)missing++;
    const matched=taken.size>0;
    if(matched)options.forEach((list,i)=>{
      if(i+1!==picked&&!keys.includes(i+1))mark(i+1,list,'related');
    });
    topics.forEach((t,i)=>{
      if(taken.has(t.id))return;
      // Do not expand a broad chapter when we know the exact leaf already.
      const role=!matched&&i===0?'main':'related';
      for(let j=t.start;j<=t.end;j++)add({...t,start:j,end:j},role,row);
    });
  }
  const primary=[],extra=[];
  for(const entry of byPage.values()){
    if(entry.direct.size){
      entry.topics=entry.topics.filter(t=>entry.direct.has(t.id));
      entry.page=entry.topics[0];
    }
    delete entry.direct;
    entry.refs.sort((a,b)=>roles.indexOf(a.role)-roles.indexOf(b.role)||a.serial-b.serial);
    (entry.refs[0].role==='related'?extra:primary).push(entry);
  }
  return {primary:primary.sort(pageOrder),extra:extra.sort(pageOrder),missing,unknown,exact};
}
