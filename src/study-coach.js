import {validDay,studyDay} from './study-events.js';

export const coachKinds={review:'오늘의 복습',weakness:'약점 보완 문항',paper:'추천 시험지',checklist:'학습 체크리스트'};
export const coachPaperRef=(d,p)=>p?.id||JSON.stringify([d.hash,d.subject,d.year||'',d.exam||'',d.form||'',d.count]);

// Keep free-form advice separate from recorded answers, scores and exclusions.
export function dueCoachTasks(s,today){
  return (s.studyNotes||[]).filter(n=>n.kind==='reviewPlan'&&!n.hiddenAt&&n.coach&&!n.coach.completedAt&&n.coach.day<=today)
    .sort((a,b)=>b.coach.day.localeCompare(a.coach.day));
}

const text=(v,limit)=>typeof v==='string'&&v.trim().length>0&&v.length<=limit;
export function validCoachTask(c){
  return c&&Object.hasOwn(coachKinds,c.type)&&validDay(c.day)&&
    (c.type==='paper'?text(c.paperRef,300):!c.paperRef)&&(!c.completedAt||typeof c.completedAt==='string'&&Number.isFinite(Date.parse(c.completedAt)));
}
export function scopedWrongRows(rows,subject,[from,to]){
  return rows.flatMap(row=>{
    if(subject&&row.doc.subject!==subject)return [];
    const events=row.events.filter(e=>{
      const day=studyDay(e.date);
      return day&&(!from||day>=from)&&day<=to;
    });
    return events.length?[{...row,events}]:[];
  });
}
export function coachQuestion(row,source,archive,notes,answer,annotations){
  const q=row.question;
  const recorded=row.events.map(e=>{
    const a=archive.get(e.session),mark=a?.grading?.details?.[q.number]||annotations?.get(e.session+'#'+q.number);
    return {date:e.date,session:e.session,kind:a?.kind||'paper',
      ...(a?.solvedAt?{completedAt:a.solvedAt}:{}),...(a?.grading?{fullyGraded:a.grading.confirmed===true}:{}),
      ...(mark?.choice?{chosenOption:mark.choice}:{}),...(mark?.reason?{recordedReason:mark.reason}:{})};
  });
  const parts=source?.parts||[];
  return {id:row.id,officialId:source?.officialId||null,paperId:row.doc.id,title:row.doc.title,year:row.doc.year||'',subject:row.doc.subject,form:source?.form||row.doc.form||'',number:q.number,
    ...(parts.length?{passage:parts[0],stem:parts[1],given:parts[2],options:parts.slice(3).flatMap((t,i)=>t?[{number:i+1,text:t}]:[])}:{originalText:source?.text||''}),
    originalRequired:!parts.length||Boolean(source.originalRequired),answer:answer.answer||null,answerStatus:answer.status||'미확인',answerSource:answer.source||'',
    explanations:notes.map(n=>({title:n.title,body:n.body,options:n.options||[],sources:n.sources||[],...(n.origin?{origin:n.origin}:{}),
      ...(n.checkedAt?{checkedAt:n.checkedAt}:{}),...(n.asOf?{asOf:n.asOf}:{}),...(n.law?{law:n.law}:{})})),
    themes:row.linked.map(t=>({id:t.id,number:t.number,title:t.title,...(t.guide?{code:t.code,page:t.page}:{}),role:t.id===q.theme?'primary':'secondary'})),wrongCount:row.count,inPeriod:recorded.length,attempts:recorded};
}
export function parseCoachPlan(raw,wrongIds,paperRefs){
  if(typeof raw!=='string'||raw.length>1500000)throw Error('복습 계획 JSON의 크기를 확인하세요.');
  const data=JSON.parse(raw.trim().replace(/^```(?:json)?\s*|\s*```$/gi,''));
  if(data?.format!=='yu-study-coach-plan'||data.version!==1||!Array.isArray(data.tasks)||!data.tasks.length||data.tasks.length>300)throw Error('yu-study-coach-plan 버전 1의 tasks 배열이 필요합니다.');
  const unique=new Set();
  return data.tasks.map(t=>{
    if(!t||!text(t.title,250)||!text(t.instruction,30000)||!validCoachTask(t)||t.completedAt)throw Error('항목의 날짜·유형·제목·학습 내용을 확인하세요.');
    const ids=t.questionIds;
    if(!Array.isArray(ids)||ids.length>300||new Set(ids).size!==ids.length||ids.some(id=>!wrongIds.has(id))||
      !ids.length&&['weakness','review'].includes(t.type))throw Error('등록된 오답 문항 ID를 확인하세요.');
    if(t.type==='paper'&&!paperRefs.has(t.paperRef))throw Error('현재 자료실에서 추천 시험지를 찾을 수 없습니다.');
    const result={kind:'reviewPlan',title:t.title.trim(),body:t.instruction.trim(),questionIds:[...ids].sort(),sources:[],
      coach:{day:t.day,type:t.type,...(t.type==='paper'?{paperRef:t.paperRef}:{})}};
    const key=JSON.stringify(result);if(unique.has(key))throw Error('같은 할 일이 두 번 포함되어 있습니다.');
    unique.add(key);return result;
  });
}
export function coachPrompt(report){
  const first=report.questions[0];
  return ['제공된 실제 오답과 풀이 회차를 바탕으로 복습 계획을 작성해 주세요. 기록에 없는 선택 선지나 오답 원인은 추정하지 마세요. 원문이나 정답 상태가 불확실하면 그 사유를 표시하세요.',
    '종이 기출을 출력해 풀고 채점한 뒤 오답을 다시 출력하는 학습자입니다. personalStudy의 목표 시험과 우선 복습 목록을 참고하세요. 반복 실수는 기록된 원인과 근거 문항을 들어 설명하고, 다음 풀이에서 확인할 행동과 성공 기준을 구체적으로 적으세요. 숙지 표시와 확인한 정답은 구분하세요.',
    'audit의 과거 등록 건수와 현재 오답을 구분하세요. learning.attempts만 확정 성적의 분모로 사용하고, 원본과 문제지를 중복 집계하지 마세요. 최초 풀이·재풀이 및 시험 종류를 구분하고, 속도는 문항당 초와 25문항 환산으로 비교하세요. 표본이 적으면 판단을 보류하세요. 풀이법 주 유형과 해당 쪽, 같은 문항에서의 변화(paired), 수동 복습(manualReview), 14일 이상 밀린 복습(overdueAtEnd는 누적 건수, overdue14는 기간 내 오답 ID), 같은 길이의 이전 기간 변화와 다음 약점 훈련 비중을 검토하세요.',
    '시험지를 추천할 때는 personalStudy.nextCandidates 안에서만 골라야 합니다. 후보가 없으면 paper를 생략하고 새로운 시험지나 문제를 만들어 내지 마세요. 같은 과목의 주추천은 하나만 제시하고 정답을 미리 드러내지 마세요.',
    '아래 정해진 형식의 JSON으로 답하세요. type은 review(복습), weakness(약점 보완), paper(추천 시험지), checklist(체크리스트)입니다. 날짜는 한국 기준 YYYY-MM-DD입니다. review와 weakness는 제공된 오답 ID가 필요합니다. paper는 personalStudy.nextCandidates의 ref를 paperRef로 지정하세요. checklist는 questionIds를 비울 수 있습니다.',
    JSON.stringify({format:'yu-study-coach-plan',version:1,tasks:[{day:report.today,type:first?'review':'checklist',title:'복습 항목',instruction:'실행할 일',questionIds:first?[first.id]:[]}]}),JSON.stringify(report)].join('\n\n');
}
