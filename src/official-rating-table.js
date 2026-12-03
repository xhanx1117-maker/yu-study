// 2009-05-23, 지방직 9급 행정학개론. The printed answer grid is embedded in
// the passage of these two transcriptions. Each agency final HTML names its
// booklet and cransNo field independently.
const editions = [
  {id:'PRB-0E9F7950DD072008', form:'A', number:15, page:2,
    content:'b53e0d3d1ed0b24af1f1ee782fc5c1636e2be196651434c7e2412c00bfc2d326',
    pdf:'30accee501e6d7ddfed9212abe0fafc103669f6f5be263bc11acf17bdf9ab153',
    html:'a032ef05305bb9b91e1cdf7cd144043974ae5dcda7ea602733ea18227754e1ab',
    crop:[0.0027472527472527475, 0.43320007028218965, 0.4958791208791209, 0.3186797947703231]},
  {id:'PRB-892E36DC142D23FC', form:'C', number:5, page:1,
    content:'8a7e39eb7a70c937ff227dddef6a416346d32fcdb168fe931792f2302af9fe4c',
    pdf:'fc812fc842f8627e57a2b89e24856282d5a18156fc6d60026c3ccaf4982f5e4b',
    html:'9a9eed9cc893ef186be520a34667cbd4eebefbebf62c39e12c01cec4261b9eeb',
    crop:[0.5013736263736264, 0.04799293199866639, 0.4958791208791209, 0.3175168412039282]}
];
export const ratingContentHashes = new Set(editions.map(e=>e.content));

export function ratingTableEdition(paper){
  if(paper.examId!=='EXM-2009-33'||paper.sourceExam!=='제1회 지방직공무원 시험'||
     paper.subject!=='행정학'||paper.subjectCode!=='793'||paper.year!=='2009'||
     paper.count!==20||paper.available!==20||paper.answerHash!=='')return;
  return editions.find(e=>e.id===paper.id&&e.form===paper.form&&
    e.content===paper.contentHash&&e.pdf===paper.pdfHash);
}

const labels=['ㄱ','ㄴ','ㄷ','ㄹ'];
const markers=['①','②','③','④'];
const terms=['역량평가제','직무성과관리제','다면평가제','근무성적평정제'];
const order=[[0,1,2,3],[2,0,1,3],[0,3,2,1],[2,1,0,3]];

export function ratingTableRows(edition,rows){
  const row=rows.find(r=>r.number===edition.number);
  if(!row||row.id!==edition.id+'-Q'+edition.number||row.group!=='26741'||
      row.answer!=='1'||row.status!=='검토 필요'||row.source!=='사이트'||row.answerConflict||
      row.crosscheck!=='비교불가(선택지 텍스트 없음)'||row.warnings?.join(',')!=='FEW_CHOICES'||
      row.parts.length!==8||row.parts.slice(2).some(Boolean))return rows;
  const lines=row.parts[0].split('\n');
  if(lines.length!==10||labels.some((l,i)=>!lines[i].startsWith(l+'. '))||
      lines[4]!=='| | [[밑줄]] ㄱ [[/밑줄]] | [[밑줄]] ㄴ [[/밑줄]] | [[밑줄]] ㄷ [[/밑줄]] | [[밑줄]] ㄹ [[/밑줄]] |'||
      lines[5]!=='|---|---|---|---|---|')return rows;
  const choices=[];
  for(const [i,line] of lines.slice(6).entries()){
    const cells=line.split('|').map(v=>v.trim());
    if(cells.length!==7||cells[0]||cells[6]||cells[1]!==markers[i]||
        order[i].some((index,col)=>cells[col+2]!==terms[index]))return rows;
    choices.push(labels.map((label,col)=>label+'. '+cells[col+2]).join(' · '));
  }
  const parts=[lines.slice(0,4).join('\n'),row.parts[1],'',...choices,''];
  const restored={...row,parts,warnings:[],status:'공개 정답',source:'인사혁신처 확정답안',
    crosscheck:edition.form+'책형 인쇄 원본 선택표와 행정학개론 확정답안 '+edition.number+'번 대조'};
  return rows.map(r=>r===row?restored:r);
}

export function ratingTableHtmlKey(edition,row,item){
  const evidence=item.officialHtmlEvidence,region=item.originalRegions?.[0];
  if(!evidence||item.onlyIfMissing!==true||item.originalReviewed!==true||item.answerReviewed!==true||
      item.answer!=='1'||item.answerPdfHash||item.sourceFileHash!==edition.pdf||
      item.originalRegions?.length!==1||region?.page!==edition.page||
      ['x','y','w','h'].some((field,i)=>region[field]!==edition.crop[i])||
      row.id!==edition.id+'-Q'+edition.number||row.answer!=='1'||row.status!=='공개 정답'||
      row.source!=='인사혁신처 확정답안'||row.answerConflict)return;
  if(evidence.sha256===edition.html&&evidence.examDate==='2009-05-23'&&evidence.form===edition.form&&
      evidence.field==='cransNo'+edition.number&&evidence.answer===row.answer)return edition.html;
}
