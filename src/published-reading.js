import {printedReadingEditions} from './published-reading-catalog.js';
import {validDay} from './study-events.js';

const editions=new Map(printedReadingEditions.map(record=>[record.id,record]));
const verifiedRows=new WeakMap();
const comparedRows=new WeakMap();
const presentations=new WeakMap();
const identityFields=['year','examId','sourceExam','subjectCode','subject','form','count','available',
  'pdfHash','contentHash','answerHash'];
const warningsText={
  FEW_CHOICES:'선지 추출', ANSWER_RANGE:'추출된 선지 범위', NO_STEM:'공통 지시문',
  PUA_TEXT:'원문 특수문자', IMG_UNLINKED:'원본 그림', NO_EMPHASIS:'밑줄 추출'
};

function extractionChoices(row){
  if(row.status!=='검토 필요'||row.source!=='정답표'||row.answerConflict||/충돌|불일치/.test(row.crosscheck||'')||
      !row.warnings?.length||!row.warnings.every(key=>Object.hasOwn(warningsText,key))||
      !Array.isArray(row.parts)||!/^\d+$/.test(row.answer))return null;
  let numbers=row.parts.slice(3).flatMap((part,i)=>part?.trim()?[i+1]:[]);
  if(!numbers.length)numbers=(row.parts.slice(0,3).join(' ').match(/[①-⑩]/gu)||[]).map(c=>c.charCodeAt(0)-0x245f);
  return numbers.length>=2&&numbers.length<=10&&numbers.every((n,i)=>n===i+1)&&numbers.includes(Number(row.answer))?numbers:null;
}

function exactComparedNote(row,note,paper,choices){
  const record=note.answerComparison;
  const edition=record?.edition;
  const editionMatches=edition?edition.paperId===paper.id&&edition.subject===paper.subject&&edition.form===paper.form&&edition.contentHash===paper.contentHash:
    Array.isArray(note.sources)&&note.sources.some(source=>typeof source==='string'&&source.startsWith(paper.year)&&
      source.replace(/\s+/gu,' ').includes(paper.subject+' '+paper.form+'책형')&&
      new RegExp('(?:^|[^0-9])'+row.number+'번').test(source));
  return note.kind==='explanation'&&note.personalExplanation===true&&!note.editedByUser&&!note.hiddenAt&&
    note.questionIds?.length===1&&note.questionIds[0]===row.id&&note.officialIds?.length===1&&note.officialIds[0]===row.id&&
    note.subjects?.length===1&&note.subjects[0]===paper.subject&&note.answer===row.answer&&
    note.sourceFileHash===paper.pdfHash&&record?.sourceFileHash===paper.pdfHash&&record.answerPdfHash===paper.answerHash&&
    editionMatches&&validDay(note.checkedAt)&&record.checkedAt===note.checkedAt&&Array.isArray(note.originalRegions)&&note.originalRegions.length>0&&
    Array.isArray(note.options)&&note.options.length===choices.length&&note.options.every((o,i)=>o?.number===choices[i]&&['O','X'].includes(o.ox)&&typeof o.reason==='string'&&o.reason.trim());
}

// A supplemental note is content-addressed by the importer, including its original
// question content hash. This also verifies existing imports that predate this view.
export async function compareReadingOriginals(paper,rows,notes,verifyFiles,digest){
  if(!/^(?:201[5-9]|202[0-6])$/.test(paper.year)||!paper.form||!paper.subject||
      ![paper.pdfHash,paper.answerHash,paper.contentHash].every(h=>/^[0-9a-f]{64}$/.test(h))||
      new Set([paper.pdfHash,paper.answerHash,paper.contentHash]).size!==3)return rows;
  const pending=new Map();
  for(const row of rows){
    if(verifiedRows.has(row)||row.id!==paper.id+'-Q'+row.number)continue;
    const choices=extractionChoices(row);
    if(choices)pending.set(row.id,{row,choices});
  }
  if(!pending.size)return rows;
  const candidates=[];
  for(const note of (typeof notes==='function'?await notes():notes)||[]){
    const candidate=pending.get(note?.questionIds?.[0]);
    if(candidate&&exactComparedNote(candidate.row,note,paper,candidate.choices))candidates.push([candidate.row,note]);
  }
  if(!candidates.length||!await verifyFiles())return rows;
  const copies=new Map(),encoder=new TextEncoder();
  for(const [row,note] of candidates){
    const {id,revision,parents,created,updated,...original}=note;
    if(!/^[0-9a-f]{64}$/.test(id)||revision!==id||parents?.length!==0)continue;
    const fingerprint=await digest(encoder.encode(JSON.stringify([original,paper.id,paper.contentHash])));
    if(fingerprint!==id)continue;
    const copy=copies.get(row)||{...row};
    copies.set(row,copy);
    const comparison=comparedRows.get(copy)||{ids:new Set(),paper};
    comparison.ids.add(id);
    comparedRows.set(copy,comparison);
  }
  return copies.size?rows.map(row=>copies.get(row)||row):rows;
}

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
  const compared=row&&comparedRows.get(row);
  if(!verified&&compared){
    let matched=false;
    for(const note of notes||[]){
      if(note.answer&&note.answer!==row.answer)return row;
      const choices=compared.ids.has(note.id)&&extractionChoices(row);
      if(choices&&exactComparedNote(row,note,compared.paper,choices))matched=true;
    }
    if(!matched)return row;
    const p=compared.paper;
    const source=p.year+' '+(p.sourceExam||p.exam)+' '+p.subject+' '+p.form+'책형 '+row.number+'번 · 개인 해설의 문항 원본·정답표 대조 기록';
    const display={...row,status:'개인 해설 · 원본 대조',source};
    presentations.set(display,{kind:'personal-original',source,warning:row.warnings.map(k=>warningsText[k]).join(' · ')});
    return display;
  }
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
