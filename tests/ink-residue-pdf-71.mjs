import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {testServer} from '../scripts/test-server.mjs';

// Source boundary only. Rendering and restoration need PencilKit.
test('native PDF uses the installed drawing and checks protected residue before capture',()=>{
  const source=name=>readFileSync(new URL('../ipad/'+name+'.swift',import.meta.url),'utf8');
  const entry=source('ReaderEntry');
  assert.match(entry,/stored\[cut\.page\]\?\.count==1,\s*let state=try\? InkCodec\.openPage[^}]+drawings\[cut\.page\]=state\.drawing/);
  assert.match(entry,/else \{\s*protectedInkPages\.insert\(cut\.page\)\s*drawings\[cut\.page\]=InkCodec\.displayOnly/);
  const file=source('PaperExport'),make=file.slice(file.indexOf('func makePDF()'),file.indexOf('func exportPDF()'));
  const guard=make.slice(0,make.indexOf('t.capture()'));
  assert.match(guard,/Set\(tiles\.map\(\\\.page\)\)/);
  assert.match(guard,/s\.pages\.first[\s\S]*row\.inkBrush\?\.v==3 && outputPages\.contains\(row\.page\) &&\s*\(protectedInkPages\.contains\(row\.page\) \|\| drawings\[row\.page\]==nil\)[\s\S]*throw StudyError/);
  assert.doesNotMatch(guard,/strokes\.isEmpty|OutgoingFile|WrittenPage/);
  assert.match(make,/t\.capture\(\)[\s\S]*WrittenPage\(.+ink:drawings\[\$0\.page\]\)[\s\S]*OutgoingFile\.destination/);
  assert.match(file,/ink\.image\(from:region,scale:scale\)/);
});

