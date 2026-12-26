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
// Screen only. Drop provenance fields, not dates or citations in substantive text.
const address=/(?:https?:\/\/|www\.|\b(?:[a-z\d-]+\.)+(?:kr|com|org|net|edu|gov|io)\b)[^\s<>()\[\]」』]*/giu;
const provenance=/^(?:(?:공식\s*)?(?:(?:문제지?|시험지|정답표?|정답지|해설지)(?:\s*[·/및]\s*(?:정답표?|정답지))?\s*)?(?:출처|홈페이지|원본\s*링크|다운로드|URL)|출처\s*및\s*검토\s*정보|검토\s*정보)(?:$|[\s:：·-])/iu;
const review=/^(?:(?:자료|원문|법령|판례|최종|마지막|해설)?\s*(?:확인|검토|검증|대조)(?:일자?|일시|날짜|기준일)?|기준일)\s*[:：·-]?\s*(?:20\d\d[년./-]\s*\d{1,2}(?:[월./-]\s*\d{1,2}일?)?\.?(?:\s+\d\d?:\d\d)?|완료|미기록)$/u;
export function screenText(value){
  return String(value??'').split(/\r?\n/).map(line=>{
    const text=line.replace(/\[([^\]]+)\]\((?:https?:\/\/|www\.)[^)]+\)/giu,'$1')
      .replace(address,'').replace(/\(\s*\)|\[\s*\]|<\s*>/g,'').trim();
    if(review.test(text))return '';
    const fields=text.split(/\s+[·|]\s*|\s+(?=(?:문제지|정답표|시험지)\s*출처\s*[:：])/u);
    const keep=fields.filter((field,i)=>{
      if(i&&review.test(fields[i-1]+' '+field))return false;
      const label=field.replace(/^[\s[(*#-]+|[\s\])*:：]+$/gu,'').trim();
      if(!label||/^(?:ChatGPT|개인\s*학습\s*해설|사용자\s*검토\s*완료|검토\s*완료|(?:자료|원문|최종)?\s*(?:확인|검토|검증)(?:일|일시)?|문제지|정답표|참고(?:\s*자료)?|(?:개인\s*)?해설\s*검토\s*완료)$/iu.test(label)||review.test(label))return false;
      return !provenance.test(label)||/제\s*\d+\s*조|판례|대법원|헌법재판소|\d{2,4}[가-힣]{1,4}\d+|개정|시행|오류|불일치|복수\s*정답|정답\s*변경/u.test(label);
    });
    return keep.length===fields.length?text:keep.join(' · ');
  }).join('\n').replace(/\n{3,}/g,'\n\n').trim();
}
export function answerHeading(label){
  // Distinguish a manually registered key from the learner's own choice.
  if(label==='사용자 입력')return '등록한 정답';
  if(label==='직접 확인')return '직접 확인한 답';
  if(label==='개인 해설 · 원본 대조'||label==='제작 시 대조한 출제 당시 정답')return '출제 당시 정답';
  return label?.endsWith(' 제시 답')?'해설 제시 답':label;
}
export function explanationView(note,clean=screenText) {
  const law=note.law?[['출제 당시',note.law.atExam],['현행·검토 기준',note.law.current]]
    .map(([label,value])=>[label,clean(value)]).filter(([,text])=>text&&!/^(?:미확인|확인 전|재검토 필요|검토 완료)$/u.test(text))
    .map(([label,text])=>label+' · '+text):[];
  return {law,title:clean(note.title)||'핵심 해설',body:clean(note.body),
    options:(note.options||[]).map(o=>({...o,reason:clean(o.reason)})),takeaway:clean(note.takeaway)};
}
const normalizedAnswer=value=>String(value||'').normalize('NFKC').replace(/[\s,·/및와과+]+/gu,'').split('').sort().join('');
function provisionalWarning(question,notes){
  const pending=notes.filter(n=>n.provisionalKey);
  if(!pending.length)return '';
  if(pending.some(n=>n.options?.some(o=>o.ox==='유보')))return '원문에 확인이 필요한 표현이 있어 채점에서 제외해요.';
  return question?.answer&&question.status==='공식 최종 정답'?'':'가안만 확인된 문항이에요. 최종 정답 확인 전까지 채점에서 제외해요.';
}
export function answerWarnings(question,notes,{screen=false}={}){
  const warnings=[];
  const provisional=provisionalWarning(question,notes);
  if(provisional)warnings.push(provisional);
  if(question?.status==='검토 필요')warnings.push('정답 대조가 필요합니다.');
  if(screen)for(const detail of [question?.crosscheck,...(question?.warnings||[])]){
    if(typeof detail==='string'&&/충돌|불일치|오류|취소|정답 변경|복수 정답/.test(detail))warnings.push(screenText(detail));
  }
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
// Only format answer values. A choice marker inside the question must stay intact.
export function answerNumbers(value){
  const normalized=String(value??'').trim().replace(/([①-⑨])(?=[①-⑨])/gu,'$1·').normalize('NFKC');
  return /^[1-9](?:\s*[,·/및와과+ ]\s*[1-9])*$/.test(normalized)?[...new Set(normalized.match(/[1-9]/g))]:[];
}

// A narrow key cell fits two choices. Never shorten a longer list to a pair.
export function compactMultiple(numbers){
  return numbers.length===2?numbers.join('·'):'복수';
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
  if(provisionalWarning(question,notes))label='참고 답';
  const numbers=answerNumbers(value);
  const evidence=answerEvidenceForDisplay(question);
  return {value,label,numbers,...(evidence?{evidence}:{})};
}

export function explanationBlocks(note, question, {includeStem = false, grade = ''} = {}) {
  const v = explanationView(note,studyText);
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
