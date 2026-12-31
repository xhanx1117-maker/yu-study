import {covers} from './subject-grading.js';
import {blankPositions} from './analysis-policy.js';
import {reconcilePaperCounts} from './paper-counts.js';
import {identity,conflict} from './exam-identity.js';
import {addLessons} from './practice-lessons.js';
import {materialKind} from './materials.js';
import {resourceIndex} from './study-resources.js';
import {restoreStudy,verifyStudyRows,revisionKey} from './study-store.js';
import {mergeEvidence} from './link-evidence.js';
import {get,change,hash,transaction,exclusive,entries,clearRecommendationHistory,clearRecallPractice} from './db.js';
import {validate,initial} from './model.js';
import {attemptKey,reconcilePurged} from './notebook-model.js';
import {openZip,makeZip} from './archive-zip.js';
import {archiveHashes,mergeCatalog} from './official-model.js';
import {clearRepairs,prepareFiles,commitRepairs} from './backup-repair.js';
import {mergeCollections} from './collection-archive.js';
import {mergeWorksheets,worksheetDoubts} from './worksheet-model.js';
import {reconcileTrainingRemovals} from './training-removal.js';
import {mergeOutputs} from './output-log.js';
import {mergeTags} from './topic-model.js';
import {projectId,currentProfile} from './project-context.js';
import {paperDrafts} from './grade-drafts.js';
import {answerStates} from './paper-grading.js';
import {mergeEdits,mergeBooks,versioned} from './replica.js';
import {mergeRetirements} from './personal-sync.js';
import {mergeStudyModes} from './analysis-policy.js';
import {mergeNextPreferences} from './next-paper-preferences.js';
import {mergeRules} from './question-scope.js';
import {mergeReflections} from './answer-reflection.js';
import {mergeBookletPreferences} from './booklet-preferences.js';
import {mergeBookletPairs} from './booklet-catalog.js';
import {mergePaperStudy} from './paper-study-model.js';
import {recallKey,mergeRecall,validateDeck} from './recall-model.js';

