import test from 'node:test';
import assert from 'node:assert/strict';
import {resourceAnswerCell} from '../src/resource-answer-grid.js';

test('answer tiles visibly show only question number and answer without losing accessible status',()=>{
  const html=resourceAnswerCell(7,{status:'공식 답안 대조 해설 제시 답',answer:'2'});
  assert.match(html,/aria-label="7번 · 공식 답안 대조 해설 제시 답 · 2"/);
  assert.match(html,/data-number="7"/);
  assert.match(html,/><small>7번<\/small><strong>②<\/strong><\/button>$/);
});
test('answer tiles preserve multiple answers, invalidated questions and unknown answers',()=>{
  assert.match(resourceAnswerCell(5,{status:'공식 최종 정답',answer:'1,4'}),/<strong>①,④<\/strong>/);
  assert.match(resourceAnswerCell(5,{status:'공식 최종 정답',answer:'모두 정답'}),/<strong>모두 정답<\/strong>/);
  assert.match(resourceAnswerCell(5,{}),/<strong class="key-unavailable">—<\/strong>/);
});
