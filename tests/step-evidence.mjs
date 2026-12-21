import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {validEvidence,stepEvidence} from '../src/step-evidence.js';
import index from '../src/step-evidence-index.js';
import {paperCode,parsePaperCode,sheetCode} from '../src/paper-code.js';
import {reviewPlace} from '../src/review-place.js';
import {shelfMarks} from '../src/reading-navigation.js';
import {planWorkbook,planPrintedExam} from '../src/workbook-layout.js';
import {adminSettings,examSource} from '../src/admin-form.js';
import {inspectPrintRow,printWarnings,cachePrintSources} from '../src/print-review.js';

test('only the reviewed reading and ordered steps can activate separate prompt and choice ranges',async()=>{
  const q={passage:'Alpha',prompt:'Beta\nGamma',choices:['Delta','Epsilon','Zeta','Eta'],answer:'2'};
  const steps=['Start','Compare','Decide'];
  const raw='Alpha\n\nBeta\nGamma';
  const key=createHash('sha256').update(JSON.stringify([raw,q.choices,q.answer,false,steps])).digest('hex').slice(0,32);
  const spans=[[[0,0,5]],[[0,7,11],[0,12,17]],[[2,0,7]]];
  const load=async()=>({default:{[key]:spans}});
  assert.deepEqual(await stepEvidence(q,steps,load),{spans,labels:steps,key});
  assert.equal(await stepEvidence(q,steps.toReversed(),load),null);
  for(const changes of [{prompt:'Beta'},{passage:''},{answer:'4'},{inline:true},{choices:q.choices.toReversed()}])
    assert.equal(await stepEvidence({...q,...changes},steps,load),null);
  assert.equal(await stepEvidence(q,steps),null);
});

test('incomplete, blank, overlapping, surrogate-splitting and out of range marks fail closed',()=>{
  const fields=['가😀 나','첫 번째'];
  assert.equal(validEvidence(fields,['one'],[[[0,1,3],[1,0,1]]]),true);
  for(const bad of [[],[[]],[[[0,1,2]]],[[[0,2,3]]],[[[0,3,4]]],[[[0,1,5],[0,4,5]]],[[[2,0,1]]],
    [[[0,0,6]]],[[[0,0,1],[0,-2,1]]],[[[0,1,1]]],[[[0,0,1.5]]],[[[0,0,'3']]],[[[0,1,3]],[[0,1,3]]]])
    assert.equal(validEvidence(fields,['one'],bad),false);
});

test('the published index contains opaque keys and sorted numeric intervals only',()=>{
  assert.ok(Object.keys(index).length>=400);
  let count=0;
  for(const [key,list] of Object.entries(index)){
    assert.match(key,/^[0-9a-f]{32}$/);
    assert.ok(Array.isArray(list)&&list.length);
    for(const group of list){
      count++;
      assert.ok(Array.isArray(group)&&group.length);
      let field=0,end=0;
      for(const span of group){
        const [f,a,b]=span;
        assert.equal(span.length,3);
        assert.ok(span.every(Number.isInteger)&&f>=field&&f<=4&&a>=0&&a<b&&b<100000);
        if(f===field)assert.ok(a>=end);
        field=f;end=b;
      }
    }
  }
  assert.ok(count>=1118);
});

test('printed code survives saving, reprinting and grading while preserving subject and order',()=>{
  const refs=[{doc:'a',number:2},{doc:'b',number:3}],docs=new Map([['a',{subject:'영어'}],['b',{subject:'영어'}]]);
  const code=paperCode(refs,'영어');
  assert.match(code,/^EN-\d{5}$/);
  assert.equal(sheetCode({refs:refs.map(r=>({...r,occurrence:2})),attempts:[]},docs),code);
  assert.equal(parsePaperCode(code.toLowerCase().replace('-',' ')),code);
  assert.equal(parsePaperCode(code.replace('-','')),code);
  assert.equal(parsePaperCode('2026 국가직 영어'),'');
  assert.notEqual(paperCode(refs.toReversed(),'영어'),code);
  docs.get('a').subject='국어';
  assert.match(sheetCode({refs},docs),/^MX-/);
  for(const [subject,prefix] of [['국어','KO'],['영어','EN'],['행정법','AL'],['행정학','PA']]){
    assert.equal(examSource({subject}),true);
    assert.equal(examSource({subject,practicePaper:{}}),false);
    assert.equal(examSource({subject,generatedItem:{}}),false);
    assert.equal(paperCode(refs,subject).split('-')[0],prefix);
  }
});

test('resume is local to the attempt, source and current mark',()=>{
  const sheet={id:'w',refs:[{doc:'a',number:4},{doc:'b',number:9}]},a={id:'a1',wrong:[2],uncertain:[1]};
  reviewPlace(sheet,a).write(2,'wrong','both');
  assert.equal(reviewPlace(sheet,a).read().serial,2);
  assert.equal(reviewPlace(sheet,{...a,id:'a2'}).read(),undefined);
  assert.equal(reviewPlace(sheet,a,'filter').read(),undefined);
  assert.equal(reviewPlace(sheet,{...a,wrong:[]}).read(),undefined);
  assert.equal(reviewPlace({...sheet,refs:sheet.refs.toReversed()},a).read(),undefined);
  reviewPlace(sheet,a).write(1,'flag','flag');
  assert.equal(reviewPlace(sheet,a).read().mode,'flag');
});

