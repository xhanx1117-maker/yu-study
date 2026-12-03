import test from 'node:test';
import assert from 'node:assert/strict';
import {publishedEdition,bindReadingEvidence,publishedReading,answerEvidenceForDisplay} from '../src/published-reading.js';
import {printedReadingEditions} from '../src/published-reading-catalog.js';
import {displayedAnswer,explanationBlocks} from '../src/explanation-presentation.js';

function fixture(){
  const edition=printedReadingEditions[0];
  const [n,printed]=Object.entries(edition.numbers)[0],number=Number(n);
  const row={number,id:edition.id+'-Q'+n,source:'정답표',status:'검토 필요',answer:printed[0],
    warnings:[...printed[1]],parts:['','보기','','가','나','다','라','']};
  const note={kind:'explanation',personalExplanation:true,answer:row.answer,body:'해설',title:'개념',options:[],
    questionIds:[row.id],officialIds:[row.id],answerComparison:{sourceFileHash:edition.pdfHash,answerPdfHash:edition.answerHash}};
  return {edition,row,note};
}
test('keep extraction warnings and the import-facing bank row when displaying a checked final key',()=>{
  const {edition,row,note}=fixture(),untouched=structuredClone(row);
  assert.equal(publishedEdition(edition),edition);
  bindReadingEvidence(edition,[row]);
  const display=publishedReading(row,[note].values());
  assert.equal(display.status,'공식 최종 정답');
  assert.deepEqual(display.warnings,row.warnings);
  const view=displayedAnswer(display,[note]);
  assert.ok(view.evidence.source.includes(edition.form+'책형 최종정답표'));
  assert.ok(view.evidence.warning);
  assert.ok(explanationBlocks(note,row).some(b=>b.text===view.evidence.source));
  assert.deepEqual(row,untouched);
  assert.equal(answerEvidenceForDisplay(structuredClone(display)),undefined);
});
test('require matching booklet, bytes, note, answer and question identity',()=>{
  const {edition,row,note}=fixture();
  for(const field of ['id','year','examId','sourceExam','subjectCode','subject','form','count','available','pdfHash','contentHash','answerHash']){
    assert.equal(publishedEdition({...edition,[field]:'other'}),undefined);
  }
  bindReadingEvidence(edition,[row]);
  assert.equal(publishedReading({...row},[note]).status,'검토 필요');
  assert.equal(publishedReading(row,[]),row);
  assert.equal(publishedReading(row,[note,{answer:'0'}]),row);
  for(const change of [{answer:'0'},{officialIds:[]},{questionIds:[]},{answerComparison:null},{editedByUser:true},
    {answerComparison:{sourceFileHash:edition.answerHash,answerPdfHash:edition.pdfHash}}]){
    assert.equal(publishedReading(row,[{...note,...change}]),row);
  }
  for(const change of [{answerConflict:true},{crosscheck:'불일치'},{warnings:[]},{source:'사이트'},{id:'다른 문항'},{status:'가답안'}]){
    const raw={...row,...change};bindReadingEvidence(edition,[raw]);assert.equal(publishedReading(raw,[note]),raw);
  }
});
