import test from 'node:test';
import assert from 'node:assert/strict';
import {resourceIndex} from '../src/study-resources.js';
import {matchesNoticeOriginal,isNoticeEntry,validNoticeCatalog} from '../src/official-notice.js';

const p={id:'PRB-7F27444BAEC0EF13',examId:'EXM-2025-6003-labor-7',track:'mpm-notice',
  pdfHash:'d32d2c80a586977ac46779a2a047d8e8c1ea6db169598e346cb9e2dc13c22bb6',
  contentHash:'8e51aa3eebfe9711ce28b1ce4bddb1c3337892c6695ff67f00ed1dbefec76dc4',
  answerHash:'aacfdeca1443ca127e61ab7d49c770a89ea3c180daf01d995c8303b0197c7527',
  year:'2025',subject:'행정학',exam:'국가직 7급',form:'가',date:'2026-01-24',count:25,available:25};
const d={id:'stored-paper',type:'기출문제지',subject:p.subject,hash:p.pdfHash,year:p.year,exam:p.exam,count:20};
const index=documents=>resourceIndex({documents,officialPapers:[p],questions:[],notes:[],sessions:[]});

test('separate public notice binds the original with a provisional count',()=>{
  assert.equal(index([d]).paperFor(d),p);
  assert.equal(index([{...d,form:'가',count:25,countKnown:true}]).paperFor(d),p);
});

test('different exam, bytes, declared edition or confirmed count stay separate',()=>{
  for(const patch of [{hash:'f'.repeat(64)},{year:'2026'},{exam:'국가직 9급'},{form:'나'},
    {date:'2025-09-20'},{schedule:'정규'},{countLocked:true},{officialPaperId:'different'}]){
    const other={...d,...patch},i=index([other]);
    assert.equal(i.paperFor(other),undefined);
    assert.equal(i.virtual.length,0);
  }
  const trashed=index([{...d,deleted:true}]);
  assert.equal(trashed.trashedPapers.has(p.id),true);
  assert.equal(trashed.virtual.length,0);
  assert.equal(matchesNoticeOriginal(d,{...p,answerHash:'e'.repeat(64)}),false);
});

test('reserved paper requires the separately published manifest',()=>{
  const catalog={format:'yu-study-mpm-notice',version:1,source:'https://gongmuwon.gosi.kr/oprut/EvmArPrblmCransGdDtl.do?bbsId=BBSMSTR_000000000138&pstId=6003'};
  const hash='0be27a085b63d903db52f6da2e02c8ce6a36c7ae985b5d55523a5042a9413c55';
  assert.ok(validNoticeCatalog(catalog,hash));
  assert.equal(validNoticeCatalog(catalog,'0'.repeat(64)),false);
  assert.equal(validNoticeCatalog({...catalog,source:'different'},hash),false);
  assert.equal(isNoticeEntry({...p,track:undefined}),true);
});
