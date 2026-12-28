import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {verifyBrush,verifyBrushPages,requireBrush,validRecord,checkPencilBackup,restorePencil,keyOf} from '../src/ink-records.js';

// Opaque synthetic bytes for web framing only. Never pass these to PencilKit.
const sha=(...parts)=>parts.reduce((h,p)=>h.update(p),createHash('sha256')).digest('hex');
const v1=(rows,...bytes)=>sha('inkBrush-v1\n'+JSON.stringify(rows)+'\n',...bytes);
const v2=(rows,pk,mask)=>sha('inkBrush-v2\n'+JSON.stringify(rows)+'\n'+pk.length+'\n',pk,mask);
const magic=Buffer.from('0059534d41534bff','hex');
const word=n=>{const b=Buffer.alloc(4);b.writeUInt32BE(n);return b};
const point=(x,y)=>{const b=Buffer.alloc(17);b[0]=1;b.writeDoubleBE(x,1);b.writeDoubleBE(y,9);return b};
const line=x=>({tool:'black',width:1.7,points:[x,20,x+1,21]});
const hash='b'.repeat(64),session={id:'old',doc:'doc'};
const archive={documents:[{id:'doc',hash}],sessions:[session]};
function page({pk=Buffer.from([1,2,3]),strokes=[line(1)],rows=strokes.map(()=>[1,1700,1]),
  masks=[0],edit=()=>{},damageSeal=false}={}){
  const row={attempt:'old',number:0,page:1,hash,revision:'a',updated:'2026-01-01',parents:[],
    strokes,projection:2,pencilKit:pk.toString('base64')};
  if(!masks.length)return {...row,inkBrush:{v:1,rows,sha256:v1(rows,pk)}};
  const body=Buffer.concat([magic,word(1),word(pk.length),word(rows.length),word(masks.length),
    ...masks.flatMap(i=>[word(i),Buffer.of(0),word(1),Buffer.of(1),word(3),point(0,0),point(1,0),point(0,1)])]);
  edit(body);
  const seal=Buffer.from(v1(rows,body.subarray(0,24),pk,body.subarray(24)));
  if(damageSeal)seal[0]^=1;
  const mask=Buffer.concat([body,seal]);
  return {...row,inkMask:mask.toString('base64'),inkBrush:{v:2,rows,sha256:v2(rows,pk,mask)}};
}

test('shared digest vectors, v1 and pre-brush snapshots, and two independent bindings',async()=>{
  assert.equal(v2([[1,1700,2]],Buffer.from('AAH+/w==','base64'),Buffer.from('AQID/wA=','base64')),
    'cfc71f63f8fccc50673f7c502120cd2064a5b36f3f3e9bb487c6ce493afe42b6');
  const row=page(),one=page({masks:[]}),legacy={...one,inkBrush:undefined};
  assert.equal(row.inkBrush.sha256,'8ca75edab54de5261bf359c71c50ef464363209096f7675ef6016262472ebe35');
  assert.throws(()=>requireBrush(row));
  await verifyBrushPages([legacy,one,row]);
  for(const item of [legacy,one,row]){assert.ok(validRecord(item));requireBrush(item)}
  for(const change of [{inkMask:undefined},{inkMask:row.inkMask.slice(0,-4)},{pencilKit:'AQIE'}]){
    assert.throws(()=>requireBrush({...row,...change}));
    await assert.rejects(verifyBrush({...row,...change}));
  }
  const other=page({edit:b=>b.writeDoubleBE(2,56)});
  await verifyBrush(other);
  await assert.rejects(verifyBrush({...row,inkMask:other.inkMask}));
  await assert.rejects(verifyBrush(page({damageSeal:true}))); // correctly rebound outer digest
  await assert.rejects(verifyBrush({...row,inkBrush:{...row.inkBrush,sha256:'0'.repeat(64)}}));
  const large=page({pk:Buffer.alloc(70001,4)});
  await verifyBrush(large);
  await assert.rejects(verifyBrush({...large,pencilKit:large.pencilKit.slice(0,-2)+'R='}));
});