const {chromium,webkit}=createRequire(import.meta.url)('playwright');
const engine=process.env.YU_TEST_ENGINE==='webkit'?webkit:chromium;
const executablePath=engine===chromium?process.env.YU_BROWSER:undefined;
const skip=!executablePath&&!existsSync(engine.executablePath())&&'Local browser required';
test('saved residue without picks still requires an explicit original print choice',{skip},async t=>{
  const server=testServer({sourceModules:true});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  const origin='http://127.0.0.1:'+server.address().port;
  const browser=await engine.launchPersistentContext('',{executablePath,locale:'ko-KR',reducedMotion:'reduce'});
  t.after(()=>browser.close());
  await browser.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
  const page=await browser.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin+'/yu-study/proof.html');
  // The first import can finish after the reader has moved to a new round.
  await page.route(origin+'/proof-src/ink-print.js',async route=>{
    await page.evaluate(()=>window.switchRound?.());
    await route.continue();
  });
  const result=await page.evaluate(async()=>{
    document.body.innerHTML='<main><details id="grading"><summary>채점</summary><div class="grade-round"></div></details>'+
      '<button id="pencil-toggle"></button></main><p id="notice"></p><dialog id="modal"><div class="modal-backdrop"></div>'+
      '<div class="modal-panel"><form><button></button></form><section></section></div></dialog>';
    const calls=[];
    window.yuDevice={platform:'iPad',build:15};
    window.webkit={messageHandlers:{yuPad:{postMessage:m=>{
      calls.push(m);
      return false; // Cancel the synthetic share without recording an output.
    }}}};
    const {pencilReader}=await import('/proof-src/paper-pencil.js');
    const {keyOf,verifyBrush}=await import('/proof-src/ink-records.js');
    const {putMeta,get}=await import('/proof-src/db.js');
    const hash='a'.repeat(64),doc={id:'test',hash,title:'합성 시험지',count:2,subject:'영어'};
    const signal=new AbortController().signal,blob=new Blob(['original'],{type:'application/pdf'});
    const app=document.querySelector('main'),modal=document.querySelector('#modal');
    const reader=pencilReader({app,doc,signal,detected:()=>[],events:()=>false});
    // Synthetic bytes for web routing only. Never open them with a native parser.
    const residue={pencilKit:'AAH+/w==',projection:2,strokes:[],
      inkBrush:{v:3,rows:[[3,16000,0]],sha256:'3c4ade59fe7a8d15d292ad87bc57b386db8b0a2d835eb7f5e06c1a65a91deb70'}};
    const rows=[];
    async function seed(attempt,fields){
      const row={attempt,hash,number:0,page:1,revision:'r',updated:'2026-01-01T00:00:00Z',parents:[],...fields};
      await putMeta(keyOf(row),row);
      rows.push(row);
    }
    await seed('v3',residue);
    await seed('bad',{...residue,inkBrush:{...residue.inkBrush,sha256:'0'.repeat(64)}});
    await seed('deleted',{strokes:[],projection:2});
    await seed('other',{...residue,number:1});
    await seed('other',{...residue,hash:'b'.repeat(64)});
    // Same synthetic vectors as ink-mask-envelope-70. Check the bindings before routing.
    const strokes=[{tool:'black',width:1.7,points:[1,20,2,21]}];
    await seed('legacy',{strokes});
    await seed('v1',{strokes,projection:2,pencilKit:'AQID',inkBrush:{v:1,rows:[[1,1700,1]],
      sha256:'6c645d7cd12353ff39d78f504d94a6d7394503888d0d0d9f9c820ffe7a3a8298'}});
    await seed('v2',{strokes,projection:2,pencilKit:'AQID',inkBrush:{v:2,rows:[[1,1700,1]],
      sha256:'8ca75edab54de5261bf359c71c50ef464363209096f7675ef6016262472ebe35'},
      inkMask:'AFlTTUFTS/8AAAABAAAAAwAAAAEAAAABAAAAAAAAAAABAQAAAAMBAAAAAAAAAAAAAAAAAAAAAAE/8AAAAAAAAAAAAAAAAAAAAQAAAAAAAAAAP/AAAAAAAAA4OTM0NmM3MjEwMTJlZjJhYTg4ZDdhOTBiNGFjZThhZGI4MzRhMTBhNTNkZGU5MDM0Y2IwZGFmNGJkODRlNWFi'});
    for(const r of rows.slice(-2))await verifyBrush(r);
    await seed('marks',{page:0,count:2,marks:{1:{choice:2}}});
    await reader.round({id:'v3'});
    let switched=false;
    window.switchRound=async()=>{await reader.round({id:'blank'});switched=true};
    const delayed=[await reader.print(blob,{}),switched,modal.open];
    delete window.switchRound;
    if(modal.open)modal.close();
    const routes={};
    for(const id of ['v3','bad','deleted','other','legacy','v1','v2','marks','blank']){
      await reader.round({id});
      const handled=await reader.print(blob,{});
      const original=modal.querySelector('[data-copy=original]');
      routes[id]=[handled,modal.open,modal.open&&original?.textContent];
      if(modal.open)await new Promise(resolve=>{
        modal.addEventListener('close',()=>resolve(),{once:true});
        modal.close();
      });
    }
    await reader.round({id:'v3'});
    const late=reader.print(blob,{});
    await reader.round({id:'blank'});
    const stale=[await late,modal.open];
    await reader.round({id:'v3'});
    await reader.print(blob,{});
    window.bridgeCalls=calls;
    const unchanged=await Promise.all(rows.map(async r=>JSON.stringify(await get('meta',keyOf(r)))===JSON.stringify(r)));
    return {routes,delayed,stale,calls,unchanged};
  });
  const choose=[true,true,'원본만'],plain=[false,false,false];
  assert.deepEqual(result.routes,{v3:choose,bad:choose,deleted:plain,other:plain,legacy:choose,v1:choose,v2:choose,marks:choose,blank:plain});
  assert.deepEqual(result.delayed,[true,true,false]);
  assert.deepEqual(result.stale,[true,false]);
  assert.ok(result.unchanged.every(Boolean));
  assert.deepEqual(result.calls,[]);
  await page.locator('[data-copy=original]').click();
  assert.equal(await page.locator('.original-print a').textContent(),'원본 PDF 열기');
  await page.waitForFunction(()=>window.bridgeCalls.some(m=>m.action==='save'));
  const calls=await page.evaluate(()=>window.bridgeCalls);
  assert.deepEqual(calls.map(m=>m.action),['export','chunk','save']);
  assert.equal(Buffer.from(calls[1].data,'base64').toString(),'original');
  assert.deepEqual(errors,[]);
});
