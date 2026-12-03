import test from 'node:test';
import assert from 'node:assert/strict';
import {heldFinalRow} from '../src/held-final-keys.js';

test('military grade 5 uses its own printed final row and preserves conflicting assignments',()=>{
  const paper={hash:'3c872b1c22ecad1c332459bac3af288c1592bef9cc96f93b14dd850af83cc064',year:'2021',subject:'행정법',exam:'군무원',count:25};
  const key={hash:'3ab7ae42d508d9bc3a5d9b66aee19f301c8715072efe3135a589c2c95edee5eb',authority:'공식',answerEdition:'최종'};
  const group={answers:[key],status:{answers:{state:'연결 완료',needsReview:false}}};
  assert.equal(heldFinalRow(paper,group).answers,'4121223134133144221134323');
  assert.equal(heldFinalRow(paper,{...group,answers:[]}).hash,key.hash);
  for(const change of [{year:'2023'},{subject:'행정학'},{exam:'지방직'},{count:20},{grade:'9급'},{form:'A'},{hash:key.hash},{deleted:true}]){
    assert.equal(heldFinalRow({...paper,...change},group),undefined);
  }
  for(const change of [{answers:[key,key]},{answers:[{...key,answerEdition:'잠정'}]},{answers:[{...key,hash:paper.hash}]},
    {status:{answers:{needsReview:true}}},{status:{answers:{state:'연결 해제'}}}]){
    assert.equal(heldFinalRow(paper,{...group,...change}),undefined);
  }
});
