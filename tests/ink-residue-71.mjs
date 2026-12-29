import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {verifyBrush,verifyBrushPages,requireBrush,validRecord,checkPencilBackup,restorePencil,keyOf} from '../src/ink-records.js';

// Opaque synthetic bytes for the wire contract. Never pass them to PencilKit.
const sha=(...parts)=>parts.reduce((h,x)=>h.update(x),createHash('sha256')).digest('hex');
const count=x=>{const b=Buffer.alloc(4);b.writeUInt32BE(x);return b};
const point=(x,y)=>{const b=Buffer.alloc(17);b[0]=1;b.writeDoubleBE(x,1);b.writeDoubleBE(y,9);return b};
const tag=[[0,7,1]];
function residue({id=0,stack=tag,attach=false,damage=false,rows=[[3,16000,0]],x=0}={}){
  const pk=Buffer.of(id,1,254,255),text=JSON.stringify(rows);
  const prefix='inkBrush-v1\n'+text+'\n';
  let inner=sha(prefix,pk),inkMask;
  if(attach){
    const head=Buffer.concat([Buffer.from('0059534d41534bff','hex'),count(1),count(pk.length),count(rows.length),count(1)]);
    const shape=Buffer.concat([count(0),Buffer.of(0),count(1),Buffer.of(1),count(3),point(x,0),point(1,0),point(0,1)]);
    const seal=damage?'0'.repeat(64):sha(prefix,head,pk,shape);
    const mask=Buffer.concat([head,shape,Buffer.from(seal)]);
    inner=sha('inkBrush-v2\n'+text+'\n'+pk.length+'\n',pk,mask);
    inkMask=mask.toString('base64');
  }
  const sha256=sha('inkResidue-v3\n'+inner+'\n'+JSON.stringify(stack));
  return {page:2,pencilKit:pk.toString('base64'),strokes:[],inkBrush:{v:3,sha256,rows},projection:2,
    inkStack:structuredClone(stack),...(attach?{inkMask}:{})};
}
const pk=Buffer.of(4,5,6),rows=[[3,16000,1]];
const ordinary={page:2,pencilKit:pk.toString('base64'),strokes:[{tool:'yellow',width:16,points:[20,40]}],
  inkBrush:{v:1,rows,sha256:sha('inkBrush-v1\n'+JSON.stringify(rows)+'\n',pk)}};
const clear={page:2,pencilKit:'',strokes:[]};
const hash='7'.repeat(64),attempt='one';
const archive={documents:[{id:'sample',hash}],sessions:[{id:attempt,doc:'sample'},{id:'other',doc:'sample'}]};
const stored=r=>({...r,attempt,hash,number:0,revision:'base',parents:[],updated:'2026-01-01'});
const pack=r=>({rows:[r],drafts:[],resets:[]});

test('shared v3 vectors sign every zero-part row, exact tags and optional sealed contours',async()=>{
  const one=residue(),empty=residue({stack:[]}),untagged={...empty};delete untagged.inkStack;
  assert.equal(one.inkBrush.sha256,'dc500e7a688d33ed47bdff47c4b1cdb2369d78034cad948dc11211c2d4dfb7d6');
  assert.equal(empty.inkBrush.sha256,'3c4ade59fe7a8d15d292ad87bc57b386db8b0a2d835eb7f5e06c1a65a91deb70');
  for(const r of [one,empty,untagged,residue({attach:true,rows:[[3,16000,0],[1,1700,0]],stack:[[1,5,-1]]})]){
    assert.ok(validRecord(stored(r)));
    await verifyBrush(r);requireBrush(r);
    checkPencilBackup(pack(stored(r)));
  }
  const row=residue({attach:true});
  await verifyBrush(row);
  const b=row.inkBrush;
  assert.throws(()=>{b.rows[0][1]++});
  assert.throws(()=>{b.v=1});
  assert.throws(()=>{b.sha256='0'.repeat(64)});
  assert.throws(()=>{row.inkStack[0][1]++});
  for(const bad of [{inkStack:[]},{inkStack:[[0,7,-1]]},{inkStack:undefined},{strokes:ordinary.strokes},
    {inkMask:undefined},{pencilKit:'Zm9v'},{inkBrush:{...b,v:2}},{inkBrush:{...b,rows:[[1,1700,0]]}},
    {inkBrush:{...b,sha256:'0'.repeat(64)}},{projection:1}]){
    assert.throws(()=>requireBrush({...row,...bad}));
    await assert.rejects(verifyBrush({...row,...bad}));
  }
  requireBrush(row);
  assert.throws(()=>requireBrush(structuredClone(row)));
  const snapshot=stored(residue());
  await verifyBrushPages([snapshot]);
  assert.throws(()=>{delete snapshot.inkBrush});
  assert.throws(()=>{snapshot.inkStack=[]});
  assert.throws(()=>requireBrush({...snapshot,inkStack:[[0,70,1]]}));
  assert.throws(()=>requireBrush({...snapshot,page:1}));
  requireBrush({...snapshot,inkStack:structuredClone(snapshot.inkStack)});
});

