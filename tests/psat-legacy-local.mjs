import test from 'node:test';
import assert from 'node:assert/strict';
import {resourceIndex} from '../src/study-resources.js';

test('regular 7급 PSAT reuses a legacy national card only for the same printed edition',()=>{
  const paper={id:'verbal',subject:'국어',exam:'7급 PSAT',section:'언어논리',track:'psat-verbal',
    year:'2021',form:'나',count:25,pdfHash:'paper-bytes',date:'2021-07-10'};
  const doc={id:'existing',subject:'국어',exam:'국가직 7급',year:'2021',form:'나',count:25,
    hash:'paper-bytes',type:'기출문제지',filename:'2021_7급_언어논리.pdf'};
  const match=(local,catalog)=>resourceIndex({documents:[local],officialPapers:[catalog]}).paperFor(local);
  assert.equal(match(doc,paper)?.id,paper.id);
  for(const changes of [{form:'가'},{year:'2020'},{hash:'other'},{date:'2021-07-11'},
    {exam:'국가직 9급'},{count:20},{title:'민간경력자 언어논리'},{officialPaperId:'other'}]){
    assert.equal(match({...doc,...changes},paper),undefined);
  }
  assert.equal(match(doc,{...paper,exam:'민경채 PSAT'}),undefined);
});
