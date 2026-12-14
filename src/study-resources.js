import {identity,conflict,compact,subjectName,exactLocalPaperKey,booklet,publishedExtraSitting} from './exam-identity.js';
import {cardMap} from './library-cards.js';
import {materialKind} from './materials.js';
import {printedEdition,agreesWithPrintedEdition} from './verified-editions.js';
import {isNoticeEntry,matchesNoticeOriginal} from './official-notice.js';
import {reviewedOriginal,originalPageKey,agreesWithFinalKey} from './original-page-proof.js';

function append(map,key,value){
  if(!key)return;
  if(map.has(key))map.get(key).push(value);
  else map.set(key,[value]);
}

function catalogIdentity(item){
  const id=identity(item);
  if(!id.grade)id.grade=compact([item.exam,item.title,item.subjectName].join(' ')).match(/[1-9]급/)?.[0]||'';
  // The catalog calls the 2017 second national 9급 sitting 생활안전분야;
  // imported originals commonly label this same sitting 하반기 or 추가선발.
  const special=publishedExtraSitting(item);
  if(special){id.exam=special;id.schedule='하반기'}
  if(item.year==='2017'&&id.schedule==='추가'&&(id.exam==='국가직'&&['7급','9급'].includes(id.grade)||id.exam==='지방직'&&id.grade==='9급'))id.schedule='하반기';
  id.forms=[...new Set([item.form,...(item.forms||[])].map(booklet).filter(Boolean))];
  return id;
}

export function matchesPrintedQuestion(q,text,normalize=compact){
  if(q.visual||q.warnings?.some(v=>/그림|손상|누락/.test(v)))return false;
  const source=normalize(text||''),stem=normalize(q.parts[1]),choices=q.parts.slice(3).filter(Boolean).map(normalize);
  if(stem.length<8||choices.length<2||new Set(choices).size!==choices.length)return false;
  let cursor=source.indexOf(stem);
  if(cursor<0)return false;
  const shared=normalize(q.parts[0]);
  if(shared&&!source.slice(0,cursor).includes(shared))return false;
  cursor+=stem.length;
  const passage=normalize(q.parts[2]);
  if(passage){if(!source.startsWith(passage,cursor))return false;cursor+=passage.length}
  for(const [i,choice] of choices.entries()){
    if(!source.startsWith(choice,cursor)&&source.startsWith(String(i+1),cursor))cursor++;
    if(!source.startsWith(choice,cursor))return false;
    cursor+=choice.length;
  }
  return cursor===source.length;
}
export function orderedQuestionsMatch(paper,rows,texts){
  if(rows.length!==paper.count||new Set(rows.map(q=>q.number)).size!==paper.count)return false;
  return rows.every(q=>matchesPrintedQuestion(q,texts[q.number]?.text??texts[q.number]));
}

function agreement(d,p,a,b,ordered){
  if(isNoticeEntry(p)&&!matchesNoticeOriginal(d,p))return false;
  if(a.subject!==b.subject||!a.subject)return false;
  if(d.officialPaperId&&d.officialPaperId!==p.id)return false;
  if((d.countKnown||d.countLocked)&&d.count!==p.count)return false;
  // Older uploads filed the regular 7급 PSAT under 국가직 7급. Accept this
  // label only for the identical verbal booklet with matching edition data.
  if(p.track==='psat-verbal'&&p.exam==='7급 PSAT'&&p.section==='언어논리'&&
    d.hash&&d.hash===p.pdfHash&&a.exam==='국가직'&&a.grade==='7급'&&a.year===b.year&&
    a.forms.length===1&&b.forms.includes(a.forms[0])&&d.count===p.count&&
    !/민경채|민간경력/.test(compact([d.exam,d.title,d.filename].join(' ')))){
    a={...a,exam:b.exam};
  }
  const ids=ordered?[{...a,forms:[]},{...b,forms:[]}]:[a,b];
  if(conflict(...ids))return false;
  return true;
}

