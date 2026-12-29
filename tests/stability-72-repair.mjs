import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {createRequire} from 'node:module';
import {testServer} from '../scripts/test-server.mjs';

const require=createRequire(import.meta.url);
const {chromium,webkit}=require('playwright');
const engine=process.env.YU_TEST_ENGINE==='webkit'?webkit:chromium;
const executablePath=engine===chromium?process.env.YU_BROWSER:undefined;
const skip=!process.env.YU_TEST_ENGINE&&!executablePath&&!existsSync(engine.executablePath())&&'Local browser required';

async function install(){
  window.yuDevice={platform:'iPad',build:16};
  Object.defineProperty(window,'webkit',{value:{messageHandlers:{yuPad:{postMessage(){throw Error('unexpected native call')}}}},configurable:true});
  const [db,backup,zip,ink,records]=await Promise.all(['db','backup','archive-zip','ink-store','ink-records']
    .map(m=>import('/proof-src/'+m+'.js')));
  const {get,hash,transaction}=db;
  const file=(...parts)=>new Blob(parts,{type:'application/pdf'});
  const replace=(key,value)=>transaction(['files'],'readwrite',({files})=>{
    if(value===undefined)files.delete(key);
    else files.put(value,key);
  });
  const snapshot=async()=>{
    const rows=await transaction(['meta','files','studyLog'],'readonly',(stores,read,done)=>{
      const out={};
      for(const [name,s] of Object.entries(stores)){
        read(s.getAllKeys(),keys=>out[name+'Keys']=keys);
        if(name!=='files')read(s.getAll(),values=>out[name]=values);
      }
      done(out);
    });
    rows.files=[];
    for(const key of rows.filesKeys){
      const f=await get('files',key);
      rows.files.push([f.size,f.type,await hash(f)]);
    }
    return rows;
  };
  const pristine=async()=>{
    const s=await db.state(),checks=[];
    for(const doc of s.documents){
      const f=await get('files',doc.hash);
      try{checks.push(await hash(f)===doc.hash)}
      catch(e){throw Error('read '+doc.id+' ('+f?.size+') '+e)}
    }
    return checks.every(Boolean);
  };
  // Observe actual IDB writes, including whether they share the archive transaction.
  const probe={};
  const reset=()=>Object.assign(probe,{writes:[],staged:[],error:null,buffers:0,peak:0,hashing:0,hashPeak:0});
  reset();
  for(const op of ['put','add','delete']){
    const real=IDBObjectStore.prototype[op];
    IDBObjectStore.prototype[op]=function(value,key){
      if(this.name==='meta'&&op==='add'&&String(key).startsWith('restore:repair:'))probe.staged.push(value.byteLength);
      if(this.name==='files'){
        const final=this.transaction.objectStoreNames.contains('studyLog');
        probe.writes.push([op,op==='delete'?value:key,final]);
        if(final&&probe.error&&probe.writes.length===2)throw new DOMException('injected quota',probe.error);
      }
      return real.apply(this,arguments);
    };
  }
  // Peak concurrent read/digest inputs, not total process RSS.
  for(const [object,op,count,peak] of [[Blob.prototype,'arrayBuffer','buffers','peak'],
    [SubtleCrypto.prototype,'digest','hashing','hashPeak']]){
    const real=object[op];
    object[op]=async function(...args){
      const n=op==='digest'?args[1].byteLength:this.size;
      probe[count]+=n;probe[peak]=Math.max(probe[peak],probe[count]);
      try{return await real.apply(this,args)}finally{probe[count]-=n}
    };
  }
  const damagedZip=async(input,key)=>{
    const parts=[];
    for(const member of await zip.openZip(input)){
      parts.push({path:member.path,blob:member.path==='files/'+key?file('damaged'):await member.blob()});
    }
    return zip.makeZip(parts);
  };
  window.lab={db,backup,ink,records,file,replace,snapshot,pristine,probe,reset,damagedZip};
}

