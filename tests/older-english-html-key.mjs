import test from 'node:test';
import assert from 'node:assert/strict';
import {olderEnglishHtmlKey} from '../src/older-english-html-key.js';
import {olderEnglishEditions} from '../src/older-english-editions.js';

test('binds the printed 2011 blank only to its booklet, position and final web cell',async()=>{
  const [id,edition]=Object.entries(olderEnglishEditions).find(([,e])=>e.year==='2011'&&e.form==='인');
  const number=16;
  const q=edition.questions[number];
  const paper={...edition,id,subject:'영어',count:20,available:20,answerHash:''};
  const row={id:id+'-Q16',number,answer:q.answer,status:'검토 필요',source:'사이트',crosscheck:q.crosscheck,warnings:q.warnings};
  // Printed location on the second page of the agency's 2011 booklet.
  const region={page:2,x:0.5027472527472527,y:0.6592230999030069,w:0.4945054945054945,h:0.29906981959262846};
  const blank={x0:531.58,x1:574.869,top:879.9110000000001};
  const proof={sha256:edition.html,examDate:'2011-04-09',dateNotice:1998,field:'cransNo16',answer:'1',row:4,pair:1};
  const item={onlyIfMissing:true,originalReviewed:true,answerReviewed:true,sourceFileHash:edition.pdfHash,
    originalRegions:[region],blankEvidence:blank,officialHtmlEvidence:proof};
  assert.equal((await olderEnglishHtmlKey(paper,row,item)).html,edition.html);
  for(const [p,r,i] of [
    [{...paper,form:'재'},row,item],
    [{...paper,subjectCode:'751'},row,item],
    [paper,{...row,answerConflict:true},item],
    [paper,row,{...item,blankEvidence:{...blank,x0:532}}],
    [paper,row,{...item,originalRegions:[{...region,page:1}]}],
    [paper,row,{...item,officialHtmlEvidence:{...proof,pair:2}}],
    [paper,row,{...item,officialHtmlEvidence:{...proof,sha256:'0'.repeat(64)}}],
    [paper,row,{...item,onlyIfMissing:false}]
  ])assert.equal(await olderEnglishHtmlKey(p,r,i),undefined);
});
