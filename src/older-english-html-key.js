import {olderEnglishEditions} from './older-english-editions.js';

function sortedKeys(value){
  if(Array.isArray(value))return value.map(sortedKeys);
  if(value && typeof value==='object'){
    return Object.fromEntries(Object.keys(value).sort().map(key=>[key,sortedKeys(value[key])]));
  }
  return value;
}

export async function olderEnglishHtmlKey(paper,row,item){
  const edition=Object.hasOwn(olderEnglishEditions,paper.id)&&olderEnglishEditions[paper.id];
  const q=edition&&edition.questions[row.number], proof=item.officialHtmlEvidence;
  if(!q||!proof||item.originalReviewed!==true||item.answerReviewed!==true||item.onlyIfMissing!==true)return;
  if(paper.subject!=='영어'||paper.count!==20||paper.available!==20||paper.answerHash||item.answerPdfHash||
     paper.examId!==edition.examId||paper.subjectCode!==edition.subjectCode||paper.sourceExam!==edition.sourceExam||
     paper.form!==edition.form||paper.year!==edition.year||paper.pdfHash!==edition.pdfHash||
     paper.contentHash!==edition.contentHash||item.sourceFileHash!==edition.pdfHash)return;
  if(row.id!==paper.id+'-Q'+row.number||row.answerConflict||row.answer!==q.answer||row.status!=='검토 필요'||
     row.source!=='사이트'||row.crosscheck!==q.crosscheck||row.warnings?.join(',')!==q.warnings.join(','))return;
  if(proof.sha256!==edition.html||proof.examDate!==edition.date||proof[edition.noticeKey]!==edition.notice||
     proof.field!=='cransNo'+row.number||proof.answer!==q.answer||proof.row!==Math.ceil(row.number/5)||
     proof.pair!==(row.number-1)%5+1)return;
  const evidence=JSON.stringify(sortedKeys([item.originalRegions,item[q.marker]]));
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(evidence));
  if(Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('')!==q.digest)return;
  return {html:edition.html,printedNumbers:q.marker==='underlineEvidence'?item.underlineEvidence.map(mark=>mark.printedNumber):undefined};
}