async function fixture(t){
  const server=testServer({sourceModules:true});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  const origin='http://127.0.0.1:'+server.address().port;
  const context=await engine.launchPersistentContext('',{executablePath,serviceWorkers:'block'});
  t.after(()=>context.close());
  await context.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
  const page=await context.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  t.after(()=>assert.deepEqual(errors,[]));
  let accept=true;
  page.on('dialog',d=>accept?d.accept():d.dismiss());
  await page.goto(origin+'/yu-study/proof.html');
  await page.evaluate(install);
  const pdf=await require('pdf-lib').PDFDocument.create();
  pdf.addPage().drawText('Synthetic repair');
  await page.evaluate(async data=>{
    const {db,backup,file,records}=lab;
    const blobs=[1,2,3].map(i=>file(Uint8Array.from(data),'\n% test '+i));
    const keys=await Promise.all(blobs.map(db.hash));
    await db.change(s=>{
      for(const [i,hash] of keys.entries()){
        const id='d'+i,session='s'+i;
        s.documents.push({id,hash,title:'합성 '+i,subject:'영어',count:4,countKnown:true,type:'기출문제지',session});
        s.sessions.push({id:session,doc:id,date:new Date().toISOString()});
      }
    },keys.map((k,i)=>[k,blobs[i]]));
    // Web-only opaque fixture bytes, never sent to a PencilKit decoder.
    const lines=[{tool:'black',width:1.7,points:[1,20,2,21]}];
    const entries=[
      {marks:{2:{choice:2,doubt:true}},count:4},
      {strokes:lines,projection:2,pencilKit:'AQID',inkBrush:{v:1,rows:[[1,1700,1]],
        sha256:'6c645d7cd12353ff39d78f504d94a6d7394503888d0d0d9f9c820ffe7a3a8298'}},
      {strokes:lines,projection:2,pencilKit:'AQID',inkBrush:{v:2,rows:[[1,1700,1]],
        sha256:'8ca75edab54de5261bf359c71c50ef464363209096f7675ef6016262472ebe35'},
        inkMask:'AFlTTUFTS/8AAAABAAAAAwAAAAEAAAABAAAAAAAAAAABAQAAAAMBAAAAAAAAAAAAAAAAAAAAAAE/8AAAAAAAAAAAAAAAAAAAAQAAAAAAAAAAP/AAAAAAAAA4OTM0NmM3MjEwMTJlZjJhYTg4ZDdhOTBiNGFjZThhZGI4MzRhMTBhNTNkZGU5MDM0Y2IwZGFmNGJkODRlNWFi'},
      {strokes:[],projection:2,pencilKit:'AAH+/w==',inkStack:[[0,7,1]],inkBrush:{v:3,rows:[[3,16000,0]],
        sha256:'dc500e7a688d33ed47bdff47c4b1cdb2369d78034cad948dc11211c2d4dfb7d6'}}
    ];
    const rows=[];
    for(const [page,entry] of entries.entries()){
      const row={attempt:'s0',number:0,page,hash:keys[0],parents:[],revision:'r'+page,updated:new Date().toISOString(),...entry};
      await db.putMeta(records.keyOf(row),row);
      rows.push(row);
    }
    const full=(await backup.transferPackage()).blob;
    const delta=(await backup.transferPackage({known:new Set(keys.slice(1))})).blob;
    const only=(await backup.transferPackage({recordsOnly:true})).blob;
    Object.assign(lab,{keys,blobs,rows,full,delta,only});
  },[...await pdf.save()]);
  return {page,context,confirm:v=>{accept=v}};
}

test('matching keys must not hide a corrupt local PDF or an invalid supplied delta', {skip},async t=>{
  const {page}=await fixture(t);
  const result=await page.evaluate(async()=>{
    const {db,backup,replace,file,keys,full,delta,damagedZip,pristine,reset,probe}=lab;
    await replace(keys[0],file('badlocal'));
    reset();
    const accepted=await backup.restore(full).catch(e=>{throw Error('full restore '+e+' '+e.stack)});
    const local=await db.get('files',keys[0]);
    const first={accepted,bytes:local.size,hash:await db.hash(local),expected:keys[0],writes:probe.writes};
    reset();
    const bad=await damagedZip(delta,keys[0]).catch(e=>{throw Error('delta fixture '+e+' '+e.stack)});
    let refused=false;
    try{await backup.restore(bad,{merge:true,interactive:false})}catch(e){refused=/손상된 백업 원본/.test(e.message)}
    return {first,refused,intact:await pristine(),writes:probe.writes};
  });
  t.diagnostic(JSON.stringify(result));
  assert.equal(result.first.accepted,true);
  assert.equal(result.first.hash,result.first.expected);
  assert.deepEqual(result.first.writes,[['put',result.first.expected,true]]);
  assert.ok(result.refused&&result.intact);
  assert.deepEqual(result.writes,[]);
});

