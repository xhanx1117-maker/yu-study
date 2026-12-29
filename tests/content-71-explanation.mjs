import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {existsSync} from 'node:fs';
import {confirmedWorksheetKeys} from '../src/worksheet-confirmed-keys.js';

const require=createRequire(import.meta.url);
const {chromium,webkit}=require('playwright');
const {PDFDocument}=require('pdf-lib');
const engine=process.env.YU_TEST_ENGINE==='webkit'?webkit:chromium;
const executablePath=engine===chromium?process.env.YU_BROWSER:undefined;
const skip=!executablePath&&!existsSync(engine.executablePath())&&'Local browser required';

function example(split=true){
  const doc={id:'en',subject:'영어',hash:'a'.repeat(64),count:20};
  const refs=Array.from({length:20},(_,i)=>({doc:i<10?'ko':'en',number:i%10+1}));
  refs[10]={doc:'en',number:17,occurrence:'original'};
  const item={serial:11,subject:'영어',number:1,mark:'오답',ref:{...refs[10]}};
  const row={serial:11,doc:{...doc},number:17,answer:{},notes:[]};
  const attempt={id:'r',revision:'committed',board:true,confirmed:true,wrong:[11],details:{11:{choice:2}},
    boardPicks:{11:{choice:2,keys:[3],doubt:false}},...(split?{gradedSubject:'영어'}:{})};
  const hash='c'.repeat(64),local=split?1:11;
  const sheet={id:'w',refs,numbering:'subjects-3-v1',hash,inkPaper:{hash,layout:{sizes:Array(20).fill(4)}},
    attempts:[structuredClone(attempt)]};
  const live={documents:[doc],worksheets:[structuredClone(sheet)]};
  const record={attempt:'r',hash,number:0,page:0,parents:[],updated:new Date().toISOString(),revision:'record',
    grade:'committed',count:split?10:20,manual:[local],marks:{[local]:{choice:2}},keys:{[local]:[3]},
    firstPicks:{v:1,owner:'w',subject:split?'영어':'',first:{[local]:2}}};
  return {sheet,attempt,item,row,live,record};
}
const confirmed=({sheet,attempt,item,row,live,record})=>confirmedWorksheetKeys(sheet,attempt,item,row,live,record);

test('인쇄 11번, 영어 1번, 원문 17번과 회차 확인 답의 근거를 각각 대조한다',()=>{
  for(const split of [true,false]){
    const sample=example(split),before=structuredClone(sample);
    assert.deepEqual(confirmed(sample),[3]);
    assert.deepEqual(sample,before);
  }
  const cases={
    ungraded:x=>x.attempt.confirmed=false,round:x=>x.record.attempt='other',
    paper:x=>x.sheet.id='other',paperHash:x=>x.sheet.hash='e'.repeat(64),
    pdf:x=>x.record.hash='e'.repeat(64),scope:x=>x.record.firstPicks.subject='국어',
    owner:x=>x.record.firstPicks.owner='other',subject:x=>x.item.subject='국어',
    id:x=>x.row.doc.id='ko',source:x=>x.row.doc.hash='d'.repeat(64),deleted:x=>x.row.doc.deleted=true,
    copy:x=>x.row.question={doc:'copy',number:17},
    sourceNumber:x=>x.row.number=1,serial:x=>x.row.serial=1,position:x=>x.item.number=11,
    occurrence:x=>x.item.ref.occurrence='repeat',changed:x=>x.live.worksheets[0].refs[10].number=2,
    unrelated:x=>x.live.worksheets[0].attempts[0].gradedSubject='국어',
    expired:x=>x.live.worksheets[0].attempts[0].revision='new',grade:x=>x.record.grade='old',
    manual:x=>delete x.record.manual,otherSlot:x=>x.record.manual=[2],count:x=>x.record.count=20,
    choice:x=>x.record.marks[1].choice=1,missing:x=>delete x.attempt.details[11],
    different:x=>x.live.worksheets[0].attempts[0].details[11].choice=1,
    omitted:x=>x.attempt.boardPicks[11].omitted=true,keys:x=>x.record.keys[1]=[1],
    stale:x=>x.attempt.boardPicks[11].choice=1,range:x=>x.record.keys[1]=[5],
    registered:x=>x.row.answer={answer:'4',status:'사용자 입력'},
    conflict:x=>x.row.answer={status:'검토 필요'},warning:x=>x.row.warning='연결 확인 필요',
    notes:x=>x.row.notes=[{answer:'1'},{answer:'2'}],changedFlag:x=>x.item.mark='△',
    ambiguous:x=>{
      delete x.record.firstPicks;
      x.live.worksheets.push({...x.live.worksheets[0],id:'another'});
    }
  };
  for(const [name,change] of Object.entries(cases)){
    const sample=example();
    change(sample);
    assert.equal(confirmed(sample),undefined,name);
  }
});

