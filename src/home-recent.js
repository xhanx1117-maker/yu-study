import {sheetPosition} from './session-format.js';
import {isCourtExam} from './library-labels.js';
import {outputBlocked,recentOutputs} from './output-log.js';

// Filter the Home shortcuts only. Hidden records must remain in history,
// grading, backups and the library's hidden-items view.
export function homeSources(s,views=[],clearedThrough=''){
  const papers=new Map((s.officialPapers||[]).map(p=>[p.id,p]));
  const blocked=new Set((s.libraryCards||[]).filter(c=>c.deleted||c.libraryHidden||c.excluded).map(c=>c.id));
  const visiblePapers=new Set();
  const docs=s.documents.filter(d=>{
    if(d.deleted||d.libraryHidden||isCourtExam(d,papers.get(d.officialPaperId))){
      blocked.add(d.id);
      if(d.officialPaperId)blocked.add(d.officialPaperId);
      return false;
    }
    if(d.officialPaperId)visiblePapers.add(d.officialPaperId);
    return true;
  });
  // Another valid copy can share the catalogue ID with a trashed PDF.
  for(const id of visiblePapers)blocked.delete(id);
  const allowedViews=(views||[]).filter(v=>!blocked.has(v.id)&&!blocked.has(v.anchor));
  const sheetById=new Map((s.worksheets||[]).map(w=>[w.id,w]));
  const outputs=recentOutputs((s.outputLog||[]).filter(e=>!outputBlocked(e,blocked,sheetById)),clearedThrough);
  return {docs,views:allowedViews,outputs};
}

// A mixed worksheet uses printed positions, not original question numbers.
export function worksheetHistory(sheet,docs){
  const positions=sheet.refs.map((r,i)=>sheetPosition(sheet,i+1)?.subject||docs.get(r.doc)?.subject),totals=new Map();
  for(const sub of positions)totals.set(sub,(totals.get(sub)||0)+1);
  const counts=new Map();
  return sheet.attempts.map(a=>{
    const subjects=a.gradedSubject?[a.gradedSubject]:[...totals.keys()];
    const number=(counts.get(a.gradedSubject)||0)+1;
    counts.set(a.gradedSubject,number);
    const score=(n,misses)=>a.confirmed?(n-misses)+' / '+n:a.board?'이어 풀기 · '+n+'문항':'부분 채점 · 오답 '+misses+'개';
    const scores=new Map(),subjectFlags=new Map();
    if(subjects.length>1){
      const wrong=new Map();
      for(const n of a.wrong){
        const sub=positions[n-1];wrong.set(sub,(wrong.get(sub)||0)+1);
      }
      for(const n of a.uncertain||[]){
        const sub=positions[n-1];subjectFlags.set(sub,(subjectFlags.get(sub)||0)+1);
      }
      for(const [sub,total] of totals)scores.set(sub,score(total,wrong.get(sub)||0));
    }
    return {sheet:sheet.id,attempt:a.id,...(a.minutes?{minutes:a.minutes,timed:Boolean(a.confirmed&&sheet.numbering&&sheet.refs.length===25*totals.size)}:{}),number,flags:a.uncertain?.length||0,subjectFlags,date:a.confirmedAt||a.updated,subjects,title:sheet.title+(a.gradedSubject?' · '+a.gradedSubject:''),score:score(a.gradedSubject?totals.get(a.gradedSubject):positions.length,a.wrong.length),scores};
  });
}