test('merge, replace and delta repair only matching damage, then reopen and back up v1/v2/v3 and answers',{skip},async t=>{
  const {page}=await fixture(t);
  const {counts,keys,rows}=await page.evaluate(async()=>{
    const {backup,db,keys,blobs,rows,replace,file,probe,reset,full,delta,only,pristine}=lab;
    const counts=[];
    async function repair(input,options){
      reset();
      if(!await backup.restore(input,options)||!await pristine())throw Error('restore did not repair the PDF');
      counts.push(probe.writes.slice());
    }
    const merge={merge:true,interactive:false};
    // Corrupt equal-length bytes, remove another referenced file and keep a healthy peer.
    const same=new Uint8Array(await blobs[0].arrayBuffer());same[12]^=1;
    await replace(keys[0],file(same));await replace(keys[1]);
    await repair(full,merge);
    await repair(full,merge);
    await repair(full);
    await replace(keys[0],file(same));
    await repair(delta,merge);
    await replace(keys[0]);
    await repair(delta,merge);
    await replace(keys[0],file('broken'));await replace(keys[1]);
    const requested=[];
    const remote={...merge,fetchMissing:async key=>{requested.push(key);return blobs[keys.indexOf(key)]}};
    await repair(only,remote);
    await repair(only,remote);
    if(requested.join()!==keys.slice(0,2).join())throw Error('wrong replacement fetch');
    // An unrelated key remains outside the archive and must never be deleted.
    const extra=file('unrelated'),k=await db.hash(extra);
    await replace(k,extra);
    await replace(keys[2],file('broken'));
    await repair(full);
    if(await db.hash(await db.get('files',k))!==k)throw Error('changed unrelated data');
    return {counts,keys,rows};
  });
  const put=i=>['put',keys[i],true],add=i=>['add',keys[i],true];
  assert.deepEqual(counts,[[put(0),add(1)],[],[],[put(0)],[add(0)],[put(0),add(1)],[],[put(2)]]);
  await page.reload();
  await page.evaluate(install);
  const reopened=await page.evaluate(async()=>{
    const {db,backup,pristine,ink}=lab;
    const {blob,manifest}=await backup.transferPackage();
    const store=await ink.openInk('s0',(await db.state()).documents[0].hash);
    return {keys:manifest.files,ok:blob.size>0&&await pristine(),rows:store.rows().sort((a,b)=>a.page-b.page)};
  });
  assert.ok(reopened.ok);
  assert.deepEqual(reopened.keys,keys);
  assert.deepEqual(reopened.rows,rows);
  t.diagnostic('files writes per restore: '+counts.map(a=>a.length).join());
});

