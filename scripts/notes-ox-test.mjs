import assert from 'node:assert/strict';
import {chromium,webkit} from 'playwright';
import {testServer} from './test-server.mjs';
import {PDFDocument} from 'pdf-lib';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import path from 'node:path';

const engine=process.env.YU_TEST_ENGINE==='webkit'?'webkit':'chromium';
const server=testServer({sourceModules:true});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
const url='http://127.0.0.1:'+server.address().port+'/yu-study/';
const browser=await (engine==='webkit'?webkit:chromium).launchPersistentContext('',{headless:true,viewport:{width:1194,height:834},isMobile:true,hasTouch:true,acceptDownloads:true,serviceWorkers:'block',reducedMotion:'reduce',...(engine==='chromium'&&{executablePath:process.env.YU_BROWSER})});
const out=process.env.YU_PAPER_CAPTURE,books=process.env.YU_PAPER_BOOKS;
const page=await browser.newPage();
page.setDefaultTimeout(8500);
const errors=[];
page.on('pageerror',e=>{errors.push(e.message);console.log('page error',e.message)});
page.on('console',m=>{if(m.type()==='error')console.log('console',m.text().slice(0,250))});
const el=s=>page.locator(s),click=s=>el(s).first().click(),shot=async name=>{
  if(out){await mkdir(out,{recursive:true});await page.screenshot({path:path.join(out,'paper-'+engine+'-'+name+'.png')})}
};
const close=async()=>{await click('#modal form button');await el('#modal').waitFor({state:'hidden'})};
const nav=async n=>click('[data-menu="'+n+'"]');
const overlay='.paper-layer[open]';
const hide=async()=>{await click(overlay+' .paper-close');await el(overlay).waitFor({state:'hidden'})};
const choose=async file=>{
  const ready=page.waitForEvent('filechooser');
  await click(overlay+' [data-link-books]');await (await ready).setFiles(file);
};
let step='fixture';
try{
  await page.route('**/favicon.ico',r=>r.fulfill({status:204}));
  await page.addInitScript(()=>{
    localStorage.setItem('yu-study:appearance','light');
    Object.defineProperty(navigator,'canShare',{configurable:true,value:({files})=>files.length===1&&files[0].type==='application/pdf'});
    Object.defineProperty(navigator,'share',{configurable:true,value:async({files:[file]})=>{
      window.shared={name:file.name,size:file.size,kind:file.type,active:navigator.userActivation?.isActive};
    }});
    window.print=()=>{throw Error('must share PDF only')};
  });
  await page.goto(url+'proof.html');
  await page.evaluate(async()=>{
    const {change,hash}=await import('/proof-src/db.js');
    const {saveGrade}=await import('/proof-src/paper-grading.js');
    const {validate}=await import('/proof-src/model.js');
    const {loadLibrary}=await import('/proof-src/export.js');
    const {PDFDocument}=await loadLibrary();
    const pdf=await PDFDocument.create();pdf.addPage().drawText('Isolated paper test');
    const blob=new Blob([await pdf.save()],{type:'application/pdf'}),digest=await hash(blob);
    const today=new Date().toISOString(),checkedAt=today.slice(0,10);
    await change(s=>{
      const doc={id:'demo',hash:digest,title:'행정법 연습문제',type:'문제지',subject:'행정법',year:'2025',exam:'국가직 9급',
        count:4,pages:1,form:'가',session:'round',created:today,countKnown:true};
      s.documents.push(doc);
      s.books=[{id:'law',title:'행정법',subject:'행정법',themes:[{number:'68',id:'AL-68',title:'행정심판'},{number:'31',id:'AL-31',title:'취소·철회·실효'}]}];
      const a={id:'round',doc:'demo',date:today};s.sessions.push(a);
      saveGrade(s,doc,a.id,[2,3],{finish:true,minutes:4,edits:{2:{state:'오답',choice:1,note:'',reason:'시간 부족'}}});
      s.studyNotes=[];
      for(let i=1;i<=4;i++){
        const id=doc.id+'#'+i;
        let q=s.questions.find(q=>q.id===id);
        if(!q){q={id,number:i,doc:doc.id,regions:[],memo:'',status:'미복습'};s.questions.push(q)}
        const noun=['첫 번째','두 번째','세 번째','네 번째'][i-1];
        q.theme='AL-68';q.secondary=i===2?[]:['AL-31'];
        q.text=i+'. 연습 사례에 대한 설명으로 옳지 않은 것은? ① '+noun+' 회의는 오전에 시작되었다. ② '+noun+' 회의의 출석 인원은 다섯 명이다. ③ '+noun+' 회의는 오후에 시작되었다. ④ '+noun+' 회의는 공개로 진행되었다.';
        q.text=q.text.replace('연습 사례','회의 기록');
        s.studyNotes.push({id:'demo-note-'+i,kind:'explanation',title:'회의 기록과 일치하는 내용',body:'참석자가 다섯 명인 공개 회의가 오전에 시작됐다.',
          questionIds:[id],sources:['검증용 가상 회의록'],created:today,checkedAt,answer:'3',personalExplanation:true,subjects:['행정법'],
          law:{status:'검토 완료',checkedAt,current:'가상 기록을 대조했다.',atExam:'같은 회의 기록을 사용했다.'},
          options:['기록에 적힌 시작 시각은 오전이다.','다섯 명이 참석했다.','오전에 시작했으므로 오후라는 설명은 틀리다.','공개 회의였다.'].map((reason,j)=>({number:j+1,ox:j===2?'X':'O',reason}))});
      }
      validate(s);
    },[[digest,blob]]);
  });
  await page.goto(url);await el('#home-search').waitFor();
  step='resource links';
  await nav(1);
  await click('[data-card="demo"] [data-resource]');
  await el('[data-reading-number="1"] [data-guide="AL-68"]').waitFor();
  const first=el('[data-reading-number="1"]');
  await first.locator('[data-lesson="choices"]').click();
  await first.locator('.reading-options button.ox-bookmark').nth(2).click();
  await first.locator('.ox-bookmark[aria-pressed=true]').waitFor();
  await first.locator('.guide-links summary').click();
  assert.equal(await first.locator('[data-guide]').count(),2);
  await first.locator('.guide-links summary').click();
  await first.locator('[data-guide="AL-68"]').scrollIntoViewIfNeeded();
  await page.selectOption('#res-number','1');
  await page.waitForTimeout(150);
  await shot('reading');
  const pos=()=>el('#modal .modal-panel').evaluate(b=>b.scrollTop);
  const before=await pos();
  const navBox=await el('.mock-tools').boundingBox(),linkBox=await first.locator('[data-guide="AL-68"]').boundingBox();
  assert.ok(linkBox.y+linkBox.height/2>navBox.y+navBox.height,'고정 메뉴가 필기노트 링크를 가리지 않는다');
  await first.locator('[data-guide="AL-68"]').click();
  await el('.paper-connect [data-link-books]').waitFor();
  assert.match(await el(overlay).innerText(),/57~58쪽/);
  step='reject mismatched edition';
  await choose({name:'wrong.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-wrong')});
  await el(overlay+' [data-link-status]').filter({hasText:'판본'}).waitFor();
  if(books){
    step='connected edition and keyboard';
    await choose(books);
    await el(overlay+' canvas').waitFor();
    assert.equal(await el(overlay+' output').innerText(),'57 / 74');
    await shot('guide');
    await page.keyboard.press('ArrowRight');await el(overlay+' canvas[aria-label="58쪽"]').waitFor();
    assert.equal(await el('#res-number').inputValue(),'1');
    await page.keyboard.press('ArrowLeft');await el(overlay+' canvas[aria-label="57쪽"]').waitFor();
  }
  await hide();
  assert.ok(Math.abs(await pos()-before)<3,`scroll before ${before} after ${await pos()}`);
  await page.keyboard.press('ArrowRight');await page.waitForFunction(()=>document.querySelector('#res-number').value==='2');
  await close();
  step='saved paper review topics';
  await click('[data-card="demo"] .material-title');
  await click('#wrong-explanations [data-review-guides]');
  assert.equal(await el('.paper-list .guide-jump').count(),2);
  assert.equal(await el('.paper-list [data-guide="AL-68"]').count(),1);
  await shot('topics');await hide();
  await click('#view-back');await el('[data-card="demo"]').waitFor();
  step='notebook, manual and wrong choice';
  await nav(2);
  await click('[data-detail="demo#2"]');await el('#detail-reading [data-guide="AL-68"]').waitFor();
  await el('#detail-reading .ox-bookmark').nth(3).click();
  await el('#detail-reading .ox-bookmark[aria-pressed=true]').waitFor();
  await close();
  await click('#notebook-ox');await el('.ox-items').waitFor();
  assert.equal(await el('.ox-items label').count(),3);
  await click('[data-ox-filter=auto]');assert.equal(await el('.ox-items label').count(),1);
  assert.match(await el('.ox-items').innerText(),/두 번째.*오전/);
  await click('[data-ox-filter=manual]');assert.equal(await el('.ox-items label').count(),2);
  await click('[data-ox-filter=all]');await shot('pick');
  step='pair generation';
  await click('[data-ox-create]');await el(overlay+' canvas').waitFor({timeout:25000});
  assert.match(await el(overlay+' h2').innerText(),/문제지/);
  await click('[data-ox-print]');
  assert.match((await page.evaluate(()=>window.shared)).name,/문제지\.pdf/);
  const pdfs=[];
  const save=async key=>{
    const download=page.waitForEvent('download');
    await click('[data-ox-save]');
    const dest=await (await download).path();
    const bytes=await readFile(dest),pdf=await PDFDocument.load(bytes);
    assert.equal(pdf.getPageCount(),1);
    const {width,height}=pdf.getPage(0).getSize();
    assert.ok(Math.abs(width-595)<1&&Math.abs(height-842)<1);
    if(out)await writeFile(path.join(out,engine+'-'+key+'.pdf'),bytes);
    pdfs.push(bytes);
  };
  await save('questions');await hide();
  await click('[data-ox-key]');await el(overlay+' canvas').waitFor();
  await save('answers');assert.notDeepEqual(pdfs[0],pdfs[1]);await hide();
  step='separate score';
  await click('[data-ox-grade] summary');await click('.ox-numbers button');await click('[data-ox-finish]');
  await el('.ox-record small').filter({hasText:'2 / 3 정답'}).waitFor();
  await click('[data-ox-shelf]');await click('[data-ox-filter=repeat]');
  assert.equal(await el('.ox-items input').count(),1);
  await close();
  step='restore';
  page.once('dialog',async d=>{assert.match(d.message(),/복원하여 현재 자료를 교체/);await d.accept()});
  const result=await page.evaluate(async()=>{
    const {state,change}=await import('/proof-src/db.js');
    const {validate,initial}=await import('/proof-src/model.js');
    const {transferPackage,restore}=await import('/proof-src/backup.js');
    // Simulate the downloaded ZIP. WebKit can invalidate IDB-backed object slices when the test clears storage.
    const archive=await transferPackage();
    const blob=new File([await archive.blob.arrayBuffer()],'backup.zip',{type:'application/zip'});
    await change(()=>initial(),[],true);
    if(await restore(blob)===false)throw Error('복원 실패');
    await restore(blob,{interactive:false,merge:true});
    const s=await state();validate(s);
    return [s.sessions.length,s.sessions[0].grading.wrong,s.oxPapers[0].wrong,s.oxMarks.length,Object.keys(s.studyGuides||{}).length];
  });
  assert.deepEqual(result,[1,[2,3],[1],2,books?4:0]);
  if(books){
    await page.reload();await nav(4);await click('.guide-setting summary');
    assert.equal(await el('.guide-volume button').count(),4);
    await shot('settings');
    await page.setViewportSize({width:834,height:1194});
    for(const [name,count] of [['국어',24],['영어',24],['행정학',68]]){
      await click('[data-browse="'+name+'"]');
      await el(overlay+' canvas').waitFor();
      assert.equal(await el(overlay+' output').innerText(),'1 / '+count);
      await hide();
    }
    step='review summary, keyboard and back';
    await page.evaluate(async()=>{
      const {state}=await import('/proof-src/db.js');
      const {reviewSheet}=await import('/proof-src/practice-review-ui.js');
      await reviewSheet(await state(),{refs:[{doc:'demo',number:1},{doc:'demo',number:2}]},{wrong:[1],uncertain:[2]});
    });
    await el('#modal [data-review-guides]').waitFor();
    await click('[data-review-filter=flag]');
    await click('#modal [data-review-guides]');
    assert.equal(await el('.paper-list .guide-jump').count(),1);
    assert.equal(await el('.paper-list [data-guide="AL-68"]').count(),1);
    await hide();
    await click('[data-review-filter=both]');
    // Retain the selected flag when widening the filter. Explicitly move
    // to the first marked question before checking nested reader keys.
    assert.equal(await el('[data-review-number]').inputValue(),'2');
    await click('#mock-answers [data-to="1"]');
    await click('#modal [data-review-guides]');
    assert.equal(await el('.paper-list .guide-jump').count(),2);
    await click('.paper-list [data-guide="AL-68"]');
    await el(overlay+' canvas').waitFor();await page.keyboard.press('ArrowRight');
    await el(overlay+' canvas[aria-label="58쪽"]').waitFor();
    assert.match(await el('.review-paging [role=status]').innerText(),/1 \/ 2/);
    await page.keyboard.press('Escape');await el(overlay+' canvas').waitFor({state:'detached'});
    await hide();
    await page.keyboard.press('ArrowRight');await el('.review-paging [role=status]').filter({hasText:'2 / 2'}).waitFor();
    await shot('review');await close();
  }
  assert.deepEqual(errors,[]);
  console.log(engine+' · paper study OK',result);
}catch(error){
  console.log('phase',step,(await el('#modal[open],dialog.paper-layer[open]').allInnerTexts()).join(' ').slice(-380));
  await shot('failure');throw error;
}finally{await browser.close();server.close()}
