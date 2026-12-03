import {test} from 'node:test';
import assert from 'node:assert/strict';
import {detachedFinalKey} from '../src/official-corrections.js';
import {boundExplanation} from '../src/personal-model.js';

const pdf='fb1d01f320c198ebff29d17c3789c35d04bf2dddb818203e746093b5ff97b717';
const editions=[
  ['PRB-B38F67DEEE33C909','EXM-2021-33','제1회 지방직공무원 시험',
    '4df0801c15babbf3c71d56905ffa1dc3f105bed74fb47fc0ec9a9373fbddf28c',
    '001fed43da993741509f0828c57282e421c54a30cb5b228aacf104f9a2d0cb0b'],
  ['PRB-310E2FF2B9261096','EXM-2021-43','제1회 지방직공무원 시험(시도교육청)',
    'e01c33f90cd3a4a8829dce589e5faad612d1acccaa8c4e72e1788b0ef2ae68f0',
    '5a847bc5ce1c28cf1adf939cbf9b34f122f562ecff33153dd5564f6075ab206b']
];
test('2021 final no-answer rulings bind to each sitting, paper, row and exact warning',()=>{
  for(const [id,examId,sourceExam,contentHash,key] of editions){
    const paper={id,examId,sourceExam,contentHash,pdfHash:pdf,answerHash:'',subject:'국어',year:'2021',form:'A',count:20};
    const row={id:id+'-Q3',number:3,source:'정답표',answer:'정답없음',status:'검토 필요',warnings:['ANSWER_FORMAT'],crosscheck:''};
    assert.equal(detachedFinalKey(paper,row),key);
    for(const change of [{id:'another'},{examId:'EXM-2021-08'},{sourceExam:'다른 시험'},{subject:'영어'},
      {form:'B'},{count:19},{year:'2020'},{contentHash:pdf},{pdfHash:contentHash},{answerHash:key}]){
      assert.equal(detachedFinalKey({...paper,...change},row),undefined);
    }
    for(const change of [{id:id+'-Q4'},{number:4},{source:'가답안'},{answer:'1'},{status:'공개 정답'},{warnings:[]},
      {warnings:['ANSWER_FORMAT','ANSWER_RANGE']},{crosscheck:'불일치'},{answerConflict:true}]){
      assert.equal(detachedFinalKey(paper,{...row,...change}),undefined);
    }
  }
});
test('a nonnumeric explanation requires the verified final ruling and a reason for each accepted meaning',()=>{
  const [pid,,,,answerPdfHash]=editions[0],parts=['','질문','','하나','둘','셋','넷',''];
  const source={id:pid+'-Q3',paperId:pid,number:3,subject:'국어',form:'A',parts,answer:'정답없음',
    answerStatus:'검토 필요',answerSource:'정답표',warnings:['ANSWER_FORMAT'],publishedNoAnswer:true,
    hasMatchedOriginals:true,originalRequired:true,sourceFileHash:pdf,answerPdfHash};
  const item={kind:'explanation',onlyIfMissing:true,questionIds:[source.id],paperId:pid,number:3,subject:'국어',
    form:'A',answer:'정답없음',sourceParts:parts,sourceFileHash:pdf,answerPdfHash,originalReviewed:true,
    answerReviewed:true,originalRegions:[{page:1,x:0,y:0,w:1,h:1}],title:'시험용',body:'뜻풀이를 대조한다.',
    options:parts.slice(3,7).map((text,i)=>({number:i+1,ox:'O',reason:'검증용 '+text})),
    sources:['최종표'],asOf:'2026-12-03',checkedAt:'2026-12-03'};
  assert.equal(boundExplanation(item,source).answer,'정답없음');
  for(const change of [{publishedNoAnswer:false},{warnings:['ANSWER_RANGE']},{hasMatchedOriginals:false},
    {answerConflict:true},{answerSource:'가답안'},{answerPdfHash:editions[1][4]}]){
    assert.throws(()=>boundExplanation(item,{...source,...change}));
  }
  for(const change of [{answer:'1'},{answer:'1,2,3,4'},{onlyIfMissing:false},{originalRegions:[]},
    {answerReviewed:false},{options:item.options.slice(0,3)},{options:item.options.map(o=>({...o,ox:'X'}))}]){
    assert.throws(()=>boundExplanation({...item,...change},source));
  }
});
