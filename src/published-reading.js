import {printedReadingEditions} from './published-reading-catalog.js';

const editions=new Map(printedReadingEditions.map(record=>[record.id,record]));
const verifiedRows=new WeakMap();
const presentations=new WeakMap();
const identityFields=['year','examId','sourceExam','subjectCode','subject','form','count','available',
  'pdfHash','contentHash','answerHash'];
const warningsText={
  FEW_CHOICES:'선지 추출', ANSWER_RANGE:'추출된 선지 범위', NO_STEM:'공통 지시문',
  PUA_TEXT:'원문 특수문자', IMG_UNLINKED:'원본 그림'
};

export function publishedEdition(paper){
  const edition=editions.get(paper.id);
  if(edition&&identityFields.every(key=>paper[key]===edition[key]))return edition;
}

// The caller has verified the original JSON, question PDF and final-key PDF bytes.
// Keep the binding outside the row so archive data cannot manufacture it.
export function bindReadingEvidence(edition,rows){
  for(const row of rows){
    const printed=edition.numbers[row.number];
    if(!printed||row.id!==edition.id+'-Q'+row.number||row.status!=='검토 필요'||row.source!=='정답표'||
        row.answer!==printed[0]||row.answerConflict||/충돌|불일치/.test(row.crosscheck||'')||
        JSON.stringify(row.warnings)!==JSON.stringify(printed[1]))continue;
    verifiedRows.set(row,{edition,page:printed[2],warning:row.warnings.map(k=>warningsText[k]).join(' · ')});
  }
}

// Use only the per-note comparison saved by the strict importer. An edited or
// conflicting note, an unrelated question or a missing source keeps the old state.
export function publishedReading(row,notes){
  const verified=row&&verifiedRows.get(row);
  if(!verified)return row;
  const {edition,page,warning}=verified;
  let matching=false;
  for(const note of notes||[]){
    if(note.answer&&note.answer!==row.answer)return row;
    const comparison=note.answerComparison;
    if(note.personalExplanation===true&&!note.editedByUser&&!note.hiddenAt&&note.answer===row.answer&&
        note.questionIds?.includes(row.id)&&note.officialIds?.includes(row.id)&&
        comparison?.sourceFileHash===edition.pdfHash&&comparison.answerPdfHash===edition.answerHash)matching=true;
  }
  if(!matching)return row;
  const source=edition.year+' '+edition.sourceExam+' '+edition.subject+' '+edition.form+'책형 최종정답표 '+page+'쪽 '+row.number+'번';
  const display={...row,status:'공식 최종 정답',source};
  presentations.set(display,{source,warning});
  return display;
}

export function answerEvidenceForDisplay(row){
  return row&&presentations.get(row);
}