export function resourceIndex(s,proofs=new Set()){
  const bank=s.officialPapers||[],byPaper=new Map(bank.map(p=>[p.id,p]));
  const byHash=new Map(),byScope=new Map(),dims=new Map(),local=new Map(),members=new Map(),holds=new Map();
  const trashedPapers=new Set(),paperDocs=s.documents.filter(d=>materialKind(d)==='문제지');
  const equivalentCopies=[],deletedLinks=new Map();
  const activePapers=new Map(paperDocs.filter(d=>!d.deleted).map(d=>[d.id,d]));
  // Unattempted PDF questions have the same stable ID as a graded question
  // but do not have a question record until the user records a result.
  function localSlotFor(id){
    const match=typeof id==='string'&&/^(.+)#([1-9]\d*)$/.exec(id),doc=match&&activePapers.get(match[1]);
    if(!doc)return;
    const number=Number(match[2]);
    if(Number.isSafeInteger(number)&&number<=doc.count)return {id,doc:doc.id,number};
  }
  for(const p of bank){
    const id=catalogIdentity(p);dims.set(p.id,id);
    append(byHash,p.pdfHash,p);append(byScope,[id.year,id.subject,id.exam].join('|'),p);
  }
  for(const d of bank.length?paperDocs:[]){
    if(d.practicePaper)continue;
    const a=catalogIdentity(d),sameHash=byHash.get(d.hash)||[];
    const edition=!d.deleted&&printedEdition(d.hash);
    if(edition){
      const p=byPaper.get(edition.id);
      if(p){
        if(agreesWithPrintedEdition(edition,a,p)&&agreement(d,p,a,dims.get(p.id),false))equivalentCopies.push({d,p});
        else holds.set(d.id,{reason:'대조한 PDF와 시험·책형 정보 불일치',candidates:[p]});
      }
      continue;
    }
    const scoped=byScope.get([a.year,a.subject,a.exam].join('|'))||[];
    // The bytes already belong to an official PDF. Conflicting metadata must
    // not silently select another form solely because its label matches.
    const pool=sameHash.length?sameHash:d.officialPaperId?[byPaper.get(d.officialPaperId)].filter(Boolean):scoped;
    const matches=[],review=[];
    // A separately stored copy of a reviewed edition must retain its full
    // printed layout. Title matching or cropped text cannot prove that.
    if(!d.deleted&&!d.officialPaperId&&!sameHash.length&&pool.some(p=>reviewedOriginal(p)&&agreement(d,p,a,dims.get(p.id),false))){
      const candidates=pool.filter(p=>agreement(d,p,a,dims.get(p.id),false));
      const target=candidates.length===1&&candidates[0],key=target&&originalPageKey(d,target);
      if(key&&proofs.has(key)&&agreesWithFinalKey(d,reviewedOriginal(target),s.questions||[])){
        local.set(d.id,{p:target,reason:'기기 원본과 공식 PDF 전 페이지·정답 대조',verifiedPages:reviewedOriginal(target).pages});append(members,target.id,d);
      }else if(candidates.length)holds.set(d.id,{reason:candidates.length>1?'여러 공식 책형이 같은 조건에 해당':'공식 PDF 전 페이지와 책형 대조 필요',candidates});
      continue;
    }
    const otherSitting=!a.schedule&&!a.date&&scoped.some(p=>{const b=dims.get(p.id);return b.schedule&&b.grade===a.grade&&b.forms.some(v=>a.forms.includes(v))});
    const converted=/혼합|문항\s*재배열|재구성|변환/.test([d.title,d.filename].join(' '));
    for(const p of pool){
      const b=dims.get(p.id),ordered=!reviewedOriginal(p)&&proofs.has(d.hash+'|'+p.contentHash);
      if(!agreement(d,p,a,b,ordered)){
        if(a.forms.length&&b.forms.length&&agreement(d,p,a,b,true))review.push(p);
        continue;
      }
      const sameFile=Boolean(d.hash&&d.hash===p.pdfHash);
      const explicit=d.officialPaperId===p.id;
      const exact=!otherSitting&&!converted&&!d.reviewReasons?.some(reason=>/불일치/.test(reason))&&a.forms.length===1&&b.forms.includes(a.forms[0])&&a.grade&&a.grade===b.grade&&d.count===p.count&&
        a.exam&&a.exam===b.exam&&a.year===b.year&&['schedule','round','cohort','agency','rank','recruitmentYear','date'].every(k=>a[k]===b[k]);
      if(explicit||sameFile||ordered||exact){
        const weight=explicit?8:ordered?6:sameFile?4:2;
        const namedForm=a.forms.length===1&&b.forms.includes(a.forms[0]);
        matches.push({p,weight:weight+Number(namedForm),reason:explicit?'저장된 공식 책형 ID':ordered?'전 문항·선지 순서 일치':sameFile?'원본 PDF 일치':'연도·시험·급수·과목·책형·문항 수 일치'});
      }else review.push(p);
    }
    const highest=matches.reduce((n,v)=>Math.max(n,v.weight),0);
    const best=matches.filter(x=>x.weight===highest);
    if(best.length===1){
      const {p,reason}=best[0];
      if(d.deleted){trashedPapers.add(p.id);deletedLinks.set(d.id,p.id);continue}
      local.set(d.id,{p,reason});append(members,p.id,d);
    }else if(!d.deleted&&(best.length||review.length||sameHash.length)){
      holds.set(d.id,{reason:best.length>1?'여러 공식 책형이 같은 조건에 해당':review.length?'책형 또는 문항·선지 순서 확인 필요':'같은 PDF의 시험·책형 정보 불일치',candidates:best.length?best.map(x=>x.p):review.length?review:sameHash});
    }
  }
  for(const {d,p} of equivalentCopies){
    if(trashedPapers.has(p.id))continue;
    local.set(d.id,{p,reason:'원본 PDF 전 페이지·문항 순서 대조'});append(members,p.id,d);
  }
  // A matching title alone says nothing about two stored PDFs' question order.
  // Only evaluate identities for repeated bytes; keep every physical file and its study ID.
  const byLocalHash=new Map(),exactCopies=new Map(),exactGroups=new Map();
  for(const d of paperDocs)if(!d.deleted&&!d.practicePaper&&!local.has(d.id)&&d.hash)append(byLocalHash,d.hash,d);
  for(const copies of byLocalHash.values()){
    if(copies.length<2)continue;
    const sets=new Map();
    for(const d of copies)append(sets,exactLocalPaperKey(d),d);
    for(const matches of sets.values())if(matches.length>1){
      exactGroups.set(matches[0].id,matches);
      for(const copy of matches.slice(1))exactCopies.set(copy.id,matches[0].id);
    }
  }
  const localOwner=id=>exactCopies.get(id)||id;
  const manualKeys=new Set(),localAnswers=new Map(),rawNotes=new Map(),emptyNotes=new Map(),questionMap=new Map();
  const notes=(s.studyNotes||[]).filter(n=>!n.hiddenAt&&n.kind==='explanation');
  const needed=new Set(notes.flatMap(n=>n.questionIds||[]));
  function addNote(key,n,note){
    if(!key||!Number.isInteger(n))return;
    if(!rawNotes.has(key))rawNotes.set(key,new Map());
    const table=rawNotes.get(key);if(!table.has(n))table.set(n,new Map());
    table.get(n).set(note.id,note);
  }
  function place(doc,n,note){
    addNote(localOwner(doc),n,note);
    const p=local.get(doc)?.p;if(p)addNote(p.id,n,note);
  }
  for(const q of s.questions||[]){
    if(q.solution?.answer){manualKeys.add(localOwner(q.doc));const paper=local.get(q.doc)?.p;if(paper)manualKeys.add(paper.id)}
    if(q.solution?.answer?.toString().trim()&&!local.has(q.doc)){
      const owner=localOwner(q.doc);
      if(!localAnswers.has(owner))localAnswers.set(owner,new Map());
      const numbers=localAnswers.get(owner),value=String(q.solution.answer).trim();
      numbers.set(q.number,numbers.has(q.number)&&numbers.get(q.number)!==value?null:value);
    }
    if(needed.has(q.id))questionMap.set(q.id,q);
    if(q.solution?.text?.trim())place(q.doc,q.number,{id:q.id,kind:'explanation',origin:'사용자',title:q.number+'번 해설',body:q.solution.text,questionIds:[q.id],options:[]});
  }
  // Private rounds carry their own fixed keys and explanations. Index them
  // locally without generating official records or synthetic mistake events.
  const pendingNotes=new Map();
  for(const d of s.documents||[])if(d.practicePaper&&!d.deleted){
    manualKeys.add(d.id);
    pendingNotes.set(d.id,d);
  }
  // Populate the four option explanations only for a paper the caller uses.
  function notesFor(doc){
    const key=local.get(doc.id)?.p.id||localOwner(doc.id),d=pendingNotes.get(key);
    if(!d)return rawNotes.get(key)||emptyNotes;
    pendingNotes.delete(key);
    for(const q of d.practicePaper.questions){
      const id=d.id+'#'+q.number;
      if([...rawNotes.get(key)?.get(q.number)?.values()||[]].some(n=>n.personalExplanation))continue;
      const card=d.practiceLessons?.cards[q.number-1];
      const body=card?[...card.steps.map((line,i)=>(i+1)+'. '+line),'근거 · '+card.focus.quote,card.why,card.takeaway].join('\n\n'):q.solution;
      addNote(d.id,q.number,{id:'practice-note-'+id,kind:'explanation',origin:'창작 모의고사',title:card?.title||q.kind,
        body,answer:q.answer,questionIds:[id],options:(card?.reasons||q.optionReasons).map((reason,i)=>({
          number:i+1,ox:i+1===Number(q.answer)?'정답':'오답',reason}))});
    }
    return rawNotes.get(key)||emptyNotes;
  }
  for(const note of notes){
    for(const id of new Set([...(note.officialIds||[]),...(note.questionIds||[])])){
      const match=/^(PRB-[\dA-F]{16})-Q(\d+)$/.exec(id);
      if(match&&byPaper.has(match[1]))addNote(match[1],Number(match[2]),note);
      else{
        const q=questionMap.get(id)||localSlotFor(id);
        if(q&&(!note.localPaperHash||activePapers.get(q.doc)?.hash===note.localPaperHash))place(q.doc,q.number,note);
      }
    }
  }
  // A shared older note may still serve other questions awaiting replacement.
  // Prefer the checked personal text only in the individual reading slot.
  for(const table of rawNotes.values())for(const slot of table.values()){
    if(slot.size<2||![...slot.values()].some(n=>n.personalExplanation))continue;
    for(const [id,note] of slot)if(!note.personalExplanation&&!note.editedByUser&&note.origin!=='사용자')slot.delete(id);
  }
  const noteKeys=new Set();
  for(const [id,table] of rawNotes)for(const slot of table.values()){
    if([...slot.values()].some(note=>String(note.answer||'').trim())){noteKeys.add(id);break}
  }
  const cards=cardMap(s),virtual=[],virtualTrash=[];
  for(const p of bank){
    if(isNoticeEntry(p)||members.has(p.id)||trashedPapers.has(p.id))continue;
    const card=cards.get(p.id);
    if(card?.deleted||card?.excluded)trashedPapers.add(p.id);
    if(card?.excluded)continue;
    const d={...p,...card,id:p.id,hash:p.pdfHash,type:'기출문제지',bankOnly:true,officialPaperId:p.id,countKnown:true};
    (card?.deleted?virtualTrash:virtual).push(d);
  }
  const aliases=new Map();
  for(const [id,list] of members){
    const preferred=list.find(d=>d.officialPaperId===id)||list[0];
    for(const d of list)if(d!==preferred)aliases.set(d.id,preferred.id);
  }
  return {byPaper,local,members,holds,virtual,virtualTrash,deletedLinks,aliases,trashedPapers,exactCopies,localSlotFor,
    originalsFor:d=>members.get(local.get(d.id)?.p.id||d.id)||exactGroups.get(localOwner(d.id))||[d],
    papersForFile:hash=>byHash.get(hash)||[],
    paperFor:d=>d&&(local.get(d.id)?.p||(d.bankOnly?byPaper.get(d.id):undefined)),
    hasManualAnswers:d=>Boolean(d.generatedItem?.answer)||manualKeys.has(localOwner(d.id))||manualKeys.has(local.get(d.id)?.p.id),
    manualCount:d=>[...(localAnswers.get(localOwner(d.id))||[])].filter(([n,value])=>value&&Number.isInteger(n)&&n>0&&n<=d.count).length,
    hasNoteAnswers:d=>pendingNotes.has(d.id)||Boolean(activePapers.get(d.id)?.practicePaper)||noteKeys.has(local.get(d.id)?.p.id||localOwner(d.id)),
    notesFor,
    originalFor:p=>(members.get(p.id)||[]).find(d=>!aliases.has(d.id)),
    candidatesFor:d=>byScope.get([String(d.year||''),subjectName(d.subject),catalogIdentity(d).exam].join('|'))||[]};
}

