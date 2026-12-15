import test from 'node:test';
import assert from 'node:assert/strict';
import {printedNumber} from '../src/printed-number.js';
import {columnNumbers} from '../src/exam-regions.js';

const line=s=>Array.from(s,(char,i)=>({char,l:4+i*6,r:8+i*6,t:97,b:90,base:90,object:i+1}));
const bounds=[0,0,250,100];

test('only replace the known number at the beginning of a question',()=>{
  const chars=line('문12.가');
  const stamp=printedNumber(chars,bounds,12);
  assert.equal(stamp.separate,true);
  assert.deepEqual([...stamp.objects],[1,2,3,4]);
  assert.ok(stamp.box.limit<chars[4].l);
  assert.equal(printedNumber(chars,bounds,2),undefined);
  assert.equal(printedNumber(line('8.5점'),bounds,8),undefined);
  assert.equal(printedNumber(line('가12.나'),bounds,12),undefined);
});

test('never remove an object that contains the stem or overlaps other ink',()=>{
  const chars=line('12.가').map(c=>({...c,object:1}));
  assert.equal(printedNumber(chars,bounds,12).separate,false);
  assert.equal(printedNumber([...chars,{...chars[0],base:86,object:2}],bounds,12),undefined);
  assert.equal(printedNumber(chars,[5,0,250,100],12),undefined);
  assert.equal(printedNumber(chars,[-30,0,250,100],12),undefined);
});

test('framed text and isolated screenshot markers need positive evidence',()=>{
  const marker=line('7.');
  assert.equal(printedNumber(marker,bounds,7),undefined);
  const near={char:'A',l:22,r:28,t:93,b:86,base:86,object:3};
  assert.ok(printedNumber([...marker,near],bounds,7));
  const far={...near,b:35,t:42,base:35};
  assert.equal(printedNumber([...marker,far],bounds,7),undefined);
  assert.ok(printedNumber([...marker,{...far,char:'①'}],bounds,7));
});

test('indented numbered paragraphs do not become exam question boundaries',()=>{
  const candidates=[{x:.05,str:'1. 다음'},{x:.088,str:'2. 귀 기관'},{x:.058,str:'2. 다음'}];
  assert.deepEqual(columnNumbers(candidates),[candidates[0],candidates[2]]);
  assert.deepEqual(columnNumbers([]),[]);
});