test('empty v1/v2 and unverified v3 payloads never acquire a write binding',async()=>{
  const r=residue(),a=residue({attach:true});
  for(const bad of [residue({rows:[]}),residue({rows:[[3,16000,1]]}),residue({stack:[[1,7,1]]}),
    residue({rows:[[3,0,0]]}),residue({rows:[[4,1700,0]]}),residue({attach:true,damage:true}),
    {...r,inkStack:null},{...r,inkBrush:{...r.inkBrush,v:1}},{...a,inkBrush:{...a.inkBrush,v:2}},
    {...r,inkBrush:{...r.inkBrush,extra:0}},{...a,inkBrush:undefined},{...a,inkMask:a.inkMask.slice(0,-4)},
    {...r,pencilKit:a.inkMask},{...r,pencilKit:''},{...r,page:0},{...a,inkMask:undefined}]){
    await assert.rejects(verifyBrush(bad));assert.throws(()=>requireBrush(bad));
  }
  const copy=stored(a);
  const merge=old=>restorePencil({get:()=>old,put:()=>assert.fail('conflict must not write')},
    (v,cb)=>cb(v),archive,pack(copy),true);
  assert.throws(()=>merge(undefined),/펜 정보/);
  await verifyBrush(copy);
  assert.throws(()=>merge(stored(residue({attach:true,x:.25}))),/병합/);
  assert.throws(()=>merge({...copy,inkStack:[[0,8,1]]}),/병합/);
});

// Only a request queue, with one injected transaction failure. It does not
// model filesystem durability or a native drawing decoder.
const records=new Map([['archive',archive]]);
let abortNext=false;
globalThis.indexedDB={open(){
  const req={result:{transaction(names,mode){
    const pending=[],next=structuredClone(records);
    function read(result){const r={result};pending.push(r);return r}
    const meta={get:k=>read(next.get(k)),getKey:k=>read(next.has(k)?k:undefined),
      getAll:([lo,hi])=>read([...next].filter(([k])=>k>=lo&&k<=hi).map(([,v])=>v)),
      put:(v,k)=>next.set(k,structuredClone(v))};
    const tx={objectStore:()=>meta,abort(){this.aborted=true}};
    queueMicrotask(()=>{
      for(const req of pending){if(tx.aborted)break;req.onsuccess()}
      if(abortNext&&mode==='readwrite'){abortNext=false;tx.aborted=true}
      if(tx.aborted)return tx.onabort();
      if(mode==='readwrite')for(const [k,v] of next)records.set(k,v);
      tx.oncomplete();
    });
    return tx;
  }}};
  queueMicrotask(()=>req.onsuccess());return req;
}};
globalThis.document={baseURI:'https://example.invalid/'};
globalThis.webkit={messageHandlers:{yuPad:{postMessage(){}}}};
globalThis.IDBKeyRange={bound:(a,b)=>[a,b]};
const {openInk}=await import('../src/ink-store.js');
const {dispatch,openNative}=await import('../src/ipad-board.js');
const {carryInk}=await import('../src/ink-handoff.js');
const {annotatedCopy}=await import('../src/ink-print.js');