export function inventorySources(documents,index,materials,papers){
  const represented=new Set(papers.map(p=>p.bankId).filter(Boolean));
  const unlistedBankPapers=[];
  for(const p of index.byPaper.values()){
    if(represented.has(p.id))continue;
    const personalExplanationNumbers=[];
    for(const [number,notes] of index.notesFor(p)){
      if([...notes.values()].some(n=>n.personalExplanation&&n.body?.trim()))personalExplanationNumbers.push(number);
    }
    unlistedBankPapers.push({id:p.id,year:p.year,subject:p.subject,exam:p.exam,form:p.form,count:p.count,track:p.track,
      inTrash:index.trashedPapers.has(p.id),personalExplanationNumbers:personalExplanationNumbers.sort((a,b)=>a-b)});
  }
  const solutionFiles=documents.filter(d=>!d.deleted&&materialKind(d)==='해설지').map(d=>({
    id:d.id,hash:d.hash||null,filename:d.filename||null,title:d.title||null,
    linkedPaperIds:(materials.parents.get(d.id)||[]).map(p=>p.id)
  }));
  return {unlistedBankPapers,solutionFiles};
}

export function readableNoteNumbers(notes,total){
  const numbers=new Set();
  for(const [number,slot] of notes||[]){
    if(Number.isSafeInteger(number)&&number>=1&&number<=total&&[...slot.values()].some(n=>n.body?.trim()))numbers.add(number);
  }
  return numbers;
}

export function answerCoverage(rows){
  const count={final:0,preliminary:0,review:0,missing:0};
  for(const q of rows){
    if(q.status==='검토 필요')count.review++;
    else if(!q.answer||q.status==='미확보')count.missing++;
    else if(q.status==='공개 정답')count.final++;
    else if(q.status==='가답안')count.preliminary++;
    else if(q.status==='사이트 수록 정답')count.site=(count.site||0)+1;
    else count.review++;
  }
  return count;
}
