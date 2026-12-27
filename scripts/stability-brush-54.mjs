// Synthetic native requests through the real JS bridge, local IDB and ZIP codec.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {chromium,webkit}=require('playwright'),{PDFDocument}=require('pdf-lib');
const engine=process.env.YU_TEST_ENGINE==='webkit'?webkit:chromium;
const pdf=await PDFDocument.create();
pdf.addPage();pdf.addPage();
const bytes=[...await pdf.save()];
const origin='https://brush.test';
const browser=await engine.launchPersistentContext('',{
  headless:true,serviceWorkers:'block',executablePath:process.env.YU_BROWSER||undefined
});
try{
  await browser.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.origin!==origin)return route.abort();
    if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><title>Brush</title>'});
    if(!/^\/src\/[\w-]+\.js$/.test(url.pathname))return route.abort();
    return route.fulfill({contentType:'text/javascript',body:await readFile(new URL('..'+url.pathname,import.meta.url))});
  });
  const p=await browser.newPage();
  p.on('dialog',d=>d.accept());
  await p.goto(origin);
  const receipt=await p.evaluate(async bytes=>{
    window.webkit={messageHandlers:{yuPad:{postMessage:async m=>{if(m.action==='open')window.ticket=m.ticket}}}};
    window.yuDevice={platform:'iPad',build:9};
    for(const name of ['db','model','ink-store','ink-records','backup','archive-zip','ipad-board','study-store']){
      Object.assign(window,await import('/src/'+name+'.js'));
    }
    const file=new Blob([Uint8Array.from(bytes)],{type:'application/pdf'}),key=await hash(file);
    const doc={id:'doc',title:'Synthetic',hash:key,count:4,countKnown:true,subject:'영어',type:'기출문제지',session:'R'};
    const rounds=['R','Z'].map(id=>({id,doc:doc.id,date:new Date().toISOString()}));
    await change(s=>{s.documents.push(doc);s.sessions.push(...rounds)},[[key,file]]);
    window.key=key;
    window.read=async(id='R')=>(await pencilSaved(id,key)).sort((a,b)=>a.page-b.page);
    window.board=async(locked=false)=>{
      await nativePaper({doc,file,pdf:{numPages:2},attempt:rounds[0],
        positions:async()=>({pages:new Map(),numbers:new Map(),size:()=>5}),getMinutes:()=>0,
        newRound:async()=>rounds[1],isLocked:a=>locked&&a.id==='R',
        leave:async()=>{},valid:()=>true,signal:new AbortController().signal,title:'test',page:()=>1,
        roundName:()=>'R',manual:()=>false});
      const t=ticket;
      window.send=(op,data={})=>dispatch(t,op,{scope:'R',...data});
      return JSON.parse(await dispatch(t,'open',{}));
    };
    window.line=(width,x=10,tool='black')=>({tool,width,points:[x,20,x+10,50]});
    window.brush=async(rows,pk='QUJD')=>({v:1,rows,sha256:await hash(new Blob([
      'inkBrush-v1\n'+JSON.stringify(rows)+'\n',Uint8Array.from(atob(pk),c=>c.charCodeAt(0))
    ]))});
    window.pair={page:1,strokes:[line(1.7),line(2.85,40)],pencilKit:'QUJD',inkStack:[[1,7,1]],
      inkBrush:await brush([[1,1700,1],[2,2850,1]])};
    window.split={page:2,strokes:[line(6,10,'yellow'),line(16,50,'yellow')],pencilKit:'QUJD',inkStack:[[1,8,-1]],
      inkBrush:await brush([[3,16000,2],[2,2850,0]])};
    window.blank=page=>({page,strokes:[],pencilKit:''});
    window.clone=structuredClone.bind(window);
    window.batch=(sequence,pages)=>send('inkBatch',{sequence,members:[1,2],pages});
    window.check=(ok,label)=>{if(!ok)throw Error(label)};
    window.ok=(v,tag)=>check(v==='ok',tag+' '+v);
    window.blocked=(v,tag)=>check(typeof v==='string'&&v.startsWith('!:'),tag+' '+v);
    window.eq=(x,y,label)=>check(JSON.stringify(x)===JSON.stringify(y),label);
    await board();
    ok(await send('mark',{n:1,mark:{choice:3,doubt:true}}),'answer');
    ok(await send('ink',pair),'first stroke');
    const saved=(await read())[1];
    ok(await send('leave',{action:'close'}),'close');
    const info=await board();
    return [pair.inkBrush.sha256,split.inkBrush.sha256,(await brush([[1,1700,1]])).sha256,
      saved.inkBrush,info.pages[0].inkBrush];
  },bytes);
  console.log(engine.name(),'stored / reopened',receipt[3]?.sha256,receipt[4]?.sha256);
  assert.deepEqual(receipt.slice(0,3),[
    '6343304d4bb298773da44008cf95393d40f6c7b166be2e7280db5769c47b7e62',
    '8be42e429cfa19ca3061cd386237e0b4bfe00afa3fadaf2d163c611df639c248',
    '94a1e9dc0a103d39512158a60002a6edbf0227fef7002b8716da7a96328d4376'
  ]);
  for(const value of receipt.slice(3))assert.deepEqual(value,{v:1,rows:[[1,1700,1],[2,2850,1]],sha256:receipt[0]});
  await p.evaluate(async()=>{
    window.snapshot=async()=>[await read(),await read('Z'),await get('meta',revisionKey),await state()];
    const before=await snapshot();
    const invalid=[
      {inkBrush:undefined},{inkBrush:null},{inkBrush:{...pair.inkBrush,v:2}},
      {inkBrush:{...pair.inkBrush,sha256:'f'.repeat(64)}},{pencilKit:'QUJE'},
      {inkStack:[[2,7,1]]},{inkBrush:await brush([[1,1700,2],[2,2850,1]])},
      {inkBrush:await brush([[1,1700,1],[2,1700,1]])},{inkBrush:await brush([[4,1700,1],[2,2850,1]])},
      {inkBrush:await brush([[3,1700,1],[2,2850,1]])},{inkBrush:await brush([[1,0,1],[2,2850,1]])},
      {inkBrush:await brush([[1,1700.5,1],[2,2850,1]])},{inkBrush:{...pair.inkBrush,unexpected:1}},
      {page:0},{pencilKit:''},{projection:1},{...blank(1)}
    ];
    for(const [i,patch] of invalid.entries())blocked(await send('ink',{...pair,...patch}),'invalid '+i);
    blocked(await send('mark',{n:1,mark:{choice:1},inkBrush:pair.inkBrush}),'brush on answers');
    blocked(await send('inkBatch',{sequence:1,members:[1,2],pages:[pair,split],inkBrush:pair.inkBrush}),'envelope');
    const wire=JSON.stringify({scope:'R',sequence:1,members:[1,2],pages:[pair,split]});
    blocked(await dispatch(ticket,'inkBatch',wire.padEnd(16*1024*1024+1)),'oversize');
    const store=await openInk('R',key);
    for(const fn of [()=>store.assertWritable(1),()=>store.set(1,{strokes:pair.strokes}),
      ()=>store.set(1,{strokes:[]}),()=>store.set(1,{...pair,projection:2,pencilKit:'QUJE'}),
      ()=>store.set(0,{marks:{},count:4,inkBrush:pair.inkBrush})]){
      let rejected=false;
      try{fn()}catch{rejected=true}
      check(rejected,'direct store protection');
    }
    await store.flush();
    eq(await snapshot(),before,'invalid request wrote data');
    const bad={...split,pencilKit:'QUJE'};
    blocked(await batch(1,[blank(1),bad]),'invalid member');
    eq(await snapshot(),before,'partial write');
    ok(await batch(1,[pair,split]),'retry corrected before reservation');
    const both=await snapshot();
    eq(both[0][0],before[0][0],'page zero');
    eq(both[0][2].inkBrush,split.inkBrush,'two parts and zero parts');
    ok(await batch(1,[pair,split]),'ack');
    const swapped={...pair,inkBrush:await brush([[2,1700,1],[2,2850,1]])};
    blocked(await send('ink',swapped),'same archive changed brush');
    blocked(await batch(2,[swapped,blank(2)]),'new sequence same archive changed brush');
    blocked(await batch(1,[swapped,split]),'same sequence changed brush');
    blocked(await batch(1,[{...pair,inkBrush:undefined},split]),'same sequence missing brush');
    blocked(await batch(2,[{...pair,inkBrush:undefined},blank(2)]),'drop and clear');
    eq(await snapshot(),both,'replay changed records');
    ok(await batch(2,[blank(1),blank(2)]),'clear');
    for(const row of (await read()).slice(1))check(!row.pencilKit&&!row.inkBrush&&!row.inkStack,'stale metadata');
    ok(await batch(3,[pair,split]),'restore');
    // Capture and validate the submitted snapshot before asynchronous digest work.
    const candidate=clone(pair);
    const writing=send('ink',candidate);
    candidate.inkBrush.rows[0][0]=2;
    candidate.strokes[0].points[0]=999;
    blocked(await send('leave',{action:'close'}),'close during validation');
    ok(await writing,'snapshot write');
    const reopened=(await read())[1];
    eq(reopened.inkBrush,pair.inkBrush,'post-submit alteration');
    eq(reopened.strokes,pair.strokes,'post-submit geometry');
    ok(await send('leave',{action:'close'}),'close');
    const pages=(await board(true)).pages;
    eq(pages.map(r=>r.inkBrush),[pair.inkBrush,split.inkBrush],'bound reopen');
  });
  console.log('Single, direct edit guard, batch rejection/replay, clear and reopen passed.');

  await p.evaluate(async()=>{
    const request={protectInk:true,retakeID:crypto.randomUUID()};
    const destination=JSON.parse(await send('fresh',request)),permit=destination.inkPermit;
    check(destination.scope==='Z'&&permit,'new ticket');
    eq(JSON.parse(await send('readRetake',request)),destination,'lost reply');
    const pk='REVG';
    const tail={permit,page:1,strokes:[pair.strokes[0],line(1.7,80),pair.strokes[1]],pencilKit:pk,
      inkStack:[[2,7,1]],inkBrush:await brush([[1,1700,1],[1,1700,1],[2,2850,1]],pk)};
    const original=await snapshot();
    for(const patch of [{permit:'wrong'},{inkBrush:undefined},{pencilKit:'REVK'},
      {inkBrush:await brush([[2,1700,1],[1,1700,1],[2,2850,1]],pk)},
      {inkBrush:await brush([[1,1700,1],[0,1700,1],[2,2850,1]],pk)},
      {inkStack:pair.inkStack}]){
      blocked(await send('inkTail',{...tail,...patch}),'bad tail');
    }
    eq(await snapshot(),original,'tail rejection changed data');
    ok(await send('inkTail',tail),'front insertion');
    const carried=await snapshot();
    ok(await send('inkTail',tail),'tail retry');
    blocked(await send('inkTail',{...tail,inkBrush:undefined}),'unbound duplicate');
    ok(await send('flushTail',{permit}),'tail flush');
    ok(await send('releaseTail',{scope:'Z',permit}),'release');
    blocked(await send('inkTail',tail),'released permit');
    ok(await send('leave',{scope:'Z',action:'close'}),'close new round');
    eq(await snapshot(),carried,'replay duplication');
    eq(carried[0][1].inkBrush,tail.inkBrush,'tail metadata');
    eq(carried[0][1].inkStack,tail.inkStack,'tail tags');
    eq(carried[0][0],original[0][0],'answers');
    eq(carried[0][2],original[0][2],'other page');
    eq(carried[1],[],'destination untouched');
  });
  console.log('Retake, front insertion, wrong metadata, replay and permission retirement passed.');

  await p.evaluate(async()=>{
    const rows=await read(),file=(await transferPackage()).blob;
    const parts=new Map();
    for(const e of await openZip(file))parts.set(e.path,await e.blob());
    const archive=JSON.parse(await parts.get('archive.json').text());
    const manifest=JSON.parse(await parts.get('manifest.json').text());
    const edited=async edit=>{
      const data=clone(archive);
      const rows=data.pencil.rows.sort((a,b)=>a.page-b.page);
      await edit(rows[1],rows[2],rows[0]);
      const meta=new Blob([JSON.stringify(data)]);
      const header=new Blob([JSON.stringify({...manifest,metadataHash:await hash(meta)})]);
      return makeZip([...parts].map(([path,blob])=>({path,blob:path==='archive.json'?meta:path==='manifest.json'?header:blob})));
    };
    const reject=async(fn,label)=>{
      const original=await snapshot();
      let failed=false;
      try{await fn()}catch{failed=true}
      check(failed,label+' not rejected');
      eq(await snapshot(),original,label+' mutated local records');
    };
    const merge={merge:true,interactive:false};
    check(await restore(file),'replace');
    eq(await read(),rows,'ZIP roundtrip');
    check(await restore(file,merge),'identical merge');
    eq(await read(),rows,'identical merge edited');
    for(const [i,edit] of [
      r=>r.inkBrush.v++,r=>r.inkBrush=null,r=>r.pencilKit='QUJE',r=>r.inkStack[0][0]=3,
      r=>r.inkBrush.rows[0][2]++,r=>r.strokes[0].width=2.85,(r,s,z)=>z.inkBrush=r.inkBrush,
      (r,s)=>s.inkBrush=r.inkBrush,r=>r.projection=1,
      async r=>{r.strokes=[];r.inkStack=[];r.inkBrush=await brush([[1,1700,0]],r.pencilKit)}
    ].entries()){
      const broken=await edited(edit);
      await reject(()=>restore(broken),'corrupt ZIP '+i);
      await reject(()=>restore(broken,merge),'corrupt merge '+i);
    }
    const fork=r=>{r.parents=[];r.revision=crypto.randomUUID()};
    const changeTool=async r=>{
      r.inkBrush.rows[0][0]=2;
      r.inkBrush=await brush(r.inkBrush.rows,r.pencilKit);
    };
    for(const [i,edit] of [changeTool,r=>delete r.inkBrush,r=>r.inkStack[0][2]=-1,
      async r=>{fork(r);await changeTool(r)},r=>{fork(r);delete r.inkBrush},
      r=>{const old=r.revision;fork(r);r.parents=[old];delete r.inkBrush},
      async r=>{const old=r.revision;fork(r);r.parents=[old];await changeTool(r)}
    ].entries()){
      const conflict=await edited(edit);
      await reject(()=>restore(conflict,merge),'ambiguous merge '+i);
    }
    const legacy=await edited((r,s)=>{delete r.inkBrush;delete s.inkBrush});
    check(await restore(legacy),'legacy full restore');
    const pages=(await board()).pages;
    check(pages.length===2&&pages.every(r=>!r.inkBrush),'legacy reopen');
    eq(pages.map(r=>r.pencilKit),rows.slice(1).map(r=>r.pencilKit),'legacy archive');
    ok(await send('leave',{action:'close'}),'legacy close');
    await reject(()=>restore(file,merge),'same revision missing local table');
    check(await restore(file),'recover');
    await putMeta(keyOf(rows[1]),{...rows[1],pencilKit:'QUJE'});
    await reject(()=>openInk('R',key),'damaged IDB open');
    await reject(()=>transferPackage(),'damaged IDB export');
    check(await restore(file),'recovery from damaged IDB');
    eq(await read(),rows,'recovery');
  });
  console.log('ZIP restore, merge, conflicts, damage detection, legacy reopen and recovery passed.');

  await p.evaluate(async()=>{
    await board(true);
    ok(await send('ink',blank(1)),'single clear');
    const cleared=(await read())[1];
    check(!cleared.inkBrush&&!cleared.pencilKit&&!cleared.inkStack,'single clear metadata');
    ok(await send('ink',{...split,inkStack:[[1,8,1]]}),'zero-part front');
    const info=JSON.parse(await send('fresh',{protectInk:true,retakeID:crypto.randomUUID()}));
    const permit=info.inkPermit,pk='REVG';
    const tail={page:2,permit,strokes:[...split.strokes,line(1.7,180)],pencilKit:pk,
      inkBrush:await brush([[3,16000,2],[1,1700,1],[2,2850,0]],pk),inkStack:[[2,8,1]]};
    blocked(await send('inkTail',{...tail,inkStack:[[1,8,1]]}),'front index unchanged');
    ok(await send('inkTail',tail),'split marker front');
    ok(await send('flushTail',{permit}),'split flush');
    ok(await send('releaseTail',{scope:'Z',permit}),'split release');
    ok(await send('leave',{scope:'Z',action:'close'}),'split close');
    const r=(await read())[2];
    eq(r.inkStack,tail.inkStack,'native tag index');
    eq(r.inkBrush,tail.inkBrush,'native rows');
    eq(r.strokes,tail.strokes,'portable parts');
  });
  console.log('Split marker with a zero-part front stroke and explicit single deletion passed.');

  await p.evaluate(async()=>{
    await board();
    const legacy={...pair,inkBrush:undefined};
    delete legacy.inkBrush;
    ok(await send('ink',legacy),'old native write');
    const pk='A'.repeat(65536)+'QQ==';
    const upgraded={...pair,pencilKit:pk,inkBrush:await brush([[0,1700,1],[2,2850,1]],pk)};
    const decode=Uint8Array.prototype.setFromBase64;
    if(decode){
      try{
        Uint8Array.prototype.setFromBase64=undefined;
        await verifyBrush({...clone(upgraded),projection:2});
      }finally{Uint8Array.prototype.setFromBase64=decode}
    }
    const before=await snapshot();
    blocked(await send('ink',{...upgraded,pencilKit:pk.slice(0,-4)+'QR=='}),'bad base64 padding bits');
    const put=IDBObjectStore.prototype.put;
    let fault=0;
    IDBObjectStore.prototype.put=function(row,k){
      if(this.name==='meta'&&row?.page===2&&row.inkBrush){
        fault++;
        throw new DOMException('Synthetic full store','QuotaExceededError');
      }
      return put.apply(this,arguments);
    };
    try{
      blocked(await batch(1,[upgraded,split]),'rollback');
      check(fault===1,'fault must reach page two');
    }finally{IDBObjectStore.prototype.put=put}
    eq(await snapshot(),before,'failed transaction changed data');
    blocked(await batch(1,[pair,split]),'replacement during failed transaction');
    blocked(await send('leave',{action:'close'}),'normal close with failed batch');
    ok(await batch(1,[upgraded,split]),'exact retry');
    ok(await send('leave',{action:'close'}),'upgrade close');
    eq((await board()).pages[0].inkBrush,upgraded.inkBrush,'legacy width lost');
    const committed=await snapshot();
    fault=0;
    IDBObjectStore.prototype.put=function(row,k){
      if(this.name==='meta'&&row?.page===1&&row.inkBrush){
        fault++;
        throw new DOMException('Synthetic full store','QuotaExceededError');
      }
      return put.apply(this,arguments);
    };
    try{
      blocked(await send('ink',pair),'single quota');
      blocked(await send('ink',{...pair,inkBrush:null}),'invalid cannot retry');
      blocked(await send('leave',{action:'close'}),'failed single close');
      check(fault===1,'invalid must not retry previous write');
    }finally{IDBObjectStore.prototype.put=put}
    eq(await snapshot(),committed,'failed single changed data');
    ok(await send('flush'),'retry single');
    ok(await send('leave',{action:'close'}),'final close');
    const final=await read();
    eq(final[1].inkBrush,pair.inkBrush,'retry metadata');
    eq(final[0],before[0][0],'retry changed answer');
    eq(final[2],committed[0][2],'retry changed other page');
  });
  console.log('Legacy width, multi-chunk bytes, full-store rollback and exact retries passed.');
}finally{await browser.close()}
