import test from 'node:test';
import assert from 'node:assert/strict';
import {canDiscoverCount,expandedScanCount} from '../src/scan-count.js';

const paper={id:'p',hash:'same-source',year:'2024',count:2};
const row=page=>({regions:[{page}],text:'① ② ③ ④'});
const map={1:row(1),2:row(1),3:row(2),4:row(2)};

test('discover a missing count only for a current local paper with compatible dates',()=>{
  assert.equal(canDiscoverCount(paper,[paper]),true);
  for(const change of [{countLocked:true},{countKnown:true},{officialPaperId:'known'},{combined:true},
    {deleted:true},{year:'2014'},{year:'2027'},{year:'',recruitmentYear:'2024'},{heldYearConflict:true}]){
    const doc={...paper,...change};assert.equal(canDiscoverCount(doc,[doc]),false);
  }
  assert.equal(canDiscoverCount(paper,[paper,{...paper,id:'another',heldYear:'2014'}]),false);
});

test('expand only for a continuous numbered sequence with source regions through the last page',()=>{
  assert.equal(expandedScanCount(paper,map,2,[]),4);
  assert.equal(expandedScanCount({...paper,count:4},map,2,[]),null);
  assert.equal(expandedScanCount({...paper,count:9},map,2,[]),null);
  assert.equal(expandedScanCount(paper,{1:row(1),3:row(2),4:row(2)},2,[]),null);
  assert.equal(expandedScanCount(paper,map,3,[]),null);
  assert.equal(expandedScanCount(paper,{...map,4:{regions:[{page:2,shared:true}]}},2,[]),null);
  assert.equal(expandedScanCount(paper,map,2,[{doc:'p',number:5}]),null);
  assert.equal(expandedScanCount(paper,map,2,[{doc:'other',number:5}]),4);
});
