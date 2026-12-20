import {publishedSupplementRows,staleSupplementSummary,juneReviewedEnglishKey} from './official-supplement.js';
import {local2019KoreanFinal,local2021KoreanNoAnswer} from './official-korean-key.js';
import {partitionContentHash} from './official-law-partition.js';
import {ratingContentHashes} from './official-rating-table.js';
import {remediesHashes} from './official-law-remedies.js';

// Published final table for the June 21 exam, page 3, row 35 (booklet B).
// https://gongmuwon.gosi.kr/oprut/EvmArPrblmCransGdDtl.do?bbsId=BBSMSTR_000000000138&pstId=4742
const local2025 = new Map([
  ['3d920e52a604d26948eb10f69111221e5e2f6c222fd7cc90fcf8f42d3b849cb4','PRB-F29228E356CB4942'],
  ['da75b5351f48faa61b2bd46365034ec5ff66b552015698192c7c50943d53d448','PRB-671AA5F3992323DD']
]);
const finalRow = '31221241143434224413';
const local2025Pdf = 'a678f83875f0b089ef2476ddbb9c253dc7ef29e70f0969681e6b2681da5b4680';

// The 2017-10-21 supplementary exam combined the grade 7 and 9 final tables.
// The two Korean grade 7 booklets use row 6 on page 1, including Chinese characters.
const extra2017Key = '1129b9eaa85ceef9fafb72b2a97b730a503bf781e5493b42c7005d9dfb1fa295';
const extra2017 = new Map([
  ['1549ca4fd6dfaff777d92e7f7d9ce5eab014b59158158655814c08cca0c5afd0',
    {id:'PRB-2D96E417303E572D',form:'나',pdf:'748fcf28e40b2439464be006221630742d44aaf3158b2894fcecd13d3ff00405',
     archive:'43432133413412242124',final:'21244322341413333424'}],
  ['112b8c6dd9ed9e36e390445cafee0936b89964674c9e10d60a2447be650bb189',
    {id:'PRB-6F053786B930E697',form:'마',pdf:'3564f89a9ed755a72a70d7b164ab49fe699074d5a5e6babf4e3a17bb4cb06fdd',
     archive:'13422123412413243124',final:'31214332344412332424'}]
]);

export function withPublishedAnswers(paper, rows) {
  const weather=weatherBooklet(paper);
  if(weather){
    return rows.map(q=>{
      if(q.id!==paper.id+'-Q'+q.number || q.answer!==weather.final[q.number-1] || q.answerConflict ||
          /불일치|충돌/.test(q.crosscheck||''))return q;
      return {...q,crosscheck:[q.crosscheck,'기상청 2022-04-02 최종정답표 '+weather.serial+
        '행 · 공개 원본 가형 (수집 자료 표기 나형)'].filter(Boolean).join(' · ')};
    });
  }
  const edition=extra2017.get(paper.contentHash);
  if(edition && paper.id===edition.id && paper.examId==='EXM-2017-96' && paper.subject==='국어' &&
      paper.year==='2017' && paper.count===20 && paper.form===edition.form &&
      paper.pdfHash===edition.pdf && paper.answerHash===extra2017Key){
    return rows.map(q=>{
      const answer=edition.final[q.number-1];
      if(q.answer!==edition.archive[q.number-1] || answer===q.answer || q.answerConflict ||
          q.crosscheck!=='일치' || q.source!=='정답표')return q;
      return {...q,answer,crosscheck:'인사혁신처 2017년 10월 21일 추가선발 최종정답표 1쪽 연번 6, 7급 국어(한문 포함) '+
        paper.form+'책형 재대조 · 기존 자료 수록값 '+q.answer};
    });
  }
  if (local2025.get(paper.contentHash) !== paper.id || paper.pdfHash !== local2025Pdf ||
      paper.form !== 'B' || paper.year !== '2025' || paper.subject !== '행정학' || paper.count !== 20) return publishedSupplementRows(paper,rows);
  return rows.map(q => {
    if (q.answer || q.crosscheck || q.answerConflict || q.status !== '검토 필요' ||
        q.warnings.length !== 1 || q.warnings[0] !== 'NO_ANSWER') return q;
    return {...q, answer:finalRow[q.number-1], status:'공개 정답', warnings:[],
      source:'인사혁신처 공고 4742 · 2025 지방공무원 9급 최종정답표 3쪽 35행 B책형'};
  });
}

