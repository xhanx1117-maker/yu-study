// 2018 국가직 9급 행정법총론, 문제지 2쪽 11번 / 최종 정답표 3쪽 39행.
// Four rows of choices were included in the Markdown case table. Extract only
// after the caller has checked the three files against their published edition.
const forms=new Map([
  ['PRB-0A77D762FE1D37A8',{form:'가',
    pdf:'87faea70ad7e561834f705c6669c4947309d43fa3b82e35c4ef0303ebf44979c',
    content:'fda194321404d08933f21317860026debcebf616c6a0933ef7e84c35f9aefc11'}],
  ['PRB-A24F0F8A7B42AA89',{form:'다',
    pdf:'16947c7ed171a3949b7a1a7a49840f5090170e37dea9f4c79917c0a410c1db52',
    content:'4a1568ee2aaa063fcd241795884907d8b3ff052a0c8da5506991987696507d62'}]
]);
export const remediesHashes=new Set([...forms.values()].map(f=>f.content));
export function remediesEdition(p){
  const f=forms.get(p.id);
  return !!f&&p.subject==='행정법'&&p.year==='2018'&&p.examId==='EXM-2018-08'&&p.subjectCode==='825'&&
    p.count===20&&p.available===20&&p.form===f.form&&p.pdfHash===f.pdf&&p.contentHash===f.content&&
    p.answerHash==='51e6198baa690454d06046f6f9cc08553a9749e9e87c74ed509c92a46364eb42';
}
export function restoreRemedies(p,rows){
  if(!remediesEdition(p))return rows;
  const q=rows.find(v=>v.number===11);
  if(!q||q.id!==p.id+'-Q11'||q.group!=='58356'||q.answer!=='1'||q.status!=='검토 필요'||
    q.source!=='정답표'||q.answerConflict||q.warnings?.length!==1||q.warnings[0]!=='FEW_CHOICES'||
    q.crosscheck!=='비교불가(선택지 텍스트 없음)'||!q.parts[1]||q.parts.slice(2).some(Boolean))return rows;
  const lines=q.parts[0].split('\n'),caseText=lines.slice(0,-6).join('\n');
  if(!caseText.includes('㉠')||!caseText.includes('㉡')||lines.at(-6)!=='| | [[밑줄]] ㉠ [[/밑줄]] | [[밑줄]] ㉡ [[/밑줄]] |'||
    lines.at(-5)!=='|---|---|---|')return rows;
  const choices=[];
  for(const [i,line]of lines.slice(-4).entries()){
    const cols=line.split('|').map(s=>s.trim());
    if(cols.length!==5||cols[0]||cols[4]||cols[1]!=='①②③④'[i]||!cols[2]||!cols[3])return rows;
    choices.push('㉠ '+cols[2]+' · ㉡ '+cols[3]);
  }
  if(new Set(choices).size!==4)return rows;
  return rows.map(row=>row===q?{...q,parts:[caseText,q.parts[1],'',...choices,''],status:'공개 정답',
    warnings:[],crosscheck:p.form+'책형 원본 2쪽 보기 표 · 최종정답표 3쪽 39행 대조'}:row);
}
