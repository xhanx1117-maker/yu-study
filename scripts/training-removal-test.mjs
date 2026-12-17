import assert from 'node:assert/strict';
import {chromium,webkit} from 'playwright';
import {testServer} from './test-server.mjs';

const server=testServer({sourceModules:true});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
const url='http://127.0.0.1:'+server.address().port+'/yu-study/';
const wk=process.env.YU_TEST_ENGINE==='webkit';
let browser;
try{
  browser=await (wk?webkit:chromium).launchPersistentContext('',{headless:true,...(wk?{}:{executablePath:process.env.YU_BROWSER}),
    serviceWorkers:'block',isMobile:true,hasTouch:true,viewport:{width:834,height:1194},reducedMotion:'reduce'});
  const page=await browser.newPage();
  page.setDefaultTimeout(12000);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const el=q=>page.locator(q),click=q=>el(q).click();
  const openSaved=async()=>{
    await click('[data-menu="3"]');await click('#history-workbook');await el('.saved-sheet').first().waitFor();
  };
  const inspect=()=>page.evaluate(async()=>{
    const {state}=await import('/proof-src/db.js'),{inventory}=await import('/proof-src/backup.js');
    const s=await state();
    return {s,files:(await inventory()).hashes};
  });
  const backup=()=>page.evaluate(async()=>{
    const {transferPackage}=await import('/proof-src/backup.js');
    return [...new Uint8Array(await (await transferPackage()).blob.arrayBuffer())];
  });
  const restore=async(bytes,merge=true)=>{
    if(!merge)page.once('dialog',d=>d.accept());
    assert.equal(await page.evaluate(async({bytes,merge})=>{
      const {restore}=await import('/proof-src/backup.js');
      return restore(new Blob([Uint8Array.from(bytes)]),{merge,interactive:!merge});
    },{bytes,merge}),true);
  };
  await page.goto(url+'proof.html');
  await page.evaluate(async()=>{
    const {change,hash}=await import('/proof-src/db.js'),{markWorksheet}=await import('/proof-src/worksheet-model.js');
    const files=await Promise.all(['source','target','finished','partial'].map(async label=>{
      const blob=new Blob([label],{type:'application/pdf'});return [await hash(blob),blob];
    }));
    await change(s=>{
      const created=new Date().toISOString(),doc='test-en',title='영어 · 취약 유형 집중';
      s.documents.push({id:doc,hash:files[0][0],title:'영어 원본',subject:'영어',type:'문제지',created,count:25});
      s.worksheets=[15,1,2].map((count,i)=>({id:String(i+1).repeat(64),hash:files[i+1][0],created,
        training:'영어',title,attempts:[],refs:Array.from({length:count},(_,j)=>({doc,number:i?15+i+j:j+1}))}));
      markWorksheet(s,s.worksheets[1].id,'finished','',[1],true);
      markWorksheet(s,s.worksheets[2].id,'partial','',[1],false);
      s.outputLog=s.worksheets.map((w,i)=>({id:'output-'+i,type:'문제지',subjects:['영어'],title,sheetIds:[w.id],
        at:created,count:w.refs.length,questions:w.refs.map(r=>doc+'#'+r.number)}));
    },files);
  });
  const old=await backup(),before=await inspect();
  await page.goto(url);await openSaved();
  for(const state of [/\d점$/,'이어서 채점']){
    await el('.saved-sheet span').filter({hasText:state}).first().click();
    await el('.sheet-grading').waitFor();
    assert.equal(await el('#sheet-delete').count(),0);
    await click('#modal form button');
  }
  await el('.saved-sheet').filter({hasText:'15문항'}).click();
  await click('[data-serial="1"]');
  assert.equal(await el('#sheet-delete').isDisabled(),true);
  await click('[data-serial="1"]');
  for(const accept of [false,true]){
    const shown=page.waitForEvent('dialog');
    const pending=click('#sheet-delete');
    const d=await shown;
    assert.match(d.message(),/영어 .*15문항/);
    if(accept)await d.accept();else await d.dismiss();
    await pending;
    if(!accept)assert.deepEqual(await inspect(),before);
  }
  await el('#modal').waitFor({state:'hidden'});await el('.saved-sheet').filter({hasText:'15문항'}).waitFor({state:'detached'});
  await page.reload();await openSaved();
  assert.equal(await el('.saved-sheet').count(),2);
  const expected=await inspect(),after=await backup();
  assert.deepEqual(expected.s.worksheets,before.s.worksheets.slice(1));
  assert.deepEqual(expected.s.outputLog,before.s.outputLog.slice(1));
  for(const key of ['sessions','reviews','documents','questions','events'])assert.deepEqual(expected.s[key],before.s[key]);
  assert.deepEqual(expected.files,before.files.filter(h=>h!==before.s.worksheets[0].hash));
  for(const reverse of [false,true]){
    if(reverse)await restore(old,false);
    await restore(reverse?after:old);
    const merged=await inspect();
    assert.deepEqual(merged.files,expected.files);
    assert.deepEqual(merged.s.worksheets,expected.s.worksheets);
    assert.deepEqual(merged.s.outputLog,expected.s.outputLog);
  }
  // A stale detail view must not discard even a partial save from another tab.
  await restore(old,false);
  const refused=await page.evaluate(async()=>{
    const {state,change}=await import('/proof-src/db.js'),{markWorksheet}=await import('/proof-src/worksheet-model.js');
    const {removeTraining}=await import('/proof-src/training-removal.js'),w=(await state()).worksheets[0];
    await change(s=>{markWorksheet(s,w.id,'concurrent','',[2],false)});
    try{await removeTraining(w);return false}catch(e){return /삭제하지 않았어요/.test(e.message)}
  });
  assert.equal(refused,true);
  await restore(after);
  const protectedCopy=await inspect();
  assert.equal(protectedCopy.s.worksheets[0].attempts[0].id,'concurrent');
  assert.deepEqual(protectedCopy.files,before.files);
  assert.deepEqual(errors,[]);
  console.log(wk?'WebKit':'Chromium','training removal passed: cancel, dirty, delete, reload, both backup merge directions, concurrent partial grade.');
}finally{await browser?.close();server.close()}
