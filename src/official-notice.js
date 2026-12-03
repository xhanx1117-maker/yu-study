import {identity} from './exam-identity.js';

// The ministry's separate recruitment notice has its own final-key table.
// The administration booklet is filed under the recruitment year and the
// administrative law booklet under the sitting year. Both are from notice 6003.
const source='https://gongmuwon.gosi.kr/oprut/EvmArPrblmCransGdDtl.do?bbsId=BBSMSTR_000000000138&pstId=6003';
const editions=new Map([
  ['PRB-7F27444BAEC0EF13',{subject:'행정학',year:'2025',
    manifest:'0be27a085b63d903db52f6da2e02c8ce6a36c7ae985b5d55523a5042a9413c55',
    pdf:'d32d2c80a586977ac46779a2a047d8e8c1ea6db169598e346cb9e2dc13c22bb6',
    content:'8e51aa3eebfe9711ce28b1ce4bddb1c3337892c6695ff67f00ed1dbefec76dc4'}],
  ['PRB-CE5B06A1E50281B7',{subject:'행정법',year:'2026',
    manifest:'93cdf4e948561d3d3b5938934779cb17c85218138569dcb590db0ac0331876f9',
    pdf:'920b13d373b7510157c60dfc594442732f09ed24848d59a9e93697519b38b28c',
    content:'6b31173dacdb627c3ee599d9ab894d59d9beba305dd699df8bd87df4e9996ba6'}],
]);
export const isNoticeEntry=p=>editions.has(p.id)||p.track==='mpm-notice';

export function validNoticeCatalog(catalog,manifestHash){
  const edition=catalog.papers?.length===1&&editions.get(catalog.papers[0]?.id);
  return !!edition&&catalog.format==='yu-study-mpm-notice'&&catalog.version===1&&catalog.source===source&&manifestHash===edition.manifest;
}

export function matchesNoticeOriginal(d,p){
  const edition=editions.get(p.id);
  if(!edition||p.examId!=='EXM-2025-6003-labor-7'||p.track!=='mpm-notice'||p.pdfHash!==edition.pdf||
    p.contentHash!==edition.content||
    p.answerHash!=='aacfdeca1443ca127e61ab7d49c770a89ea3c180daf01d995c8303b0197c7527'||
    p.year!==edition.year||p.exam!=='국가직 7급'||p.subject!==edition.subject||p.form!=='가'||p.date!=='2026-01-24'||
    p.count!==25||p.available!==25||d.hash!==edition.pdf||d.officialPaperId&&d.officialPaperId!==p.id)return false;
  const a=identity(d);
  return a.year===p.year&&a.subject===p.subject&&a.exam==='국가직'&&(!a.grade||a.grade==='7급')&&
    a.forms.every(form=>form===p.form)&&(!a.date||a.date===p.date)&&(!a.schedule||a.schedule==='2차')&&
    (!a.agency||a.agency==='인사혁신처')&&(!a.round||a.round==='2')&&
    (!a.recruitmentYear||a.recruitmentYear==='2025')&&!a.cohort&&!a.rank&&
    (!(d.countKnown||d.countLocked)||d.count===p.count);
}