test('only explicitly recorded choices follow a complete original paper into the shelf viewer',()=>{
  const refs=['a','b'].flatMap(doc=>Array.from({length:25},(_,i)=>({doc,number:i+1})));
  const archive={worksheets:[{refs,numbering:'test',attempts:[{wrong:[2,27,29],details:{2:{choice:4},27:{choice:3},28:{choice:1}}}]}]};
  const view=shelfMarks(archive,refs.slice(25));
  assert.deepEqual(view.wrong,[2,4]);
  assert.deepEqual(view.details,{2:{choice:3}});
});

test('restore only a verified missing passage, keep manual coordinates and flag suspicious edges',()=>{
  const common={page:1,x:.05,y:.1,w:.4,h:.2,shared:true},body={...common,y:.32,shared:false};
  const row={doc:{hash:'demo'},question:{number:2,regions:[body],text:'① 가 ② 나 ③ 다'}};
  const detected={2:{reviewed:true,regions:[common,body]},3:{reviewed:true,regions:[{...body,y:.49}]}};
  const issues=new Set(),next=inspectPrintRow(row,detected,issues);
  assert.deepEqual(row.question.regions,[body]);
  assert.equal(next.question.regions.length,2);
  assert.ok(issues.has('다음 문항 경계')&&issues.has('마지막 선택지'));
  assert.equal(inspectPrintRow(next,detected,new Set()).question.regions.length,2);
  assert.equal(inspectPrintRow(row,{3:detected[2]},new Set()),row);
  assert.deepEqual(printWarnings([{check:{issues:new Set(),label:'2번'},parts:[{edgeIssue:'빈 영역'}]}]),['빈 영역 (2번)']);
});

test('avoid a single-item tail without reordering or overlapping the shared passage',()=>{
  const items=Array.from({length:6},(_,i)=>({id:String(i),subject:'국어',examCount:6,labels:[],
    parts:[{examNumber:i+1,width:245,height:232}]}));
  const original=planWorkbook(items,adminSettings),fit=planPrintedExam(items,adminSettings);
  assert.equal(original.pages.length,2);
  assert.equal(fit.pages.length,1);
  assert.deepEqual(fit.pages[0].placements.map(p=>p.item),items.map(r=>r.id));
  items[0].parts.unshift({width:245,height:50});
  const [a,b]=planPrintedExam(items,adminSettings).pages[0].placements;
  assert.ok(b.y>=a.y+a.h+12);
});

test('recover the last side of a printed exam only when a near-original fit is enough',()=>{
  const rows=Array.from({length:20},(_,i)=>({id:String(i),subject:'행정학',examCount:20,labels:[],
    parts:[{examNumber:i+1,width:242,height:177}]}));
  const original=planWorkbook(rows,adminSettings),reflow=planPrintedExam(rows,adminSettings);
  assert.equal(original.pages.at(-1).placements.length,2);
  assert.equal(reflow.pages.length,original.pages.length-1);
  const crops=reflow.pages.flatMap(p=>p.placements);
  assert.deepEqual(crops.map(t=>t.item),rows.map(row=>row.id));
  assert.ok(crops.every(t=>t.scale>=.95&&t.sourceY===0));
  for(const r of rows)r.parts[0].height=205;
  assert.deepEqual(planPrintedExam(rows,adminSettings),planWorkbook(rows,adminSettings));
});

test('a shared reading set stays on one page when a page break or a small adjustment suffices',()=>{
  for(const [heights,expected] of [
    [[307,670,70,237,100], 'move'],
    [[558,204,408,143,545,477], 'fit'],
    [[552,250,431,122,453,516], 'leave']
  ]){
    const items=heights.map((height,i)=>({id:String(i),subject:'영어',examCount:heights.length,
      passageGroup:i===2||i===3?0:undefined,parts:[{examNumber:i+1,width:245,height}]}));
    const orig=planWorkbook(items,adminSettings),result=planPrintedExam(items,adminSettings);
    const pageOf=(plan,id)=>plan.pages.findIndex(p=>p.placements.some(t=>t.item===id));
    assert.notEqual(pageOf(orig,'2'),pageOf(orig,'3'));
    assert.equal(result.pages.length,orig.pages.length);
    assert.equal(pageOf(result,'2')===pageOf(result,'3'),expected!=='leave');
    const tiles=result.pages.flatMap(p=>p.placements);
    assert.deepEqual(tiles.map(t=>t.item),items.map(t=>t.id));
    for(const t of tiles)assert.ok(t.scale>=(expected==='fit' ? .95 : 1)&&!t.sourceY);
    if(expected==='leave')assert.deepEqual(result,orig);
  }
});

test('a tall first passage stays below the subject title even when it fills both columns',()=>{
  for(const extra of [[],[{width:525,height:102}]]){
    const items=[{id:'first',subject:'영어',examCount:1,full:true,parts:[{width:525,height:740},...extra]}];
    const plan=planPrintedExam(items,adminSettings);
    assert.ok(plan.pages[0].examFirst);
    assert.equal(plan.pages[0].placements[0].y,89);
    assert.equal(plan.pages[0].placements[0].sourceH,740);
    assert.equal(plan.pages.length,extra.length+1);
  }
});

test('PDF reads are reused for one job, evicted at a bounded size and aborted on cancel',async()=>{
  let reads=0;
  const stop=new AbortController();
  const load=cachePrintSources(async()=>{reads++;return new Blob(['data'])},stop.signal);
  const [first,second]=await Promise.all([load('x'),load('x')]);
  assert.equal(first,second);
  assert.equal(await load('x'),first);
  assert.equal(reads,1);
  for(let n=0;n<5;n++)await load(n);
  assert.notEqual(await load('x'),first);
  stop.abort();
  await assert.rejects(load('x'),{name:'AbortError'});
});