export function currentAnswerSummary(summary) {
  if(summary.hash===partitionContentHash||ratingContentHashes.has(summary.hash)||remediesHashes.has(summary.hash))return summary.final===20;
  return (!local2025.has(summary.hash) || summary.final === 20)&&!staleSupplementSummary(summary);
}

// These visual or incomplete text items have independently checked original pages,
// final-key rows and identical numbered choices in the education-office paper.
const local2024Key = '3a8d4bdb2783cd4ec52ab0b019465506e163f98f8a901863f17e00a8ccad3a7e';
const local2023Key = 'eab866c9995d9059e7e4ed5fca8c6e83e4833fb58c2fafe4b2fd3705b03cdba8';
// KMA notices 2073 and 2078 publish only booklet 가. The two official question
// PDFs are byte-identical to their national peers. The catalog keeps its raw 나 identity.
const weather2022Key='16a8575a8ae9237515c85b8555a02f79d828d35d9dcd55bd058b90723fa5c51e';
const weather2022=new Map([
  ['9f5a529687019a1b48cc168ebed1bfb65a45ac9055cfff11489e2175806dfd5a',
    {id:'PRB-960DE1A4EAEF462A',subject:'영어',serial:2,final:'12421142134324243413',peer:'PRB-1498FA9816D357C3',
     peerContent:'5422c6f969bfe3879a8c12a4710af8eb83c6edf9390b3b4ffebd8a913b07de69',pdf:'7a3859fd2bee10b33076fdf38328f362b5e3356590e6306602b40ca039658ac0'}],
  ['f7dd581f3b8224cfc3116b37b48a2277256b40d9ada15639e0593fd7103be1e3',
    {id:'PRB-E32F6A9C4A1774C5',subject:'국어',serial:1,final:'32432412432241434131',peer:'PRB-613CB0112258F767',
     peerContent:'2a9c26ad0d5b24da4d6d008fb31beb1c1f9c6b8b5c6347da03303a20a0b0175c',pdf:'fbed3f35b45287981da0d0ac38ec4704a7122f6b6a6c54917600f34ca83f9f70'}]
]);
function weatherBooklet(paper){
  const entry=weather2022.get(paper.contentHash);
  if(entry&&paper.id===entry.id&&paper.examId==='EXM-2022-42'&&paper.year==='2022'&&paper.form==='나'&&
     paper.subject===entry.subject&&paper.count===20&&!paper.pdfHash&&paper.answerHash===weather2022Key)return entry;
}
// In these editions the historical download nested the final PDFs in an additional ZIP.
// Bind only the independently checked printed answers which need the missing PDF at import.
const localEnglishPdf='8651c3dd2cdd16852c5715dd11f71cf7eb02d26da8e936d4051900a820efd104';
const localEnglishRows=new Map([[5,'2'],[6,'2'],[7,'1'],[8,'1'],[12,'3'],[14,'3']]);
// June 2020 notice 3765 has separate general and education PDFs. In each edition
// the numbered underline / insertion choices are printed inside the passage.
const localEnglishFinals={
  '2019':{general:'f70b353d50abc80153bfff91e70fba138529c4bfbbcdb7107b908bc8c1391425',
    education:'4792797c8acb4d398fbac2715d7917d210fc1fa7779d3129758d761c5a3a6e60'},
  '2020':{general:'6aec1f03f5d72b3add11a399d436b5b3c2468f13189cc475901fb18eb567888e',
    education:'a11225e99953f08004c925e7e34f8c9d8320a6ddba2e3d5563b649f42fc44ed1'},
  '2021':{general:'001fed43da993741509f0828c57282e421c54a30cb5b228aacf104f9a2d0cb0b',
    education:'5a847bc5ce1c28cf1adf939cbf9b34f122f562ecff33153dd5564f6075ab206b'}
};
// June 5, 2021 notice 3966. Attachments 477 (p2 row 14) and 479 (p1 row 11).
const june2021English={year:'2021',pdf:'930f5f708849c1e2e04ff144159f958428e3d03d2dc84988d5e070a4f67b7162',
  rows:new Map([[6,'4'],[7,'2'],[14,'2'],[20,'2']]),
  warnings:{6:'NO_STEM',7:'NO_STEM',14:'ANSWER_RANGE,FEW_CHOICES',20:'ANSWER_RANGE,FEW_CHOICES'}};
