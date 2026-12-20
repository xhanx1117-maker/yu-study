// Use an isolated tablet profile, synthetic PDFs and the same archive APIs as the app.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {chromium,webkit} from 'playwright';
import {testServer} from './test-server.mjs';
import {fixturePaper} from './bulk-fixture.mjs';

const engine=process.env.YU_TEST_ENGINE==='webkit'?webkit:chromium;
const server=testServer({sourceModules:true});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const url='http://127.0.0.1:'+server.address().port+'/yu-study/';
let context;
try{
  context=await engine.launchPersistentContext('',{
    headless:true,isMobile:true,hasTouch:true,serviceWorkers:'block',reducedMotion:'reduce',acceptDownloads:true,
    viewport:{width:1194,height:834},...(engine===chromium?{executablePath:process.env.YU_BROWSER}:{})
  });
  const page=await context.newPage(),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.setDefaultTimeout(16000);
  await page.goto(url+'proof.html');
  await page.evaluate(async bytes=>{
    const {change,hash}=await import('/proof-src/db.js');
    const {keepWorksheet,markWorksheet}=await import('/proof-src/worksheet-model.js');
    const {setQueueHidden}=await import('/proof-src/grading-queue.js');
    const {saveGrade}=await import('/proof-src/paper-grading.js');
    const {logOutput}=await import('/proof-src/output-log.js');
    const assets=await Promise.all(bytes.map(async data=>{
      const pdf=new Blob([new Uint8Array(data)],{type:'application/pdf'});
      return [await hash(pdf),pdf];
    }));
    const created=new Date().toISOString();
    const [partial,second,hidden,done]=await Promise.all(['partial','second','hidden','done'].map(s=>hash(new Blob([s]))));
    await change(s=>{
      const paper=(year,count)=>{
        const id='paper-'+year,session='round-'+year;
        const doc={id,type:'기출문제지',exam:'국가직 9급',year,form:'가',subject:'행정법',title:'가상 원본 '+year,
          count,hash:assets[count-1][0],session,scanned:true,countKnown:true,created};
        s.documents.push(doc);s.sessions.push({id:session,doc:id,date:created});
        return doc;
      };
      paper('2014',3);paper('2015',4);paper('2027',6);
      const source=paper('2026',5);
      saveGrade(s,source,source.session,[3,4]);
      // The selected session and the printed session intentionally differ.
      source.session='latest';
      s.sessions.push({id:'latest',doc:source.id,date:created});
      const sheet=(id,title,sourceNumbers)=>{
        const refs=sourceNumbers.map(number=>({doc:source.id,number}));
        return keepWorksheet(s,{id,hash:assets[refs.length-1][0],title,refs,attempts:[],created});
      };
      sheet(partial,'문항 검색 · 가상 조건',[4,1]);
      sheet(second,'다음 권',[2]);
      setQueueHidden(sheet(hidden,'이미 숨긴 문제지',[3]),true);
      sheet(done,'채점 완료한 문제지',[5]);
      markWorksheet(s,partial,'draft','',[2],false,[1]);
      markWorksheet(s,done,'graded','',[1],true);
    },assets);
    await logOutput('문제지',5,['행정법'],[1,2,3,4,5].map(n=>'paper-2026#'+n),
      {title:'원본 인쇄 요청',originalSession:'round-2026',method:'print-request'});
    await logOutput('문제지',3,['행정법'],undefined,{title:'두 권 합본',sheetIds:[partial,second]});
    await logOutput('문제지',2,['행정법'],['paper-2015#2','paper-2027#4'],{title:'이전 검색 결과'});
    await logOutput('문제지',1,['행정법'],undefined,{title:'이전 기록만 남은 자료'});
  },await Promise.all([1,2,3,4,5,6].map(async n=>[...await fixturePaper(n)])));

  const el=s=>page.locator(s);
  const ready=s=>el('#app:not([inert]) '+s).first().waitFor();
  const queue=el('#home-queue'),clear=queue.locator('[data-queue-clear]'),undo=queue.locator('[data-queue-undo]');
  const recent=title=>el('.recent-outputs [data-output-open]').filter({hasText:title});
  const snapshot=()=>page.evaluate(async()=>{
    const {get,state,hash}=await import('/proof-src/db.js');
    const {validate}=await import('/proof-src/model.js');
    const {gradingQueue}=await import('/proof-src/grading-queue.js');
    const s=validate(await state()),queue=gradingQueue(s,s.documents);
    const hidden=queue.filter(r=>r.hidden).map(r=>r.title).sort();
    // Changing queue visibility must not change grades, PDF bytes, worksheets or output links.
    for(const item of [...s.worksheets,...s.outputLog])delete item.queue;
    const files=await Promise.all([...s.documents,...s.worksheets].map(async d=>await hash(await get('files',d.hash))));
    return {active:queue.length-hidden.length,hidden,data:{...s,files}};
  });
  async function closeSheet(){
    const overlay=await page.evaluate(()=>history.state);
    await el('#modal form button').first().tap();
    await page.waitForFunction(h=>!document.querySelector('#modal').open&&
      history.state?.yu===h.yu&&history.state?.at===h.at-1,overlay);
  }
  await page.goto(url);await ready('[data-queue-clear]');
  // Produce a real recent output using the reprint action on the unfinished sheet.
  await queue.locator('[data-queue-more]').tap();
  await queue.locator('[data-queue-open]').filter({hasText:'문항 검색'}).tap();
  const download=page.waitForEvent('download');
  await el('#sheet-pdf').tap();
  const path=await (await download).path();
  await page.waitForFunction(async()=>(await (await import('/proof-src/db.js')).state()).outputLog.length===5);
  await closeSheet();
  await recent('문항 검색').waitFor();
  await page.reload();await ready('[data-queue-clear]');
  const before=await snapshot();
  assert.deepEqual(before.data.outputLog.at(-1).sheetIds,[before.data.worksheets[0].id]);
  assert.equal(createHash('sha256').update(await readFile(path)).digest('hex'),before.data.worksheets[0].hash);
  assert.equal(before.active,3);assert.deepEqual(before.hidden,['이미 숨긴 문제지']);
  assert.equal(await queue.locator('[data-queue-open]:visible').count(),2);
  assert.equal(await queue.locator('details').count(),0,'no archive of previously removed papers on Home');
  const mark=queue.locator('[data-queue-print]');
  const markedTitle=await queue.locator('[data-queue-open] strong').nth(1).innerText();
  assert.equal(await queue.locator('[data-queue-print][aria-pressed=true]').count(),0);
  await mark.nth(1).tap();
  await queue.locator('[data-queue-print][aria-pressed=true]').waitFor();
  await page.reload();await ready('[data-queue-clear]');
  assert.equal(await queue.locator('[data-queue-open] strong').first().innerText(),markedTitle);
  assert.match(await queue.locator('[data-queue-open]').first().innerText(),/출력함/);
  if(process.env.YU_PAPER_CAPTURE)await page.screenshot({path:process.env.YU_PAPER_CAPTURE+'/'+engine.name()+'-home-queue.png'});
  await mark.first().tap();
  await queue.locator('[data-queue-print][aria-pressed=true]').waitFor({state:'hidden'});
  assert.deepEqual(await snapshot(),before,'confirming a print must not alter study data');
  const select=queue.locator('[data-queue-select]'),all=queue.locator('[data-queue-all]');
  const picks=queue.locator('[data-queue-pick]'),remove=queue.locator('[data-queue-delete]');
  await select.tap();
  assert.equal(await picks.count(),3,'include folded rows but exclude previously hidden ones');
  assert.equal(await clear.count(),0);
  assert.ok(await remove.isDisabled());
  await all.tap();assert.equal(await queue.locator(':checked').count(),3);
  await all.tap();assert.ok(await remove.isDisabled());
  await picks.last().tap();await select.tap();
  assert.deepEqual(await snapshot(),before,'cancel must not change the archive');
  assert.equal(await queue.locator('[data-queue-open]:visible').count(),2);
  await page.setViewportSize({width:820,height:1180});
  await select.tap();assert.ok(await remove.isDisabled());
  await queue.locator('label').filter({hasText:'원본'}).tap();
  await queue.locator('label').filter({hasText:'문항 검색'}).locator('strong').tap();
  assert.equal(await remove.textContent(),'선택 삭제 (2)');
  assert.ok(await queue.evaluate(q=>q.scrollWidth<=q.clientWidth));
  await remove.tap();await undo.waitFor();
  const selected=await snapshot();
  assert.equal(selected.active,1);
  assert.equal(selected.hidden.length,3);
  assert.deepEqual(selected.data,before.data);
  assert.match(await queue.locator('[data-queue-open]').innerText(),/다음 권/);
  assert.doesNotMatch(await queue.textContent(),/숨긴 문제지|문항 검색|행정법/);
  await undo.tap();await select.waitFor();
  assert.deepEqual(await snapshot(),before,'undo only the selected original and unfinished sheet');
  await page.setViewportSize({width:1194,height:834});
  await clear.tap();await undo.waitFor();
  const cleared=await snapshot();
  assert.equal(cleared.active,0);assert.equal(cleared.hidden.length,4);
  assert.deepEqual(cleared.data,before.data);
  await undo.tap();await clear.waitFor();
  assert.deepEqual(await snapshot(),before,'undo must leave previously hidden sheets hidden');
  await select.tap();
  await queue.locator('label').filter({hasText:'원본'}).tap();
  await queue.locator('label').filter({hasText:'문항 검색'}).tap();
  await remove.tap();await undo.waitFor();
  await page.reload();await ready('[data-queue-remove]');
  assert.deepEqual(await snapshot(),selected);
  assert.equal(await queue.locator('.queue-row').count(),1);
  assert.doesNotMatch(await queue.textContent(),/숨긴 문제지|문항 검색|행정법|실행 취소/);
  await queue.locator('[data-queue-remove]').tap();await undo.waitFor();
  assert.equal(await queue.locator('.queue-row,details,h2').count(),0);
  await queue.waitFor({state:'hidden'});
  await page.reload();await ready('.recent-outputs');
  assert.ok(await queue.isHidden());
  assert.deepEqual(await snapshot(),cleared);
  assert.equal(await el('.recent-outputs [data-output-open]').count(),4);
  await el('.recent-outputs .output-unlinked').filter({hasText:'이전 기록만 남은 자료'}).waitFor();

  await recent('문항 검색').tap();await el('#sheet-confirm').waitFor();
  assert.equal(await el('#sheet-attempt').inputValue(),'draft');
  assert.equal(await el('[data-serial="2"]').getAttribute('aria-pressed'),'true');
  await closeSheet();
  await recent('두 권 합본').tap();
  await el('[data-output-sheet]').first().waitFor();
  assert.equal(await el('[data-output-sheet]').count(),2);
  // Both icons must leave the wide column for the title, even in portrait.
  for(const [width,height] of [[820,1194],[1194,820]]){
    await page.setViewportSize({width,height});
    await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
    for(const selector of ['[data-output-open]','[data-output-sheet]']){
      const sizes=await el(selector).evaluateAll(buttons=>buttons.map(button=>({
        title:button.querySelector('span').clientWidth,
        overflow:button.scrollWidth-button.clientWidth
      })));
      assert.equal(sizes.length,selector==='[data-output-open]'?4:2);
      for(const size of sizes)assert.ok(size.title>=125&&size.overflow<=0,selector+' at '+width+'px '+JSON.stringify(size));
    }
  }
  await el('[data-output-sheet]').nth(1).tap();
  await el('#sheet-confirm').waitFor();
  assert.equal(await el('#modal-heading').textContent(),'다음 권');
  assert.equal(await el('[data-serial]').count(),1);
  await closeSheet();
  await recent('원본 인쇄').tap();await ready('#sessions');
  assert.equal(await el('#sessions').inputValue(),'round-2026');
  await el('#view-back').tap();await ready('.recent-outputs');
  await recent('이전 검색').tap();
  await el('[data-output-ref]').filter({hasText:'4번'}).tap();await ready('#sessions');
  assert.equal(await el('#sessions').inputValue(),'round-2027');
  assert.equal(await el('#rn').inputValue(),'4');
  await el('#view-back').tap();await ready('.recent-outputs');
  assert.deepEqual(await snapshot(),cleared,'recent links must not start a round or unhide a sheet');

  const group=el('.recent-set').first(),numbers=group.locator('.row button');
  assert.ok(await numbers.count()>=2);
  const first=parseInt(await numbers.first().innerText()),second=parseInt(await numbers.nth(1).innerText());
  await group.locator('.recent-title span').tap();await ready('#sessions');
  assert.equal(await el('#sessions').inputValue(),'latest');
  assert.equal(await el('#rn').inputValue(),String(first));
  await el('#view-back').tap();await ready('.recent-set');
  await numbers.nth(1).tap();await ready('#sessions');
  assert.equal(await el('#rn').inputValue(),String(second));
  await el('#view-back').tap();await ready('.recent-set');
  assert.deepEqual(await snapshot(),cleared,'mistake shortcuts must not create grades or change the archive');

  await page.setViewportSize({width:820,height:1180});
  await el('[data-menu="1"]').tap();await ready('.library-years');
  const year=y=>el('.library-years [data-lib-year="'+y+'"]');
  for(const y of ['2015','2027']){
    assert.equal((await year(y).textContent()).trim(),y.slice(-2));
    await year(y).tap();await el('[data-card="paper-'+y+'"]').waitFor();
    assert.equal(await el('#library-results [data-card]').count(),1);
  }
  await el('.library-filters > summary').tap();
  await el('#lib-archive-year').selectOption('2014');
  await el('[data-card="paper-2014"]').waitFor();
  assert.equal(await el('#library-results [data-card]').count(),1);
  assert.deepEqual(errors,[]);
  console.log(engine.name()+': queue selection, clear, undo, reload, removal, exact print destinations and year navigation passed');
}finally{await context?.close();server.close()}
