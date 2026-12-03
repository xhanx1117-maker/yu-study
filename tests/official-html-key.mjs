import {test} from 'node:test';
import assert from 'node:assert/strict';
import {inlineEnglishHtmlKey} from '../src/official-html-key.js';

const editions=[
 ['PRB-03AD79AEEE17597B','인',5,'06ffb0adf59a9b9404fb464f452c233f051c74cdeae71a4ffa6f3ecff9e9f5cf','cf5add8b1936df8e26560a7b4cd6fdb3e0fbe67422b44affd77ad7582967d945','32219b80b7712ab80948883f0ba0f9d99cd9e1e08476e5c2a587b32d30f33ed2'],
 ['PRB-A437B611818BCD65','재',14,'fa01708c0a774f5b3d53bfe57941334726b9c2b2aea874ff471315a4e0b911bf','f3bd89c621e45464261df37834e56c30f8a3ab10928ee80fce19e21b2ff912e7','68bd65c9526452440b6866b614ca6a67ae0d6e65d2bde34e02fe7370b1cff73d']
];
test('printed inline English uses the matching final web table and exact answer cell for each edition',()=>{
  for(const [id,form,number,contentHash,pdfHash,key] of editions){
    const p={id,form,contentHash,pdfHash,examId:'EXM-2012-08',sourceExam:'9급 공개경쟁채용시험',year:'2012',subject:'영어',count:20,available:20};
    const row={number,id:id+'-Q'+number,answer:'4',status:'검토 필요',source:'사이트',crosscheck:'비교불가(선택지 텍스트 없음)',warnings:['FEW_CHOICES','ANSWER_RANGE']};
    const proof={sha256:key,examDate:'2012-04-07',notice:2201,answer:'4',field:'cransNo'+number,row:Math.ceil(number/5),pair:(number-1)%5+1};
    const item={onlyIfMissing:true,originalReviewed:true,answerReviewed:true,originalRegions:[{}],sourceFileHash:pdfHash,officialHtmlEvidence:proof};
    assert.equal(inlineEnglishHtmlKey(p,row,item),key);
    for(const k of Object.keys(p))assert.equal(inlineEnglishHtmlKey({...p,[k]:'other'},row,item),undefined,k);
    for(const other of [{id:'other'},{number:number+1},{answer:'2'},{source:'가답안'},{crosscheck:'불일치'},{answerConflict:true},{status:'공개 정답'},{warnings:[]}]){
      assert.equal(inlineEnglishHtmlKey(p,{...row,...other},item),undefined);
    }
    for(const k of Object.keys(proof))assert.equal(inlineEnglishHtmlKey(p,row,{...item,officialHtmlEvidence:{...proof,[k]:null}}),undefined,k);
    for(const k of ['onlyIfMissing','answerReviewed','originalReviewed','originalRegions','sourceFileHash','officialHtmlEvidence']){
      assert.equal(inlineEnglishHtmlKey(p,row,{...item,[k]:null}),undefined,k);
    }
  }
});
