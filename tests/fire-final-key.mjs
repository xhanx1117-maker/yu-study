import test from 'node:test';
import assert from 'node:assert/strict';
import {fireFinalRow} from '../src/fire-final-key.js';

const paper={hash:'cd7241c95e1b6badc7f46e6af3904f861345ae5b193061ff9afb9a869633c7e9',
  count:25,countKnown:true,year:'2024',exam:'소방',subject:'행정법',filename:'2024 소방간부후보생 행정법 문제.pdf'};
const key={hash:'fba9b2b571e73fa716d1fc2ec1c97525c515d595697fad74d13e411b39040d3d',combined:true,authority:'공식',answerEdition:'최종'};
const group=(answers,state='연결 완료',needsReview=false)=>({answers,status:{answers:{state,needsReview}}});

test('30th fire candidate final is scoped to the printed paper, agency row and compatible existing links',()=>{
  const row=fireFinalRow(paper,group([key]));
  assert.equal(row.hash,key.hash);
  assert.deepEqual([...row.answers].map(Number),[1,4,3,2,4,3,5,5,2,3,3,1,4,2,2,3,3,2,4,5,3,1,5,4,1]);
  assert.equal(fireFinalRow(paper,group([],'기기 내 후보 없음')).hash,key.hash);
  for(const part of [{hash:key.hash},{subject:'행정학'},{year:'2023'},{count:20},{form:'A'},{exam:'해양경찰'},
    {cohort:'29'},{round:'추가'},{grade:'9급'},{date:'2024-03-30'},{deleted:true},{fileMissing:true}]){
    assert.equal(fireFinalRow({...paper,...part},group([key])),undefined);
  }
  for(const g of [group([key,key]),group([{...key,hash:paper.hash}]),group([{...key,authority:'비공식'}]),
    group([{...key,answerEdition:'잠정'}]),group([],'연결 해제'),group([key],'판정 보류',true)]){
    assert.equal(fireFinalRow(paper,g),undefined);
  }
});
