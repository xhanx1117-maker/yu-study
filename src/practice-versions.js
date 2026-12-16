// A logical paper can have several immutable versions. Existing worksheets,
// attempts and notes always point to the exact document that was printed.
export const editionKey=p=>JSON.stringify([p.series,p.round]);
export const paperKey=p=>JSON.stringify([p.series,p.round,p.subject]);
export const versionOf=p=>p.revision??1;
export const practiceId=(p,pdfHash,paperHash)=>versionOf(p)===1?'practice-'+pdfHash:'practice-rev-'+paperHash;
export const versionLabel=p=>versionOf(p)>1?'수정 '+versionOf(p)+'판':'초판';
const validHash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const invalid=()=>{throw Error('창작 모의고사의 회차·수정판 또는 정오표 정보를 확인하세요.')};

export function validateVersion(p){
  if(p.revision===undefined||p.revision===1){
    if(p.replaces!==undefined||p.corrections!==undefined)invalid();
    return;
  }
  if(!Number.isInteger(p.revision)||p.revision<2||p.revision>9999||!validHash(p.replaces)||
    !Array.isArray(p.corrections)||!p.corrections.length||p.corrections.length>25)invalid();
  const numbers=new Set();
  for(const c of p.corrections){
    if(!c||!Number.isInteger(c.number)||c.number<1||c.number>25||numbers.has(c.number)||
      typeof c.note!=='string'||!c.note.trim()||c.note.length>600||/[\x00-\x08\x0b-\x1f]/u.test(c.note))invalid();
    numbers.add(c.number);
  }
}

// Ignore crop movements caused by repagination, not changes to what is asked.
const printed=q=>JSON.stringify([q.passage,q.prompt,q.choices,q.inline,q.underlines]);
const semantic=q=>JSON.stringify([printed(q),q.answer,q.solution,q.optionReasons,q.kind,q.area,q.b5]);
function checkLink(old,next){
  const a=old.practicePaper,b=next.practicePaper;
  if(old.practiceHash!==b.replaces)throw Error('정오표가 가리키는 이전 판본이 다릅니다. 원래 회차와 채점 기록을 유지했어요.');
  const declared=new Set(b.corrections.map(c=>c.number));
  for(const [i,q] of b.questions.entries()){
    const prior=a.questions[i];
    if(semantic(prior)!==semantic(q)&&!declared.has(q.number))
      throw Error(b.subject+' '+q.number+'번의 수정 내용이 정오표에 없습니다.');
    if(old.hash===next.hash&&(printed(prior)!==printed(q)||JSON.stringify(prior.regions)!==JSON.stringify(q.regions)))
      throw Error('문제나 인쇄 위치가 바뀐 수정판은 새 문제지 PDF가 필요합니다.');
  }
}

export function checkPracticeVersions(documents){
  const groups=new Map(),hashes=new Map(),files=new Map();
  for(const d of documents){
    const p=d.practicePaper;
    if(!p)continue;
    validateVersion(p);
    const key=paperKey(p);
    if(!groups.has(key))groups.set(key,new Map());
    const group=groups.get(key),v=versionOf(p);
    if(group.has(v)||hashes.has(d.practiceHash)||files.has(d.hash)&&files.get(d.hash)!==key||p.replaces===d.practiceHash)invalid();
    group.set(v,d);hashes.set(d.practiceHash,d);files.set(d.hash,key);
  }
  for(const group of groups.values())for(const [v,d] of group){
    if(v===1)continue;
    const old=group.get(v-1);
    // A clean device may start from a complete, corrected edition.
    if(old)checkLink(old,d);
    else if(hashes.has(d.practicePaper.replaces))invalid();
  }
}

export function latestPractice(docs){
  const latest=new Map();
  for(const d of docs){
    if(!d.practicePaper)continue;
    const key=paperKey(d.practicePaper),prev=latest.get(key);
    if(!prev||versionOf(d.practicePaper)>versionOf(prev.practicePaper))latest.set(key,d);
  }
  return latest;
}

export function importPlan(s,ready){
  const docs=new Map(s.documents.map(d=>[d.id,d])),files=new Map(s.documents.map(d=>[d.hash,d]));
  const sessions=new Set(s.sessions.map(a=>a.id)),versions=latestPractice(s.documents);
  const added=[],revised=[],existing=[];
  for(const {doc} of ready){
    const p=doc.practicePaper,prior=docs.get(doc.id),last=versions.get(paperKey(p)),sameFile=files.get(doc.hash);
    const conflict=()=>{throw Error('같은 회차에 다른 원고가 있습니다. 기존 문제지와 채점 기록은 변경하지 않았어요.')};
    if(prior){
      if(prior.practiceHash!==doc.practiceHash||prior.hash!==doc.hash)conflict();
      if(prior.deleted||prior.libraryHidden)throw Error('먼저 자료실의 휴지통 또는 숨긴 자료에서 기존 회차를 복원하세요.');
      existing.push(prior);
      continue;
    }
    if(sessions.has(doc.session)||sameFile&&(!sameFile.practicePaper||paperKey(sameFile.practicePaper)!==paperKey(p)))conflict();
    if(last){
      if(last.deleted||last.libraryHidden)throw Error('휴지통 또는 숨긴 자료에서 기존 회차를 먼저 복원하세요.');
      if(versionOf(p)<=versionOf(last.practicePaper))conflict();
      if(versionOf(p)!==versionOf(last.practicePaper)+1)throw Error('중간 수정판이 빠졌어요. 바로 다음 판본부터 순서대로 적용하세요.');
      revised.push(doc);
    }
    added.push(doc);
  }
  checkPracticeVersions([...s.documents,...added]);
  return {added,revised,existing};
}
