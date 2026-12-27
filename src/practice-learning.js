import {analysisArchive,blankPositions,paperOmissions,evidenceSample} from './analysis-policy.js';
import {covers} from './subject-grading.js';
import {practiceDocuments,practiceName} from './practice-paper.js';
import {uncertainNumbers} from './paper-grading.js';
import {sheetPosition} from './session-format.js';
import {effectiveQuestion,b5ById,topicLabel} from './b5-types.js';

export const languages=['국어','영어'];
export function untried(entry,d){
  const progress=entry.status.get(d.id);
  return progress.state==='new'&&!progress.previous&&!progress.completed;
}

export function nextPractice(editions){
  // Subjects progress independently. Do not re-queue the first subject
  // simply because the other one was printed or attempted later.
  return languages.flatMap(subject=>{
    const entry=editions.find(e=>e.papers.has(subject)&&untried(e,e.papers.get(subject)));
    return entry?[{entry,doc:entry.papers.get(subject)}]:[];
  });
}

export function groupedPractice(editions,checked){
  return editions.flatMap(entry=>{
    const papers=languages.map(k=>entry.papers.get(k)).filter(d=>d&&checked.has(d.id));
    return papers.length?[{entry,papers}]:[];
  });
}

export function matchPracticeSheet(sheets,papers){
  const first=papers[0];
  if(!first)return;
  return sheets?.findLast(w=>w.numbering&&w.refs.length===25*papers.length&&w.refs[0].doc===first.id&&
    w.refs.every((r,i)=>r.doc===papers[Math.floor(i/25)].id&&r.number===i%25+1));
}

// All display labels refer to the original slot on the printed sheet. A
// filtered list must never renumber English 1 as 2, 26 or "the first error".
export function selectedMarks(sheet,attempt,mode='both'){
  const wrong=new Set(attempt?.wrong||[]),flags=new Set(attempt?.uncertain||[]),rows=[];
  for(const [index,ref] of sheet.refs.entries()){
    const serial=index+1,mark=wrong.has(serial)?'wrong':flags.has(serial)?'flag':'';
    if(!mark||mode!=='both'&&mode!==mark)continue;
    const label=sheetPosition(sheet,serial)?.label||serial+'번';
    rows.push({ref,serial,mark,label});
  }
  return rows;
}

const types={
  '국어':[
    ['공공언어·작문',/공공|개요|공문|작문|보고서/],
    ['형식 논리',/조건|명제|전제|결론 도출|배열 추론/],
    ['문장·구조',/배열|연결 표현|문맥에 맞는 표현|교정/],
    ['언어 규칙',/규칙|문법|맞춤법|표준어/],
    ['어휘·지시',/어휘|지시|문맥/],
    ['논증·비판',/논증|강화|약화|가설|견해|비판|토론/],
    ['독해·적용',/이해|적용|독해|역할|추론|해석|요지/]
  ],
  '영어':[
    ['어법',/어법|어형|문법/],
    ['대화',/메신저|회화|생활 영어|대화/],
    ['실용문',/실용문|목적|이메일|안내문|기관 소개|자료 해석/],
    ['어휘',/어휘|동의어/],
    ['글의 구성',/삽입|흐름|순서|무관/],
    ['빈칸 추론',/빈칸/],
    ['일반 독해',/주제|제목|요지|내용|추론/]
  ]
};

export function practiceArea(subject,q){
  return q.area||types[subject]?.find(([,pattern])=>pattern.test(q.kind))?.[0]||q.kind;
}

// A confirmed retest supersedes that source question, not all questions of
// the same type. A draft, notebook deletion or the clock of a later edit
// cannot silently erase a confirmed result.
export function practiceWeakness(s){
  s=analysisArchive(s);
  const local=new Map((s.questions||[]).map(q=>[q.id,q]));
  const docs=new Map(practiceDocuments(s.documents).map(d=>[d.id,d]));
  const latest=new Map();
  const remember=(doc,number,date,mark)=>{
    if(!docs.has(doc)||!date)return;
    const id=doc+'#'+number,prior=latest.get(id);
    if(!prior||prior.date<date||prior.date===date&&prior.mark<mark)latest.set(id,{doc,number,date,mark});
  };
  for(const session of s.sessions||[]){
    const g=session.grading;
    if(!g?.confirmed||g.total!==25||session.kind==='worksheet'||!docs.has(session.doc))continue;
    const wrong=new Set(g.wrong),flag=uncertainNumbers(session);
    const blanks=paperOmissions(g,25);
    for(let n=1;n<=25;n++)if(!blanks?.has(n)&&!evidenceSample(g,n)?.assisted)remember(session.doc,n,session.solvedAt||g.updated,wrong.has(n)?2:flag.has(n)?1:0);
  }
  for(const sheet of s.worksheets||[]){
    if(!sheet.refs.some(r=>docs.has(r.doc)))continue;
    for(const a of sheet.attempts){
      if(!a.confirmed)continue;
      const wrong=new Set(a.wrong),flag=new Set(a.uncertain);
      const blanks=blankPositions(sheet,a);
      for(const [i,r] of sheet.refs.entries())if(covers(sheet,a,i+1)&&!blanks.has(i+1)&&!evidenceSample(a,i+1)?.assisted)
        remember(r.doc,r.number,a.confirmedAt||a.updated,wrong.has(i+1)?2:flag.has(i+1)?1:0);
    }
  }
  const groups=new Map();
  for(const {doc,number,mark,date} of latest.values()){
    const d=docs.get(doc),p=d.practicePaper,q=p.questions[number-1];
    const type=b5ById.get(effectiveQuestion(d,number,local.get(doc+'#'+number))?.theme);
    const area=type?topicLabel(type):practiceArea(d.subject,q);
    const key=JSON.stringify([d.subject,area]);
    if(!groups.has(key))groups.set(key,{key,subject:d.subject,area,total:0,wrong:0,flags:0,items:[],kinds:new Set()});
    const part=groups.get(key);
    part.total++;
    if(!mark)continue;
    if(mark===2)part.wrong++;else part.flags++;
    part.kinds.add(q.kind);
    part.items.push({docId:doc,p:d,number,mark:mark===2?'wrong':'flag',date,label:practiceName(p)+' · '+d.subject+' '+number+'번'});
  }
  return [...groups.values()].sort((a,b)=>b.wrong-a.wrong||b.flags-a.flags||b.total-a.total||
    languages.indexOf(a.subject)-languages.indexOf(b.subject)||a.area.localeCompare(b.area,'ko'));
}

export function weakItems(groups,keys,mode='both',limit=0){
  const items=groups.filter(g=>keys.has(g.key)).flatMap(g=>g.items).filter(i=>mode==='both'||mode===i.mark);
  // Prioritize errors before limiting, then restore reading order so
  // neighbouring selected questions can share their printed passage.
  items.sort((a,b)=>Number(b.mark==='wrong')-Number(a.mark==='wrong')||b.date.localeCompare(a.date)||a.number-b.number);
  return items.slice(0,limit||items.length).sort((a,b)=>languages.indexOf(a.p.subject)-languages.indexOf(b.p.subject)||
    a.p.practicePaper.series.localeCompare(b.p.practicePaper.series,'ko')||a.p.practicePaper.round-b.p.practicePaper.round||a.number-b.number);
}
