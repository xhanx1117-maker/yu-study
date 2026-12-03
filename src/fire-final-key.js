import {identity} from './exam-identity.js';

// National Fire Agency, 30th officer-candidate exam, 2024-01-13.
// The humanities final table identifies administrative law on page 1, row 2.
const paperHash='cd7241c95e1b6badc7f46e6af3904f861345ae5b193061ff9afb9a869633c7e9';
const keyHash='fba9b2b571e73fa716d1fc2ec1c97525c515d595697fad74d13e411b39040d3d';
const answers='1432435523314223324531541';
export function fireFinalRow(doc,group){
  if(doc?.hash!==paperHash||doc.deleted||doc.fileMissing||doc.count!==25||!group||group.status?.answers?.needsReview||
     group.status?.answers?.state==='연결 해제'||group.answers.length>1)return;
  const meta=identity(doc),linked=group.answers[0];
  if(meta.exam!=='소방간부'||meta.subject!=='행정법'||meta.year!=='2024'||meta.forms.length||
     meta.grade||meta.rank||meta.round||meta.schedule||meta.cohort&&meta.cohort!=='30'||
     meta.date&&meta.date!=='2024-01-13'||meta.agency&&meta.agency!=='소방청'||meta.recruitmentYear&&meta.recruitmentYear!=='2024')return;
  if(linked&&(linked.hash!==keyHash||linked.fileMissing||linked.authority==='비공식'||linked.answerEdition==='잠정'))return;
  return {hash:keyHash,answers,source:'소방청 제30기 소방간부후보생 확정답안 · 인문사회 1쪽 2행'};
}
