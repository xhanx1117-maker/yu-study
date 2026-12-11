import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {publishedEdition,bindReadingEvidence,publishedReading,answerEvidenceForDisplay,compareReadingOriginals} from '../src/published-reading.js';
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
  assert.ok(explanationBlocks(note,row).some(b=>b.text.includes(view.evidence.warning)));
  assert.ok(!explanationBlocks(note,row).some(b=>b.text===view.evidence.source));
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

const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
function comparisonFixture(inline=false){
  const paper={id:'sample',year:'2025',sourceExam:'모의 시험',subject:'국어',form:'나',
    pdfHash:digest('paper'),answerHash:digest('key'),contentHash:digest('rows')};
  const row={id:'sample-Q1',number:1,status:'검토 필요',source:'정답표',answer:'2',
    warnings:inline?['FEW_CHOICES','ANSWER_RANGE']:['NO_EMPHASIS'],
    parts:inline?['① 하나 ② 둘 ③ 셋 ④ 넷 ⑤ 다섯','보기','','','','','','']:['','보기','','하나','둘','셋','넷','다섯']};
  const note={kind:'explanation',personalExplanation:true,questionIds:[row.id],officialIds:[row.id],subjects:[paper.subject],
    checkedAt:'2026-01-03',answer:row.answer,sourceFileHash:paper.pdfHash,sources:['2025 모의 시험 국어 나책형 1번 정답표'],
    originalRegions:[{page:1,x:0,y:0,w:0.5,h:0.25}],options:[1,2,3,4,5].map(number=>({number,ox:number===2?'O':'X',reason:'선지 근거'})),
    answerComparison:{sourceFileHash:paper.pdfHash,answerPdfHash:paper.answerHash,checkedAt:'2026-01-03'}};
  const id=digest(new TextEncoder().encode(JSON.stringify([note,paper.id,paper.contentHash])));
  return {paper,row,note:{...note,id,revision:id,parents:[],created:'2026-01-03T03:10:00Z',updated:'2026-01-03T03:10:00Z'}};
}
test('show a restored hash-bound five-choice note as a personal comparison and preserve the bank status',async()=>{
  for(const inline of [false,true]){
    const {paper,row,note}=comparisonFixture(inline);
    const [prepared]=await compareReadingOriginals(paper,[row],()=>[note],()=>true,digest);
    const result=publishedReading(prepared,[note]);
    assert.equal(result.status,'개인 해설 · 원본 대조');
    assert.equal(answerEvidenceForDisplay(result).kind,'personal-original');
    assert.deepEqual(result.warnings,row.warnings);
    assert.equal(row.status,'검토 필요');
    assert.equal(publishedReading(prepared,[note,{answer:'1'}]).status,'검토 필요');
    assert.equal(publishedReading(prepared,[{...note,hiddenAt:'2026-01-04'}]).status,'검토 필요');
  }
});
test('hold a changed source, form, comparison, order, comparison date, note content, or unconfirmed key',async()=>{
  const {paper,row,note}=comparisonFixture();
  const unaltered=async(p,r,n,valid=true)=>{
    const [prepared]=await compareReadingOriginals(p,[r],[n],()=>valid,digest);
    assert.equal(publishedReading(prepared,[n]).status,r.status);
  };
  for(const change of [{form:'다'},{year:'2014'},{pdfHash:paper.answerHash},{contentHash:digest('changed')},{subject:'영어'}])
    await unaltered({...paper,...change},row,note);
  for(const change of [{parts:['','보기','','가','','다']},{warnings:['OTHER']},{crosscheck:'불일치'},{answerConflict:true},{source:'가답안'}])
    await unaltered(paper,{...row,...change},note);
  for(const change of [{originalRegions:[]},{checkedAt:'2025-01-03'},{options:note.options.slice(1)},{editedByUser:true},
    {title:'변경된 원고'},{officialIds:[]},{answerComparison:{...note.answerComparison,sourceFileHash:paper.answerHash}}])
    await unaltered(paper,row,{...note,...change});
  await unaltered(paper,row,note,false);
  let diskChecks=0;
  assert.deepEqual(await compareReadingOriginals(paper,[row],[],()=>{diskChecks++;return true},digest),[row]);
  assert.equal(diskChecks,0);
});
test('use the structured import edition even when the answer sheet citation uses a different format',async()=>{
  const {paper,row,note}=comparisonFixture();
  const {id:oldId,revision,parents,created,updated,...original}=note;
  original.sources=['최종표 원문 확인'];
  original.answerComparison.edition={paperId:paper.id,subject:paper.subject,form:paper.form,contentHash:paper.contentHash};
  const id=digest(new TextEncoder().encode(JSON.stringify([original,paper.id,paper.contentHash])));
  const saved={...original,id,revision:id,parents,created,updated};
  const [checked]=await compareReadingOriginals(paper,[row],[saved],()=>true,digest);
  assert.equal(publishedReading(checked,[saved]).status,'개인 해설 · 원본 대조');
  for(const changed of [{...paper,form:'가'},{...paper,contentHash:paper.answerHash}]){
    const [held]=await compareReadingOriginals(changed,[row],[saved],()=>true,digest);
    assert.equal(held,row);
  }
});