import {reconcileRemovedRounds} from './paper-rounds.js';
import {snapshotPencil,packPencil,checkPencilBackup,verifyBrushPages,restorePencil,eraseRoundInk} from './ink-records.js';
import {download} from './download.js';
export {download};
const externalKey=d=>'auto-regions:'+d.id+':'+d.hash;
async function portableMeta(s,studyLog){
  // Serialize one paper at a time. Old clients can open this version-1 backup:
  // generated regions are folded into their original detected field on export.
  const {documents,...rest}=s;
  const viewer={positions:await entries('reader:'),recent:await get('meta','library:recent')||[]};
  const parts=[JSON.stringify({...rest,viewer}).slice(0,-1),',"studyLog":[',studyLog,'],"documents":['];
  for(const [index,d] of documents.entries()){
    let doc=d;
    if(d.externalRegions){
      const map=await get('meta',externalKey(d));if(!map)throw Error('문항 분석 자료가 누락되었습니다.');
      doc={...d,detected:{...map,...d.detected}};delete doc.externalRegions;
    }
    parts.push(index?',':'',JSON.stringify(doc));
  }
  parts.push(']}');return new Blob(parts,{type:'application/json'});
}
export async function transferPackage({known=null,recordsOnly=false,onPacked}={}){
  return exclusive(async()=>{
    const snapshot=await transaction(['meta','studyLog'],'readonly',({meta,studyLog},read,done)=>{
      const result={},chunks=[];
      read(meta.get('archive'),s=>{result.archive=s||initial()});
      read(meta.get(recallKey),v=>{result.recall=v});
      snapshotPencil(meta,read,result);
      function batch(range){
        read(studyLog.getAll(range,256),rows=>{
          if(rows.length)chunks.push(new Blob([chunks.length?',':'',JSON.stringify(rows).slice(1,-1)]));
          if(rows.length===256)batch(IDBKeyRange.lowerBound(rows.at(-1).id,true));
          else result.rows=new Blob(chunks);
        });
      }
      batch();done(result);
    });
    const s=snapshot.archive;
    if(snapshot.recall)s.recall=snapshot.recall;
    s.pencil=packPencil(s,snapshot.pencil);
    await verifyBrushPages(s.pencil?.rows);
    const created=new Date().toISOString(),meta=await portableMeta(s,snapshot.rows),keys=archiveHashes(s);
    const partial=recordsOnly||known!==null,included=recordsOnly?[]:known?keys.filter(key=>!known.has(key)):keys;
    const manifest={format:partial?'yu-study-delta':'yu-study',version:1,project:projectId,profile:currentProfile(),created,files:keys,metadataHash:await hash(meta),...(partial?{included}:{})};
    async function* members(){
      yield {path:'archive.json',blob:meta};yield {path:'manifest.json',blob:new Blob([JSON.stringify(manifest)])};
      for(const [index,k] of included.entries()){
        const blob=await get('files',k);
        if(!blob||await hash(blob)!==k)throw Error('백업 원본 무결성 오류');
        yield {path:'files/'+k,blob};
        if(onPacked&&(index%8===0||index===included.length-1))onPacked(index+1,included.length);
      }
    }
    return {blob:await makeZip(members()),manifest,included:included.length};
  });
}
import {onPad,sendFile} from './ipad-host.js';
export async function backup(onProgress){
  const {blob,manifest}=await transferPackage(onPad&&onProgress?{onPacked:(i,n)=>onProgress(i/n,i,n)}:{});
  const name='Yu-study-backup-'+manifest.created.slice(0,10)+'.zip';
  if(onPad){if(!await sendFile(blob,name,false,onProgress))return false}
  else download(blob,name);
  await change(current=>{current.lastBackup=manifest.created});
}
export async function inventory(){
  const keys=await transaction(['files'],'readonly',({files},read,done)=>read(files.getAllKeys(),done));
  return {format:'yu-study-inventory',version:1,project:projectId,hashes:keys.filter(k=>typeof k==='string'&&/^[0-9a-f]{64}$/.test(k))};
}
export function checkInventory(raw){
  if(raw?.format!=='yu-study-inventory'||raw.version!==1||raw.project!==projectId||!Array.isArray(raw.hashes)||raw.hashes.some(k=>typeof k!=='string'||!/^[0-9a-f]{64}$/.test(k)))throw Error('현재 프로젝트에서 만든 받는 기기의 파일 목록을 선택하세요.');
  return new Set(raw.hashes);
}
// Capture the serials before mergeWorksheets replaces the local attempts.
// Either version can move the representative, but only a blank in the
// selected version can withdraw a scored error.
function omissionCandidates(existing,incoming){
  const left=new Map((existing||[]).map(w=>[w.id,w])),result=new Map();
  const ordinary=m=>m?.omitted===true&&m.choice===0&&(m.manual===undefined||m.manual===false);
  function sizeAt(sheet,n){
    const arrays=[sheet.inkPaper?.layout?.sizes,sheet.topicPicks.sizes].filter(v=>v!==undefined);
    if(!arrays.length)return;
    const size=arrays[0]?.[n-1];
    return [4,5].includes(size)&&arrays.every(v=>Array.isArray(v)&&v.length===sheet.refs.length&&v[n-1]===size)?size:0;
  }
  for(const w of incoming||[]){
    const local=left.get(w.id)||w,picks=w.topicPicks,prior=local.topicPicks;
    if(!picks?.attempt||!w.practiceRunId||!w.topicPractice||!local.topicPractice||w.numbering||
       picks.attempt!==prior?.attempt||w.practiceRunId!==local.practiceRunId)continue;
    const positions=new Set(),attempts=[];
    const sameRow=n=>{
      const row=picks.rows[n-1],other=prior.rows[n-1];
      return ordinary(row)&&ordinary(other)&&row.keys.join(',')===other.keys.join(',');
    };
    for(const sheet of local===w?[w]:[local,w]){
      const a=sheet.attempts.find(a=>a.id===picks.attempt);
      if(!a?.confirmed||a.board||a.boardPicks||a.gradedSubject)continue;
      attempts.push(a);
      for(const n of blankPositions(sheet,a))if(sameRow(n))positions.add(n);
    }
    if(!positions.size)continue;
    // A previously corrected blank is no longer in either blank set. It
    // can explain a change of representative, never a withdrawal.
    const carried=new Set();
    if(attempts.length===2){
      const [a,b]=attempts,wrong=new Set(a.wrong);
      for(const n of b.wrong){
        const choice=a.details?.[n]?.choice;
        if(!wrong.has(n)||!Number.isInteger(choice)||choice<1||choice!==b.details?.[n]?.choice||!sameRow(n))continue;
        const keys=picks.rows[n-1].keys;
        if(keys.includes(choice)||new Set(keys).size!==keys.length)continue;
        // Without size evidence only choices common to both layouts qualify.
        const size=sizeAt(local,n);
        if(size===sizeAt(w,n)&&choice<=(size??4)&&keys.every(k=>k<=(size??5)))carried.add(n);
      }
    }
    result.set(w.id,{positions,carried});
  }
  return result;
}
function mergeRecords(existing,incoming,choices,map,proofs){
  mergeEdits(existing,incoming,'archive','프로젝트',choices);
  if(incoming.studyModes)existing.studyModes=mergeStudyModes(existing.studyModes,incoming.studyModes,choices);
  if(incoming.nextPaperPreferences)existing.nextPaperPreferences=mergeNextPreferences(existing.nextPaperPreferences,incoming.nextPaperPreferences,choices);
  if(incoming.questionPreferences)existing.questionPreferences=mergeRules(existing.questionPreferences,incoming.questionPreferences,choices);
  if(incoming.answerReflections)existing.answerReflections=mergeReflections(existing.answerReflections,incoming.answerReflections,choices);
  if(incoming.bookletPreferences)existing.bookletPreferences=mergeBookletPreferences(existing.bookletPreferences,incoming.bookletPreferences,choices);
  if(incoming.verifiedBookletPairs)existing.verifiedBookletPairs=mergeBookletPairs(existing.verifiedBookletPairs,incoming.verifiedBookletPairs);
  if(incoming.officialPapers)existing.officialPapers=mergeCatalog(existing.officialPapers||[],incoming.officialPapers);
  if(incoming.libraryCards){
    const local=new Set((existing.libraryCards||[]).map(c=>c.id));
    existing.libraryCards=[...(existing.libraryCards||[]),...incoming.libraryCards.filter(c=>!local.has(c.id))];
  }
  if(incoming.bankTags)existing.bankTags=mergeTags(existing.bankTags||[],incoming.bankTags,choices);
  const byHash=new Map(),byId=new Map(existing.documents.map(d=>[d.id,d])),matches=new Map();
  for(const doc of existing.documents){if(!byHash.has(doc.hash))byHash.set(doc.hash,[]);byHash.get(doc.hash).push(doc)}
  // Resolve unsigned copies against the combined catalog before mapping either
  // device's study IDs. Two named booklets can share the very same PDF.
  function bookletLinks(documents){
    return resourceIndex({officialPapers:existing.officialPapers,documents:documents.map(d=>d.deleted?{...d,deleted:false}:d)},proofs).local;
  }
  const localLinks=bookletLinks(existing.documents),incomingLinks=bookletLinks(incoming.documents);
  for(const d of incoming.documents){
    if(byId.has(d.id)&&byId.get(d.id).hash!==d.hash)throw Error('같은 자료 ID의 원본이 서로 달라 병합을 중단했습니다.');
    const peers=byHash.get(d.hash)||[],sameId=byId.get(d.id);
    if(sameId&&sameId.practiceHash!==d.practiceHash)throw Error('창작 모의고사의 문항과 정답 정보가 다릅니다.');
    if(sameId&&d.practiceLessons)addLessons(sameId,d);
    const compatible=peers.filter(p=>{
      if(d.practicePaper||p.practicePaper)return d.id===p.id;
      if(p.officialPaperId||d.officialPaperId){
        const localPaper=p.officialPaperId||localLinks.get(p.id)?.p.id;
        const incomingPaper=d.officialPaperId||incomingLinks.get(d.id)?.p.id;
        return Boolean(localPaper&&localPaper===incomingPaper);
      }
      if(materialKind(p)!==materialKind(d)||p.subject!==d.subject)return false;
      if((p.countKnown||p.countLocked)&&(d.countKnown||d.countLocked)&&p.count!==d.count)return false;
      return !conflict(identity(p),identity(d));
    });
    const exact=d.officialPaperId&&compatible.find(p=>p.officialPaperId===d.officialPaperId);
    const local=sameId||exact||(compatible.length===1?compatible[0]:null);
    matches.set(d.id,local);map.set(d.id,local?.id||d.id);
    if(local&&d.linkEvidence?.length)local.linkEvidence=mergeEvidence(local.linkEvidence,d.linkEvidence);
    if(local&&d.officialPaperId){
      if(local.officialPaperId&&local.officialPaperId!==d.officialPaperId)throw Error('같은 PDF에 연결된 공식 책형이 달라 병합을 중단했습니다.');
      if(local.subject===d.subject&&local.count===d.count)local.officialPaperId=d.officialPaperId;
    }
  }
  const qmap=new Map(incoming.questions.map(q=>[q.id,map.get(q.doc)+'#'+q.number]));
  const remapQ=id=>{const i=id.lastIndexOf('#');return qmap.get(id)||(i>0&&map.has(id.slice(0,i))?map.get(id.slice(0,i))+id.slice(i):id)};
  if(incoming.outputLog)existing.outputLog=mergeOutputs(existing.outputLog,incoming.outputLog.map(e=>({
    ...e,...(e.questions?{questions:e.questions.map(remapQ)}:{}),...(e.sourceKeys?{sourceKeys:e.sourceKeys.map(remapQ)}:{})
  })),choices);
  mergePaperStudy(existing,incoming,map,choices);
  mergeCollections(existing,incoming,map,choices);
  const candidates=omissionCandidates(existing.worksheets,incoming.worksheets);
  if(incoming.worksheets)existing.worksheets=mergeWorksheets(existing.worksheets||[],incoming.worksheets,map,choices);
  if(incoming.studyNotes){
    const notes=new Map((existing.studyNotes||[]).map(n=>[n.id,n]));
    for(const n of incoming.studyNotes){
      const previous=notes.get(n.id);
      notes.set(n.id,versioned(previous,{...n,questionIds:n.questionIds.map(remapQ)},'개념노트 '+n.title,choices));
    }
    existing.studyNotes=[...notes.values()];
  }
  const priorTrash=new Set((existing.removedMistakes||[]).flatMap(b=>b.events.map(attemptKey)));
  const priorActive=new Set(existing.events.map(attemptKey));
  function add(target,values){const ids=new Set(target.map(a=>a.id));for(const item of values)if(!ids.has(item.id)){ids.add(item.id);target.push(item)}}
  function mapEvent(e){return {...e,q:qmap.get(e.q)||e.q}}
  for(const d of incoming.documents){
    const mapped={...d};
    if(d.answerId)mapped.answerId=map.get(d.answerId)||d.answerId;
    for(const k of ['answerIds','solutionIds'])if(Array.isArray(d[k]))mapped[k]=d[k].map(id=>map.get(id)||id);
    const prev=matches.get(d.id);
    if(prev)mergeEdits(prev,mapped,'documents',prev.title||'자료',choices);else existing.documents.push(mapped);
  }
  const sessions=new Map(existing.sessions.map(a=>[a.id,a]));
  for(const a of incoming.sessions){
    const prior=sessions.get(a.id);
    if(prior&&prior.doc!==map.get(a.doc))throw Error('풀이 회차 ID가 충돌해 병합을 중단했습니다.');
    if(!prior||!a.grading)continue;
    const grade=prior.grading,next=a.grading;
    prior.grading=versioned(grade,next,'시험지 채점 '+(byId.get(prior.doc)?.title||prior.doc),choices);
    if(prior.grading.confirmed&&a.solvedAt)prior.solvedAt=a.solvedAt;
  }
  add(existing.sessions,incoming.sessions.map(a=>({...a,doc:map.get(a.doc)})));
  const localQuestions=new Map(existing.questions.map(q=>[q.id,q]));
  for(const q of incoming.questions){
    const mapped={...q,id:qmap.get(q.id),doc:map.get(q.doc),...(q.solution?{solution:{...q.solution,doc:map.get(q.solution.doc)||q.solution.doc}}:{})};
    const prev=localQuestions.get(mapped.id);
    if(prev)mergeEdits(prev,mapped,'questions',(byId.get(prev.doc)?.title||'시험지')+' '+q.number+'번',choices);else existing.questions.push(mapped);
  }
  existing.books=mergeBooks(existing.books,incoming.books);
  add(existing.reviews,incoming.reviews.map(r=>({...r,q:qmap.get(r.q)})));
  const activeGrades=new Map(existing.sessions.filter(a=>a.grading).map(a=>[a.id,new Set(a.grading.wrong)]));
  const sheetReviews=new Map();
  const affected=new Map(),reviewOwners=new Map(),sourceOwners=new Map(),eventIds=new Set();
  const collision=()=>{throw Error('문제지 채점과 복습의 원본 연결이 달라 병합을 중단했습니다.')};
  for(const w of existing.worksheets||[])for(const a of w.attempts){
    const groups=new Map();
    const unresolved=worksheetDoubts(w,a);
    const candidate=candidates.get(w.id),serials=candidate?.positions,positions=new Map(),wrongNumbers=new Set(a.wrong);
    const blanks=serials&&a.confirmed&&!a.board&&!a.boardPicks&&!a.gradedSubject&&
      w.topicPicks?.attempt===a.id&&blankPositions(w,a);
    if(blanks){
      for(const n of serials){
        const choice=a.details?.[n]?.choice;
        const corrected=choice>0&&choice<=5&&wrongNumbers.has(n)&&!w.topicPicks.rows[n-1].keys.includes(choice);
        if(!blanks.has(n)&&!corrected)continue;
        const r=w.refs[n-1],q=r.doc+'#'+r.number;
        positions.set(q,{attempt:a.id,q});
      }
      if(positions.size)affected.set(a.id,{sheet:w.id,positions});
    }
    for(const [i,r] of w.refs.entries()){
      if(!covers(w,a,i+1))continue;
      // Even an omitted first position owns the document's source session.
      if(!groups.has(r.doc))groups.set(r.doc,{session:a.id+'/source-'+i,wrong:new Set()});
      const group=groups.get(r.doc),q=r.doc+'#'+r.number,id=a.id+'/q'+(i+1);
      const wrong=wrongNumbers.has(i+1);
      const owner=positions.get(q);
      if(owner){
        reviewOwners.set(id,owner);
        sourceOwners.set(group.session,{sheet:w.id,doc:r.doc,positions});
        eventIds.add(group.session+'#'+r.number);
        if(serials.has(i+1)&&blanks.has(i+1))continue;
        const row=w.topicPicks.rows[i];
        if(row.manual||row.omitted&&!serials.has(i+1)&&!candidate.carried.has(i+1))owner.ambiguous=true;
        // Match markWorksheet's last error or first valid appearance.
        if(!owner.id||wrong)owner.id=id;
      }
      if(wrong)group.wrong.add(r.number);
      sheetReviews.set(id,wrong?'오답':a.confirmed&&!unresolved.has(q)?'정답':'');
    }
    for(const g of groups.values())activeGrades.set(g.session,g.wrong);
  }
  if(affected.size){
    for(const w of existing.worksheets)for(const a of w.attempts)
      if(affected.has(a.id)&&affected.get(a.id).sheet!==w.id)collision();
    // Check both inputs, including IDs hidden by add()'s first-wins merge.
    for(const archive of [existing,incoming]){
      for(const session of archive.sessions){
        const owner=sourceOwners.get(session.id);
        if(owner&&(owner.doc!==(archive===incoming?map.get(session.doc):session.doc)||
           session.worksheetId!==undefined&&session.worksheetId!==owner.sheet||
           session.kind!==undefined&&session.kind!=='worksheet'))collision();
      }
      function checkEvent(e){
        const q=archive===incoming?remapQ(e.q):e.q,owner=sourceOwners.get(e.session);
        const expected=owner&&owner.doc+'#'+e.number;
        if(!eventIds.has(e.id)&&!owner?.positions.has(q)&&!owner?.positions.has(expected))return;
        if(!owner||!Number.isInteger(e.number)||q!==expected||e.id!==e.session+'#'+e.number)collision();
      }
      archive.events.forEach(checkEvent);
      for(const batch of archive.removedMistakes||[])batch.events.forEach(checkEvent);
    }
  }
  function activeGrade(e){
    return !activeGrades.has(e.session)||activeGrades.get(e.session).has(e.number);
  }
  add(existing.events,incoming.events.map(mapEvent).filter(e=>!priorTrash.has(attemptKey(e))));
  existing.events=existing.events.filter(activeGrade);
  const allReviews=new Map([...existing.reviews,...incoming.reviews.map(r=>({...r,q:remapQ(r.q)}))].filter(r=>{
    const owner=reviewOwners.get(r.id);
    if(owner&&(owner.attempt!==r.worksheetAttempt||owner.q!==r.q))collision();
    if(!owner&&affected.get(r.worksheetAttempt)?.positions.has(r.q)&&sheetReviews.has(r.id))collision();
    if(owner&&!sheetReviews.has(r.id))return false;
    return !r.worksheetAttempt||sheetReviews.get(r.id)===r.outcome;
  }).map(r=>[r.id,r]));
  // Never discard a surviving grade just because another serial was expected.
  for(const [id,owner] of reviewOwners){
    if(!owner.ambiguous&&owner.id&&owner.id!==id&&allReviews.has(owner.id))allReviews.delete(id);
  }
  existing.reviews=[...allReviews.values()];
  const batches=existing.removedMistakes??=[],known=new Set(batches.flatMap(b=>b.events.map(attemptKey)));
  for(const b of incoming.removedMistakes||[]){
    const events=b.events.map(mapEvent).filter(e=>!known.has(attemptKey(e))&&!priorActive.has(attemptKey(e)));
    if(events.length){events.forEach(e=>known.add(attemptKey(e)));const same=batches.find(x=>x.id===b.id);if(same)same.events.push(...events);else batches.push({...b,events})}
  }
  if(incoming.mistakeChanges||existing.mistakeChanges){
    const changes=existing.mistakeChanges??={},events=new Map();
    for(const e of [...existing.events,...incoming.events.map(mapEvent),...batches.flatMap(b=>b.events),...(incoming.removedMistakes||[]).flatMap(b=>b.events.map(mapEvent))])events.set(attemptKey(e),e);
    for(const [key,item] of Object.entries(incoming.mistakeChanges||{})){
      const [id,q,instance]=JSON.parse(key),mapped=JSON.stringify([id,remapQ(q),instance]),a=changes[mapped];
      changes[mapped]=a?.state==='purged'?a:item.state==='purged'?item:versioned(a,item,'오답 휴지통 '+(events.get(mapped)?.number||'')+'번',choices);
    }
    existing.events=existing.events.filter(e=>!changes[attemptKey(e)]||changes[attemptKey(e)].state==='active');
    const active=new Set(existing.events.map(e=>e.id));
    for(const batch of batches)batch.events=batch.events.filter(e=>!changes[attemptKey(e)]||changes[attemptKey(e)].state==='trash'&&changes[attemptKey(e)].batch===batch.id);
    const held=new Set(batches.flatMap(b=>b.events.map(attemptKey))),byBatch=new Map(batches.map(b=>[b.id,b]));
    for(const [key,c] of Object.entries(changes)){
      const e=events.get(key);if(!e)continue;
      if(c.state==='active'&&!active.has(e.id)&&activeGrade(e)){existing.events.push(e);active.add(e.id)}
      if(c.state==='trash'&&!held.has(key)){
        let b=byBatch.get(c.batch);if(!b){b={id:c.batch,date:c.date,events:[]};batches.push(b);byBatch.set(b.id,b)}
        b.events.push(e);held.add(key);
      }
    }
    existing.removedMistakes=batches.filter(b=>b.events.length);
  }
  existing.examTypes=[...new Set([...existing.examTypes,...incoming.examTypes])];
  existing.inventoryMarks={...incoming.inventoryMarks,...existing.inventoryMarks};
  mergeRetirements(existing,incoming,map,proofs);
  const purged=(incoming.purgedAttempts||[]).map(raw=>{try{const [id,q,instance]=JSON.parse(raw);return JSON.stringify([id,qmap.get(q)||q,instance])}catch{return raw}});
  reconcileRemovedRounds(existing,incoming.removedPaperRounds);
  return validate(reconcilePurged(existing,purged));
}
const stage='restore:blob:';
export async function cleanRestoreStage(){
  await transaction(['meta','files'],'readwrite',({meta,files},read)=>read(meta.get(activeJobKey),job=>{
    if(job)return;
    clearRepairs(meta);
    const range=IDBKeyRange.bound(stage,stage+'\uffff');
    read(meta.getAllKeys(range),keys=>{if(!keys.length)return;read(meta.get('archive'),s=>{
      const used=new Set(archiveHashes(s||initial()));
      for(const key of keys){const hash=key.slice(stage.length);if(!used.has(hash))files.delete(hash);meta.delete(key)}
    })});
  }));
}
const activeJobKey='bulk:active';
// Ungraded and pre-grading archives need no conversion. A recorded paper
// grade has always carried its own total, marks and revision, even before
// parents or △ existed. The document count may have since been corrected.
function checkPaperGrades(sessions){
  const number=n=>Number.isInteger(n)&&n>=1&&n<=300;
  const detail=([key,m])=>number(+key)&&String(+key)===key&&answerStates.includes(m?.state)&&
    Number.isInteger(m.choice)&&m.choice>=0&&m.choice<=10&&(m.uncertain===undefined||typeof m.uncertain==='boolean');
  for(const {grading:g} of sessions){
    if(g===undefined)continue;
    if(!g||!number(g.total)||typeof g.confirmed!=='boolean'||typeof g.revision!=='string'||!g.revision||
      g.parents!==undefined&&!Array.isArray(g.parents)||!Array.isArray(g.wrong)||g.wrong.some(n=>!number(n)||n>g.total)||
      new Set(g.wrong).size!==g.wrong.length||!g.details||typeof g.details!=='object'||Array.isArray(g.details)||
      !Object.entries(g.details).every(detail))
      throw Error('백업의 시험지 채점 기록이 불완전합니다. 원본 백업을 확인하세요.');
  }
}
export async function restore(file,{merge=false,fetchMissing=null,expectedMetadata=null,choices=null,interactive=true,onProgress=()=>{}}={}){
  return exclusive(async()=>{
    // Normal answers and grades do not take the bulk lock. Cover changes
    // during ZIP reads and confirmation as well as file staging.
    const before=await transaction(['meta'],'readonly',({meta},read,done)=>{
      read(meta.get(activeJobKey),job=>{if(job)throw Error('자료 가져오기 화면에서 현재 작업을 마친 후 백업을 복원하세요.')});
      const snapshot={};read(meta.get('archive'),raw=>{
        const s=raw||initial();
        snapshot.archive=JSON.stringify(s);
        snapshot.used=new Set(archiveHashes(s));
      });
      read(meta.get(revisionKey),revision=>{snapshot.revision=revision});done(snapshot);
    });
    await cleanRestoreStage();
    const members=await openZip(file),map=new Map(members.map(e=>[e.path,e]));
    if(map.size!==members.length)throw Error('중복된 백업 경로가 있습니다.');
    const read=async key=>{if(!map.has(key))throw Error('전체 백업 파일이 아닙니다. PDF 묶음은 자료 가져오기에서 선택하세요.');return map.get(key).blob('application/octet-stream')};
    const manifest=JSON.parse(await (await read('manifest.json')).text()),meta=await read('archive.json');
    const delta=manifest.format==='yu-study-delta';
    if(expectedMetadata&&(!delta||manifest.metadataHash!==expectedMetadata))throw Error('Drive 학습 기록 체크섬이 일치하지 않습니다.');
    if((!delta&&manifest.format!=='yu-study')||manifest.version!==1||await hash(meta)!==manifest.metadataHash)throw Error('백업 형식 또는 체크섬 오류');
    if(delta&&!merge)throw Error('변경분 ZIP은 설정의 ‘백업 병합’으로 여세요.');
    if((manifest.project||'default')!==projectId)throw Error('다른 학습 프로젝트의 백업입니다. 먼저 해당 프로젝트로 전환하세요.');
    const incoming=validate(JSON.parse(await meta.text())),keys=archiveHashes(incoming),expected=new Set(manifest.files);
    checkPaperGrades(incoming.sessions);
    const pencil=incoming.pencil;checkPencilBackup(pencil);
    await verifyBrushPages(pencil?.rows);
    delete incoming.pencil;
    const recall=incoming.recall;validateDeck(recall);delete incoming.recall;
    for(const d of incoming.documents)if(d.practicePaper&&await hash(new Blob([JSON.stringify(d.practicePaper)]))!==d.practiceHash)
      throw Error('창작 모의고사의 문항 또는 정답 확인 번호가 맞지 않습니다.');
    for(const d of incoming.documents)if(d.practiceLessons&&await hash(new Blob([JSON.stringify(d.practiceLessons)]))!==d.lessonHash)
      throw Error('창작 모의고사 해설 확인 번호가 맞지 않습니다.');
    const questionAssets=new Map((incoming.officialPapers||[]).map(p=>[p.contentHash,p]));
    const evidenceAssets=new Set((incoming.officialPapers||[]).map(p=>p.officialEvidenceHash).filter(Boolean));
    const viewer=incoming.viewer,studyRows=verifyStudyRows(incoming.studyLog);delete incoming.viewer;delete incoming.studyLog;
    if(!Array.isArray(manifest.files)||expected.size!==keys.length||manifest.files.length!==keys.length||keys.some(k=>!expected.has(k)))throw Error('파일 목록 불일치');
    const supplied=new Set(delta?manifest.included:keys);
    if(delta&&(!Array.isArray(manifest.included)||supplied.size!==manifest.included.length)||[...supplied].some(k=>!expected.has(k)||!map.has('files/'+k))||map.size!==supplied.size+2)throw Error('동봉된 파일 목록이 ZIP 내용과 다릅니다.');
    const local=delta?new Set((await inventory()).hashes):new Set(),missing=keys.filter(k=>!supplied.has(k)&&!local.has(k));
    if(missing.length&&!fetchMissing)throw Error('받는 기기에 원본 파일 '+missing.length+'개가 더 필요합니다. 이 기기의 파일 목록으로 변경분 ZIP을 다시 만드세요.');
    if(interactive&&!confirm('PDF '+incoming.documents.length+'건과 오답 이력 '+incoming.events.length+'건을 '+(merge?'기존 자료에 병합할까요?':'복원하여 현재 자료를 교체할까요? 현재 자료를 유지하려면 취소하고 ‘백업 병합’을 선택하세요.')))return false;
    if(!interactive&&!merge)throw Error('전체 교체 복원에는 확인이 필요합니다.');
    let committed=false;
    try{
      const repairs=await prepareFiles({keys,supplied,map,fetchMissing,used:before.used,stage,
        questionAssets,evidenceAssets,onProgress,batchSize:onPad&&!delta?8:1});
      const proofs=merge?await (await import('./resource-store.js')).proofKeys():undefined;
      const forgotten=[];
      await transaction(['meta','files','studyLog'],'readwrite',({meta,files,studyLog},read)=>read(meta.get('archive'),raw=>{
        const current=raw||initial();
        read(meta.get(activeJobKey),job=>{if(job)throw Error('가져오기 작업이 시작되어 복원을 중단했습니다.')});
        read(meta.get(revisionKey),revision=>{if(revision!==before.revision)throw Error('복원 중 학습 기록이 변경되었습니다. 다시 시도해 주세요.')});
        if(JSON.stringify(current)!==before.archive)throw Error('복원 중 다른 창에서 자료가 바뀌었습니다. 다시 시도해 주세요.');
        const remap=new Map(incoming.documents.map(d=>[d.id,d.id]));
        if(merge&&incoming.removedPaperRounds?.length){
          const ids=new Map(current.sessions.map(a=>[a.id,a.doc]));
          for(const row of incoming.removedPaperRounds)if(ids.has(row.id))forgotten.push({...row,doc:ids.get(row.id)});
        }
        // mergeRecords mutates current. Keep the prior IDs to check only
        // newly adopted worksheets against drafts already on this device.
        const priorSheets=merge&&incoming.worksheets?.some(w=>w.practiceRunId)
          ?new Set(current.worksheets?.map(w=>w.id)):null;
        const next=merge?mergeRecords(current,incoming,choices,remap,proofs):reconcilePurged(incoming,current.purgedAttempts);
        restorePencil(meta,read,next,pencil,merge,remap,priorSheets);
        for(const r of next.removedPaperRounds||[])eraseRoundInk(meta,r);
        if(merge&&recall)read(meta.get(recallKey),v=>meta.put(mergeRecall(v,recall,remap,choices),recallKey));
        if(!merge){
          if(recall)meta.put({...recall,revision:crypto.randomUUID()},recallKey);
          else meta.delete(recallKey);
          clearRecallPractice(meta);
        }
        if(merge)for(const h of reconcileTrainingRemovals(next,incoming))files.delete(h);
        if(!merge){
          clearRecommendationHistory(meta);
          meta.delete('drive:sync-state');
          const keep=new Set(keys);meta.delete('library:recent');for(const d of current.documents)meta.delete('reader:'+d.id);
          for(const key of archiveHashes(current))if(!keep.has(key))files.delete(key);
          for(const d of current.documents)if(d.externalRegions)meta.delete(externalKey(d));
        }
        if(viewer){
          const hashForId=new Map(next.documents.map(d=>[d.id,d.hash]));
          for(const p of Array.isArray(viewer.positions)?viewer.positions:[]){
            const id=remap.get(p?.id);if(!id||hashForId.get(id)!==p.hash||!Number.isInteger(p.page)||p.page<1||![1,1.5,2].includes(p.zoom))continue;
            const value={id,hash:p.hash,page:p.page,zoom:p.zoom,x:Math.max(0,+p.x||0),y:Math.max(0,+p.y||0),windowY:Math.max(0,+p.windowY||0),
              ...(Number.isFinite(p.inkZoom)&&p.inkZoom>1&&p.inkZoom<=3.5?{inkZoom:p.inkZoom}:{}),
              ...(Number.isSafeInteger(p.pageWidth)&&p.pageWidth>0?{pageWidth:p.pageWidth}:{})};
            if(merge)read(meta.getKey('reader:'+id),key=>{if(!key)meta.put(value,'reader:'+id)});else meta.put(value,'reader:'+id);
          }
          if(Array.isArray(viewer.recent))read(meta.get('library:recent'),previous=>{
            const rows=viewer.recent.filter(r=>remap.get(r?.id)&&typeof r.time==='string').map(r=>({id:remap.get(r.id),anchor:remap.get(r.anchor)||remap.get(r.id),time:r.time}));
            const unique=new Set();meta.put([...(merge?previous||[]:[]),...rows].sort((a,b)=>b.time.localeCompare(a.time)).filter(r=>!unique.has(r.anchor)&&unique.add(r.anchor)).slice(0,60),'library:recent');
          });
        }
        for(const k of keys)meta.delete(stage+k);
        reconcilePaperCounts(next);
        commitRepairs(repairs,next,meta,files,read);
        restoreStudy(studyLog,read,next,incoming,studyRows,merge,remap,()=>{meta.put(crypto.randomUUID(),revisionKey);meta.put(next,'archive')});
      }));
      committed=true;
      if(!merge)paperDrafts.clear();
      if(forgotten.length)await (await import('./round-store.js')).forgetRoundState(forgotten);
      return true;
    }finally{if(!committed)await cleanRestoreStage()}
  });
}
