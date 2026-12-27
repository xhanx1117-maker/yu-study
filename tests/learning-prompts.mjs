import test from 'node:test';
import assert from 'node:assert/strict';
import {paperGradePrompt} from '../src/grade-ui.js';

test('paper grading separates saved pencil answers, implicit correct answers and △',()=>{
  const copy=paperGradePrompt(25,4,3,2,false);
  assert.match(copy,/필기 답안 2개.+보존.+채점에는 쓰지.+수정할 수 없/);
  assert.match(copy,/표시하지 않은 18문항/);
  assert.match(copy,/정답 21개 \(△ 3개 포함\) · 오답 4개/);
});

test('blank paper explicitly warns about all correct, while zero remains a real score',()=>{
  const blank=paperGradePrompt(10,0,0,0,false);
  assert.match(blank,/표시가 없어요.+10문항 모두 정답/);
  assert.doesNotMatch(blank,/필기 답안/);
  const zero=paperGradePrompt(10,10,0,0,true);
  assert.match(zero,/다시 계산/);
  assert.match(zero,/정답 0개 · 오답 10개/);
  assert.doesNotMatch(zero,/표시하지 않은|모두 정답/);
  assert.doesNotMatch(paperGradePrompt(10,0,10,0,false),/표시가 없어요|표시하지 않은/);
});
