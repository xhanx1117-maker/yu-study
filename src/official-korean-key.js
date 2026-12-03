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

// Notice 3966, final attachments 477 (general) and 479 (education).
// Both tables print “정답없음” in column 3, page 1, row 6 for 국어 A.
const june2021NoAnswer=new Map([
  ['PRB-B38F67DEEE33C909',['EXM-2021-33','제1회 지방직공무원 시험',
    '4df0801c15babbf3c71d56905ffa1dc3f105bed74fb47fc0ec9a9373fbddf28c',
    '001fed43da993741509f0828c57282e421c54a30cb5b228aacf104f9a2d0cb0b']],
  ['PRB-310E2FF2B9261096',['EXM-2021-43','제1회 지방직공무원 시험(시도교육청)',
    'e01c33f90cd3a4a8829dce589e5faad612d1acccaa8c4e72e1788b0ef2ae68f0',
    '5a847bc5ce1c28cf1adf939cbf9b34f122f562ecff33153dd5564f6075ab206b']]
]);
export function local2021KoreanNoAnswer(paper,row){
  const edition=june2021NoAnswer.get(paper.id);
  if(!edition)return;
  const [examId,sourceExam,contentHash,answerKey]=edition;
  if(paper.examId===examId&&paper.sourceExam===sourceExam&&paper.contentHash===contentHash&&
    paper.pdfHash==='fb1d01f320c198ebff29d17c3789c35d04bf2dddb818203e746093b5ff97b717'&&
    !paper.answerHash&&paper.form==='A'&&paper.count===20&&paper.year==='2021'&&paper.subject==='국어'&&
    row.id===paper.id+'-Q3'&&row.number===3&&row.answer==='정답없음'&&row.source==='정답표'&&
    row.status==='검토 필요'&&!row.answerConflict&&!row.crosscheck&&row.warnings?.length===1&&
    row.warnings[0]==='ANSWER_FORMAT')return answerKey;
}
