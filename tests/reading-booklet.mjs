import assert from 'node:assert/strict';
import test from 'node:test';
import {readingBookletRows} from '../src/reading-booklet.js';

test('a complete printed range moves its shared text for display without editing bank or answer data',()=>{
  const items=[1,2,3].map(number=>({number,parts:['','발문','','가','나','다','라',''],answer:'4'}));
  items[0].parts[6]+=' ※ 다음 글을 읽고 물음에 답하시오. [문 2. ～ 문 3.] 예시 공통 지문';
  const original=structuredClone(items),view=readingBookletRows(items);
  assert.equal(view[0].parts[6],'라');
  assert.equal(view[1].parts[0],'예시 공통 지문');assert.equal(view[2].parts[0],view[1].parts[0]);
  assert.deepEqual(items,original);
  for(const rows of [items.slice(0,2),[items[0],items[1],{...items[2],parts:['다른 지문',...items[2].parts.slice(1)]}]]){
    assert.deepEqual(readingBookletRows(rows),rows);
  }
});
