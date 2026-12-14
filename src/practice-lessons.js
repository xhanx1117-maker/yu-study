import {practicePrompt} from './practice-paper.js';

// Lessons are an optional companion to an immutable manuscript. They never
// supply a question, a grade or an answer. Ranges address its original UTF-16.
const text=(v,n=1600)=>typeof v==='string'&&v.trim().length>0&&v.length<=n&&!/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(v);
const list=(v,min,max,test)=>Array.isArray(v)&&v.length>=min&&v.length<=max&&v.every(test);
const strings=(o,keys)=>keys.every(k=>text(o?.[k]));
const tuple=n=>v=>list(v,n,n,x=>text(x,600));
const only=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).every(k=>keys.includes(k));
const sourceKeys=['publisher','title','kind','url','relationship','support','limit','location','checked'];
const fields=['number','answer','title','steps','stem','focus','links','rival','why','reasons','detail','counter','takeaway','sources',
  'diagram','caption','meanings','syntax','lex','chunks','moreSyntax','morePhrases','translation','readingNote','omitted'];
function source(v){
  if(!only(v,sourceKeys)||!strings(v,sourceKeys))return false;
  try{
    const url=new URL(v.url);
    return url.protocol==='https:'&&!url.username&&!url.password;
  }catch{return false}
}
function illustration(d){
  return only(d,['type','items','emphasis'])&&['steps','pairs','line','tiles'].includes(d.type)&&
    list(d.items,2,5,tuple(2))&&(d.emphasis===undefined||Number.isInteger(d.emphasis)&&d.emphasis>=0&&d.emphasis<d.items.length);
}
function validCard(v,q){
  const original=practicePrompt(q);
  const anchor=a=>only(a,['at','quote'])&&Number.isInteger(a.at)&&a.at>=0&&text(a.quote,400)&&original.startsWith(a.quote,a.at);
  const prose=x=>text(x);
  const notes=l=>list(l,0,10,e=>only(e,['source','note'])&&strings(e,['source','note']));
  if(!only(v,fields)||v.number!==q.number||v.answer!==q.answer||!strings(v,['title','why','counter','takeaway'])||
    !Number.isInteger(v.rival)||v.rival<1||v.rival>4||String(v.rival)===q.answer||
    !list(v.steps,1,6,prose)||v.stem!==undefined&&!anchor(v.stem)||!anchor(v.focus)||
    !list(v.links,4,4,anchor)||!list(v.reasons,4,4,prose)||
    !list(v.detail,1,12,prose)||!list(v.sources,0,8,source)||v.diagram!==undefined&&!illustration(v.diagram)||
    v.caption!==undefined&&!text(v.caption,300)||v.meanings!==undefined&&!list(v.meanings,4,4,prose))return false;
  if(v.syntax!==undefined||v.chunks!==undefined||v.lex!==undefined||v.moreSyntax!==undefined||v.morePhrases!==undefined){
    if(!text(v.syntax)||!list(v.chunks,1,16,tuple(2))||!list(v.lex,1,16,tuple(3))||
      !notes(v.moreSyntax)||!notes(v.morePhrases))return false;
  }
  return v.translation===undefined?v.omitted===undefined&&v.readingNote===undefined:
    text(v.readingNote,350)&&list(v.translation,1,64,t=>only(t,['source','ko'])&&strings(t,['source','ko']))&&
      (v.omitted===undefined||tuple(2)(v.omitted));
}

export function validateLessons(doc){
  const {practiceLessons:book,lessonHash,practicePaper:p}=doc;
  if(book===undefined&&lessonHash===undefined)return;
  if(!p||!only(book,['version','paperHash','pdfHash','cards','header'])||book.version!==1||
    book.paperHash!==doc.practiceHash||book.pdfHash!==doc.hash||!(/^[0-9a-f]{64}$/).test(lessonHash)||
    book.header!==undefined&&book.header!=='round-in-left-box'||!Array.isArray(book.cards)||book.cards.length!==p.questions.length)
    throw Error('해설과 원본 문제지의 연결을 확인하세요.');
  for(const [i,q] of p.questions.entries())if(!validCard(book.cards[i],q))
    throw Error(p.subject+' '+q.number+'번의 정답·근거 위치와 해설 내용을 확인하세요.');
}

// Re-importing an older package or merging an older backup cannot strip an
// installed lesson. Differing material for the same edition is not an update.
export function addLessons(current,incoming){
  if(!incoming.practiceLessons)return false;
  if(current.id!==incoming.id||current.hash!==incoming.hash||current.practiceHash!==incoming.practiceHash||
     current.lessonHash&&current.lessonHash!==incoming.lessonHash)
    throw Error('같은 회차에 서로 다른 해설이 있어요. 보관한 자료를 그대로 유지했어요.');
  if(current.lessonHash)return false;
  current.practiceLessons=incoming.practiceLessons;
  current.lessonHash=incoming.lessonHash;
  return true;
}
