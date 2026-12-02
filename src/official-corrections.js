// Published final table for the June 21 exam, page 3, row 35 (booklet B).
// https://gongmuwon.gosi.kr/oprut/EvmArPrblmCransGdDtl.do?bbsId=BBSMSTR_000000000138&pstId=4742
const local2025 = new Map([
  ['3d920e52a604d26948eb10f69111221e5e2f6c222fd7cc90fcf8f42d3b849cb4','PRB-F29228E356CB4942'],
  ['da75b5351f48faa61b2bd46365034ec5ff66b552015698192c7c50943d53d448','PRB-671AA5F3992323DD']
]);
const finalRow = '31221241143434224413';
const local2025Pdf = 'a678f83875f0b089ef2476ddbb9c253dc7ef29e70f0969681e6b2681da5b4680';

export function withPublishedAnswers(paper, rows) {
  if (local2025.get(paper.contentHash) !== paper.id || paper.pdfHash !== local2025Pdf ||
      paper.form !== 'B' || paper.year !== '2025' || paper.subject !== '행정학' || paper.count !== 20) return rows;
  return rows.map(q => {
    if (q.answer || q.crosscheck || q.answerConflict || q.status !== '검토 필요' ||
        q.warnings.length !== 1 || q.warnings[0] !== 'NO_ANSWER') return q;
    return {...q, answer:finalRow[q.number-1], status:'공개 정답', warnings:[],
      source:'인사혁신처 공고 4742 · 2025 지방공무원 9급 최종정답표 3쪽 35행 B책형'};
  });
}

export function currentAnswerSummary(summary) {
  return !local2025.has(summary.hash) || summary.final === 20;
}

// These visual or incomplete text items have independently checked original pages,
// final-key rows and identical numbered choices in the education-office paper.
const local2024Key = '3a8d4bdb2783cd4ec52ab0b019465506e163f98f8a901863f17e00a8ccad3a7e';
const sharedPages = new Map([
  ['c7c7cb2d9d8e2832988c1ed5f723fc5b7c1fb2724e8a6d32f67f2119f915c6ed',
    {id:'PRB-5AFF3D6DAF2B868F', peer:'PRB-BA0B773FC6DA6EE8',
     form:'C',key:local2024Key,pdf:'673ed55e0a72535ee65255aaa9f6aaa58af9303bf71ee3245d9e246d0401dbf0', numbers:[6,12,16,18]}],
  ['1cd938edd25d52d7d59544c3cb07d7777f94d06a73fb673dbac5c91fb28c013d',
    {id:'PRB-F62D38DC4E223455', peer:'PRB-33F8F44AEA052140',
     form:'C',key:local2024Key,pdf:'4e1b58f66f787979072c9106409ef87cac50854df27ea784d578e38598a6d355', numbers:[10]}],
  ['e605553356096aff7630cae15430dd2d73ef101cc5f422a633b3c503f2be95da',
    {id:'PRB-15140AEC54202022',peer:'PRB-3DA94EF192BB39D5',form:'B',
     key:'eab866c9995d9059e7e4ed5fca8c6e83e4833fb58c2fafe4b2fd3705b03cdba8',
     pdf:'df518ec9f07f11603278aea0ebf08333e7fa4d498fd5e69b54d79c4824425a71',numbers:[8]}]
]);
export function sharedOriginal(paper, number, index) {
  const entry = sharedPages.get(paper.contentHash);
  if (!entry || paper.pdfHash || paper.id !== entry.id || paper.form !== entry.form || !entry.numbers.includes(number) ||
      paper.answerHash !== entry.key) return;
  const peer = index.byPaper.get(entry.peer);
  if (peer?.pdfHash === entry.pdf && peer.form === paper.form && peer.subject === paper.subject &&
      peer.answerHash === paper.answerHash && !index.trashedPapers.has(peer.id)) return peer;
}
