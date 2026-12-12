import {lawFlags} from './materials.js';
import {studyDay} from './study-events.js';

export const policySubject=name=>name==='행정법'||name==='행정학';
export function saveSourceReview(item,flag){
  if(flag&&!lawFlags.includes(flag))throw Error('검토 표시를 확인하세요.');
  if((item.lawReview||'')===flag)return;
  item.lawReview=flag;
  item.lawReviewAt=flag?studyDay(new Date()):'';
}
export function reviewInfo(question,doc){
  const value=question?.lawReview?question:doc;
  const flag=value?.lawReview||'';
  const date=/^\d{4}-\d\d-\d\d$/.test(value?.lawReviewAt)?value.lawReviewAt:'';
  return {flag,date,checked:flag==='검토 완료',blocked:Boolean(flag&&flag!=='검토 완료'),
    label:flag?[flag,date].filter(Boolean).join(' · '):'출제 당시 기준'};
}

export function setQuestionReview(s,doc,n,expected,flag){
  const d=s.documents.find(x=>x.id===doc.id);
  if(!d||d.deleted||d.hash!==doc.hash||!policySubject(d.subject)||n<1||n>d.count)throw Error('원본 시험지를 확인하세요.');
  const id=d.id+'#'+n,prior=s.questions.find(q=>q.id===id);
  if((prior?.lawReview||'')!==expected)throw Error('다른 창에서 검토 표시가 바뀌었습니다. 회차를 다시 여세요.');
  const q=prior||{id,doc:d.id,number:n,regions:[],secondary:[],theme:null,memo:'',status:'미복습'};
  saveSourceReview(q,flag);
  if(!prior&&flag)s.questions.push(q);
}
