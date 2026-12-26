import test from 'node:test';
import assert from 'node:assert/strict';
import {validRecord,validInkStack,checkPencilBackup,packPencil} from '../src/ink-records.js';

const base={attempt:'round',hash:'1'.repeat(64),number:0,page:1,revision:'rev',parents:[],
  updated:'2026-01-01T10:00:00.000Z',projection:2,pencilKit:'YQ==',
  strokes:[{tool:'sky',width:1,points:[10,20,30,40]},{tool:'yellow',width:7,points:[55,80,67,90]}]};
const row={...base,inkStack:[[0,1,-1],[1,1,1]]};
const archive={documents:[{id:'a',hash:row.hash}],sessions:[{id:row.attempt,doc:'a'}]};
const wrap=value=>({rows:[value],resets:[],drafts:[]});
test('old archives and native ink groups round-trip with no new required fields',()=>{
  assert.ok(validRecord(base));
  assert.ok(validRecord({...base,pencilKit:undefined}));
  assert.ok(validRecord(row));
  const backup=JSON.parse(JSON.stringify(packPencil(archive,wrap(row))));
  checkPencilBackup(backup);
  assert.deepEqual(backup.rows,[row]);
  assert.equal(backup.rows[0].marks,undefined);
});
test('malformed ink stack cannot attach a group to an answer record or arbitrary vector position',()=>{
  for(const v of [null,{},'group',[[]],[[0,1]],[[0,1,0,1]],[[0,-1,0]],[[0,1,2]],
    [[0,0,0],[0,1,-1]],[[1,1,1],[0,2,1]],[[0,'1',1]],[[30000,0,1]],[[0,2147483648,0]],[[1.5,2,0]]]){
    assert.equal(validInkStack(v,base.pencilKit),false);
    assert.throws(()=>checkPencilBackup(wrap({...base,inkStack:v})));
  }
  assert.equal(validRecord({...row,pencilKit:undefined}),false);
  assert.equal(validRecord({...row,page:0,marks:{},count:2}),false);
});
test('deleting a round removes its groups and layers with the underlying ink',()=>{
  assert.deepEqual(packPencil({...archive,sessions:[]},wrap(row)).rows,[]);
  assert.deepEqual(packPencil(archive,wrap(row)).rows,[row]);
});