test('refuse orphan, wrapper, malformed/oversize frames even with recomputed digests',async()=>{
  const row=page(),one=page({masks:[]}),wrapped=page({pk:Buffer.concat([magic,word(1)]),masks:[]});
  for(const bad of [wrapped,{...wrapped,inkBrush:undefined},{...row,inkBrush:undefined},
    {...row,inkBrush:one.inkBrush},{...row,inkBrush:{...row.inkBrush,extra:1}},{...row,inkMask:null},
    {...row,pencilKit:'A'.repeat(48*1024*1024)},{...row,inkMask:'A'.repeat(500000)}]){
    assert.equal(validRecord(bad),false);
    await assert.rejects(verifyBrushPages([bad]));
  }
  for(const edit of [b=>b[11]=2,b=>b[15]=4,b=>b[19]=2,b=>b[23]=0,b=>b[27]=1,b=>b[28]=2,
    b=>b[32]=129,b=>b[33]=2,b=>b[37]=2,b=>b[38]=0,b=>b.writeDoubleBE(Infinity,39),b=>b.writeDoubleBE(1e90,39)])
    await assert.rejects(verifyBrush(page({edit})));
  for(const masks of [[0,0],[1,0]])await assert.rejects(verifyBrush(page({strokes:[line(1),line(2)],masks})));
});

test('restore requires exact verified attachment, never merges conflicting masks into earlier ink',async()=>{
  const row=page(),incoming=JSON.parse(JSON.stringify({rows:[row],drafts:[],resets:[]}));
  const other=page({edit:b=>b.writeDoubleBE(2,56)});
  checkPencilBackup(incoming);
  let writes=0;
  const merge=local=>restorePencil({get:()=>local,put:s=>{writes++;assert.deepEqual(s,row)}},
    (value,cb)=>cb(value),archive,incoming,true);
  assert.throws(()=>merge());
  await verifyBrushPages(incoming.rows);
  merge();
  assert.throws(()=>merge(other));
  assert.throws(()=>merge({...row,inkMask:other.inkMask}));
  incoming.rows[0].inkMask=other.inkMask;
  assert.throws(()=>merge());
  assert.equal(writes,1);
});

// Minimal synthetic request queue to exercise openInk, dispatch and carryInk.
// Browser IDB durability/abort semantics and the platform parser are separate checks.
function memory(records){
  return {open(){
    const db={transaction(){
      const pending=[],snapshot=structuredClone(records);
      function request(result){const r={result};pending.push(r);return r}
      const meta={get:key=>request(snapshot.get(key)),getKey:key=>request(snapshot.has(key)?key:undefined),
        getAll:([lo,hi])=>request([...snapshot].filter(([k])=>k>=lo&&k<=hi).map(([,v])=>v)),
        put:(v,k)=>snapshot.set(k,structuredClone(v))};
      const tx={objectStore:()=>meta,abort(){this.aborted=true}};
      queueMicrotask(()=>{
        for(const r of pending){if(tx.aborted)break;r.onsuccess()}
        if(tx.aborted)return tx.onabort();
        for(const [k,v] of snapshot)records.set(k,v);
        tx.oncomplete();
      });
      return tx;
    }};
    const req={result:db};queueMicrotask(()=>req.onsuccess());return req;
  }};
}
const records=new Map([['archive',archive]]);
globalThis.indexedDB=memory(records);
globalThis.IDBKeyRange={bound:(a,b)=>[a,b]};
globalThis.document={baseURI:'https://example.invalid/'};
globalThis.webkit={messageHandlers:{yuPad:{postMessage(){}}}};
const {openInk}=await import('../src/ink-store.js');
const {dispatch,openNative}=await import('../src/ipad-board.js');
const {carryInk}=await import('../src/ink-handoff.js');

