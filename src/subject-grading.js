import {sheetPosition,sessionFormats} from './session-format.js';

// Keep printed serials stable across tabs, backups and review links.
// An absent gradedSubject denotes an original whole-sheet attempt.
export const languagePair=w=>w?.numbering==='subjects-3-v1';
export const pairSubjects=sessionFormats.find(languagePair).subjects;
export const covers=(w,a,n)=>!a?.gradedSubject||a.gradedSubject===sheetPosition(w,n)?.subject;
export const gradeCount=(w,a)=>a?.gradedSubject?w.refs.length/2:w.refs.length;
export function validScope(w,a){
  if(a.gradedSubject===undefined)return true;
  return languagePair(w)&&pairSubjects.includes(a.gradedSubject)&&
    [...a.wrong,...(a.uncertain||[]),...Object.keys(a.details||{}).map(Number)].every(n=>covers(w,a,n))&&
    Object.keys(a.minutes||{}).every(name=>name===a.gradedSubject);
}
export function latestGrade(w,subject){
  return w.attempts.findLast(a=>!a.gradedSubject||a.gradedSubject===subject);
}
export function pendingSubject(w){
  if(languagePair(w))return pairSubjects.find(name=>!latestGrade(w,name)?.confirmed);
}
export function subjectStatus(w,name){
  const a=latestGrade(w,name);
  if(!a?.confirmed)return a?'채점 중':'미채점';
  const misses=a.wrong.filter(n=>sheetPosition(w,n).subject===name).length;
  return Math.round(1000*(1-misses/(w.refs.length/2)))/10+'점';
}
// No marks cannot distinguish a real perfect score from an unattempted
// subject. Only the learner can explicitly release the blank side.
export function blankSubject(w,a){
  if(!languagePair(w)||!a?.confirmed||a.gradedSubject)return;
  const marked=pairSubjects.filter(name=>validScope(w,{...a,gradedSubject:name}));
  if(marked.length===1)return pairSubjects.find(name=>name!==marked[0]);
}
export function pairStatus(w){
  return pairSubjects.map(name=>name+' '+subjectStatus(w,name)).join(' · ');
}