test('cancel, interrupted transfer, quota abort and invalid replacements cannot publish repairs',{skip},async t=>{
  const {page,confirm}=await fixture(t);
  const frozen=await page.evaluate(async()=>{
    const {keys,file,replace,snapshot}=lab;
    await replace(keys[0],file('old'));await replace(keys[1]);
    return snapshot();
  });
  confirm(false);
  assert.equal(await page.evaluate(()=>lab.backup.restore(lab.full)),false);
  confirm(true);
  assert.deepEqual(await page.evaluate(()=>lab.snapshot()),frozen);
  for(const reason of ['zip','missing','invalid','interrupt','quota','pending','fetch']){
    const result=await page.evaluate(async reason=>{
      const {keys,blobs,full,only,db,backup,reset,probe,snapshot,damagedZip}=lab;
      const merge={merge:true,interactive:false};
      let source=full,options=merge;
      const progress=[];
      if(reason==='zip')source=await damagedZip(full,keys[2]);
      if(['missing','invalid','fetch'].includes(reason)){
        source=only;
        if(reason!=='missing')options={...merge,fetchMissing:async k=>{
          if(k===keys[0])return blobs[0];
          if(reason==='fetch')throw Error('injected network failure');
          return blobs[0];
        }};
      }
      if(reason==='pending')await db.putMeta('bulk:active',{phase:'ready'});
      const before=await snapshot();
      reset();
      if(reason==='quota'){options={};probe.error='QuotaExceededError'}
      let error='';
      try{
        await backup.restore(source,{...options,onProgress:n=>{
          progress.push(n);
          if(reason==='interrupt')throw Error('injected cancel');
        }});
      }catch(e){error=e.name+' '+e.message}
      probe.error=null;
      const after=await snapshot();
      if(reason==='pending')await db.transaction(['meta'],'readwrite',({meta})=>meta.delete('bulk:active'));
      return {error,progress,equal:JSON.stringify(before)===JSON.stringify(after),writes:probe.writes};
    },reason);
    assert.match(result.error,({zip:/손상된 백업 원본/,missing:/원본/,invalid:/손상된 백업 원본/,
      interrupt:/injected cancel/,quota:/QuotaExceededError/,pending:/가져오기/,fetch:/injected network/})[reason]);
    assert.ok(result.equal,reason);
    if(reason==='quota')assert.deepEqual(result.writes.map(([op,,final])=>[op,final]),[['put',true],['add',true]]);
    else assert.deepEqual(result.writes,[],reason);
    if(reason==='fetch'||reason==='invalid')assert.deepEqual(result.progress,[1]);
    if(reason==='interrupt')assert.deepEqual(result.progress,[3]);
  }
  assert.deepEqual(await page.evaluate(()=>lab.snapshot()),frozen);
  const noSource=await page.evaluate(async()=>{
    await lab.replace(lab.keys[1],lab.blobs[1]);
    const before=await lab.snapshot();
    try{await lab.backup.restore(lab.only,{merge:true,interactive:false});return false}
    catch(e){return /전체 백업/.test(e.message)&&JSON.stringify(before)===JSON.stringify(await lab.snapshot())}
  });
  assert.equal(noSource,true);
});

test('a second tab changing answers, catalog or a damaged file wins over a stale repair',{skip},async t=>{
  const {page,context}=await fixture(t);
  const other=await context.newPage();
  await other.goto(page.url());
  await other.evaluate(install);
  await page.exposeFunction('changeElsewhere',reason=>other.evaluate(async reason=>{
    const {db,ink,replace,file}=lab;
    const doc=(await db.state()).documents[0];
    if(reason==='catalog')await db.change(s=>{s.documents[0].title='newer'});
    if(reason==='answer'){
      const store=await ink.openInk('s0',doc.hash);
      store.set(0,{count:4,marks:{2:{choice:3,doubt:true}}});
      await store.flush();
    }
    if(reason==='file')await replace(doc.hash,file('newer value'));
    if(reason==='busy'){
      try{await db.exclusive(()=>{})}catch(e){return /다른 창/.test(e.message)}
      return false;
    }
    return true;
  },reason));
  for(const reason of ['file','answer','catalog']){
    const result=await page.evaluate(async reason=>{
      const {db,ink,keys,blobs,delta,backup,replace,file,reset,probe}=lab;
      await replace(keys[0],file('broken'));
      await replace(keys[1]);
      reset();
      let error='',blocked=false;
      try{
        await backup.restore(delta,{merge:true,interactive:false,fetchMissing:async k=>{
          if(k!==keys[1])throw Error('unexpected fetch');
          blocked=await window.changeElsewhere('busy');
          await window.changeElsewhere(reason);
          return blobs[1];
        }});
      }catch(e){error=e.message}
      const store=await ink.openInk('s0',keys[0]);
      return {blocked,error,first:await (await db.get('files',keys[0])).text(),writes:probe.writes,
        missing:await db.get('files',keys[1])===undefined,choice:store.get(0).marks[2].choice,
        title:(await db.state()).documents[0].title,stage:(await db.entries('restore:')).length};
    },reason);
    assert.ok(result.blocked&&result.missing&&result.stage===0,reason);
    assert.match(result.error,/변경|바뀌/);
    assert.equal(result.first,reason==='file'?'newer value':'broken');
    assert.equal(result.choice,reason==='file'?2:3);
    assert.equal(result.title,reason==='catalog'?'newer':'합성 0');
    assert.deepEqual(result.writes,[]);
  }
});

