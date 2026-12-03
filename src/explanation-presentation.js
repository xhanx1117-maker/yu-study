// Used for both on-device reading and printed explanations.
import {publishedReading,answerEvidenceForDisplay} from './published-reading.js';
export function explanationView(note) {
  const personal = note.personalExplanation === true;
  const label = note.origin || '사용자';
  const credit = personal
    ? [label, note.verified && '사용자 검토 완료'].filter(Boolean).join(' · ')
    : label + ' · ' + (note.verified ? '검토 완료' : '검토 전');
  const dates = [
    note.asOf && note.asOf + ' 기준',
    personal && note.checkedAt && '자료 확인 ' + note.checkedAt,
  ].filter(Boolean);
  const law = note.law ? [
    '출제 당시 · ' + (note.law.atExam || '미확인'),
    (note.asOf ? note.asOf + ' 기준' : '비교 기준') + ' · ' + (note.law.current || '미확인'),
    !personal && [note.law.status, note.law.checkedAt].filter(Boolean).join(' · '),
  ].filter(Boolean) : [];
  return {personal, credit, dates, law, title: note.title || '핵심 해설', body: note.body,
    options: note.options || [], sources: note.sources || [], takeaway: note.takeaway || ''};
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
  if(answer.evidence)blocks.push({kind:'meta',text:answer.evidence.source},
    {kind:'meta',text:'원문 확인 · '+answer.evidence.warning});
  if(v.options.length)blocks.push({kind:'label',text:'선지별 해설'});
  for (const o of v.options) {
    const choice = question?.parts?.[o.number + 2] || note.originalChoices?.[o.number - 1];
    blocks.push({kind:'choice',text:[o.number+'번 선지',o.ox,choice].filter(Boolean).join(' · ')},{kind:'reason',text:o.reason});
  }
  if(v.takeaway)blocks.push({kind:'label',text:'핵심 정리'},{kind:'body',text:v.takeaway});
  if(v.law.length)blocks.push({kind:'label',text:'출제 당시와 기준일'},...v.law.map(text=>({kind:'body',text})));
  blocks.push({kind:'label',text:'출처 및 검토 정보'},...[v.credit,...v.dates,...v.sources,grade].filter(Boolean).map(text=>({kind:'meta',text})));
  return blocks;
}
