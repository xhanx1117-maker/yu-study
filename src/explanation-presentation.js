// Used for both on-device reading and printed explanations.
import {publishedReading,answerEvidenceForDisplay} from './published-reading.js';
// Presentation only: keep saved provenance and verification fields unchanged.
export function studyText(value){
  return String(value??'').split('\n').map(line=>{
    const hasUrl=/(?:https?:\/\/|www\.)/iu.test(line);
    const text=line.replace(/\[([^\]]+)\]\((?:https?:\/\/|www\.)[^)]+\)/giu,'$1')
      .replace(/(?:https?:\/\/|www\.)[^\s<>()\[\]」』]+/giu,'').trimEnd();
    return hasUrl&&/^\s*(?:(?:공식\s*)?(?:출처|참고(?:\s*자료)?|다운로드|자료\s*확인|검토\s*정보)\s*[:：·-]?)?\s*$/u.test(text)?'':text;
  }).join('\n').replace(/\n{3,}/g,'\n\n').trim();
}
export function explanationView(note) {
  const law=note.law?[['출제 당시',note.law.atExam],['현행·검토 기준',note.law.current]]
    .map(([label,value])=>[label,studyText(value)]).filter(([,text])=>text&&!/^(?:미확인|확인 전|재검토 필요|검토 완료)$/u.test(text))
    .map(([label,text])=>label+' · '+text):[];
  return {law,title:studyText(note.title)||'핵심 해설',body:studyText(note.body),
    options:(note.options||[]).map(o=>({...o,reason:studyText(o.reason)})),takeaway:studyText(note.takeaway)};
}
const normalizedAnswer=value=>String(value||'').normalize('NFKC').replace(/[\s,·/및와과+]+/gu,'').split('').sort().join('');
export function answerWarnings(question,notes){
  const warnings=[];
  if(question?.status==='검토 필요')warnings.push('정답 대조가 필요합니다.');
  const key=normalizedAnswer(question?.answer);
  if(key&&notes.some(note=>note.answer&&normalizedAnswer(note.answer)!==key))
    warnings.push('정답표와 저장된 해설의 제시 답이 다릅니다.');
  return warnings;
}

export function noteAnswer(notes=[]){
  const answers=new Map();
  for(const n of notes){
    const answer=String(n.answer||'').trim();
    if(answer&&!answers.has(answer))answers.set(answer,n);
  }
  if(answers.size>1)return {status:'검토 필요',source:'저장한 해설의 제시 답이 서로 다릅니다.'};
  for(const [answer,n] of answers)return {answer,status:n.personalExplanation?'제작 시 대조한 출제 당시 정답':(n.origin||'사용자')+' 제시 답',source:n.title};
}
export function displayedAnswer(question, notes) {
  question=publishedReading(question,notes);
  const official=question?.answer;
  const personal=notes.find(n=>n.personalExplanation);
  const proposed=!official&&question?.status!=='검토 필요'?noteAnswer(notes):null;
  const value=String(official||proposed?.answer||'').trim();
  let label=question?.status||'정답 미확보';
  if(official)label=question.status==='공개 정답'&&personal?.answerComparison&&personal.answer===official?'출제 당시 정답 · 원본 대조':question.status||'공식 정답';
  else if(proposed)label=proposed.status;
  const normalized=value.normalize('NFKC');
  const numbers=/^[1-9](?:\s*[,·/및와과+ ]\s*[1-9])*$/.test(normalized)?[...new Set(normalized.match(/[1-9]/g))]:[];
  const evidence=answerEvidenceForDisplay(question);
  return {value,label,numbers,...(evidence?{evidence}:{})};
}

export function explanationBlocks(note, question, {includeStem = false, grade = ''} = {}) {
  const v = explanationView(note);
  const answer=displayedAnswer(question,[note]), blocks=[];
  if(includeStem&&question?.parts?.[1])blocks.push({kind:'stem',text:question.parts[1]});
  blocks.push({kind:'answer',text:answer.label+(answer.value?' · '+answer.value:''),...answer},
    {kind:'concept',text:v.title},{kind:'label',text:'정답 근거'},{kind:'body',text:v.body});
  if(answer.evidence)blocks.push({kind:'meta',text:'원문 확인 · '+studyText(answer.evidence.warning)});
  for(const text of answerWarnings(question,[note]))blocks.push({kind:'meta',text});
  if(v.options.length)blocks.push({kind:'label',text:'선지별 해설'});
  for (const o of v.options) {
    const choice = question?.parts?.[o.number + 2] || note.originalChoices?.[o.number - 1];
    blocks.push({kind:'choice',text:[o.number+'번 선지',o.ox,choice].filter(Boolean).join(' · ')},{kind:'reason',text:o.reason});
  }
  if(v.takeaway)blocks.push({kind:'label',text:'핵심 정리'},{kind:'body',text:v.takeaway});
  if(v.law.length)blocks.push({kind:'label',text:'출제 당시와 기준일'},...v.law.map(text=>({kind:'body',text})));
  if(grade)blocks.push({kind:'meta',text:studyText(grade)});
  return blocks;
}
