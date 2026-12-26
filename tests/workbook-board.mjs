import test from 'node:test';
import assert from 'node:assert/strict';
import {projectWorkbook,validLayout,readPrintLayout} from '../src/workbook-map.js';
import {targetIndex} from '../src/ink-targets.js';
import {checkWorksheets} from '../src/worksheet-model.js';
import {practiceInkSource,packPencil} from '../src/ink-records.js';
import {planProgress} from '../src/study-actions.js';

function fixture(){
  const refs=[{doc:'a',number:7,occurrence:'first'},{doc:'a',number:7,occurrence:'again'}];
  const source=[0,1,2,3,4].map(choice=>({n:7,choice,page:2,x:.15,y:.1+choice*.1,w:.016,h:.02}));
  const part={x:100,y:50,pageWidth:1000,pageHeight:1000,region:{page:2}};
  const crop=(item,x,y,sourceY,sourceH)=>({kind:'crop',item,part,sourceX:0,sourceY,sourceW:400,sourceH,scale:.5,x,y,w:200,h:sourceH/2});
  const plan={width:500,height:750,pages:[
    {placements:[{...crop('first',25,50,0,320),printedHead:{x:38,y:54,w:12,h:9}}]},
    {placements:[crop('first',25,55,320,190),crop('again',265,60,0,510)]}]};
  const indices=new Map([['a',targetIndex(source,7)]]);
  return {book:{plan,questionOrder:refs},indices};
}
test('a split question and repeat receive their own printed marks',()=>{
  const {book,indices}=fixture(),layout=projectWorkbook(book,indices);
  assert.ok(validLayout(layout,2));
  assert.deepEqual(layout.sizes,[4,4]);
  assert.equal(layout.targets.length,10);
  assert.equal(layout.zones.length,3);
  assert.deepEqual(layout.targets.map(t=>t.page),[1,1,1,2,2,2,2,2,2,2]);
  assert.equal(layout.targets[0].x,.076);
  assert.equal(layout.targets[0].y,.072);
  assert.equal(layout.targets[2].x,.1);
  assert.equal(layout.targets[6].x,.58);
  assert.equal(layout.targets[3].y,.0933333);
});
test('shared passages never steal markers and a clipped choice set is OMR-only',()=>{
  const {book,indices}=fixture();
  const parts=book.plan.pages[1].placements;
  parts.unshift({...parts[1],part:{...parts[1].part,shared:true}});
  parts[1].sourceH=45;
  const layout=projectWorkbook(book,indices);
  assert.equal(layout.targets.filter(t=>t.n===1).length,1);
  assert.equal(layout.targets.filter(t=>t.n===2).length,5);
  assert.equal(layout.zones.length,3);
  const partial=structuredClone(layout);partial.targets.pop();
  assert.equal(validLayout(partial,2),false);
  layout.targets.push(layout.targets.at(-1));assert.equal(validLayout(layout,2),false);
});
test('blind practice uses the serial on a separate label for an unnumbered extract',()=>{
  const {book,indices}=fixture();
  indices.get('a').numbers.get(7).shift();
  book.plan.pages[1].placements.splice(1,0,{kind:'label',item:'again',printedHead:{x:337,y:50,w:6,h:7}});
  let l=projectWorkbook(book,indices);
  assert.equal(l.targets.find(t=>t.n===2&&!t.choice).x,.674);
  book.plan.pages[1].placements.splice(1,1);
  l=projectWorkbook(book,indices);
  assert.equal(l.targets.find(t=>t.n===2&&t.choice===1).gradeMargin,true);
});
test('saved print coordinates validate serial, page, extent and exact count',()=>{
  const raw=[2,[4],[[1,0,1,150000,300000,10000,21000],[1,-1,2,80000,80000,380000,400000]]];
  const value=readPrintLayout(raw,1);
  assert.equal(value.zones[0].page,2);
  assert.equal(value.targets[0].y,.3);
  assert.equal(readPrintLayout(raw,2),undefined);
  assert.equal(readPrintLayout([1,...raw.slice(1)],1),undefined);
  raw[2][1][3]=980000;assert.equal(readPrintLayout(raw,1),undefined);
});
test('board snapshots include correct picks but an omission is not completed practice',()=>{
  const {book,indices}=fixture();
  const hash='b'.repeat(64),layout=projectWorkbook(book,indices),when='2026-08-08T01:00:00Z';
  const a={id:'try-one',revision:'a1',board:true,confirmed:true,created:when,updated:when,wrong:[2],
    boardPicks:{1:{choice:2,keys:[2],doubt:false},2:{choice:0,keys:[2],doubt:false,omitted:true}}};
  const w={title:'sample',id:'a'.repeat(64),hash,practiceOrigin:'diagnosis',created:when,refs:book.questionOrder,attempts:[a],inkPaper:{hash,layout}};
  const doc={id:'a',subject:'영어',count:7};
  const docs=new Map([['a',doc]]);
  checkWorksheets([w],docs);
  assert.equal(practiceInkSource(w,a,1).mark.choice,2);
  const s={documents:[doc],worksheets:[w],sessions:[]};
  assert.equal(planProgress(s,'2026-08-08',{base:new Map()}).count,1);
  const row={attempt:a.id,hash,number:0};
  assert.deepEqual(packPencil(s,{rows:[row,{...row,hash:'a'.repeat(64)}],drafts:[],resets:[]}).rows,[row]);
  a.boardPicks[2].choice=1;assert.throws(()=>checkWorksheets([w],docs));
});
