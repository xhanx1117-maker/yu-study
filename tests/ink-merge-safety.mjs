import test from 'node:test';
import assert from 'node:assert/strict';
import {checkPencilBackup,restorePencil} from '../src/ink-records.js';

const hash='b'.repeat(64);
const archive={documents:[{id:'paper',hash}],sessions:[{id:'trial',doc:'paper'}]};
const page={attempt:'trial',hash,number:0,page:1,revision:'a',parents:['root'],
  updated:'2026-01-01T00:00:00Z',pencilKit:'YQ==',projection:2,
  strokes:[5,25,45,65].map(x=>({tool:'black',width:1.7,points:[x,10,x+10,10]})),
  inkStack:[[0,1,0],[1,1,0],[2,2,0],[3,2,0]]};
function merge(local,incoming){
  const pack=row=>({rows:[row],drafts:[],resets:[]});
  checkPencilBackup(pack(local));
  checkPencilBackup(pack(incoming));
  let saved=local;
  restorePencil({get:()=>local,put:row=>{saved=row}},(value,cb)=>cb(value),archive,pack(incoming),true);
  return saved;
}
function both(a,b,check){
  const other={...b,revision:'b'};
  check(a,other);
  check(other,a);
}
test('divergent group membership and layer changes abort in either direction',()=>{
  for(const inkStack of [[],[[0,1,0],[1,2,0],[2,1,0],[3,2,0]],
    [[0,1,-1],...page.inkStack.slice(1)],[[0,1,0],[1,1,0],[2,1,0],[3,1,0]]]){
    both(page,{...page,inkStack},(a,b)=>assert.throws(()=>merge(a,b),/그룹|레이어/));
  }
  both({...page,inkStack:[]},{...page,inkStack:[[2,0,1]]},(a,b)=>assert.throws(()=>merge(a,b),/레이어/));
});
test('page-local renumbering, default tags and legacy absences are equivalent',()=>{
  const keep=(a,b)=>assert.equal(merge(a,b),a);
  both(page,{...page,inkStack:[[0,2,0],[1,2,0],[2,1,0],[3,1,0]]},keep);
  for(const inkStack of [[],[[2,0,0]]])both({...page,inkStack:undefined},{...page,inkStack},keep);
  both({...page,inkStack:[[1,3,1]]},{...page,inkStack:[[0,0,0],[1,7,1]]},keep);
  both(page,{...page,pencilKit:'Yg=='},keep);
  both(page,{...page,projection:1},keep);
});
test('lineage and replay retain precedence over divergent tag comparison',()=>{
  const child={...page,revision:'b',parents:['a'],inkStack:[]};
  assert.equal(merge(page,child),child);
  assert.equal(merge(child,page),child);
  assert.equal(merge(child,structuredClone(child)),child);
});
test('answer conflicts still use the existing marks comparison',()=>{
  const {inkStack,strokes,pencilKit,...rest}=page;
  const marks={...rest,page:0,count:1,marks:{1:{choice:1}}};
  both(marks,marks,(a,b)=>assert.equal(merge(a,b),a));
  both(marks,{...marks,marks:{1:{choice:2}}},(a,b)=>assert.throws(()=>merge(a,b),/다르게 필기/));
});
