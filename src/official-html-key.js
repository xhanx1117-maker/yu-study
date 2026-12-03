// 2012-04-07 national grade-nine English. The agency published final HTML
// tables per booklet. Both printed questions mark four choices in the passage.
const editions=new Map([
  ['PRB-03AD79AEEE17597B',{form:'인',number:5,
    content:'06ffb0adf59a9b9404fb464f452c233f051c74cdeae71a4ffa6f3ecff9e9f5cf',
    pdf:'cf5add8b1936df8e26560a7b4cd6fdb3e0fbe67422b44affd77ad7582967d945',
    html:'32219b80b7712ab80948883f0ba0f9d99cd9e1e08476e5c2a587b32d30f33ed2'}],
  ['PRB-A437B611818BCD65',{form:'재',number:14,
    content:'fa01708c0a774f5b3d53bfe57941334726b9c2b2aea874ff471315a4e0b911bf',
    pdf:'f3bd89c621e45464261df37834e56c30f8a3ab10928ee80fce19e21b2ff912e7',
    html:'68bd65c9526452440b6866b614ca6a67ae0d6e65d2bde34e02fe7370b1cff73d'}]
]);
export function inlineEnglishHtmlKey(paper,row,item){
  const e=editions.get(paper.id),proof=item.officialHtmlEvidence;
  if(!e||!proof||item.onlyIfMissing!==true||item.originalReviewed!==true||item.answerReviewed!==true||
      !item.originalRegions?.length||item.sourceFileHash!==e.pdf||item.answerPdfHash||
      paper.examId!=='EXM-2012-08'||paper.sourceExam!=='9급 공개경쟁채용시험'||paper.year!=='2012'||
      paper.subject!=='영어'||paper.form!==e.form||paper.count!==20||paper.available!==20||
      paper.contentHash!==e.content||paper.pdfHash!==e.pdf||paper.answerHash)return;
  if(row.number!==e.number||row.id!==paper.id+'-Q'+e.number||row.answer!=='4'||row.answerConflict||
      row.status!=='검토 필요'||row.source!=='사이트'||row.crosscheck!=='비교불가(선택지 텍스트 없음)'||
      row.warnings?.join(',')!=='FEW_CHOICES,ANSWER_RANGE')return;
  if(proof.sha256===e.html&&proof.examDate==='2012-04-07'&&proof.notice===2201&&proof.answer===row.answer&&
     proof.field==='cransNo'+e.number&&proof.row===Math.ceil(e.number/5)&&proof.pair===(e.number-1)%5+1)return e.html;
}
