import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ratingTableEdition,ratingTableRows,ratingTableHtmlKey} from '../src/official-rating-table.js';
import {currentAnswerSummary} from '../src/official-corrections.js';

const paper={id:'PRB-892E36DC142D23FC',examId:'EXM-2009-33',sourceExam:'제1회 지방직공무원 시험',
  year:'2009',subject:'행정학',subjectCode:'793',form:'C',count:20,available:20,answerHash:'',
  contentHash:'8a7e39eb7a70c937ff227dddef6a416346d32fcdb168fe931792f2302af9fe4c',
  pdfHash:'fc812fc842f8627e57a2b89e24856282d5a18156fc6d60026c3ccaf4982f5e4b'};
const edition=ratingTableEdition(paper);
const passage=[
  'ㄱ. 가','ㄴ. 나','ㄷ. 다','ㄹ. 라',
  '| | [[밑줄]] ㄱ [[/밑줄]] | [[밑줄]] ㄴ [[/밑줄]] | [[밑줄]] ㄷ [[/밑줄]] | [[밑줄]] ㄹ [[/밑줄]] |',
  '|---|---|---|---|---|',
  '| ① | 역량평가제 | 직무성과관리제 | 다면평가제 | 근무성적평정제 |',
  '| ② | 다면평가제 | 역량평가제 | 직무성과관리제 | 근무성적평정제 |',
  '| ③ | 역량평가제 | 근무성적평정제 | 다면평가제 | 직무성과관리제 |',
  '| ④ | 다면평가제 | 직무성과관리제 | 역량평가제 | 근무성적평정제 |'
].join('\n');
const raw={number:5,id:paper.id+'-Q5',group:'26741',answer:'1',source:'사이트',status:'검토 필요',
  warnings:['FEW_CHOICES'],crosscheck:'비교불가(선택지 텍스트 없음)',parts:[passage,'연결','','','','','','']};

test('bind the rating grid to the respective booklet and four printed column labels',()=>{
  for(const field of Object.keys(paper))assert.equal(ratingTableEdition({...paper,[field]:'wrong'}),undefined,field);
  const unrelated={...raw,number:4,id:paper.id+'-Q4'};
  const rows=[unrelated,raw],snapshot=structuredClone(rows),out=ratingTableRows(edition,rows);
  assert.deepEqual(rows,snapshot);assert.equal(out[0],unrelated);
  assert.equal(out[1].id,raw.id);assert.equal(out[1].answer,raw.answer);
  assert.equal(out[1].parts[3],'ㄱ. 역량평가제 · ㄴ. 직무성과관리제 · ㄷ. 다면평가제 · ㄹ. 근무성적평정제');
  assert.equal(out[1].status,'공개 정답');assert.equal(out[1].parts.filter(Boolean).length,6);
  for(const bad of [{answerConflict:true},{answer:'2'},{warnings:['NO_STEM']},{source:'정답표'},
    {parts:[passage.replace('①','④'),...raw.parts.slice(1)]},{parts:[passage.replace('역량평가제','잘못된 셀'),...raw.parts.slice(1)]}]){
    const wrong=[{...raw,...bad}];assert.equal(ratingTableRows(edition,wrong),wrong);
  }
  assert.equal(currentAnswerSummary({hash:paper.contentHash,final:19}),false);
  assert.equal(currentAnswerSummary({hash:paper.contentHash,final:20}),true);
});
test('only reviewed add-if-missing rows may bind the independent HTML and printed crop',()=>{
  const [row]=ratingTableRows(edition,[raw]);
  const [x,y,w,h]=edition.crop;
  const item={onlyIfMissing:true,originalReviewed:true,answerReviewed:true,sourceFileHash:paper.pdfHash,answer:'1',
    originalRegions:[{x,y,w,h,page:1}],officialHtmlEvidence:{sha256:edition.html,form:'C',field:'cransNo5',examDate:'2009-05-23',answer:'1'}};
  assert.equal(ratingTableHtmlKey(edition,row,item),edition.html);
  for(const prop of ['onlyIfMissing','originalReviewed','answerReviewed','sourceFileHash','answer','officialHtmlEvidence']){
    assert.equal(ratingTableHtmlKey(edition,row,{...item,[prop]:null}),undefined);
  }
  for(const region of [[],[null],[{x,y,w,h,page:2}],[{x:x+.001,y,w,h,page:1}]]){
    assert.equal(ratingTableHtmlKey(edition,row,{...item,originalRegions:region}),undefined);
  }
  for(const field of Object.keys(item.officialHtmlEvidence)){
    assert.equal(ratingTableHtmlKey(edition,row,{...item,officialHtmlEvidence:{...item.officialHtmlEvidence,[field]:'other'}}),undefined);
  }
  assert.equal(ratingTableHtmlKey(edition,raw,item),undefined);
});
