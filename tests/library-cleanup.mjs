import test from 'node:test';
import assert from 'node:assert/strict';
import {checkLibraryCards,updateCards} from '../src/library-cards.js';
import {cleanupGroups} from '../src/library-cleanup.js';
import {resourceIndex} from '../src/study-resources.js';
import {trashPlan,removeSources} from '../src/material-trash.js';

function fixture(){
  const exam='제1회 지방직공무원 시험(시도교육청)';
  const paper={id:'catalog',title:'가상 영어',exam,subject:'영어',year:'2026',form:'A',count:1,contentHash:'bank',pdfHash:''};
  const doc={id:'local',title:'가상 국어',type:'기출문제지',exam,subject:'국어',year:'2019',count:1,hash:'pdf'};
  return {documents:[doc],officialPapers:[paper],questions:[],reviews:[],events:[],sessions:[],
    studyNotes:[{id:'note',kind:'explanation',questionIds:['catalog-Q1'],body:'그대로'}],bankTags:[{id:'catalog-Q1'}]};
}
test('paper-only and catalogue cards move together, restore and stay excluded after emptying',()=>{
  const s=fixture(),before=structuredClone(s);
  const list=[...s.documents,...resourceIndex(s).virtual];
  updateCards(s,list,'deleted',true);
  const saved=structuredClone(s);
  checkLibraryCards(saved.libraryCards);
  assert.equal(resourceIndex(saved).virtual.length,0);
  assert.equal(resourceIndex(saved).virtualTrash.length,1);
  const restore=resourceIndex(saved).virtualTrash;
  updateCards(saved,restore,'deleted',false);
  assert.equal(resourceIndex(saved).virtual.length,1);
  assert.equal(trashPlan(saved,['catalog']).rows.length,0);
  const plan=trashPlan(s,['catalog','local']);
  assert.equal(plan.rows.length,2);
  removeSources(s,plan.rows);
  assert.equal(resourceIndex(s).virtual.length,0);
  assert.equal(resourceIndex(s).virtualTrash.length,0);
  assert.equal(s.documents.length,0);
  for(const key of ['studyNotes','bankTags','officialPapers','sessions'])assert.deepEqual(s[key],before[key]);
});
test('removing a registered PDF does not bring its catalogue card back',()=>{
  const s=fixture();
  const d=s.documents[0],p=s.officialPapers[0];
  Object.assign(d,{officialPaperId:p.id,subject:p.subject,year:p.year,form:p.form,deleted:true});
  p.pdfHash=d.hash;
  const plan=trashPlan(s,[d.id]);
  removeSources(s,plan.rows);
  assert.equal(resourceIndex(s).virtual.length,0);
  assert.equal(s.officialPapers.length,1);
});
test('cleanup matches requested exams, protects PSAT and leaves ambiguous exams unchecked',()=>{
  const s=fixture();
  const drop=['고시문제','행정고등고시','해양경찰승진','전직시험','경찰간부','경찰승진','해경간부','기타 유효 시험지'];
  const keep=['국가직','서울시','지방직','소방간부','군무원 5급','국회직','국가직 7급','법원직','민경채 PSAT','7급 PSAT'];
  for(const exam of [...drop,...keep,'직접 만든 시험']){
    s.documents.push({...s.documents[0],id:exam,exam,hash:exam,title:exam});
  }
  s.documents.push({...s.documents[0],id:'legacy',title:'7급_언어논리',exam:'기타 유효 시험지'});
  const groups=cleanupGroups(s,resourceIndex(s));
  const ids=checked=>groups.filter(g=>g.checked===checked).flatMap(g=>g.rows.map(r=>r.d.id)).sort();
  assert.deepEqual(ids(true),['catalog','local',...drop].sort());
  assert.deepEqual(ids(false),['직접 만든 시험']);
});
test('stale selections fail together and invalid backups cannot overwrite bank metadata',()=>{
  const s=fixture(),list=[...s.documents,...resourceIndex(s).virtual];
  s.officialPapers[0].contentHash='replacement';
  assert.throws(()=>updateCards(s,list,'deleted',true));
  assert.equal(s.documents[0].deleted,undefined);
  assert.throws(()=>checkLibraryCards([{id:'x',contentHash:'bad'}]));
  assert.throws(()=>checkLibraryCards([{id:'x',excluded:true,deleted:true}]));
  assert.throws(()=>checkLibraryCards([{id:'x'},{id:'x'}]));
});