test('single native saves only, retry from last commit, reopen, edit, re-erase and true clear',async()=>{
  const answer=stored({page:0,count:2,marks:{2:{choice:2,doubt:true}}});
  const other={...stored(ordinary),projection:2,attempt:'other'};
  const opaque=stored({page:3,pencilKit:'AQID',strokes:[]});
  for(const r of [answer,other,opaque])records.set(keyOf(r),r);
  const ctx={scope:attempt,file:{size:1},valid:()=>true,writablePage:p=>p<=3,inkChanged(){},
    async move(){this.store=await openInk(attempt,hash)},packet:()=>({}),flush(){return this.store.flush()},leave(){}};
  const call=(op,data={},ticket=ctx.ticket)=>dispatch(ticket,op,{scope:attempt,...data});
  const open=async()=>{ctx.closed=false;await openNative(ctx);return JSON.parse(await call('open'))};
  const close=async()=>assert.equal(await call('leave',{action:'close'}),'ok');
  const key=keyOf(stored(ordinary)),saved=()=>records.get(key);
  await open();
  assert.equal(await call('ink',ordinary),'ok');
  const initial=saved(),r=residue({stack:[]});delete r.inkStack;delete r.projection;
  abortNext=true;
  assert.match(await call('ink',r),/^!:/);
  assert.deepEqual(saved(),initial);assert.ok(ctx.store.error);
  assert.match(await call('ink',{...r,inkStack:tag}),/^!:/);
  assert.deepEqual(saved(),initial);assert.ok(ctx.store.error);
  assert.equal(await call('ink',r),'ok');
  assert.deepEqual(saved().inkStack,[]);assert.equal(saved().projection,2);
  const ticket=ctx.ticket;
  await close();
  const restored=await open();
  assert.equal(restored.pages.length,1);assert.deepEqual(restored.pages[0].inkBrush,r.inkBrush);
  assert.deepEqual(restored.pages[0].strokes,[]);
  const before=structuredClone(records);
  for(const [op,args,token] of [['ink',clear,ticket],['ink',{...clear,scope:'other'}],['ink',{...clear,page:3}],
    ['ink',{...r,strokes:ordinary.strokes}],['ink',residue()],['mark',r],['ink',{...r,inkBrush:undefined}],
    ['inkBatch',{sequence:1,members:[1,2],pages:[{...clear,page:1},r]}],
    ['inkBatch',{sequence:1,members:[1,2],pages:[{...clear,page:1},clear]}]]){
    assert.match(await call(op,args,token),/^!:/);
    assert.deepEqual(records,before);
  }
  assert.equal(ctx.lastBatch,undefined);
  assert.throws(()=>ctx.store.assertWritable(2),/iPad/);
  assert.throws(()=>ctx.store.set(2,{projection:2,strokes:[]}));
  assert.throws(()=>ctx.store.set(2,{strokes:ordinary.strokes}));
  await assert.rejects(ctx.store.commitBatch({entries:[{base:ctx.store.get(2),target:stored(clear)}]},()=>true));
  const dest={},s={store:dest,scope:'other',writablePage:()=>true,
    inkHandoff:{scope:attempt,hash,store:ctx.store,target:'other',destination:dest,count:3,permit:'p'}};
  for(const data of [residue(),ordinary])
    await assert.rejects(carryInk(s,'inkTail',{...data,scope:attempt,permit:'p'},()=>true));
  assert.equal(s.inkHandoff.plan,undefined);
  assert.deepEqual(records,before);
  await assert.rejects(annotatedCopy(null,null,[saved()]),/iPad/);
  assert.equal(await call('ink',ordinary),'ok');
  const sealed=residue({id:9,attach:true});
  assert.equal(await call('ink',sealed),'ok');
  assert.match(await call('ink',residue({id:9,attach:true,x:.01})),/^!:/);
  await close();
  const reopened=await open();
  assert.deepEqual(reopened.pages,[sealed]);
  abortNext=true;
  assert.match(await call('ink',clear),/^!:/);
  assert.equal(saved().inkMask,sealed.inkMask);
  assert.equal(await call('ink',clear),'ok');
  assert.deepEqual(saved().strokes,[]);
  for(const k of ['pencilKit','inkBrush','inkMask','inkStack'])assert.ok(!(k in saved()));
  for(const r of [answer,other,opaque])assert.deepEqual(records.get(keyOf(r)),r);
  await close();
});
