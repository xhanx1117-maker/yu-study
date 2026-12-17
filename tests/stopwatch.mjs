import test from 'node:test';
import assert from 'node:assert/strict';
import {createStopwatch,stopwatchText} from '../src/stopwatch.js';

test('Space cycle holds the exact end time until the separate reset',()=>{
  const watch=createStopwatch();
  assert.equal(watch.state,'idle');
  assert.equal(watch.read(123),0);
  watch.press(0);
  assert.equal(watch.state,'running');
  assert.equal(watch.read(210),210);
  // No paints at all for the rest of this question.
  watch.press(142199.5);
  assert.equal(watch.state,'stopped');
  assert.equal(watch.read(999999),142199.5);
  assert.equal(stopwatchText(watch.read(999999)),'02:22.19');
  watch.press(1000000);
  assert.equal(watch.state,'idle');
  assert.equal(watch.read(1001000),0);
  watch.press(1001000);
  assert.equal(watch.state,'running');
  assert.equal(watch.read(1001123),123);
});

test('A zero-duration stop is distinct from reset',()=>{
  const watch=createStopwatch();
  watch.press(40);watch.press(40);
  assert.equal(watch.state,'stopped');
  assert.equal(watch.read(100),0);
  watch.press(110);
  assert.equal(watch.state,'idle');
});

test('Stopwatch display truncates at hundredths and never wraps minutes',()=>{
  for(const [ms,value] of [[0,'00:00.00'],[9.99,'00:00.00'],[10,'00:00.01'],[59999,'00:59.99'],
    [60000,'01:00.00'],[3600000,'60:00.00'],[6000010,'100:00.01']]){
    assert.equal(stopwatchText(ms),value);
  }
});