test('iPad bounded groups, interruption cleanup and no rewrites for healthy files',{skip},async t=>{
  const {page}=await fixture(t);
  const result=await page.evaluate(async()=>{
    const {db,backup,file,keys,replace,snapshot,probe,reset,blobs,pristine}=lab;
    const MiB=1024*1024,extra=[];
    for(const n of [1,2,3,4,5,6,7,4*MiB,3*MiB,7*MiB]){
      const f=file(blobs[0],new Uint8Array(n));
      extra.push([await db.hash(f),f]);
    }
    const {blob}=await backup.transferPackage();
    const before=await snapshot();
    await db.change(s=>{
      for(const [i,[hash]] of extra.entries()){
        const id='extra'+i,session='a'+i;
        s.documents.push({id,session,title:id,subject:'영어',type:'기출문제지',count:4,hash});
        s.sessions.push({id:session,doc:id,date:new Date().toISOString()});
      }
    },extra);
    const large=(await backup.transferPackage()).blob;
    await backup.restore(blob);
    if((await snapshot()).filesKeys.length!==before.filesKeys.length)throw Error('replacement setup');
    await replace(keys[0],file('bad'));
    const damaged=await snapshot();
    let stopped=false;
    try{await backup.restore(large,{onProgress:()=>{throw Error('interrupted')}})}
    catch(e){stopped=e.message==='interrupted'}
    if(!stopped||JSON.stringify(await snapshot())!==JSON.stringify(damaged))throw Error('failed staging rollback');
    reset();
    const groups=[];
    await backup.restore(large,{onProgress:n=>groups.push(n)});
    const first=structuredClone(probe);
    if(!await pristine())throw Error('new files missing');
    // Repair the large member itself. The source ZIP was created before
    // the damage. Never use a slice of the damaged IDB Blob as a replacement.
    const [last,largest]=extra.at(-1);
    await replace(last,file('short'));
    reset();
    await backup.restore(large,{merge:true,interactive:false});
    const repair=structuredClone(probe);
    if(!await pristine()||(await db.entries('restore:')).length)throw Error('invalid staged repair');
    reset();
    await backup.restore(large,{merge:true,interactive:false});
    const healthy=structuredClone(probe);
    const fresh=await backup.transferPackage();
    return {groups,peak:Math.max(first.peak,repair.peak,healthy.peak),hashPeak:Math.max(first.hashPeak,repair.hashPeak,healthy.hashPeak),
      chunks:repair.staged,largeWrites:repair.writes.map(([op,k,final])=>[op,k===last,final]),
      largest:largest.size,added:first.writes.filter(([op,,final])=>op==='add'&&!final).length,
      fixed:first.writes.filter(([op,k,final])=>op==='put'&&k===keys[0]&&final).length,
      healthyWrites:healthy.writes.length,repacked:fresh.manifest.files.length,ok:await pristine()};
  });
  t.diagnostic(JSON.stringify(result));
  assert.deepEqual(result.groups,[8,11,12,13]);
  assert.deepEqual(result.chunks,[6*1024*1024,result.largest-6*1024*1024]);
  assert.deepEqual(result.largeWrites,[['put',true,true]]);
  assert.ok(result.ok&&result.peak>0&&result.hashPeak>0);
  assert.ok(result.peak<=result.largest&&result.hashPeak<=result.largest);
  assert.deepEqual([result.added,result.fixed,result.healthyWrites,result.repacked],[10,1,0,13]);
  await page.reload();
  await page.evaluate(install);
  assert.deepEqual(await page.evaluate(async()=>[await lab.pristine(),(await lab.backup.transferPackage()).included]),[true,13]);
});
