import {test} from 'node:test';
import assert from 'node:assert/strict';
import {partitionEdition,partitionContentHash,restorePartition} from '../src/official-law-partition.js';
import {currentAnswerSummary} from '../src/official-corrections.js';

const id='PRB-CAEA8FB92F8B16B9';
const edition={id,contentHash:partitionContentHash,year:'2013',form:'인',subject:'행정법',examId:'EXM-2013-08',
  sourceExam:'9급 공개경쟁채용시험',count:20,available:20,
  pdfHash:'2f64d4c6cf123464b06ab7f39a50641931fba0d2b44da097f25ab4fc3deaaa54',
  answerHash:'06fa02841dc0adb501c81d02bdc7e3370417f2712f2db5b531b3f596a401c533'};
const options=['가','나','다','라'],lines=options.map((v,i)=>'①②③④'[i]+' '+v).join('\n');
function example(){
  const rows=Array.from({length:5},(_,i)=>({id:id+'-Q'+(i+3),number:i+3,answer:'21423'[i],
    group:'stored-'+i,status:'검토 필요',source:'정답표',warnings:['STEM_SPLIT'],
    parts:['','조항'+(i+3),'','','','','','']}));
  rows[0].parts[0]='대상 시설';rows[0].parts[1]='질문3';
  rows[4].parts[0]=[lines,...[4,5,6].map(n=>'문 '+n+'. 질문'+n+'\n'+lines),'문 7. 질문7'].join('\n');
  rows[4].parts.splice(3,4,...options);
  return rows;
}
test('only the damaged national booklet uses the printed partition and invalidates its stale coverage',()=>{
  assert.ok(partitionEdition(edition));
  for(const k of Object.keys(edition))assert.equal(partitionEdition({...edition,[k]:'other'}),false,k);
  assert.equal(currentAnswerSummary({hash:partitionContentHash,final:15,review:5}),false);
  assert.ok(currentAnswerSummary({hash:partitionContentHash,final:20,review:0}));
});
test('recover five printed rows together without mutating records or replacing their identities',()=>{
  const raw=example(),before=structuredClone(raw),out=restorePartition(raw);
  assert.deepEqual(raw,before);
  assert.deepEqual(out.map(r=>r.parts[1]),[3,4,5,6,7].map(n=>'질문'+n));
  assert.deepEqual(out.map(r=>[r.id,r.group,r.answer]),raw.map(r=>[r.id,r.group,r.answer]));
  assert.ok(out.every(r=>r.status==='공개 정답'&&r.parts.slice(3,7).join('')==='가나다라'));
  assert.equal(out[0].parts[0],'대상 시설\n4. 조항4\n5. 조항5\n6. 조항6\n7. 조항7');
  for(const changed of [{id:'wrong'},{source:'가답안'},{answer:'4'},{answerConflict:true}]){
    const broken=example();Object.assign(broken[0],changed);assert.equal(restorePartition(broken),broken);
  }
  const broken=example();broken[4].parts[0]=broken[4].parts[0].replace('문 4.','문 9.');
  assert.equal(restorePartition(broken),broken);
});