test('직접 확인한 복수 답과 △ 표시는 답안 행과 확정된 내 답이 모두 맞을 때만 허용한다',()=>{
  const sample=example();
  sample.item.mark='△';
  sample.record.keys[1]=[2,4];
  sample.record.marks[1].doubt=true;
  for(const a of [sample.attempt,sample.live.worksheets[0].attempts[0]]){
    a.wrong=[];a.uncertain=[11];a.boardPicks[11]={choice:2,keys:[2,4],doubt:true};
  }
  assert.deepEqual(confirmed(sample),[2,4]);
  sample.record.marks[1].doubt=false;
  assert.equal(confirmed(sample),undefined);
});

// The native host only accepts the ticket. Mark, grade, save and leave use
// the application's dispatcher and an isolated database, just like the reader.
async function setup(t,language){
  const browser=await engine.launchPersistentContext('',{executablePath,locale:'ko-KR',serviceWorkers:'block',
    hasTouch:true,viewport:{width:1000,height:1100},reducedMotion:'reduce'});
  t.after(()=>browser.close());
  const page=await browser.newPage(),errors=[];
  page.setDefaultTimeout(6000);
  page.on('pageerror',e=>errors.push(e.message));
  t.after(()=>assert.deepEqual(errors,[]));
  const host='http://127.0.0.1:49371';
  await page.route('**/*',r=>{
    const {origin,pathname}=new URL(r.request().url());
    if(origin!==host)return r.abort();
    if(pathname==='/')return r.fulfill({path:'index.html'});
    if(pathname==='/src/app.js')return r.fulfill({contentType:'application/javascript',body:''});
    if(/^\/src\/[a-z0-9-]+\.(js|css)$/.test(pathname))return r.fulfill({path:pathname.slice(1)});
    return r.abort();
  });
  await page.goto(host);
  const pdf=await PDFDocument.create();
  for(const label of ['A','B'])pdf.addPage().drawText('Synthetic '+label);
  await page.evaluate(async({language,bytes})=>{
    window.yuDevice={platform:'iPad',build:15};
    window.webkit={messageHandlers:{yuPad:{postMessage:async m=>{if(m.action==='open')window.ticket=m.ticket}}}};
    const {initial}=await import('/src/model.js');
    const {state,entries,putMeta}=await import('/src/db.js');
    const {storeWorksheet,openSheet}=await import('/src/worksheet-ui.js');
    const s=initial(),refs=[];
    const names=language?['국어','영어']:['행정법','행정학'];
    for(const [i,subject] of names.entries()){
      const id='doc'+i,theme=i?'PA-001':'AL-01';
      s.documents.push({id,subject,count:10,title:'합성 '+subject,type:'시험지',hash:(i?'b':'a').repeat(64)});
      if(!language)s.books.push({id:'book'+i,title:'합성 교재',subject,
        themes:[{id:theme,number:i?'001':'01',title:'연결 확인'}]});
      for(let number=1;number<=10;number++){
        refs.push({doc:id,number});
        const answer=language&&i&&number===1?'':String(i+1);
        s.questions.push({id:id+'#'+number,doc:id,subject,number,solution:{answer,text:subject+' 해설 '+number},
          text:subject+' 발문 '+number+'\n① A\n② B\n③ C\n④ D',...(!language?{theme}:{})});
      }
    }
    await putMeta('archive',s);
    const file=new Blob([Uint8Array.from(bytes)],{type:'application/pdf'});
    const layout={version:1,pages:2,sizes:refs.map(()=>4),targets:[],zones:refs.map((_,i)=>({
      n:i+1,page:i<10?1:2,x:.1,y:.05+(i%10)*.09,w:.7,h:.08}))};
    const id=await storeWorksheet('합성 연습',file,refs,undefined,false,language?'subjects-3-v1':'admin-pair-v1',false,layout);
    window.snapshot=async()=>[await state(),await entries('pencil:1:')];
    window.ask=async(op,data={})=>{
      const value=await window.yuStudyPadDispatch(window.ticket,op,data);
      if(value.startsWith('!:'))throw Error(value);
      return value==='ok'?value:JSON.parse(value);
    };
    await openSheet(id,undefined,undefined,undefined,language?'영어':undefined);
  },{language,bytes:[...await pdf.save()]});
  return page;
}

