import {identity} from './exam-identity.js';

// The ministry's separate recruitment notice has its own final-key table.
// This edition is valid only for the already stored paper from notice 6003.
const id='PRB-7F27444BAEC0EF13';
const source='https://gongmuwon.gosi.kr/oprut/EvmArPrblmCransGdDtl.do?bbsId=BBSMSTR_000000000138&pstId=6003';
const pdf='d32d2c80a586977ac46779a2a047d8e8c1ea6db169598e346cb9e2dc13c22bb6';
export const isNoticeEntry=p=>p.id===id||p.track==='mpm-notice';

export function validNoticeCatalog(catalog,manifestHash){
  return catalog.format==='yu-study-mpm-notice'&&catalog.version===1&&catalog.source===source&&
    manifestHash==='0be27a085b63d903db52f6da2e02c8ce6a36c7ae985b5d55523a5042a9413c55';
}

export function matchesNoticeOriginal(d,p){
  if(p.id!==id||p.examId!=='EXM-2025-6003-labor-7'||p.track!=='mpm-notice'||p.pdfHash!==pdf||
    p.contentHash!=='8e51aa3eebfe9711ce28b1ce4bddb1c3337892c6695ff67f00ed1dbefec76dc4'||
    p.answerHash!=='aacfdeca1443ca127e61ab7d49c770a89ea3c180daf01d995c8303b0197c7527'||
    p.year!=='2025'||p.exam!=='국가직 7급'||p.subject!=='행정학'||p.form!=='가'||p.date!=='2026-01-24'||
    p.count!==25||p.available!==25||d.hash!==pdf||d.officialPaperId&&d.officialPaperId!==p.id)return false;
  const a=identity(d);
  return a.year===p.year&&a.subject===p.subject&&a.exam==='국가직'&&(!a.grade||a.grade==='7급')&&
    a.forms.every(form=>form===p.form)&&(!a.date||a.date===p.date)&&(!a.schedule||a.schedule==='2차')&&
    (!a.agency||a.agency==='인사혁신처')&&(!a.round||a.round==='2')&&
    (!a.recruitmentYear||a.recruitmentYear===p.year)&&!a.cohort&&!a.rank&&
    (!(d.countKnown||d.countLocked)||d.count===p.count);
}
