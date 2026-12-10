import test from 'node:test';
import assert from 'node:assert/strict';
import {initial} from '../src/model.js';
import {reviewedThemes} from '../src/reviewed-themes.js';

const id='PRB-0123456789ABCDEF',contentHash='a'.repeat(64),pdfHash='b'.repeat(64);
const theme={id:'theme-1',book:'book',number:'01',title:'가상 테마'};
const secondary={id:'theme-2',book:'book',number:'02',title:'가상 보조 테마'};
function fixture(){
  const s=initial();
  s.books=[{id:'book',title:'가상 교재',subject:'행정학',themes:[theme,secondary]}];
  const paper={id,contentHash,pdfHash,subject:'행정학',form:'가',exam:'국가직 9급',year:'2026',count:2};
  s.officialPapers=[paper];
  const doc={id:'paper',hash:pdfHash,officialPaperId:id,subject:paper.subject,form:paper.form,count:2,year:'2026',exam:paper.exam,type:'기출문제지'};
  s.documents=[doc];
  s.questions=[{id:'paper#1',doc:'paper',number:1,memo:'메모 유지',regions:[],theme:null,secondary:[]}];
  s.events=[{id:'round#1',q:'paper#1',session:'round',number:1,date:'2026-12-01'}];
  const pkg={format:'yu-study-reviewed-themes',version:1,papers:[{id,contentHash,pdfHash,subject:paper.subject,form:'가',items:[{number:1,theme,secondaryThemes:[secondary]}]}]};
  return {s,pkg};
}
test('preview and replay preserve the source, prior attempts and existing theme revisions',()=>{
  const {s,pkg}=fixture(),before=structuredClone(s);
  assert.deepEqual(reviewedThemes(s,pkg),{total:1,bank:1,wrong:1,preserved:0,localProtected:0,unavailable:0});
  assert.deepEqual(s,before);reviewedThemes(s,pkg,true);
  assert.equal(s.questions[0].theme,theme.id);assert.deepEqual(s.questions[0].secondary,[secondary.id]);
  assert.equal(s.questions[0].memo,'메모 유지');assert.deepEqual(s.events,before.events);
  assert.deepEqual(s.documents,before.documents);assert.deepEqual(s.books,before.books);
  const applied=structuredClone(s);
  assert.deepEqual(reviewedThemes(s,pkg,true),{total:1,bank:0,wrong:0,preserved:1,localProtected:0,unavailable:0});
  assert.deepEqual(s,applied);
});
test('different PDF, book, booklet or question content cannot apply a reviewed tag',()=>{
  for(const change of [s=>{s.officialPapers[0].contentHash='c'.repeat(64)},s=>{s.officialPapers[0].pdfHash='c'.repeat(64)},s=>{s.officialPapers[0].form='나'},
    s=>{s.books[0].id='other'},s=>{s.books[0].themes=[{...theme,title:'수정된 이름'},secondary]},s=>{s.documents[0].deleted=true}]){
    const {s,pkg}=fixture();change(s);const before=structuredClone(s);
    assert.equal(reviewedThemes(s,pkg,true).unavailable,1);assert.deepEqual(s,before);
  }
});
test('manual classification, a deliberate clear and a rejected row are preserved',()=>{
  for(const value of [{theme:secondary.id},{classificationNeedsReview:true},{editVersions:{theme:{revision:'manual'}}},{secondary:[secondary.id]}]){
    const {s,pkg}=fixture();Object.assign(s.questions[0],value);
    const before=structuredClone(s);assert.equal(reviewedThemes(s,pkg,true).localProtected,1);assert.deepEqual(s,before);
  }
  const {s,pkg}=fixture();s.bankTags=[{id:id+'-Q1',theme:'',revision:'manual'}];
  const before=structuredClone(s);
  assert.equal(reviewedThemes(s,pkg,true).preserved,1);assert.deepEqual(s,before);
  pkg.papers[0].items.push(pkg.papers[0].items[0]);assert.throws(()=>reviewedThemes(s,pkg,true));assert.deepEqual(s,before);
});
