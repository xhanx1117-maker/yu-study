import test from 'node:test';
import assert from 'node:assert/strict';
import {manifestEvidence,mergeEvidence} from '../src/link-evidence.js';
import {solutionPageClaim} from '../src/printed-pages.js';

const paper={id:'paper',hash:'a'.repeat(64),year:'2021',exam:'행정사',subject:'행정법',form:'A',count:20};
const solution={...paper,id:'solution',hash:'b'.repeat(64)};
const pages=[{number:28,page:1},{number:26,page:3}];
const printed={numbers:new Map([[26,'2'],[27,'1'],[28,'3']])};
function evidence(raw){
  return manifestEvidence({...solution,sha256:solution.hash,role:'개인 해설',booklet:'A',auto_link_allowed:true,
    linked_targets:[{question_ref:{sha256:paper.hash},booklet:'A',auto_link_allowed:true,printed_pages:raw}]},solution.hash);
}
const group=(claims,overrides={})=>({solutions:[{...solution,linkEvidence:claims}],status:{solutions:{state:'연결 완료'}},...overrides});

test('explicit nonsequential physical pages are distinct from local positions and missing printed entries',()=>{
  const old=evidence(undefined),incoming=evidence(pages);
  assert.equal(solutionPageClaim(paper,group(old),printed),undefined);
  const merged=mergeEvidence(old,incoming);
  assert.deepEqual(solutionPageClaim(paper,group(merged),printed).entries,[pages[1],pages[0]]);
  assert.deepEqual(mergeEvidence(merged,evidence([...pages].reverse())),merged);
  assert.deepEqual(mergeEvidence(merged,old),merged);
  assert.equal(solutionPageClaim(paper,group(merged),undefined),undefined);
});

test('ambiguous solutions, wrong scope or hashes, conflicting or malformed maps withhold links',()=>{
  const claims=evidence(pages),g=group(claims);
  for(const changes of [{hash:'c'.repeat(64)},{subject:'영어'},{year:'2020'},{form:'C'},{form:''},{deleted:true}]){
    assert.equal(solutionPageClaim({...paper,...changes},g,printed),undefined);
  }
  for(const changes of [{hash:'d'.repeat(64)},{fileMissing:true},{forms:['A','C']},{autoLink:false},{subject:'영어'}]){
    assert.equal(solutionPageClaim(paper,{...g,solutions:[{...g.solutions[0],...changes}]},printed),undefined);
  }
  assert.equal(solutionPageClaim(paper,{...g,solutions:[...g.solutions,solution]},printed),undefined);
  assert.equal(solutionPageClaim(paper,group(claims,{status:{solutions:{state:'연결 완료',needsReview:true}}}),printed),undefined);
  for(const other of [[],[{number:28,page:2}],{number:28,page:1},[...pages,pages[0]],[{number:26,page:0}],[{number:26,page:'1'}]]){
    for(const pair of [[claims,evidence(other)],[evidence(other),claims]]){
      assert.equal(solutionPageClaim(paper,group(mergeEvidence(...pair)),printed),undefined);
    }
  }
  assert.equal(solutionPageClaim(paper,group(evidence([{number:2,page:1}])),printed),undefined);
});
