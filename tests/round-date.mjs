import test from 'node:test';
import assert from 'node:assert/strict';
import {roundDate} from '../src/round-picker.js';

test('round labels use the study day in Seoul, including midnight and the year boundary',()=>{
  assert.equal(roundDate('2026-12-26T14:59:59.999Z'),'2026.12.26');
  assert.equal(roundDate('2026-12-26T15:00:00.000Z'),'2026.12.27');
  assert.equal(roundDate('2026-12-26T15:20:00Z'),'2026.12.27');
  assert.equal(roundDate('2026-12-27T00:20:00+09:00'),'2026.12.27');
  assert.equal(roundDate('2026-12-31T10:01:00-05:00'),'2027.01.01');
});

test('legacy dates, years and unknown local times are not shifted or guessed',()=>{
  assert.equal(roundDate('2026-12-27'),'2026.12.27');
  for(const date of ['2026','2026-12-26T15:20:00','2026-02-30T15:30:00Z','기록 없음'])
    assert.equal(roundDate(date),date);
  assert.equal(roundDate(undefined),'날짜 미상');
});
