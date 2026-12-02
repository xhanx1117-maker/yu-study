import test from 'node:test';
import assert from 'node:assert/strict';
import {withPublishedAnswers,currentAnswerSummary,sharedOriginal} from '../src/official-corrections.js';

test('published local B final fills only absent rows on both original editions',()=>{
  const source={form:'B',year:'2025',subject:'행정학',count:20,
    pdfHash:'a678f83875f0b089ef2476ddbb9c253dc7ef29e70f0969681e6b2681da5b4680'};
  const raw=Array.from({length:20},(_,i)=>({number:i+1,status:'검토 필요',answer:'',warnings:['NO_ANSWER']}));
  for(const [id,contentHash] of [
    ['PRB-F29228E356CB4942','3d920e52a604d26948eb10f69111221e5e2f6c222fd7cc90fcf8f42d3b849cb4'],
    ['PRB-671AA5F3992323DD','da75b5351f48faa61b2bd46365034ec5ff66b552015698192c7c50943d53d448']]){
    const paper={...source,id,contentHash};
    assert.deepEqual(withPublishedAnswers(paper,raw).map(r=>r.answer),
      ['3','1','2','2','1','2','4','1','1','4','3','4','3','4','2','2','4','4','1','3']);
    assert.ok(raw.every(q=>q.answer===''));
    for(const change of [{id:'other'},{form:'A'},{pdfHash:''},{contentHash:'other'}]){
      assert.equal(withPublishedAnswers({...paper,...change},raw),raw);
    }
    for(const change of [{answer:'1'},{warnings:['ANSWER_CONFLICT']},{crosscheck:'불일치'},{answerConflict:true}]){
      const old={...raw[0],...change};assert.equal(withPublishedAnswers(paper,[old])[0],old);
    }
    assert.equal(currentAnswerSummary({hash:contentHash,final:0}),false);
    assert.equal(currentAnswerSummary({hash:contentHash,final:20}),true);
  }
});

test('education-office shared image requires an exact verified question and active peer original',()=>{
  const paper={id:'PRB-F62D38DC4E223455',form:'C',subject:'국어',pdfHash:'',
    contentHash:'1cd938edd25d52d7d59544c3cb07d7777f94d06a73fb673dbac5c91fb28c013d',
    answerHash:'3a8d4bdb2783cd4ec52ab0b019465506e163f98f8a901863f17e00a8ccad3a7e'};
  const peer={...paper,id:'PRB-33F8F44AEA052140',pdfHash:'4e1b58f66f787979072c9106409ef87cac50854df27ea784d578e38598a6d355'};
  const index={byPaper:new Map([[peer.id,peer]]),trashedPapers:new Set()};
  assert.equal(sharedOriginal(paper,10,index),peer);
  assert.equal(sharedOriginal(paper,1,index),undefined);
  assert.equal(sharedOriginal({...paper,answerHash:''},10,index),undefined);
  assert.equal(sharedOriginal({...paper,form:'D'},10,index),undefined);
  index.trashedPapers.add(peer.id);
  assert.equal(sharedOriginal(paper,10,index),undefined);
});
