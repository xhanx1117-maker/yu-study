import test from 'node:test';
import assert from 'node:assert/strict';
import {questionRows,form,planKoreanDrill} from '../src/korean-drill-layout.js';

const measure=v=>[...v].length*10;
const choices=['가','나','다','라'];
const values=rows=>rows.flatMap(r=>r.parts.map(t=>t.value));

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
