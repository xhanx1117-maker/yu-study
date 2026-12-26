// Ephemeral, synthetic exam only. Also exercises the source modules shipped
// to the simulator, including the native round-trip message protocol.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {chromium,webkit} from 'playwright';
import {testServer} from './test-server.mjs';

const deadline=setTimeout(()=>{console.error('Workbook simulator bridge timeout');process.exit(1)},140000);
deadline.unref();
const temp=await mkdtemp(path.join(tmpdir(),'yu-workbook-'));
const server=testServer({sourceModules:true});
let browser;
try{
  execFileSync(process.execPath,['ipad/probe.mjs',temp]);
  const useKit=process.env.YU_TEST_ENGINE==='webkit';
  browser=await (useKit?webkit:chromium).launchPersistentContext(path.join(temp,'profile'),{headless:true,
    hasTouch:true,isMobile:true,viewport:{width:900,height:1190},locale:'ko-KR',serviceWorkers:'block',
    ...(!useKit&&process.env.YU_BROWSER?{executablePath:process.env.YU_BROWSER}:{})});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const base='http://127.0.0.1:'+server.address().port;
  const page=await browser.newPage();
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>{
    const u=new URL(route.request().url()),n=u.pathname.split('/').at(-1);
    if(u.protocol==='blob:'||u.protocol==='data:')return route.continue();
    if(u.origin!==base)return route.abort();
    if(['demo.json','demo.pdf','pencil-map.json','pencil-frame-map.json'].includes(n))
      return route.fulfill({path:path.join(temp,n)});
    if(u.pathname==='/yu-study/check.js')return readFile('ipad/check.js','utf8').then(s=>
      route.fulfill({contentType:'application/javascript',body:s.replaceAll('./proof-src/','/proof-src/')}));
    const file=/^\/proof-src\/[a-z0-9-]+\.js$/.test(u.pathname)
      ?path.resolve('src',n):path.resolve('dist',decodeURIComponent(u.pathname.slice('/yu-study/'.length))||'index.html');
    if(!file.startsWith(path.resolve('src')+path.sep)&&!file.startsWith(path.resolve('dist')+path.sep))return route.abort();
    return route.fulfill({path:file}).catch(()=>route.fulfill({status:404,body:''}));
  });
  await page.addInitScript(()=>{
    Object.defineProperty(window,'yuDevice',{value:{platform:'iPad',version:'1.2.0',build:'9'}});
    if(!window.webkit)Object.defineProperty(window,'webkit',{value:{}});
    Object.defineProperty(window.webkit,'messageHandlers',{value:{yuPad:{postMessage:async m=>{
      if(m.action==='open')window.ticket=m.ticket;return 'ok';
    }}}});
  });
  await page.goto(base+'/yu-study/');
  await page.waitForSelector('[data-menu="1"]');
  const probe=await page.evaluate(async()=>{
    const sample=await import('./check.js');
    await sample.seed();
    await sample.workbookProbe();
    window.ask=async(op,data={})=>{
      const result=await window.yuStudyPadDispatch(ticket,op,data);
      if(result.startsWith('!:'))throw Error(op+' '+result);
      return result==='ok'?result:JSON.parse(result);
    };
    const p=window.packet=await ask('open');
    return [p.workbook,p.topic,p.sizes,p.targets.length,p.sourceCount,p.zones.length];
  });
  assert.deepEqual(probe.slice(0,4),[true,false,Array(8).fill(4),40]);
  assert.ok(probe[4]>0&&probe[5]>=8);
  const checked=await page.evaluate(async()=>{
    const {scope}=packet,answers=[3,1,3,4,2,1,4,0];
    const db=await import('/proof-src/db.js');
    const {validate}=await import('/proof-src/model.js');
    const {packPencil,checkPencilBackup}=await import('/proof-src/ink-records.js');
    const before=await db.state();
    let empty=false;
    try{await ask('grade',{scope,answers:Array(8).fill(0)})}catch{empty=true}
    for(let i=0;i<7;i++)await ask('mark',{scope,n:i+1,mark:{choice:answers[i],blue:i===1}});
    await ask('flush',{scope});
    const graded=await ask('grade',{scope,answers,confirmations:{}});
    const s=validate(await db.state());
    const wp=s.worksheets.find(w=>w.id===probeWorkbook),a=wp.attempts[0];
    const backup={rows:await db.entries('pencil:1:'),drafts:[],resets:[]};
    const packed=packPencil(s,backup);
    checkPencilBackup(packed);
    await ask('leave',{action:'paper'});
    const {openWorkbook}=await import('/proof-src/workbook-board.js');
    await openWorkbook({id:probeWorkbook});
    const again=await ask('open');
    const reset=await ask('ungrade',{scope});
    const u=validate(await db.state());
    answers[7]=3;await ask('mark',{scope,n:8,mark:{choice:3}});
    const scored=await ask('grade',{scope,answers});
    const next=await ask('fresh',{scope}),after=validate(await db.state());
    let rejected=false;
    try{await ask('mark',{scope,n:2,mark:{choice:2}})}catch{rejected=true}
    await ask('leave',{action:'close'});
    return {empty,answers:graded.wrong,first:graded.marks?.[1]?.keys,choice:graded.marks?.[2]?.keys,
      omitted:a.boardPicks?.[8].omitted,events:s.events.length-before.events.length,backup:packed.rows.some(r=>r.attempt===scope),
      kept:again.scope===scope&&again.graded&&again.canUngrade&&again.marks[2].blue,
      undo:reset.scope===scope&&!reset.graded&&Object.keys(reset.marks).length===7&&!reset.marks[1].keys.length,
      clean:['events','reviews','sessions'].every(k=>u[k].length===before[k].length),
      regrade:scored.wrong,fresh:next.scope!==scope&&!next.graded&&!Object.keys(next.marks).length,rejected,
      rounds:after.worksheets.find(w=>w.id===probeWorkbook).attempts.length};
  });
  assert.deepEqual(checked,{empty:true,answers:[1,8],first:[2],choice:[1],omitted:true,events:2,backup:true,
    kept:true,undo:true,clean:true,regrade:[1],fresh:true,rejected:true,rounds:2});
  assert.deepEqual(errors,[]);
  console.log('OK',probe[4],'full pages, 8 re-numbered questions, protected empty submission, omission, backup, reopen, ungrade, regrade and independent round');
}finally{
  clearTimeout(deadline);await browser?.close();server.close();await rm(temp,{recursive:true,force:true,maxRetries:4,retryDelay:400});
}
