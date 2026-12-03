// The list numbered 4–7 inside question 3 was misread as four new questions.
// All original text is still present in the five raw rows of the 인 booklet.
export const partitionContentHash='f6524ef67673aa2965712ad37f44f673b131ebb44574e58535d8d3eab587eebf';
export function partitionEdition(paper){
  return paper.contentHash===partitionContentHash&&paper.id==='PRB-CAEA8FB92F8B16B9'&&
    paper.pdfHash==='2f64d4c6cf123464b06ab7f39a50641931fba0d2b44da097f25ab4fc3deaaa54'&&
    paper.answerHash==='06fa02841dc0adb501c81d02bdc7e3370417f2712f2db5b531b3f596a401c533'&&
    paper.year==='2013'&&paper.examId==='EXM-2013-08'&&paper.sourceExam==='9급 공개경쟁채용시험'&&
    paper.subject==='행정법'&&paper.form==='인'&&paper.count===20&&paper.available===20;
}

export function restorePartition(rows){
  const segment=rows.filter(r=>r.number>=3&&r.number<=7).sort((a,b)=>a.number-b.number);
  if(segment.length!==5||segment.some((r,i)=>r.number!==3+i||r.answer!=='21423'[i]||
    r.id!=='PRB-CAEA8FB92F8B16B9-Q'+r.number||r.source!=='정답표'||r.status!=='검토 필요'||r.answerConflict))return rows;
  const first=segment[0],last=segment[4];
  const passage=[first.parts[0],...segment.slice(1).map(r=>r.number+'. '+r.parts[1])].join('\n');
  const blocks=last.parts[0].split(/\n(?=문 [4-7]\. )/);
  if(blocks.length!==5)return rows;
  const restored=new Map();
  for(let i=0;i<5;i++){
    const n=i+3,lines=blocks[i].split('\n');
    if(i&&!lines[0].startsWith('문 '+n+'. '))return rows;
    const stem=i?lines.shift().slice(5):first.parts[1];
    if(i===4?lines.length!==0:lines.length!==4||lines.some((line,j)=>!line.startsWith('①②③④'[j]+' ')))return rows;
    const choices=i===4?last.parts.slice(3,7):lines.map(line=>line.slice(2));
    restored.set(n,{...segment[i],parts:[i===0?passage:'',stem,'',...choices,''],warnings:[],status:'공개 정답',
      crosscheck:'인책형 인쇄 원문과 최종정답표 4쪽 연번 33 대조'});
  }
  return rows.map(r=>restored.get(r.number)||r);
}
