import test from 'node:test';
import assert from 'node:assert/strict';
import {initial} from '../src/model.js';
import {selectMock} from '../src/mock-model.js';
import {localPractice} from '../src/local-practice.js';
import {diagnosisIndex} from '../src/diagnosis-model.js';
import {notebookIndex} from '../src/notebook-model.js';
import {nextPapers} from '../src/next-paper.js';
import {paperDisplayTitle} from '../src/library-labels.js';
import {filterCollection,collectionFilters} from '../src/collection-model.js';

test('Korean PSAT has its own opt-in assessment pool and keeps the complete display title',async()=>{
  const s=initial(),regular={id:'regular',title:'기출',subject:'국어',exam:'국가직 9급',grade:'9급',year:'2025',count:1,type:'문제지',pdfHash:'r',hash:'r'};
  const psat={...regular,id:'extra',title:'2025 7급 PSAT 언어논리 추가채용',exam:'7급 PSAT',section:'언어논리',track:'psat-verbal',grade:'7급',pdfHash:'p',hash:'p'};
  const papers=[regular,psat];s.documents=papers;s.officialPapers=papers;
  s.questions=papers.map(p=>({id:p.id+'#1',doc:p.id,number:1,theme:'',secondary:[]}));
  s.sessions=papers.map(p=>({id:p.id,doc:p.id,date:'2026-11-30',grading:{confirmed:true,updated:'2026-11-30T05:00:00Z',wrong:[1],total:1}}));
  s.events=s.questions.map(q=>({q:q.id,number:1,session:q.doc,date:'2026-11-30T05:00:00Z'}));
  const resources={paperFor:d=>d,originalFor:p=>p,trashedPapers:new Set(),aliases:new Map(),notesFor:()=>new Map()};
  const read=async p=>[{id:p.id+'-Q1',number:1,status:'공개 정답',parts:['','연습','','가','나','다','라','마']}];
  const f={subjects:['국어'],per:5,from:'2020',to:'2026',resources};
  let pool=await selectMock(s,f,read);assert.deepEqual(pool.selected.map(q=>q.p.id),['regular']);assert.equal(pool.trend[0].total,1);
  pool=await selectMock(s,{...f,exam:psat.exam},read);assert.deepEqual(pool.selected.map(q=>q.p.id),['extra']);
  const regions=async()=>({1:{regions:[{page:1,x:0,y:0,w:.4,h:.2}]}});
  for(const [exam,wanted] of [['','regular'],[psat.exam,'extra']]){
    const result=await localPractice(s,{...f,exam},regions);assert.deepEqual(result.selected.map(r=>r.docId),[wanted]);
  }
  assert.equal(diagnosisIndex(s,notebookIndex(s),resources).select('국어','','2026-12-02').total.wrong,1);
  assert.equal(nextPapers(s,{subject:'국어'},papers,new Set(['r','p']),resources,{expanded:true}).some(r=>r.d.id==='extra'),false);
  assert.equal(paperDisplayTitle(psat),'2025 7급 PSAT 언어논리 추가채용');
  const rows=papers.map(p=>({...p,paper:p,bank:true,themeIds:[],years:{},ready:'ready'}));
  const cf=collectionFilters('국어');
  assert.deepEqual(filterCollection({rows},cf,[]).matches.map(q=>q.id),['regular']);
  assert.deepEqual(filterCollection({rows},{...cf,exams:[psat.exam]},[]).matches.map(q=>q.id),['extra']);
});
