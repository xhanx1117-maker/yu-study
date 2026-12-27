// Two independent tabs and the actual ZIP / IndexedDB / native JS dispatch.
// Serve synthetic data only. The opaque base64 stands in for a PK archive.
import assert from 'node:assert/strict';
import {mkdtemp,readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const require=createRequire(import.meta.url);
const {chromium,webkit}=require('playwright'),{PDFDocument}=require('pdf-lib');
const engine=process.env.YU_TEST_ENGINE==='webkit'?webkit:chromium;
const profile=await mkdtemp(join(tmpdir(),'yu-save-02-')),origin='https://save-02.test';
const pdf=await PDFDocument.create();
pdf.addPage().drawText('Synthetic A');pdf.addPage().drawText('Synthetic B');
const bytes=[...await pdf.save()];
let browser;
async function launch(){
  browser=await engine.launchPersistentContext(profile,{
    executablePath:process.env.YU_BROWSER||undefined,headless:true,serviceWorkers:'block'
  });
  await browser.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin!==origin)return route.abort();
    if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><title>Storage</title>'});
    if(/^\/pencil-(frame-)?map\.json$/.test(url.pathname))return route.fulfill({json:{}});
    if(!/^\/src\/[\w-]+\.js$/.test(url.pathname))return route.abort();
    return readFile(new URL('..'+url.pathname,import.meta.url)).then(body=>route.fulfill({contentType:'text/javascript',body}));
  });
}
async function tab(){
  const page=await browser.newPage();
  page.on('dialog',d=>d.accept());
  await page.goto(origin);
  await page.evaluate(async()=>{
    window.webkit={messageHandlers:{yuPad:{postMessage:async m=>{if(m.action==='open')window.ticket=m.ticket}}}};
    window.yuDevice={platform:'iPad',build:9};
    for(const name of ['db','model','ink-store','ink-records','backup','archive-zip','ipad-board','study-store']){
      Object.assign(window,await import('/src/'+name+'.js'));
    }
    window.line=(page,x=10)=>({page,strokes:[x,x+10].map(i=>({tool:'black',width:1.7,points:[i,20,30,50]})),
      pencilKit:'QUJD',inkStack:[[0,7,1],[1,7,1]]});
    window.answer={marks:{1:{choice:3,doubt:true}},count:4};
    window.rows=async id=>pencilSaved(id,(await state()).documents[0].hash);
    window.exportRows=async()=>{
      const zip=await openZip((await transferPackage()).blob);
      return JSON.parse(await (await zip.find(e=>e.path==='archive.json').blob()).text()).pencil?.rows||[];
    };
    window.board=async(locked=false)=>{
      const s=await state(),doc=s.documents[0],file=await get('files',doc.hash);
      await nativePaper({doc,file,pdf:{numPages:2},attempt:s.sessions.find(a=>a.id==='R'),
        positions:async()=>({pages:new Map(),numbers:new Map(),size:()=>5}),getMinutes:()=>0,
        newRound:async()=>s.sessions.find(a=>a.id==='Z'),isLocked:a=>locked&&a.id==='R',
        leave:async()=>{},valid:()=>true,signal:new AbortController().signal,title:'test',page:()=>1,
        roundName:()=>'R',manual:()=>false});
      const info=JSON.parse(await dispatch(ticket,'open',{}));
      if(info.scope!=='R')throw Error('unexpected scope');
      window.send=(op,data={})=>dispatch(ticket,op,{scope:'R',...data});
    };
  });
  return page;
}
const snapshot=p=>p.evaluate(async()=>{
  const proof=await transaction(['meta','studyLog','files'],'readonly',(stores,read,done)=>{
    const out={};
    for(const [name,store] of Object.entries(stores)){
      read(store.getAllKeys(),v=>{out[name+'Keys']=v});
      if(name!=='files')read(store.getAll(),v=>{out[name]=v});
    }
    done(out);
  });
  proof.files=await Promise.all(proof.filesKeys.map(async k=>hash(await get('files',k))));
  return proof;
});
try{
  await launch();
  const a=await tab(),b=await tab();
  await a.evaluate(async bytes=>{
    const file=new Blob([Uint8Array.from(bytes)],{type:'application/pdf'}),key=await hash(file);
    const date=new Date().toISOString();
    const seed=async ids=>{
      const s=initial();
      s.documents.push({id:'doc',title:'Synthetic',hash:key,count:4,countKnown:true,subject:'영어',type:'기출문제지',session:ids.at(-1)});
      s.sessions=ids.map(id=>({id,doc:'doc',date}));
      await change(()=>s,[[key,file]],true);
      if(ids.includes('Z')){
        const store=await openInk('Z',key);
        store.set(0,answer);store.set(1,line(1,80));await store.flush();
      }
      return (await transferPackage()).blob;
    };
    window.original=await seed(['R']);
    window.replacement=await seed(['Z']);
    window.shared=await seed(['R','Z']);
    await restore(original);
  },bytes);
  await b.evaluate(()=>board());
  await a.evaluate(()=>restore(replacement));
  const untouched=await snapshot(a);
  const result=await b.evaluate(async()=>{
    const ink=await send('ink',line(1)),flush=await send('flush');
    const stored=(await rows('R')).map(r=>r.page),exported=(await exportRows()).filter(r=>r.attempt==='R').length;
    return {ink,flush,stored,exported};
  });
  console.log(engine.name(),result);
  assert.match(result.ink,/^!:/);
  assert.match(result.flush,/^!:/);
  assert.deepEqual(result.stored,[]);
  assert.equal(result.exported,0);
  assert.deepEqual(await snapshot(a),untouched);
  assert.match(await b.evaluate(()=>send('leave',{action:'close'})),/^!:/);
  assert.equal(await b.evaluate(()=>send('leave',{action:'close',discard:true})),'ok');
  for(const op of ['mark','inkBatch']){
    await a.evaluate(()=>restore(original));
    await b.evaluate(()=>board());
    await a.evaluate(()=>restore(replacement));
    const fixed=await snapshot(a);
    const replies=await b.evaluate(async op=>{
      const data=op==='mark'?{n:1,mark:{choice:2,doubt:true}}:
        {sequence:1,members:[1,2],pages:[line(1),line(2)]};
      return [await send(op,data),await send(op,data),await send('flush'),
        await send('leave',{action:'close',discard:true})];
    },op);
    for(const r of replies.slice(0,3))assert.match(r,/^!:/);
    assert.equal(replies[3],'ok');
    assert.deepEqual(await snapshot(a),fixed);
  }
  // The active selection may change, but R can still own its pages.
  await a.evaluate(()=>restore(original));
  await b.evaluate(()=>board());
  await a.evaluate(()=>restore(shared));
  const z=await a.evaluate(()=>rows('Z'));
  assert.deepEqual(await b.evaluate(async()=>[
    await send('mark',{n:2,mark:{choice:4,doubt:true}}),await send('ink',line(1)),await send('flush'),
    await send('leave',{action:'close'})
  ]),['ok','ok','ok','ok']);
  const valid=await a.evaluate(()=>rows('R'));
  assert.deepEqual(valid.map(r=>r.page),[0,1]);
  assert.equal(valid[0].marks[2].choice,4);
  assert.equal(valid[0].marks[2].doubt,true);
  assert.equal(valid[1].pencilKit,'QUJD');
  assert.deepEqual(valid[1].inkStack,[[0,7,1],[1,7,1]]);
  assert.deepEqual(await a.evaluate(async()=>(await exportRows()).filter(r=>r.attempt==='R')),valid);
  assert.deepEqual(await a.evaluate(()=>rows('Z')),z);
  const beforeRestart=await snapshot(a);
  await browser.close();
  await launch();
  const c=await tab(),d=await tab();
  assert.deepEqual(await snapshot(c),beforeRestart);
  console.log('Replacement, retries, surviving historical round, ZIP and restart passed.');

  await c.evaluate(async()=>{
    window.baseline=(await transferPackage()).blob;
    window.key=(await state()).documents[0].hash;
    window.replaceOwner=kind=>change(s=>{
      const doc=s.documents[0],old=s.sessions.find(r=>r.id==='R');
      if(kind==='document'){doc.id='other';for(const session of s.sessions)session.doc=doc.id}
      if(kind==='file')doc.hash='a'.repeat(64);
      if(kind==='deleted')doc.deleted=true;
      if(kind==='reused')old.date=new Date(Date.parse(old.date)+1).toISOString();
    });
  });
  await d.evaluate(async()=>{window.key=(await state()).documents[0].hash});
  for(const kind of ['document','file','deleted','reused','sameRevision','tombstone']){
    await c.evaluate(()=>restore(baseline));
    await d.evaluate(async()=>{
      window.writer=await openInk('R',key);
      window.plan=writer.planBatch([line(1,45),line(2)]);
      window.confirmation=writer.confirm(answer);
    });
    await c.evaluate(async kind=>{
      if(kind==='sameRevision'){
        for(const r of await rows('R')){
          const data=r.page?{pencilKit:'QkNE'}:{marks:{3:{choice:1}}};
          await putMeta(keyOf(r),{...r,...data});
        }
      }else if(kind==='tombstone')await putMeta(removedInkKey('R',key),true);
      else await replaceOwner(kind);
    },kind);
    const before=await snapshot(c);
    await assert.rejects(d.evaluate(()=>writer.commitBatch(plan,()=>true)),/여러 쪽/);
    await assert.rejects(d.evaluate(()=>transaction(['meta'],'readwrite',({meta},read)=>confirmation.save(meta,read))),/다른 창/);
    await assert.rejects(d.evaluate(async()=>{
      writer.set(0,answer);writer.set(1,line(1,33));
      await writer.flush();
    }),/다른 창/);
    await assert.rejects(d.evaluate(()=>writer.retry()),/다른 창/);
    assert.equal(await d.evaluate(()=>!!writer.error&&!writer.pending),true);
    assert.deepEqual(await snapshot(c),before,kind);
  }
  console.log('Owner, removal, hash, same-revision edits and atomic grade guards passed.');

  // A valid locked handoff is still a write to R, never Z.
  await c.evaluate(()=>restore(baseline));
  await d.evaluate(()=>board(true));
  const permit=await d.evaluate(async()=>{
    const reply=JSON.parse(await send('fresh',{protectInk:true,retakeID:crypto.randomUUID()}));
    if(reply.scope!=='Z'||!reply.inkPermit)throw Error('missing handoff');
    return reply.inkPermit;
  });
  // Appending an entire group must not borrow the last-stroke permission.
  assert.match(await d.evaluate(permit=>send('inkTail',{...line(2),permit}),permit),/^!:/);
  assert.deepEqual(await d.evaluate(async permit=>[
    await send('inkTail',{page:2,strokes:[line(2).strokes[0]],pencilKit:'QUI=',permit}),
    await send('flushTail',{permit}),
    await send('releaseTail',{permit,scope:'Z'}),await send('leave',{scope:'Z',action:'close'})
  ],permit),['ok','ok','ok','ok']);
  assert.deepEqual(await c.evaluate(()=>rows('Z')),z);
  assert.deepEqual(await c.evaluate(async()=>(await rows('R')).map(r=>r.page)),[0,1,2]);

  // Workbook answer creation is part of the very transaction creating
  // the round. Later writes must still point to that sheet and its refs.
  await c.evaluate(async()=>{
    const store=await openInk('work',key);
    const migration=store.confirm({count:1,marks:{1:{choice:2}}});
    await change(s=>{
      s.worksheets=[{id:'sheet',hash:key,refs:[{doc:'doc',number:1}],attempts:[{id:'work',board:true}]}];
    },[],false,(meta,read)=>migration.save(meta,read));
    migration.accept();
  });
  await d.evaluate(async()=>{
    window.work=await openInk('work',key);
    work.set(1,line(1));await work.flush();
  });
  assert.deepEqual(await c.evaluate(async()=>(await rows('work')).map(r=>r.page)),[0,1]);
  await c.evaluate(()=>change(s=>{s.worksheets[0].refs[0].number=2}));
  const changedSheet=await snapshot(c);
  await assert.rejects(d.evaluate(async()=>{work.set(2,line(2));await work.flush()}),/다른 창/);
  assert.deepEqual(await snapshot(c),changedSheet);
  await d.evaluate(async()=>{
    // A question draft may be created on first input, after openInk/set.
    const store=await openInk('draft',key,1);
    store.set(1,line(1));
    const {savePractice}=await import('/src/topic-practice-store.js');
    await savePractice({subject:'행정법',token:'draft',position:0,marks:{},
      refs:[{key:'doc#1',stable:'paper#1',content:key,answers:'2',size:4}]});
    await store.flush();
  });
  assert.equal(await c.evaluate(async()=>(await pencilSaved('draft',key,1))[0].pencilKit),'QUJD');
  console.log('Retake, generated sheet, mark migration and first draft stroke passed.');
}finally{await browser?.close()}