async function grade(page,manual){
  await page.evaluate(()=>{window.ticket=null});
  await page.locator('#sheet-pencil').click();
  await page.waitForFunction(()=>window.ticket);
  const result=await page.evaluate(async manual=>{
    const {scope,sizes}=await ask('open');
    const answers=sizes.map((_,i)=>manual?2:i%10===0?4:i<10?1:2);
    for(const [i,choice] of answers.entries())await ask('mark',{scope,n:i+1,mark:{choice}});
    let answer=await ask('grade',{scope,answers});
    const pending=answer.pending;
    if(manual)answer=await ask('grade',{scope,answers,confirmations:{1:[manual]}});
    await ask('review',{scope,n:1});
    const split=document.querySelector('.pad-reading .answer-badge')?.textContent;
    await ask('review-close',{scope});
    await ask('leave',{scope,action:'paper'});
    return {scope,pending,wrong:answer.wrong,split};
  },manual);
  assert.deepEqual(result.wrong,manual?[1]:[1,11]);
  if(manual)assert.deepEqual(result.pending,[1]);
  assert.equal(result.split,manual?'직접 확인한 답 '+manual+'번':'등록한 정답 1번');
  assert.equal(await page.inputValue('#sheet-attempt'),result.scope);
  assert.match(await page.textContent('#sheet-score'),/90점/);
  return result.scope;
}

const snapshot=page=>page.evaluate(()=>snapshot());
async function checkRow(page,subject,n,answer,pick){
  const view=page.locator('.mock-reading');
  await view.getByText(answer,{exact:true}).waitFor();
  assert.match(await view.locator('.review-problem').textContent(),new RegExp(subject+' 발문 '+n));
  assert.match(await view.locator('.review-solution').textContent(),new RegExp(subject+' 해설 '+n));
  if(pick)assert.equal(await view.locator('.review-pick').textContent(),'내 답 '+pick+'번');
  assert.equal(await view.locator('#mock-answers').getAttribute('aria-label'),subject+' 정답표');
}
async function closeReader(page,table=false){
  const back=page.locator('[data-review-back]');
  if(table)await back.click();
  await back.click();
  await page.locator('#sheet-reading').waitFor();
}

