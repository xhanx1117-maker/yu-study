import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectPrintRow} from '../src/print-review.js';

const common={page:1,x:.1,y:.1,w:.4,h:.2,shared:true};
const body={page:1,x:.1,y:.31,w:.4,h:.11};
const make=(regions,bankPassages)=>({
  doc:{title:'지역 시험',hash:'same'},requiresPassage:true,bankPassages,
  question:{number:9,reviewed:true,regions}
});
test('training: attach a matching bank passage once to the old original body',()=>{
  const row=make([body],[common]);
  const next=inspectPrintRow(row,{},new Set());
  assert.deepEqual(row.question.regions,[body]);
  assert.deepEqual(next.question.regions,[body,common]);
  assert.deepEqual(inspectPrintRow(next,{},new Set()).question.regions,next.question.regions);
  const unflagged=make([{...common,shared:false},body],[common]);
  assert.deepEqual(inspectPrintRow(unflagged,{},new Set()).question.regions,[common,body]);
});
test('training: preserve a complete hand crop and stop a partial shared reading',()=>{
  const combined=make([{...body,y:.09,h:.35}],[common]);
  const checked=inspectPrintRow(combined,{},new Set());
  assert.ok(checked.containsPassage);
  assert.deepEqual(checked.question.regions,combined.question.regions);
  assert.throws(()=>inspectPrintRow(make([{...body,y:.22,h:.2}],[common]),{},new Set()),/공통 지문과 본문/);
  assert.equal(inspectPrintRow(make([body]),{8:{regions:[common]}},new Set()).containsPassage,undefined);
});
