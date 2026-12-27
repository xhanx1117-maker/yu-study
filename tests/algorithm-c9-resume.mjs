import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {chromium,webkit} from 'playwright';
import {testServer} from '../scripts/test-server.mjs';

const engine=process.env.YU_TEST_ENGINE==='webkit'?webkit:chromium;
const executablePath=engine===chromium?process.env.YU_BROWSER:undefined;
const skip=!executablePath&&!existsSync(engine.executablePath())&&'Local browser required';

test('the reordered recommendation opens the same board, with its original serials',{skip},async t=>{
  const server=testServer({sourceModules:true});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  const origin='http://127.0.0.1:'+server.address().port;
  const browser=await engine.launch({executablePath});
  t.after(()=>browser.close());
  const page=await browser.newPage({locale:'ko-KR'});
  page.setDefaultTimeout(5000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  await page.goto(origin+'/yu-study/proof.html');
  const day=n=>new Date(Date.UTC(2026,10,n,2));
  await page.clock.setFixedTime(day(1));
  await page.evaluate(async()=>{
    window.tickets=[];
    window.yuDevice={platform:'iPad',build:11};
    window.webkit={messageHandlers:{yuPad:{postMessage:m=>{if(m.action==='open')tickets.push(m.ticket)}}}};
    document.body.innerHTML='<main id="app"><div id="box"></div></main><p id="notice"></p>';
    const {initial}=await import('/proof-src/model.js');
    const {markWorksheet}=await import('/proof-src/worksheet-model.js');
    const {transaction,putMeta,hash}=await import('/proof-src/db.js');
    const {mountNext}=await import('/proof-src/next-paper-ui.js');
    const doc={id:'paper',title:'2023 국가직 9급 영어',subject:'영어',year:2023,heldYear:2023,
      count:20,grade:'9급',exam:'국가직',type:'기출문제지',hash:'a'.repeat(64)};
    const refs=[2,1].map(number=>({doc:doc.id,number}));
    const questions=refs.map(r=>({...r,id:r.doc+'#'+r.number,subject:doc.subject,solution:{answer:'1'},
      text:r.number+'. Test '+r.number+'\n① red\n② green\n③ blue\n④ black'}));
    const s={...initial(),documents:[doc],questions,worksheets:[]};
    await transaction(['files'],'readwrite',({files})=>files.put(new Blob(['mock']),doc.hash));
    window.miss=number=>{
      const id='test'+s.worksheets.length;
      s.worksheets.push({id,refs:[{doc:doc.id,number}],attempts:[]});
      markWorksheet(s,id,id+'-attempt','',[1],true);
    };
    window.pause=async()=>{
      const date=new Date().toISOString(),id=await hash(new Blob(['topic practice 1','run']));
      s.worksheets.push({id,practiceOrigin:'next',practiceRunId:'run',title:'영어',hash:doc.hash,created:date,refs,
        attempts:[{id:'pending',board:true,confirmed:false,wrong:[],created:date,updated:date,revision:'rev'}],
        inkPaper:{hash:doc.hash,layout:{version:1,pages:1,sizes:[4,4],targets:[],zones:[]}}});
      await putMeta('archive',s);
    };
    window.returnToNext=()=>mountNext(document.querySelector('#box'),s,{subject:doc.subject},()=>{},s,
      {mode:'auto'},()=>{},undefined,undefined,{launch:()=>{}});
    miss(1);
  });
  for(const n of [2,3]){
    await page.clock.setFixedTime(day(n));
    await page.evaluate(()=>miss(2));
  }
  await page.clock.setFixedTime(day(8));
  await page.evaluate(()=>pause());
  await page.clock.setFixedTime(day(9));
  await page.evaluate(()=>returnToNext());
  await page.click('[data-start-revisit]');
  await page.waitForFunction(()=>tickets.length);
  const actual=await page.evaluate(async()=>{
    const message=await window.yuStudyPadDispatch(tickets[0],'open',{});
    if(message.startsWith('!'))throw Error(message);
    const packet=JSON.parse(message);
    const {state}=await import('/proof-src/db.js');
    const {worksheets}=await state();
    return [packet.scope,packet.locked,worksheets.length,worksheets.at(-1).refs.map(r=>r.number)];
  });
  assert.deepEqual(actual,['pending',false,4,[2,1]]);
  assert.deepEqual(errors,[]);
});