test('영어 단독 채점 후 두 입구와 모아보기는 해당 회차의 확인 답만 본문에 표시한다',{skip},async t=>{
  const page=await setup(t,true);
  const first=await grade(page,3);
  const before=await snapshot(page);
  assert.deepEqual(before[0].worksheets[0].attempts[0].wrong,[11]);
  assert.deepEqual(before[1].find(r=>r.attempt===first&&r.page===0).manual,[1]);
  for(const id of ['sheet-answer-table','sheet-reading']){
    const table=id==='sheet-answer-table';
    await page.locator('#'+id).click();
    const entry=page.locator('#mock-answers [data-to="11"]');
    if(table){
      await entry.waitFor();
      assert.equal(await page.locator('.review-solution .answer-badge').count(),0);
      await entry.click();
    }
    await checkRow(page,'영어',1,'이번 회차 확인 답 3번',2);
    assert.equal(await entry.locator('b').textContent(),'–');
    assert.equal(await page.locator('#mock-answers button').count(),10);
    assert.deepEqual(await page.locator('[data-review-number] option').evaluateAll(list=>list.map(o=>+o.value)),
      Array.from({length:10},(_,i)=>i+11));
    await page.locator('[data-review-next]').click();
    await checkRow(page,'영어',2,'등록한 정답 2번');
    // Leave question 1 again in the same task, before its lookup resolves.
    await page.evaluate(()=>{
      document.querySelector('[data-review-prev]').click();
      window.previousBadge=document.querySelector('.mock-reading .answer-badge');
      document.querySelector('[data-review-next]').click();
    });
    await checkRow(page,'영어',2,'등록한 정답 2번');
    assert.deepEqual(await page.evaluate(()=>[previousBadge.isConnected,previousBadge.textContent]),[false,'정답 미확보']);
    await closeReader(page,table);
  }
  await page.locator('[data-sheet-review]').click();
  await checkRow(page,'영어',1,'이번 회차 확인 답 3번',2);
  await closeReader(page);
  await page.locator('[data-grade-subject="국어"]').click();
  await page.locator('#sheet-reading').click();
  await checkRow(page,'국어',1,'등록한 정답 1번');
  assert.equal(await page.locator('.review-pick').count(),0);
  await closeReader(page);
  await page.locator('[data-grade-subject="영어"]').click();
  await page.waitForFunction(id=>document.querySelector('#sheet-attempt').value===id,first);
  assert.deepEqual(await snapshot(page),before);
  await page.selectOption('#sheet-attempt','new');
  await page.locator('[data-sheet-review]').waitFor({state:'detached'});
  await page.locator('#sheet-reading').click();
  await checkRow(page,'영어',1,'정답 미확보');
  await closeReader(page);
  await page.locator('[data-toggle-grid][aria-expanded=false]').click();
  await page.locator('[data-serial="11"]').click();
  await page.locator('[data-grade-mode="uncertain"]').click();
  await page.locator('[data-serial="12"]').click();
  await page.locator('#sheet-reading').click();
  await checkRow(page,'영어',1,'정답 미확보');
  assert.equal(await page.locator('#mock-answers [data-to="11"]').getAttribute('data-mark'),'오답');
  assert.equal(await page.locator('#mock-answers [data-to="12"]').getAttribute('data-mark'),'△');
  await closeReader(page);
  await page.locator('[data-serial="12"]').click();
  await page.locator('[data-grade-mode="wrong"]').click();
  await page.locator('[data-serial="11"]').click();
  assert.deepEqual(await snapshot(page),before);
  const second=await grade(page,4);
  assert.notEqual(first,second);
  const both=await snapshot(page);
  for(const [id,choice] of [[second,4],[first,3]]){
    if(id===first)await page.selectOption('#sheet-attempt',id);
    await page.locator('[data-sheet-review]').click();
    await checkRow(page,'영어',1,'이번 회차 확인 답 '+choice+'번',2);
    await closeReader(page);
  }
  assert.deepEqual(await snapshot(page),both);
});

test('행정법·행정학의 같은 번호는 과목별 등록 답, 노트 쪽수와 복귀 위치를 유지한다',{skip},async t=>{
  const page=await setup(t,false);
  await grade(page,0);
  const before=await snapshot(page);
  for(const route of ['#sheet-reading','#sheet-answer-table','[data-sheet-review]']){
    const table=route==='#sheet-answer-table',summary=route==='[data-sheet-review]';
    await page.locator(route).click();
    for(const [i,subject] of ['행정법','행정학'].entries()){
      if(i&&summary)await page.selectOption('[data-review-subject]',subject);
      if(i&&!summary)await page.locator('[data-read-subject="행정학"]').click();
      if(table)await page.locator('#mock-answers [data-to="'+(1+i*10)+'"]').click();
      const key='등록한 정답 '+(i+1)+'번';
      await checkRow(page,subject,1,key,4);
      const serials=Array.from({length:summary?1:10},(_,n)=>i*10+n+1);
      assert.deepEqual(await page.locator('#mock-answers button').evaluateAll(list=>list.map(b=>+b.dataset.to)),serials);
      assert.deepEqual(await page.locator('[data-review-number] option').evaluateAll(list=>list.map(o=>+o.value)),serials);
      const link=page.locator('.review-problem .guide-jump');
      assert.equal(await link.getAttribute('data-guide'),i?'PA-001':'AL-01');
      assert.ok((await link.textContent()).includes(i?'5쪽':'3쪽'));
      await link.click();
      await page.locator('.paper-layer .paper-close').click();
      await checkRow(page,subject,1,key,4);
      if(table)await page.locator('[data-review-back]').click();
    }
    await closeReader(page);
  }
  assert.deepEqual(await snapshot(page),before);
});
