import test from 'node:test';
import assert from 'node:assert/strict';
import {editionSubjects,guideBooks,combinedHash,revisedGuideHash,guidePage} from '../src/guide-catalog.js';
import {b5Catalog,topicLabel,reviewLocation} from '../src/b5-types.js';
import {passageMarker,joinPassageRanges} from '../src/passage-range.js';

test('both original and A4 books resolve to the same subject and stable page numbers',()=>{
  assert.deepEqual(editionSubjects(combinedHash),['국어','영어']);
  assert.deepEqual(Object.keys(revisedGuideHash).sort(),Object.keys(guideBooks).sort());
  for(const [s,book] of Object.entries(guideBooks)){
    assert.deepEqual(editionSubjects(book.hash),[s]);
    if(revisedGuideHash[s]){
      assert.notEqual(book.hash,revisedGuideHash[s]);
      assert.match(revisedGuideHash[s],/^[a-f0-9]{64}$/);
      assert.deepEqual(editionSubjects(revisedGuideHash[s]),[s]);
    }
  }
  for(const id of [undefined,null,'','0'.repeat(64)])assert.deepEqual(editionSubjects(id),[]);
  for(const t of b5Catalog){
    const link=guidePage(t);
    assert.equal(link.start,t.page);
    assert.equal(link.end,t.page);
    assert.match(topicLabel(t),/풀이법 [0-9]+쪽/);
  }
});

test('an original guide pointer uses the same page without rewriting paper text',()=>{
  const text='안내문 · B5 4쪽\r\n복습 위치　쓰기 04 문단 배열 · B5 4쪽\r\n\r\n시간 배분　연습 1분 30초.';
  const result='안내문 · B5 4쪽\r\n복습 위치　쓰기 04 문단 배열 · 실전 풀이법 4쪽\r\n\r\n시간 배분　연습 1분 30초.';
  assert.equal(reviewLocation(text),result);
  assert.equal(reviewLocation(result),result);
  assert.equal(reviewLocation('복습 위치　쓰기 04 문단 배열 · B5 4쪽에 쓰기'),'복습 위치　쓰기 04 문단 배열 · B5 4쪽에 쓰기');
});

const part={pageWidth:500,pageHeight:800,x:50,y:80,width:220,height:150,range:{first:1,last:1,original:9}};
const marker={x:.103,y:.103,right:.16,str:'[8~9]',base:.115,bottom:.119,h:.016};
const print={...marker,x:.18,right:.49,str:'다음 글을 읽고 물음에 답하시오.'};
test('an isolated shared reading relabels only the bracketed prefix, including split runs',()=>{
  const split=joinPassageRanges([{...marker,str:'[8',right:.126},{...marker,x:.126,str:'~',right:.14},{...marker,x:.14,str:'9]'},print]);
  const a=passageMarker(split,part);
  assert.equal(a.text,'[1]');
  assert.ok(a.right<print.x*500-50);
  assert.equal(passageMarker([marker,print],{...part,range:{first:11,last:12,original:8}}).text,'[11 - 12]');
});
test('do not paint over a prompt, a figure, an unchanged or unrelated range',()=>{
  for(const lines of [[{...marker,str:'[8~9] 다음 글을'}],[marker,{...print,x:.16}],[{...marker,str:'[2~4]'}],[{...marker,x:.24,right:.3}],[{...marker,str:'문 9.'}],[print]]){
    assert.equal(passageMarker(lines,part),undefined);
  }
  assert.equal(passageMarker([marker,print],{...part,range:{first:8,last:9,original:8}}),undefined);
});
