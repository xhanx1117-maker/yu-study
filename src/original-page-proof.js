import {filenameDate,identity} from './exam-identity.js';

// Official printed exam, question order and final key compared as one edition.
// This identifies the bank reference only. It cannot identify an imported PDF.
const reviewed=new Map([['PRB-13B176FD55676A13',{
  examId:'EXM-2024-08',exam:'국가직',grade:'9급',year:'2024',date:'2024-03-23',agency:'인사혁신처',
  form:'가',subject:'행정학',pages:2,answers:'43114213144342123232',
  pdfHash:'76a983c88a4b333efad3c10c4da59e618fc75126960e9db50847646462f3ddd6',
  contentHash:'f27705973e885762daa1e7da889a74d60863ee9d315d7abbe5be575dc0df14d1',
  answerHash:'6d88d7b21eecb0fa433164c82783f8891c42c0ef59065321be34dee16b6fe731'
}]]);
export const reviewedOriginal=paper=>reviewed.get(paper?.id);

export function originalPageKey(doc,paper){
  const ref=reviewedOriginal(paper);
  if(!ref||!doc?.id||doc.deleted||doc.fileMissing||doc.combined||doc.generatedItem||doc.type==='모의고사'||doc.officialPaperId||
     doc.reviewReasons?.some(reason=>/불일치|충돌/.test(reason))||
     doc.autoLink===false||doc.answerId||doc.answerIds!=null||doc.solutionIds!=null||
     !/^[a-f0-9]{64}$/.test(doc.hash)||doc.hash===paper.pdfHash||paper.track||
     ['examId','form','year','subject','pdfHash','contentHash','answerHash'].some(k=>paper[k]!==ref[k])||
     paper.count!==ref.answers.length||paper.available!==paper.count||doc.count!==paper.count)return;
  for(const entry of [doc,paper]){
    const id=identity(entry);
    if(id.exam!==ref.exam||id.grade!==ref.grade||id.year!==ref.year||id.subject!==ref.subject||
       id.forms.length!==1||id.forms[0]!==ref.form||id.cohort||id.rank||
       id.schedule&&id.schedule!=='정규'||id.agency&&id.agency!==ref.agency||
       id.round&&id.round!=='1'||id.recruitmentYear&&id.recruitmentYear!==ref.year||
       id.date&&id.date!==ref.date)return;
  }
  const fileDate=filenameDate(doc.filename||'');
  if((fileDate&&fileDate!==ref.date)||(!doc.date&&!fileDate)||doc.examId&&doc.examId!==ref.examId)return;
  return ['pages-v1',doc.id,doc.hash,paper.id,ref.pdfHash,ref.contentHash,ref.answerHash].join('|');
}

export function agreesWithFinalKey(doc,ref,questions){
  return questions.filter(q=>q.doc===doc.id&&q.solution?.answer).every(q=>
    Number.isInteger(q.number)&&q.number>0&&q.number<=ref.answers.length&&
    String(q.solution.answer).normalize('NFKC').trim()===ref.answers[q.number-1]);
}