test('native request snapshot, reopen, ordered batch/replay and clear preserve answers and siblings',async()=>{
  const row=page(),key=keyOf(row),sibling={...page({masks:[]}),page:2};
  const answer={attempt:'old',hash,number:0,page:0,count:1,marks:{1:{choice:2}}};
  records.set(keyOf(answer),answer);
  const ctx={scope:'old',file:{size:1},valid:()=>true,writablePage:p=>p<=2,
    async move(){this.store=await openInk('old',hash)},packet:()=>({}),flush(){return this.store.flush()},
    inkChanged(){},leave(){}};
  await openNative(ctx);
  const call=(op,data={})=>dispatch(ctx.ticket,op,{scope:'old',...data});
  await call('open');
  assert.equal(await call('ink',row),'ok');
  assert.equal(JSON.parse(await call('open')).pages[0].inkMask,row.inkMask);
  assert.throws(()=>ctx.store.set(1,{strokes:[line(2)]}));
  const initial=structuredClone(records);
  for(const bad of [{...row,inkBrush:undefined},{...row,inkMask:undefined},page({damageSeal:true}),
    page({edit:b=>b.writeDoubleBE(2,56)})])assert.match(await call('ink',bad),/^!:/);
  assert.match(await call('mark',{inkMask:row.inkMask}),/^!:/);
  const pair={sequence:1,members:[1,2],pages:[row,sibling]};
  assert.match(await call('inkBatch',{...pair,inkMask:row.inkMask}),/^!:/);
  assert.match(await call('inkBatch',{...pair,pages:[row,{...sibling,inkMask:row.inkMask}]}),/^!:/);
  assert.match(await call('inkBatch',{...pair,pad:'a'.repeat(16*1024*1024)}),/^!:/);
  assert.equal(ctx.lastBatch,undefined);
  assert.deepEqual(records,initial);
  const wire=JSON.stringify({...pair,scope:'old'});
  assert.equal(await dispatch(ctx.ticket,'inkBatch',wire),'ok');
  const committed=structuredClone(records);
  assert.equal(records.get(key).inkMask,row.inkMask);
  assert.equal(records.get(keyOf(sibling)).inkBrush.v,1);
  assert.match(await call('inkBatch',{...pair,pages:[{...row,inkMask:undefined},sibling]}),/^!:/);
  assert.equal(await call('inkBatch',pair),'ok');
  assert.deepEqual(records,committed);
  const plain=page({masks:[],pk:Buffer.of(4,5,6),strokes:[line(4)]});
  assert.equal(await call('ink',plain),'ok');
  assert.equal(records.get(key).inkBrush.v,1);
  assert.equal(records.get(key).inkMask,undefined);
  assert.equal(await call('ink',row),'ok');
  assert.equal(await call('ink',{page:1,pencilKit:'',strokes:[]}),'ok');
  assert.equal(records.get(key).inkMask,undefined);
  assert.deepEqual(records.get(keyOf(answer)),answer);
  assert.equal(await call('leave',{action:'close'}),'ok');
});

test('late old-round append and insertion before a split front keep exact masks and target only old scope',async()=>{
  const pk=Buffer.from([4,5,6]);
  for(const front of [false,true]){
    const old=page({strokes:[line(1),line(2)],rows:[[1,1700,0],[1,1700,2]],masks:[1]});
    if(front)old.inkStack=[[1,0,1]];
    const key=keyOf(old);
    records.set(key,old);
    const store=await openInk('old',hash),s={scope:'new',store:{}};
    const h=s.inkHandoff={store,scope:'old',target:'new',destination:s.store,hash,count:1,permit:'test'};
    s.writablePage=p=>p===1;
    const strokes=front?[line(3),...old.strokes]:[...old.strokes,line(3)];
    const rows=structuredClone(old.inkBrush.rows);rows.splice(front?1:2,0,[1,1700,1]);
    const next=opts=>({...page({pk,strokes,rows,masks:[front?2:1],...opts}),
      ...(front?{inkStack:[[2,0,1]]}:{}),scope:'old',permit:'test'});
    const send=r=>carryInk(s,'inkTail',r,()=>true);
    for(const r of [next({masks:[]}),next({edit:b=>b.writeDoubleBE(2,56)}),next({masks:[front?1:2]})])
      await assert.rejects(send(r));
    assert.equal(h.plan,undefined);
    assert.deepEqual(records.get(key),old);
    assert.equal(await send(next()),'ok');
    assert.equal(await send(next()),'ok');
    await assert.rejects(send(next({edit:b=>b.writeDoubleBE(2,56)})));
    assert.equal(records.get(key).inkMask,next().inkMask);
    assert.equal(records.has(keyOf({...old,attempt:'new'})),false);
  }
});
