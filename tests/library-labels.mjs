import test from 'node:test';
import assert from 'node:assert/strict';
import {classifyExam} from '../src/exam-catalog.js';
import {paperDisplayTitle} from '../src/library-labels.js';

test('compact PDF dates classify without trusting a conflicting parent folder',()=>{
  const filename='260620 지방 9급 행정학개론(가상자료장식)-C.pdf';
  const paper=classifyExam(filename);
  assert.deepEqual([paper.year,paper.date,paper.exam,paper.subject,paper.form],['2026','2026-06-20','지방직 9급','행정학','C']);
  assert.equal(paperDisplayTitle(paper),'2026 지방직 9급 행정학');
  assert.equal(paper.filename,filename);
  assert.equal(paper.title,filename.slice(0,-4));
  const conflict=classifyExam('2025 지방직/20260620 지방직 9급 행정학-C.pdf');
  assert.ok(conflict.reviewReasons.includes('연도 불일치'));
  assert.equal(paperDisplayTitle(conflict),conflict.title);
  assert.equal(classifyExam('260230 지방 9급 행정학.pdf').date,'');
  assert.equal(classifyExam('260620 스캔.pdf').date,'');
});

test('normal views use verified metadata and leave original titles untouched; unknown grades and conflicts are not guessed',()=>{
  const paper=classifyExam('2026 국가직 7급 행정법_가.pdf');
  const custom={...paper,title:'내가 고른 제목'};
  assert.equal(paperDisplayTitle(custom),'2026 국가직 7급 행정법');
  assert.equal(custom.title,'내가 고른 제목');
  assert.equal(paperDisplayTitle({...paper,title:'공식 판본',bankOnly:true}),'2026 국가직 7급 행정법');
  assert.equal(paperDisplayTitle({...paper,filename:undefined,exam:'국가7급'}),'2026 국가직 7급 행정법');
  for(const f of [{year:''},{subject:'미분류'},{type:'정답지'},{reviewReasons:['시행일 불일치']},{exam:'지방직',grade:''},{grade:'9급'}]){
    assert.equal(paperDisplayTitle({...paper,...f}),paper.title);
  }
});
