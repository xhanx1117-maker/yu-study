import test from 'node:test';
import assert from 'node:assert/strict';
import {answerNumbers} from '../src/explanation-presentation.js';
import {resourceAnswerCell} from '../src/resource-answer-grid.js';

test('answer tiles visibly show only question number and answer without losing accessible status',()=>{
  const html=resourceAnswerCell(7,{status:'공식 답안 대조 해설 제시 답',answer:'2'});
  assert.match(html,/aria-label="7번 · 공식 답안 대조 해설 제시 답 · 2"/);
  assert.match(html,/data-number="7"/);
  assert.match(html,/><small>7번<\/small><strong>2<\/strong><\/button>$/);
});
test('display digits distinguish separate choices from text and keep their original order',()=>{
  assert.deepEqual(answerNumbers('④,①'),['4','1']);
  assert.deepEqual(answerNumbers('３ 및 ４'),['3','4']);
  assert.deepEqual(answerNumbers('취소 · ①'),[]);
  assert.deepEqual(answerNumbers('12'),[]);
});

test('answer tiles preserve multiple answers, invalidated questions and unknown answers',()=>{
  assert.match(resourceAnswerCell(5,{status:'공식 최종 정답',answer:'1,4'}),/<strong>1·4<\/strong>/);
  assert.match(resourceAnswerCell(5,{status:'공식 최종 정답',answer:'모두 정답'}),/<strong>모두 정답<\/strong>/);
  assert.match(resourceAnswerCell(5,{answer:'①④'}),/<strong>1·4<\/strong>/);
  assert.doesNotMatch(resourceAnswerCell(5,{answer:'10'}),/data-numeric-key/);
  assert.match(resourceAnswerCell(5,{}),/<strong class="key-unavailable">—<\/strong>/);
});
