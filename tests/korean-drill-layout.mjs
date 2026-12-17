import test from 'node:test';
import assert from 'node:assert/strict';
import {questionRows,form,planKoreanDrill} from '../src/korean-drill-layout.js';

const measure=v=>[...v].length*10;
const choices=['가','나','다','라'];
const values=rows=>rows.flatMap(r=>r.parts.map(t=>t.value));

test('English layouts keep dialogue, blanks, instructions and price tables in reading order',()=>{
  const en=prompt=>({subject:'영어',prompt,choices,solution:'private'});
  const width=v=>v.length*6;
  const talk=questionRows(en('대화를 완성하시오.\nA  |  Can I borrow your pen?\nBo  |  _____'),3,width);
  assert.deepEqual(values(talk).slice(0,6),['3.','대화를 완성하시오.','A','Can I borrow your pen?','Bo','_____']);
  assert.ok(!JSON.stringify(talk).includes('private'));
  const order=questionRows(en('주어진 글 다음은?\nBegin here.\n(A) Second.\n(B) Third.'),4,width);
  assert.deepEqual(order.filter(r=>r.opening).map(r=>r.box),[1,2]);
  assert.equal(order.filter(r=>r.closing).length,2);
  assert.deepEqual(values(order.filter(r=>r.box===2)),['(A)','Second.','(B)','Third.']);
  const prices=questionRows(en('요금은?\nADMISSION\nStudent   $4\nChild   Free'),15,width);
  assert.deepEqual(values(prices.filter(r=>r.table)),['Student','$4','Child','Free']);
  const items=Array.from({length:15},(_,i)=>en('일치하는 것은?\nText '+i+' '+('Study carefully. ').repeat(24)));
  const parts=planKoreanDrill(items,width).flat();
  assert.deepEqual(parts.map(p=>p.number),items.map((_,i)=>i+1));
  for(const [i,p] of parts.entries()){
    assert.ok(p.y+p.height<=form.bottom+.01);
    assert.equal(values(p.rows.filter(r=>r.box)).join(' '),items[i].prompt.split('\n')[1].trim());
  }
});

test('Korean form keeps the number on the stem, frames the outline and excludes scoring fields',()=>{
  const item={prompt:'개요를 완성한 것은?\nⅠ. 제목\n1. (가)\n[조건]\n○ 가나다',
    choices:choices.map(v=>'(가) '+v+'  (나) 하나'),answer:3,optionReasons:['secret'],solution:'secret'};
  const rows=questionRows(item,12,measure);
  assert.deepEqual(values(rows.slice(0,1)),['12.','개요를 완성한 것은?']);
  assert.deepEqual(values(rows.filter(r=>r.legend)),['〈개요〉','〈조건〉']);
  assert.deepEqual(values(rows.filter(r=>r.parts.some(t=>t.slot))),['1.','(가)']);
  assert.equal(rows.filter(r=>r.closing).length,2);
  assert.ok(!JSON.stringify(rows).includes('secret'));
  for(const [i,v] of choices.entries()){
    const group=rows.filter(r=>r.choice===i);
    assert.equal(group.length,2);
    assert.deepEqual(values(group),['①②③④'[i],'(가) '+v,'(나) 하나']);
    assert.equal(group[0].parts[1].x,group[1].parts[0].x);
  }
});

test('numeric observations, blanks, dialogue and short choices preserve reading order',()=>{
  const rows=questionRows({prompt:'고르시오.\n갑  가나다라마바사\n• (_________)\n• 구역 A  20개\n• 구역 B  30개',choices},1,measure);
  assert.deepEqual(values(rows.filter(r=>r.table)),['구역 A','20개','구역 B','30개']);
  assert.equal(rows.flatMap(r=>r.parts).filter(t=>t.slot).length,1);
  assert.deepEqual(values(rows.slice(-1)),['①','가','②','나','③','다','④','라']);
  assert.ok(values(rows).includes('갑'));
});

test('columns never overlap or shuffle, including long generated passages',()=>{
  const items=Array.from({length:25},(_,i)=>({prompt:'고르시오.\n'+('자료 '+i+' ').repeat(i===3?570:42),choices}));
  const columns=planKoreanDrill(items,measure);
  const order=columns.flat().filter(i=>!i.continued).map(i=>i.number);
  assert.deepEqual(order,items.map((_,i)=>i+1));
  assert.deepEqual([...new Set(columns.flat().filter(i=>i.continued).map(i=>i.number))],[4]);
  for(const [i,col] of columns.entries()){
    let bottom=i===0?form.first:form.top;
    for(const part of col){
      assert.ok(part.y>=bottom);
      bottom=part.y+part.height;
      assert.ok(bottom<=form.bottom+.01);
      for(const row of part.rows)for(const cell of row.parts)assert.ok(cell.x>=0&&cell.x+cell.w<=form.column);
    }
  }
  for(const [i,item] of items.entries()){
    const rows=columns.flat().filter(p=>p.number===i+1).flatMap(p=>p.rows);
    assert.deepEqual(rows,questionRows(item,i+1,measure));
  }
});