const june2019EnglishRows=new Map([[5,'4'],[10,'4'],[15,'4']]);
const localEnglishBooklets={
  A:{year:'2019',pdf:'6c7ce7ca2c80b01903c6e82fd49004306ec8b3a5e9edef095a8d02bf23be999b',rows:june2019EnglishRows},
  C:{year:'2019',pdf:'64663bad09217a47dce1bdb130c47b87ec415d0528835dbaaf0eb28dd9e66789',rows:june2019EnglishRows},
  B:{pdf:'625cfd15f0d1cfa5404291b29bd3739692bf5db28f76800eb68b28503d076712',rows:new Map([[7,'3'],[15,'3'],[19,'4']])},
  D:{pdf:'f7bb801a977dcf0e0e2f969dc708029593ac68a7bd35f070b417c432e20ced8b',rows:new Map([[8,'3'],[15,'3'],[19,'4']])}
};
function localEnglishEdition(form,content,education,booklet=localEnglishBooklets[form]){
  const year=booklet.year||'2020',keys=localEnglishFinals[year];
  return {...booklet,content,form,year,
    exam:'EXM-'+year+(education?'-43':'-33'),key:education?keys.education:keys.general,
    source:education?'제1회 지방직공무원 시험(시도교육청)':'제1회 지방직공무원 시험'};
}
const detachedEnglishKeys=new Map([
  ['PRB-B04D0BA12207FE51',localEnglishEdition('A','a5d82271d094bedca33761cb76ecb89884168ddaa48228eb2b509f85d04fb006',false,june2021English)],
  ['PRB-830CE4D3F1659920',localEnglishEdition('A','5d49f8840e78f23faed60806587c66092c73e5fafb081af0454f16dcdf145130',true,june2021English)],
  ['PRB-5DABFDDC8F981FA2',localEnglishEdition('A','96a1d49bd0cb059e833b8cc1cbb5062814a380d519168e110e5693c24a423833',false)],
  ['PRB-577D49EB4DE4192B',localEnglishEdition('A','05ff088bc20cdb4e2adbc91113a6e69449d67c37a576280130dd55cce3bae957',true)],
  ['PRB-C306F84484E49ADE',localEnglishEdition('C','180d6cc5894caa91e5a69f3abae09fb9b2eeca3acc1a03aad8812ff7ecc070ca',false)],
  ['PRB-F0F015A24FC8CFD5',localEnglishEdition('C','35b3bd4a680163e374a0fec89e6f6afb79353c0a566e2ea163cf2f3a69d7e529',true)],
  ['PRB-06BB52D3EAF7AA8E',localEnglishEdition('B','a33bb87685fb662dae2e85a992ac5c5bee907f8238a9607ea82c7140a4c309ec',false)],
  ['PRB-1EDA2D214170FC26',localEnglishEdition('B','695dac1422619d97347912f0763e775650545c2b711471489470c561905d28ce',true)],
  ['PRB-CCB435B32A7CA136',localEnglishEdition('D','f32e7ac74ece1837cd09c3fea00c60b25857c23e37d3dc3fc873f74f0df5c531',false)],
  ['PRB-4A2A749391F31ECA',localEnglishEdition('D','fbf2cc92b16ad7419a0fc4a735e4283725505386a509d19782a22153d30b46e4',true)],
  ['PRB-52AAEDC4CEFD4A67',{exam:'EXM-2022-43',year:'2022',form:'A',source:'제1회 지방직공무원 시험(시도교육청)',
    content:'df9ba4eba5f0e4e8f57ae4ab36e9407f7b608b66bba4cc2f5012e344e423fb48',pdf:localEnglishPdf,
    key:'cc86869ad1e05b5c7f38d8a5d7230663f3d7b212a9fc4a6d96210780ab947184',rows:localEnglishRows}],
  ['PRB-6AD07BFFA9384A6C',{exam:'EXM-2022-33',year:'2022',form:'A',source:'제1회 지방직공무원 시험',
    content:'97d3709646a152086e28ea773d23e83dd3f45bbd3b195b603e9476a60b65d047',pdf:localEnglishPdf,
    key:'f1a46c0d191557fed99aedbbc131d0de16f1cb98e143d28f2e87f83ad3b52799',rows:localEnglishRows}],
  ['PRB-78174F5DCBE50C1C',{exam:'EXM-2020-08',year:'2020',form:'가',source:'9급 공개경쟁채용시험',
    content:'a362754417281149e259b0ca3618fc05511006a43d010f16afafcc673a13201e',pdf:'aa954b56048ebddf9b788c6eb8a467343b49b39574a28e70c5dc0dc71712ad56',
    key:'2714eb5588be49bff4f015c77eaf0902bb5eae8f3bae1e086e53b92764f7468e',rows:new Map([[16,'4'],[17,'4']])}]
]);
export function detachedFinalKey(paper,row){
  if(paper.year==='2019'&&paper.subject==='국어')return local2019KoreanFinal(paper,row);
  if(paper.year==='2021'&&paper.subject==='국어')return local2021KoreanNoAnswer(paper,row);
  if(paper.year==='2025')return juneReviewedEnglishKey(paper,row);
  const entry=detachedEnglishKeys.get(paper.id);
  if(entry&&!paper.answerHash&&paper.subject==='영어'&&paper.count===20&&paper.examId===entry.exam&&
     paper.sourceExam===entry.source&&paper.year===entry.year&&paper.form===entry.form&&
     paper.pdfHash===entry.pdf&&paper.contentHash===entry.content&&row.id===paper.id+'-Q'+row.number&&
     row.source==='정답표'&&row.status==='검토 필요'&&row.answer&&!row.answerConflict&&!/충돌|불일치/.test(row.crosscheck||'')&&
     entry.rows.get(row.number)===row.answer&&(!entry.warnings||
       entry.warnings[row.number]===[...(row.warnings||[])].sort().join(',')))return entry.key;
}
const sharedPages = new Map([
  ['c7c7cb2d9d8e2832988c1ed5f723fc5b7c1fb2724e8a6d32f67f2119f915c6ed',
    {id:'PRB-5AFF3D6DAF2B868F', peer:'PRB-BA0B773FC6DA6EE8',
     form:'C',key:local2024Key,pdf:'673ed55e0a72535ee65255aaa9f6aaa58af9303bf71ee3245d9e246d0401dbf0', numbers:[6,12,16,18]}],
  ['1cd938edd25d52d7d59544c3cb07d7777f94d06a73fb673dbac5c91fb28c013d',
    {id:'PRB-F62D38DC4E223455', peer:'PRB-33F8F44AEA052140',
     form:'C',key:local2024Key,pdf:'4e1b58f66f787979072c9106409ef87cac50854df27ea784d578e38598a6d355', numbers:[10]}],
  ['e605553356096aff7630cae15430dd2d73ef101cc5f422a633b3c503f2be95da',
    {id:'PRB-15140AEC54202022',peer:'PRB-3DA94EF192BB39D5',form:'B',
     key:local2023Key,pdf:'df518ec9f07f11603278aea0ebf08333e7fa4d498fd5e69b54d79c4824425a71',numbers:[8]}],
  ['99a436876095de9d9fe7da3c2a64255bc22a6694da81e26dc65f5572c961aace',
    {id:'PRB-8B0D440302F9882D',peer:'PRB-D21D1C81886E5079',form:'B',key:local2023Key,
     peerContent:'02c1756b01603480fafc5a320d3780106f3753a723376b0faf899197c1e0e89c',
     pdf:'33f30bb4168b82b82f7435bf010bc6ddfd564dd9c05093b6bf9586c623b85414',
     numbers:Array.from({length:20},(_,i)=>i+1)}]
]);
export function sharedOriginal(paper, number, index) {
  const weather=weatherBooklet(paper);
  if(weather){
    const peer=index.byPaper.get(weather.peer);
    if(Number.isInteger(number)&&number>=1&&number<=20&&peer?.id===weather.peer&&peer.contentHash===weather.peerContent&&
       peer.pdfHash===weather.pdf&&peer.answerHash===weather2022Key&&peer.form==='가'&&peer.subject===paper.subject&&
       peer.examId==='EXM-2022-08'&&peer.year==='2022'&&peer.count===20&&!index.trashedPapers.has(peer.id))return peer;
    return;
  }
  const entry = sharedPages.get(paper.contentHash);
  if (!entry || paper.pdfHash || paper.id !== entry.id || paper.form !== entry.form || !entry.numbers.includes(number) ||
      paper.answerHash !== entry.key) return;
  const peer = index.byPaper.get(entry.peer);
  if (peer?.pdfHash === entry.pdf && (!entry.peerContent || peer.contentHash === entry.peerContent) &&
      peer.form === paper.form && peer.subject === paper.subject &&
      peer.answerHash === paper.answerHash && !index.trashedPapers.has(peer.id)) return peer;
}
