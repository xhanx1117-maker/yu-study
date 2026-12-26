import {analysisArchive} from './analysis-policy.js';
import {studyDay,occurrenceId} from './study-events.js';
import {examName} from './study-report.js';
import {notebookIndex} from './notebook-model.js';
import {scopedWrongRows} from './study-coach.js';
import {reviewQueue,reviewEvidence} from './review-plan.js';
import {performanceIndex,performanceGroups,scopedMastery,inScope,serializeAttempt,mastery,round1,targetMap,markSummary,reviewComparison} from './performance.js';
import {previousRange} from './diagnosis-model.js';

// Compare identity sets as well as counts. Dates and subject labels may have
// been edited since registration. A missing row never authorizes restoration.
export function compareLog(s,log,active){
  const original=log.filter(r=>r.kind==='wrong'),past=new Map(original.map(r=>[r.q,r]));
  const current=new Map(active.map(row=>[row.id,row]));
  const seen=new Set(original.map(r=>r.id)),live=new Set(active.flatMap(row=>row.events.map(occurrenceId)));
  const docs=new Map(s.documents.map(d=>[d.id,d])),questions=new Set(s.questions.map(q=>q.id));
  const trashed=new Set((s.removedMistakes||[]).flatMap(b=>b.events.map(occurrenceId)));
  const purged=new Set();
  for(const key of s.purgedAttempts||[]){
    try{
      const [id,q,ref]=JSON.parse(key);
      if(id&&q&&ref){purged.add('wrong:'+ref);purged.add('legacy:'+JSON.stringify([id,ref]))}
    }catch{/* Unrecognized early archive key. Do not infer deletion. */}
  }
  const activeEvents=new Map(s.events.map(e=>[occurrenceId(e),e]));
  function reason(r){
    if(trashed.has(r.id))return '오답 휴지통';
    if(purged.has(r.id))return '오답 삭제 이력 확인';
    const d=docs.get(r.doc);
    if(!d)return '현재 원본 연결 없음';
    if(d.deleted)return '원본 휴지통';
    if(d.subject!==r.subject)return '과목 변경';
    if(!questions.has(r.q))return '현재 문항 연결 없음';
    if(activeEvents.has(r.id)&&studyDay(activeEvents.get(r.id).date)!==r.day)return '등록일과 현재 풀이일 차이';
    return '현재 오답 이력과 연결 확인 필요';
  }
  const logOnly=original.filter(r=>!live.has(r.id)).map(r=>({id:r.q,day:r.day,subject:r.subject,
    exam:examName(r),number:r.number,reason:reason(r)}));
  const notebookOnly=active.flatMap(row=>row.events.filter(e=>!seen.has(occurrenceId(e))).map(e=>({
    id:row.id,day:studyDay(e.date),subject:row.doc.subject,number:row.question.number,reason:'같은 기간의 학습 기록에 이력 없음'})));
  const missingIds=[...past.keys()].filter(id=>!current.has(id));
  const extraIds=[...current.keys()].filter(id=>!past.has(id));
  const reasons={};
  for(const item of [...logOnly,...notebookOnly])reasons[item.reason]=(reasons[item.reason]||0)+1;
  return {historical:past.size,active:current.size,logOccurrences:original.length,activeOccurrences:live.size,
    matched:!missingIds.length&&!extraIds.length&&!logOnly.length&&!notebookOnly.length,missingIds,extraIds,logOnly,notebookOnly,reasons};
}
export function auditNote(report){
  const a=report;
  const base='학습기록 '+a.historical+'문항 · 현재 오답노트 '+a.active+'문항';
  return base+(a.matched?' · 일치':' · '+Object.entries(a.reasons).map(([name,n])=>name+' '+n+'건').join(' / '));
}
export function auditRows(s,log,subject,range){
  return compareLog(s,log,scopedWrongRows(notebookIndex(s).rows,subject,range));
}
export function allocation(mastered,count=15){
  const output=[];
  for(const sub of new Set(mastered.map(t=>t.subject))){
    const groups=mastered.filter(t=>t.subject===sub&&t.theme&&t.priority>0).slice(0,6).map(t=>({
      subject:t.subject,theme:t.theme,title:t.title,sample:t.first,planned:0,weight:t.priority}));
    if(!groups.length)continue;
    for(let i=0;i<count;i++){
      const best=groups.reduce((a,b)=>a.weight/(a.planned+1)>=b.weight/(b.planned+1)?a:b);
      best.planned++;
    }
    output.push(...groups.filter(t=>t.planned));
  }
  return output;
}
export function learningReport(s,resources,subject,range,targets){
  s=analysisArchive(s);
  const index=performanceIndex(s,resources),[from,to]=range;
  const scope={subject,from,to};
  const rows=index.attempts.filter(a=>inScope(a,scope));
  const byTheme=scopedMastery(index,s,scope);
  const prev=previousRange(from,to);
  const old=prev?mastery(index.attempts.filter(a=>inScope(a,{subject,from:prev[0],to:prev[1]})),index.catalog):[];
  const previous=new Map(old.map(t=>[t.theme,t])),changes=[];
  for(const topic of byTheme){
    const before=previous.get(topic.theme);
    if(!topic.theme||!before||topic.first<5||before.first<5)continue;
    changes.push({subject:topic.subject,title:topic.title,theme:topic.theme,prior:before.freshAccuracy,current:topic.freshAccuracy,
      change:round1(topic.freshAccuracy-before.freshAccuracy),priorCount:before.first,currentCount:topic.first});
  }
  const active=[];
  for(const row of notebookIndex(s,{resources}).rows){
    if(subject&&row.doc.subject!==subject)continue;
    const events=row.events.filter(e=>studyDay(e.date)&&studyDay(e.date)<=to);
    const latest=events.reduce((day,e)=>!day||Date.parse(e.date)>Date.parse(day)?e.date:day,'');
    if(latest)active.push({...row,events,latest,count:events.length});
  }
  const allReviews=reviewQueue(active,reviewEvidence(s,active),to,{includePaused:true,archive:s}).map(r=>({
    id:r.row.id,subject:r.row.doc.subject,stage:r.stage,streak:r.streak,lastWrong:r.lastWrong,lastReview:r.lastReview,next:r.paused?null:r.due,
    paused:r.paused,overdue:r.paused?null:Math.max(0,r.late)}));
  // No IDs, prompts or individual annotations outside the selected period.
  const backlog=allReviews.filter(r=>r.overdue>=14);
  const reviews=allReviews.filter(r=>!from||r.lastWrong>=from);
  const manualReview=[];
  const included=new Set(active.map(r=>r.id));
  for(const r of s.reviews||[]){
    const day=studyDay(r.date);
    if(!day||r.worksheetAttempt||!included.has(r.q)||from&&day<from||day>to)continue;
    if(r.status||r.outcome)manualReview.push({id:r.q,day,status:r.status||null,outcome:r.outcome||null});
  }
  targets=targetMap(targets);
  return {
    basis:'한국 날짜 기준 확정 채점만 집계. 미표시 정답의 확신은 미확인. 최초는 확인한 첫 채점이며 중복 인쇄와 재풀이는 분리. 주 유형만 정답률에 포함.',
    attempts:rows.map(serializeAttempt),recent5:performanceGroups(rows,{},5,targets),recent10:performanceGroups(rows,{},10,targets),
    marks:markSummary(rows),paired:reviewComparison(rows),pairedBasis:'기간 내 동일 문항 첫·마지막 확정 채점. 같은 회차의 중복은 오답과 △를 우선해 한 번으로 계산. 복습 화면의 자기 평가는 별도.',
    manualReview,topics:byTheme,previousPeriod:prev?{from:prev[0],to:prev[1],changes}:null,
    reviews,overdue14:reviews.filter(r=>r.overdue>=14).map(r=>r.id),
    overdueAtEnd:{days:14,total:backlog.length,bySubject:Object.fromEntries([...new Set(backlog.map(t=>t.subject))]
      .map(name=>[name,backlog.filter(t=>t.subject===name).length])),basis:'선택 종료일까지 누적한 미복습 중 예정일이 14일 이상 지난 건수. 기간 밖 오답은 수만 포함.'},
    suggestedPractice:allocation(byTheme),suggestedBasis:'과목당 15문항의 연습용 제안. 보유 미풀이 수와 별개이며 판단 보류 유형은 확인용.'
  };
}
