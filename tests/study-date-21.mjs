import assert from 'node:assert/strict';
import test from 'node:test';
import {initial} from '../src/model.js';
import {exercisePool} from '../src/study-pool.js';

test('기출 후보는 한국 시행일이 된 뒤에만 학습 계획에 포함한다',()=>{
  const archive=initial();
  const doc={id:'synth',title:'2027 국가직 9급 행정법',filename:'2027 국가직 9급 행정법.pdf',
    hash:'1'.repeat(64),year:'2027',heldYear:'2027',examDate:'2027-01-02',subject:'행정법',
    exam:'국가직',grade:'9급',form:'가',type:'기출문제지',count:1};
  archive.documents.push(doc);
  const catalog=time=>exercisePool(archive,{paperFor:()=>null,virtual:[]},
    new Set([doc.hash]),new Date(time)).catalog.map(r=>r.doc.id);
  assert.deepEqual(catalog('2026-12-31T14:59:59Z'),[]);
  assert.deepEqual(catalog('2027-01-01T14:59:59Z'),[]);
  assert.deepEqual(catalog('2027-01-01T15:00:00Z'),['synth']);
  doc.heldYearConflict=true;
  assert.deepEqual(catalog('2027-01-01T15:00:01Z'),[]);
});
