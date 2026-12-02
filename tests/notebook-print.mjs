import test from 'node:test';
import {notebookFilters} from '../src/notebook-model.js';
import assert from 'node:assert/strict';
import {wrongPeriods,wrongDateRange,datedNotebookRows,workbookRowKey} from '../src/workbook-selection.js';
import {initial,record} from '../src/model.js';
import {emptyFilters,filterRows,notebookIndex,removeEvents} from '../src/notebook-model.js';
import {checkWorksheets,keepWorksheet,markWorksheet,mergeWorksheets} from '../src/worksheet-model.js';

test('periods start at Korean midnight, cover full inclusive days, and clamp calendar months',()=>{
  const now=new Date('2026-12-01T15:00:00Z');
  assert.deepEqual(wrongPeriods.map(p=>wrongDateRange(p,'2024-02-29','2024-03-01',now)),[
    null,['2026-12-02','2026-12-02'],['2026-12-01','2026-12-01'],['2026-11-26','2026-12-02'],
    ['2026-11-03','2026-12-02'],['2026-09-03','2026-12-02'],['2024-02-29','2024-03-01']]);
  assert.deepEqual(wrongDateRange('최근 3개월','','',new Date('2024-05-31T00:00:00Z')),['2024-03-01','2024-05-31']);
  assert.deepEqual(wrongDateRange('어제','','',new Date('2025-12-31T15:00:00Z')),['2025-12-31','2025-12-31']);
  for(const [a,b] of [['',''],['2026-01-02','2026-01-01'],['2026-02-29','2026-03-01']])
    assert.throws(()=>wrongDateRange('직접 기간 지정',a,b,now),/시작일/);
});

test('notebook filters intersect actual dated occurrences including corrected dates and exclude trash',()=>{
  const s=initial(),ids=['law','english'];
  for(const [i,id] of ids.entries()){
    const d={id,subject:i?'영어':'행정법',year:'2020',exam:'가상',title:id,count:2};s.documents.push(d);
    for(const [j,date] of ['2026-11-30T14:59:59Z','2026-11-30T15:00:00Z','2026-12-01','2026-12-01T08:00:00','2026-12-01T15:00:00Z'].entries()){
      const session=id+'-'+j;s.sessions.push({id:session,doc:id,date:'2022-01-01'});record(s,d,session,[1]);
      Object.assign(s.events.at(-1),{date,registrationDate:'2021-01-01'});if(j===2)delete s.events.at(-1).instance;
    }
  }
  removeEvents(s,s.events.filter(e=>e.session==='law-4'));
  const rows=filterRows(notebookIndex(s).rows,{...emptyFilters(),subject:'행정법',year:'2020',exam:'가상',search:'law',kind:'repeated'});
  const range=['2026-12-01','2026-12-01'],selected=datedNotebookRows(rows,range,true);
  assert.equal(datedNotebookRows(rows,range,false).length,1);
  assert.deepEqual(selected.map(r=>[r.doc.id,r.wrongSession,r.wrongDay]),[['law','law-1','2026-12-01'],['law','law-2','2026-12-01']]);
  assert.equal(datedNotebookRows(rows,null,true).length,4);
  assert.equal(datedNotebookRows(rows,null,false),rows);
  assert.equal(datedNotebookRows(rows,['2026-12-02','2026-12-02'],true).length,0);
  const tags=new Map([['p-Q1',{group:'matched'}],['p2-Q1',{group:'matched'}]]);
  const resources={paperFor:d=>({id:d.id==='law'?'p':'p2'})};
  const variant={...rows[0],id:'variant#1',doc:{...rows[0].doc,id:'variant'}};
  assert.equal(workbookRowKey(rows[0],resources,tags,false),workbookRowKey(variant,resources,tags,false));
  assert.notEqual(workbookRowKey(rows[0],resources,tags,true),workbookRowKey(variant,resources,tags,true));
  assert.equal(new Set(selected.map(r=>workbookRowKey(r,resources,tags,false))).size,2);
});

test('worksheet keeps duplicated print serials on backup, maps regrades to source once, and rejects ambiguous references',()=>{
  const s=initial(),doc={id:'d',count:10,subject:'국어'},docs=new Map([[doc.id,doc]]);s.documents.push(doc);
  const ref={doc:doc.id,number:2},refs=['first','second'].map(t=>({...ref,occurrence:'wrong:'+t,wrongSession:t,wrongDay:'2026-12-01'}));
  const w={id:'a'.repeat(64),hash:'b'.repeat(64),title:'가상',created:'2026-12-01',refs,attempts:[]};keepWorksheet(s,w);
  for(const bad of [[ref,ref],[refs[1],refs[1]],[ref,refs[1]],[refs[0],ref]])
    assert.throws(()=>checkWorksheets([{...w,refs:bad}],docs));
  const saved=structuredClone(s.worksheets);
  const first=markWorksheet(s,w.id,'mark1','',[1,2],true);
  assert.deepEqual(first.wrong,[1,2]);assert.equal(s.reviews.length,1);assert.equal(s.events.length,1);
  const final=markWorksheet(s,w.id,'mark1',first.revision,[2],true);
  assert.deepEqual(final.wrong,[2]);assert.equal(s.events.length,1);assert.equal(s.reviews.length,1);assert.equal(s.reviews[0].outcome,'오답');
  const merged=mergeWorksheets(saved,s.worksheets,new Map());checkWorksheets(merged,docs);
  assert.deepEqual(merged[0].refs,refs);assert.deepEqual(merged[0].attempts[0].wrong,[2]);
  assert.throws(()=>mergeWorksheets(merged,[{...w,refs:[refs[1],refs[0]]}],new Map()));
});

test('restored notebook ignores retired controls and keeps visible period and theme criteria',()=>{
  const restored=notebookFilters({subject:'행정법',period:'최근 30일',sort:'oldest',themeIds:['t','t'],year:'2025',exam:'old',status:'미복습',kind:'repeated',book:'book'});
  assert.deepEqual([restored.book,restored.kind,restored.status,restored.exam],['','','','']);
  assert.deepEqual([restored.period,restored.sort,restored.year,...restored.themeIds],['최근 30일','oldest','2025','t']);
  assert.deepEqual(notebookFilters({facet:{type:'kind',value:'repeated'}}).facet,{type:'kind',value:'repeated'});
});
