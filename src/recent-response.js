import {validRecord} from './ink-records.js';

// Page zero contains local answer positions. A split or legacy paper may
// have a different numbering scheme, so leave its existing caption alone.
export function recentAnswerScope({sheet,attempt:a}){
  const paper=sheet.inkPaper,sizes=paper?.layout?.sizes;
  if(a.confirmed!==false||a.board!==true||!a.id||a.gradedSubject||a.wrong.length||a.uncertain?.length||
     a.boardPicks||sheet.topicPractice||sheet.numbering==='subjects-3-v1'||!paper?.hash||
     paper.hash!==sheet.hash||paper.layout?.version!==1||!Array.isArray(sizes)||sizes.length!==sheet.refs.length||
     !sizes.every(n=>n===4||n===5))return;
  return {id:a.id,hash:paper.hash,sizes};
}

export function recentAnswerCount({id,hash,sizes},record){
  if(record?.attempt!==id||record.hash!==hash||record.number!==0||record.page!==0||
     record.grade!==undefined||record.count!==sizes.length||!validRecord(record))return;
  let answered=0;
  for(const [n,mark] of Object.entries(record.marks)){
    if(mark.choice>sizes[n-1]||mark.omitted&&mark.choice)return;
    if(mark.choice)answered++;
  }
  return answered;
}
