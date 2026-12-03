// Notice 3574 has different final PDFs for the regular and education sittings.
// The first page of each prints both booklet answers for 국어, including item 10.
const finals={
  'EXM-2019-33':['제1회 지방직공무원 시험','f70b353d50abc80153bfff91e70fba138529c4bfbbcdb7107b908bc8c1391425'],
  'EXM-2019-43':['제1회 지방직공무원 시험(시도교육청)','4792797c8acb4d398fbac2715d7917d210fc1fa7779d3129758d761c5a3a6e60']
};
const originals={
  A:'c55fdadc6268dbb2683d7f5889cbe8bc8e4dce3d0871ce3b83c481a479bd4380',
  C:'045083cb2bc8340722c034661086db9e19770ac37163d080d821d077d988cfbb'
};
const editions=new Map([
  ['PRB-FCF58483E3506CAC',['EXM-2019-33','A','e2bcf125a341152f221faa2f5d90506fa92a0382bfdf88c012ee32d4603d190f']],
  ['PRB-DE7506A33C62D90A',['EXM-2019-33','C','526ff41d8567dc42ca6f802fdcd6bf368473227b32a092fbecf5f85960088946']],
  ['PRB-06CD6D4D00B0A2C3',['EXM-2019-43','A','5fb0df02a9f98e1cde2b374ee6a566a79cac8d3430664edc27cb013ec38c3028']],
  ['PRB-B31E76FF9E98DBE2',['EXM-2019-43','C','13ce9446b22da5c9441045fad6899c4b9c43505f429b455dc1bd1f7f3469e390']]
]);
export function local2019KoreanFinal(paper,row){
  const edition=editions.get(paper.id);
  if(!edition)return;
  const [examId,form,contentHash]=edition,[sourceExam,hash]=finals[examId];
  if(paper.examId===examId&&paper.sourceExam===sourceExam&&paper.form===form&&paper.count===20&&
    paper.subject==='국어'&&paper.year==='2019'&&!paper.answerHash&&paper.contentHash===contentHash&&paper.pdfHash===originals[form]&&
    row.id===paper.id+'-Q10'&&row.number===10&&row.answer==='2'&&row.source==='정답표'&&row.status==='검토 필요'&&
    !row.answerConflict&&!/불일치|충돌/.test(row.crosscheck||'')&&row.warnings?.length===1&&row.warnings[0]==='PUA_TEXT')return hash;
}
