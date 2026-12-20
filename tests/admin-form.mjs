import test from 'node:test';
import assert from 'node:assert/strict';
import {adminSettings,withInstructions,readingRegions} from '../src/admin-form.js';
import {planWorkbook} from '../src/workbook-layout.js';

const band={page:3,x:.51,y:.32,w:.45,h:.04};
const info={areas:new Map([[19,band],[20,band]]),prompts:new Map([[19,'공통 질문'],[20,'공통 질문']])};
const row=(number,...regions)=>({doc:{title:'기출'},question:{number,regions}});

test('a shared prompt comes off the prior question without touching the other column or source',()=>{
  const left={...band,x:.02},other={...band,page:2},body={...band,y:.1,h:.26};
  const original=row(18,left,other,body),copy=withInstructions(original,info);
  assert.equal(copy.instruction,undefined);
  assert.deepEqual(copy.question.regions,[left,other,{...body,h:.22}]);
  assert.equal(original.question.regions[2].h,.26);
  assert.deepEqual(withInstructions(row(18,left,band),info).question.regions,[left]);
});

test('either case can be printed alone and the actual common passage is retained',()=>{
  const body={...band,y:.42,h:.15};
  for(const r of [row(19,{...band,shared:true},body),row(20,body)]){
    const copy=withInstructions({...r,passageLength:2},info);
    assert.deepEqual(copy.question.regions,[body]);
    assert.equal(copy.instruction,'공통 질문');
    assert.equal(copy.passageLength,undefined);
  }
  const passage={...band,shared:true,y:.37};
  const copy=withInstructions({...row(19,passage,body),passageLength:2},info);
  assert.equal(copy.passageLength,2);
  assert.deepEqual(copy.question.regions,[passage,body]);
});

test('a tall first question stays below the subject heading and the next subject starts afresh',()=>{
  const items=['행정법','행정학'].map(subject=>({subject,id:subject,examCount:1,
    labels:[{role:'instruction',text:'공통 질문'}],parts:[{width:250,height:735}]}));
  const {pages,bottom}=planWorkbook(items,adminSettings);
  assert.equal(pages.length,2);
  for(const [i,page] of pages.entries()){
    assert.equal(page.subject,items[i].subject);
    assert.ok(page.examFirst);
    const [prompt,body]=page.placements;
    assert.equal(prompt.role,'instruction');
    assert.ok(prompt.x<30&&body.x===prompt.x&&prompt.y>=89);
    assert.ok(body.y+body.h<=bottom+.01);
  }
});

test('reading an image crop repeats the shared instruction exactly once, only for the verified edition',()=>{
  const doc={hash:'bff50267bc396ce1d1932832ed9e729c5690d2e52c9e9942f7c9e1e582a749ca'};
  const regions=Object.freeze([{page:3,x:.51,y:.61,w:.46,h:.31}]);
  const first=readingRegions(doc,20,regions);
  assert.equal(first.length,2);assert.equal(first[0].shared,true);assert.equal(first[1],regions[0]);
  assert.deepEqual(readingRegions(doc,20,first),first);
  assert.equal(readingRegions({},20,regions),regions);
  const previous=readingRegions(doc,18,[{page:3,x:.51,y:.1,w:.46,h:.251}]);
  assert.equal(previous.length,1);assert.ok(previous[0].h<.22);
});
