import test from 'node:test';
import assert from 'node:assert/strict';
import {homeSources,worksheetHistory} from '../src/home-recent.js';
import {studyDay} from '../src/study-events.js';

test('hidden and court sources do not reappear on Home through PDF anchors or print references',()=>{
  const s={documents:[
    {id:'active',exam:'국가직'},{id:'answer',exam:'국가직'},
    {id:'hidden',libraryHidden:true,officialPaperId:'bank'},
    {id:'court',officialPaperId:'old'},{id:'gone',deleted:true},
    {id:'renamed',title:'법원 판결 기출',exam:'지방직',classificationLocked:true}
  ],officialPapers:[{id:'old',exam:'법원직'}],libraryCards:[{id:'excluded',excluded:true}],
  outputLog:['active#3','bank-Q1','hidden#4','court#1','gone#7','excluded-Q1'].map((q,i)=>({
    id:String(i),at:'2026-12-12T15:30:00Z',questions:[q]
  }))};
  const views=[{id:'active'},{id:'answer',anchor:'hidden'},{id:'hidden'},{id:'court'},{id:'gone'}];
  const before=structuredClone({s,views});
  const found=homeSources(s,views);
  assert.deepEqual(found.docs.map(d=>d.id),['active','answer','renamed']);
  assert.deepEqual(found.views,[{id:'active'}]);
  assert.deepEqual(found.outputs.map(q=>q.id),['0']);
  assert.equal(studyDay(found.outputs[0].at),'2026-12-13');
  assert.deepEqual({s,views},before);
});

test('restoring a copy brings its references back but leaves cleared logs and other hidden copies alone',()=>{
  const s={documents:[{id:'a',officialPaperId:'paper',deleted:true},{id:'b',officialPaperId:'paper'}],
    outputLog:[{id:'prior',at:'2026-12-08'},{id:'a',at:'2026-12-11',questions:['a#1','paper-Q1']},
      {id:'b',at:'2026-12-10',questions:['b#1','paper-Q1']}]};
  const recent=()=>homeSources(s,null,'2026-12-09').outputs.map(o=>o.id);
  assert.deepEqual(recent(),['b']);
  s.documents[0].deleted=false;
  assert.deepEqual(recent(),['a','b']);
});

test('subject history for a mixed worksheet scores by printed position in each attempt',()=>{
  const docs=new Map([['a',{subject:'행정학'}],['l',{subject:'행정법'}]]);
  const sheet={id:'sheet-id',title:'복습',refs:[{doc:'a',number:1},{doc:'l',number:1},{doc:'a',number:1},{doc:'l',number:8}],
    attempts:[{id:'first',confirmed:true,wrong:[2,4],uncertain:[3],updated:'2026-12-11'},{confirmed:false,wrong:[3],updated:'2026-12-12'}]};
  const before=structuredClone(sheet);
  const [full,partial]=worksheetHistory(sheet,docs);
  assert.deepEqual([full.sheet,full.attempt,full.number,partial.number],['sheet-id','first',1,2]);
  assert.equal(full.flags,1);
  assert.equal(full.subjectFlags.get('행정학'),1);
  assert.equal(full.subjectFlags.has('행정법'),false);
  assert.equal(full.score,'2 / 4');
  assert.equal(full.scores.get('행정학'),'2 / 2');
  assert.equal(full.scores.get('행정법'),'0 / 2');
  assert.equal(partial.scores.get('행정법'),'부분 채점 · 오답 0개');
  assert.equal(partial.scores.get('행정학'),'부분 채점 · 오답 1개');
  assert.deepEqual(sheet,before);
});
