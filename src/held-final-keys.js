import {identity} from './exam-identity.js';
import {fireFinalRow} from './fire-final-key.js';

const militaryPaper='3c872b1c22ecad1c332459bac3af288c1592bef9cc96f93b14dd850af83cc064';
const militaryKey='3ab7ae42d508d9bc3a5d9b66aee19f301c8715072efe3135a589c2c95edee5eb';

export function heldFinalRow(doc,group){
  if(doc?.hash!==militaryPaper)return fireFinalRow(doc,group);
  if(doc.deleted||doc.fileMissing||doc.count!==25||!group||group.status?.answers?.needsReview||
     group.status?.answers?.state==='연결 해제'||group.answers.length>1)return;
  const m=identity(doc),linked=group.answers[0];
  if(m.exam!=='군무원'||m.subject!=='행정법'||m.year!=='2021'||m.forms.length||m.rank||m.cohort||
     m.round||m.schedule||m.grade&&m.grade!=='5급'||m.date&&m.date!=='2021-07-24'||
     m.recruitmentYear&&m.recruitmentYear!=='2021'||m.agency&&m.agency!=='국방부')return;
  if(linked&&(linked.hash!==militaryKey||linked.fileMissing||linked.authority==='비공식'||linked.answerEdition==='잠정'))return;
  return {hash:militaryKey,answers:'4121223134133144221134323',source:'국방부 일반군무원 최종정답 · 2021년 7월 24일 행정법 5급 21행'};
}
