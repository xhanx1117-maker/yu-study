import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {mkdir,mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {testServer} from './test-server.mjs';

const require=createRequire(import.meta.url);
const {chromium,webkit}=require('playwright'),{PDFDocument}=require('pdf-lib');
const kit=process.env.YU_TEST_ENGINE==='webkit';
const server=testServer({sourceModules:true});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base='http://127.0.0.1:'+server.address().port;
const profile=await mkdtemp(join(tmpdir(),'yu-actions-test-'));
let context,page;
const errors=[];
const screenshots=process.env.YU_STUDY_SCREENS;
async function shot(name,all=false){
  if(!screenshots)return;
  await mkdir(screenshots,{recursive:true});
  const original=page.viewportSize();
  for(const [label,width,height] of all?[['pad',820,1180],['wide',1194,834],['mini',768,1024],['phone',390,844]]:[['pad',original.width,original.height]]){
    await page.setViewportSize({width,height});
    await page.evaluate(async()=>{await Promise.allSettled(document.querySelector('#app').getAnimations().map(a=>a.finished));await new Promise(requestAnimationFrame)});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),name+' overflow '+label);
    await page.screenshot({path:join(screenshots,name+'-'+label+'.png')});
  }
  await page.setViewportSize(original);
}
async function seed(){
  const data=[];
  for(let i=0;i<20;i++){
    const pdf=await PDFDocument.create();
    for(let n=0;n<5;n++){
      const sheet=pdf.addPage([595,842]);
      for(let j=0;j<4;j++){
        sheet.drawText((n*4+j+1)+'. Practice question #'+i+' which answer is correct?',{x:34,y:785-j*200,size:14});
        for(let k=0;k<4;k++)sheet.drawText((k+1)+') Example '+(k+1),{x:52,y:757-j*200-k*28,size:13});
      }
    }
    data.push([...await pdf.save()]);
  }
  await page.goto(base+'/seed.html');
  await page.evaluate(async data=>{
    const {initial,validate}=await import('/proof-src/model.js');
    const {change,hash}=await import('/proof-src/db.js');
    const {saveGrade}=await import('/proof-src/paper-grading.js');
    const db=initial(),files=[];
    const past=days=>new Date(Date.now()-days*86400000).toISOString();
    const names=['행정법','행정학','국어','영어'];
    const topics=[['행정규칙','행정행위','행정심판'],['예산결정이론','조직론','행정통제'],['전제 보충','논증','독해'],['빈칸 추론','어휘','문법']];
    for(const [i,subject] of names.entries()){
      const themes=topics[i].map((title,k)=>({id:'theme-'+i+'-'+k,title,number:String(k+1)}));
      db.books.push({id:'book-'+i,subject,title:subject+' 교재',themes});
      for(let j=0;j<5;j++){
        const blob=new Blob([new Uint8Array(data[i*5+j])],{type:'application/pdf'});
        const digest=await hash(blob),id='paper-'+i+'-'+j,session='trial-'+i+'-'+j;
        files.push([digest,blob]);
        const year=String(2022+j),grade=i===1&&j===1?'7급':'9급',exam=j%2?'지방직':'국가직';
        const title=year+' '+exam+' '+grade+' '+subject;
        const date=past(j===0?10:2);
        const doc={id,subject,year,heldYear:year,exam,grade,form:'가',title,filename:title+'.pdf',type:'기출문제지',count:20,
          hash:digest,size:blob.size,created:past(14),tags:[],scanned:true,session,detected:{}};
        db.documents.push(doc);
        db.sessions.push({id:session,doc:id,date,...(j<2?{solvedAt:date}:{})});
        for(let number=1;number<=20;number++){
          const regions=[{x:.04,y:.035+(number-1)%4*.2375,w:.9,h:.212,page:1+Math.floor((number-1)/4)}];
          const text=number+'. 가상의 연습 문제 '+i+' '+j+' '+number+' 옳은 것을 고르시오. ① 가 ② 나 ③ 다 ④ 라';
          doc.detected[number]={regions,text};
          db.questions.push({id:id+'#'+number,doc:id,number,text,regions,theme:themes[number<=8?0:number<=15?1:2].id,
            secondary:[],status:'미복습',solution:{answer:'2'}});
        }
        if(j<2){
          const wrong=[[[1,2,3,4],[1,2,3]],[[1,2],[1,2,3,4,5,6]],[[1],[3,4]],[[3],[1]]][i][j];
          const samples=Array.from({length:20},(_,k)=>[k+1,{seconds:k===14?168:44+i*6+k,quality:'focus',choice:wrong.includes(k+1)?3:2,doubt:k===9}]);
          const pace={v:1,seconds:samples.reduce((n,[,v])=>n+v.seconds,0),items:Object.fromEntries(samples)};
          const g=saveGrade(db,doc,session,wrong,{finish:true,uncertain:[10],pace});
          g.updated=date;
        }
      }
    }
    validate(db);
    await change(()=>db,files,true);
  },data);
}
try{
  context=await (kit?webkit:chromium).launchPersistentContext(profile,{headless:true,viewport:{width:820,height:1180},
    hasTouch:true,serviceWorkers:'block',...(!kit&&process.env.YU_BROWSER?{executablePath:process.env.YU_BROWSER}:{})});
  await context.route(url=>url.protocol.startsWith('http')&&url.origin!==base,r=>r.abort());
  page=await context.newPage();
  page.on('pageerror',e=>errors.push(String(e)));
  page.on('dialog',d=>d.accept());
  page.setDefaultTimeout(7500);
  const el=s=>page.locator(s),click=s=>el(s).first().click();
  const state=()=>page.evaluate(async()=>{const s=await (await import('/proof-src/db.js')).state();(await import('/proof-src/model.js')).validate(s);
    return {events:s.events.length,sessions:s.sessions.map(a=>a.grading?.wrong),modes:s.studyModes||[],sheets:s.worksheets||[]}});
  await seed();
  await page.goto(base+'/yu-study/');
  await el('#home-weak').waitFor();await shot('home',true);
  assert.equal(await el('#home-bank,#home-query,#home-search,.home-shelf,[data-sub]').count(),0);
  const center=await el('#home-next').boundingBox();
  assert.ok(Math.abs(center.x+center.width/2-410)<12);
  await click('#home-mock');await el('#app').getByText(/실전 동형/).first().waitFor();await shot('mock',true);
  assert.equal(await el('#mock-n,#mock-mix,select[name=per],[data-workspace="collection"]').count(),0);
  assert.doesNotMatch(await el('#app').innerText(),/테마별 모음|문항 수 지정/);
  await click('#brand-home');await click('#home-weak');
  const start='.action-first [data-start-drill]';
  await el(start).waitFor();await shot('actions',true);
  assert.match(await el('.action-first').innerText(),/행정법/);
  assert.equal(await el('#diag-more').getAttribute('open'),null);
  await el('[data-budget]').selectOption('10');
  assert.ok(parseInt((await el('.action-intro').innerText()).match(/약 (\d+)분/)[1])<=10);
  await el('[data-budget]').selectOption('30');
  await click('.action-first summary');await shot('proof');await click('.action-first summary');
  const before=await state();
  await click('#diag-rounds');await el('[data-round-query]').fill('7급');
  const trial=el('select[data-trial]');
  assert.equal(await trial.count(),1);
  await trial.selectOption('off');await click('[data-save-rounds]');await trial.waitFor({state:'hidden'});
  await el(start).waitFor();
  const off=await state();
  assert.equal(off.modes[0].mode,'off');
  assert.deepEqual({...off,modes:[]},before);
  await click('#diag-rounds');await el('[data-off-only]').check();await trial.selectOption('normal');
  await click('[data-save-rounds]');await trial.waitFor({state:'hidden'});await el(start).waitFor();
  assert.deepEqual({...await state(),modes:[]},before);
  await click(start);await el('.study-drill [data-pick="1"]').waitFor();await shot('drill');
  await click('.study-drill [data-pick="1"]');await click('.study-drill [data-next]');await click('.study-drill [data-save]');
  await el('[data-resume-drill]').waitFor();
  await page.reload();await click('#home-weak');await click('[data-resume-drill]');
  await el('.study-drill [data-serial]').waitFor();
  assert.equal(await el('.study-drill [data-serial]').inputValue(),'1');
  await click('.study-drill [data-prev]');
  assert.equal(await el('.study-drill [data-pick="1"]').getAttribute('aria-pressed'),'true');
  const n=await el('.study-drill [data-serial] option').count();
  for(let i=1;i<n;i++){
    await click('.study-drill [data-next]');
    if(i===1)await click('.study-drill [data-doubt]');
    await click('.study-drill [data-pick="2"]');
  }
  await click('.study-drill [data-grade]');await click('.study-drill [data-submit]');
  await el('[data-drill-next]').waitFor();await shot('graded');
  const after=await state(),a=after.sheets.at(-1).attempts.at(-1);
  assert.deepEqual(a.wrong,[1]);assert.deepEqual(a.uncertain,[2]);assert.equal(a.pace.items[1].choice,1);
  assert.equal(a.pace.items[2].doubt,true);assert.equal(after.events,before.events+1);
  await click('[data-drill-next]');await el('.plan-note').filter({hasText:'오늘 완료'}).waitFor();await el(start).waitFor();await shot('updated');
  assert.equal(await el('[data-resume-drill]').count(),0);
  assert.match(await el('.plan-note').innerText(),/오늘 완료/);
  await click('.score-context>summary');
  await el('.score-context .study-insights table').waitFor();
  await click('#diag-more>summary');await click('#study-sweep>summary');
  await el('[data-sweep="subject"]').selectOption('행정법');
  await el('[data-sweep="period"]').selectOption('all');
  assert.equal(await el('.sweep-stats dd').nth(0).innerText(),String(40+after.sheets[0].refs.filter(r=>!['paper-0-0','paper-0-1'].includes(r.doc)).length));
  await click('.sweep-manage>summary');
  await el('[data-sitting]').first().check();await click('[data-policy=solved]');
  await el('.sitting-row').first().getByText('과거 풀이',{exact:true}).waitFor();
  await el('[data-sitting]').first().check();await click('[data-policy=available]');
  await el('.sitting-row').first().getByText('과거 풀이',{exact:true}).waitFor({state:'hidden'});
  assert.equal((await state()).events,after.events);
  await click('[data-sweep-run=new]');await el('.study-drill [data-pick="2"]').waitFor();await click('.study-drill [data-save]');
  await el('#study-sweep').waitFor();
  await click('#brand-home');await click('#home-next');await el('#next-results article').first().waitFor();
  const pickedSubject=()=>el('[data-next-subject][aria-pressed=true]').getAttribute('data-next-subject');
  const firstSubject=await pickedSubject();
  await shot('next',true);
  assert.equal(await el('[data-revisit="review"]').count(),1);
  await click('[data-start-revisit]');
  await el('.study-drill [data-serial]').waitFor();
  const scheduled=await el('.study-drill [data-serial] option').count();
  assert.ok(scheduled>0&&scheduled<=8);
  for(let i=0;i<scheduled;i++){
    if(i)await click('.study-drill [data-next]');
    await click('.study-drill [data-pick="2"]');
  }
  await click('.study-drill [data-grade]');await click('.study-drill [data-submit]');await click('[data-drill-next]');
  await el('[data-next-subject="'+firstSubject+'"][aria-pressed=true]').waitFor({state:'hidden'});
  await el('#next-results article').first().waitFor();
  assert.notEqual(await pickedSubject(),firstSubject);
  const reviewed=await state();
  assert.equal(reviewed.sheets.length,2);
  assert.deepEqual(reviewed.sheets.at(-1).attempts.at(-1).wrong,[]);
  await click('[data-next-subject="'+firstSubject+'"]');
  await el('#next-results [data-next-mode]').waitFor();
  assert.equal(await el('[data-revisit]').count(),0);
  await shot('next-fresh',true);
  await el('[data-next-mode]').selectOption('weak');
  await click('#next-results [data-quick-run]');await click('.study-drill [data-pick="2"]');
  await click('.study-drill [data-grade]');await click('.study-drill [data-submit]');await click('[data-drill-next]');
  await el('#next-results article').first().waitFor();
  assert.equal((await state()).sheets.length,3);
  const earlier=await page.evaluate(async()=>{
    const {change}=await import('/proof-src/db.js');
    const ago=new Date(Date.now()-60*86400000).toISOString();
    let name;
    await change(s=>{
      const used=new Set(s.worksheets.flatMap(w=>w.refs.map(r=>r.doc)));
      const a=s.sessions.find(a=>['trial-2-0','trial-3-0'].includes(a.id)&&!used.has(a.doc));
      name=s.documents.find(d=>d.id===a.doc).subject;
      a.date=a.solvedAt=a.grading.updated=ago;
      for(const e of s.events.filter(e=>e.session===a.id))e.date=ago;
    });
    return name;
  });
  await page.goto(base+'/yu-study/');await click('#home-next');
  await el('#next-results article').first().waitFor();
  await click('[data-next-subject="'+earlier+'"]');await el('#next-results article').first().waitFor();
  for(let i=0;i<5&&!await el('[data-revisit="retake"]').count();i++){
    await click('[data-swap]');await el('#next-results>div:not([inert]) [data-swap]').waitFor();
  }
  await el('[data-revisit="retake"]').waitFor();
  await shot('next-retake',true);
  const past=await state();
  await click('[data-start-revisit]');await el('#sessions option').nth(1).waitFor({state:'attached'});
  const retaken=await state();
  assert.deepEqual(retaken.sessions.slice(0,-1),past.sessions);
  assert.equal(retaken.sessions.length,past.sessions.length+1);
  await click('#view-back');await el('#next-results article').first().waitFor();
  // Exercise the exact ticket/grade/close protocol that the iPad board uses.
  // The previous empty attempt should be resumed, not duplicated or reset.
  await page.addInitScript(()=>{
    Object.defineProperty(window,'yuDevice',{value:{platform:'iPad',version:'1.2.0',build:'8'}});
    if(!window.webkit)Object.defineProperty(window,'webkit',{value:{}});
    Object.defineProperty(window.webkit,'messageHandlers',{value:{yuPad:{postMessage:async m=>{
      if(m.action==='open')window.padTicket=m.ticket;
      return 'ok';
    }}}});
  });
  await page.goto(base+'/yu-study/');await click('[data-menu="4"]');
  await page.getByText('iPad 1.2.0 (8)',{exact:false}).first().waitFor();
  await click('#brand-home');await click('#home-next');
  await el('#next-results article').first().waitFor();
  await click('[data-next-subject="'+earlier+'"]');await el('#next-results article').first().waitFor();
  for(let i=0;i<5&&!await el('[data-revisit="retake"]').count();i++){
    await click('[data-swap]');await el('#next-results>div:not([inert]) [data-swap]').waitFor();
  }
  await click('[data-revisit="retake"] [data-start-revisit]');
  await page.waitForFunction(()=>!!window.padTicket);
  const play=(exit='close')=>page.evaluate(async exit=>{
    const ticket=window.padTicket;
    window.padTicket=null;
    const request=async(op,data={})=>{
      const result=await window.yuStudyPadDispatch(ticket,op,data);
      if(result.startsWith('!:'))throw Error(op+' '+result);
      return result;
    };
    const {scope,sizes,locked,marks}=JSON.parse(await request('open'));
    if(locked||Object.keys(marks).length)throw Error('Expected a clean editable attempt');
    const answers=sizes.map((_,i)=>i?2:1);
    for(const [i,choice] of answers.entries()){
      await request('mark',{scope,n:i+1,mark:{choice,doubt:i===1}});
    }
    const result=JSON.parse(await request('grade',{scope,answers,confirmations:{},minutes:0}));
    const trigger=document.querySelector('#pencil-toggle'),pg=document.querySelector('#pg')?.value;
    await request('leave',{action:exit});
    if(exit==='paper'&&(!trigger?.isConnected||document.querySelector('#sessions')?.value!==scope||
       !pg||document.querySelector('#pg')?.value!==pg||document.querySelector('#home-next'))){
      throw Error('The × must dismiss only the sheet, keeping the paper, attempt and page');
    }
    return {wrong:result.wrong,pending:result.pending,scope};
  },exit);
  const retry=await play('paper');
  assert.deepEqual(retry.wrong,[1]);
  await click('#pencil-toggle');
  await page.waitForFunction(()=>!!window.padTicket);
  const reopened=await page.evaluate(async()=>{
    const ticket=window.padTicket;window.padTicket=null;
    const {scope,graded,marks}=JSON.parse(await window.yuStudyPadDispatch(ticket,'open'));
    await window.yuStudyPadDispatch(ticket,'leave',{action:'paper'});
    return {scope,graded,selected:document.querySelector('#sessions')?.value,choice:marks[1].choice};
  });
  assert.deepEqual(reopened,{scope:retry.scope,graded:true,selected:retry.scope,choice:1});
  await click('#view-back');
  await el('#next-results article').first().waitFor();
  assert.notEqual(await pickedSubject(),earlier);
  const closed=await state();
  assert.deepEqual(closed.sessions.slice(0,-1),past.sessions);
  assert.deepEqual(closed.sessions.at(-1),[1]);
  assert.equal(closed.sessions.length,retaken.sessions.length);
  await el('[data-next-mode]').selectOption('weak');await click('#next-results [data-open]');
  await page.waitForFunction(()=>!!window.padTicket);
  const first=await play();
  assert.notEqual(first.scope,retry.scope);
  assert.deepEqual(first.wrong,[1]);
  await el('#next-results article').first().waitFor();
  assert.equal((await state()).events,closed.events+1);
  assert.deepEqual(errors,[]);
  console.log('Passed study actions and next paper drills in '+(kit?'WebKit':'Chromium'));
}catch(error){
  if(page)console.error(errors,(await page.locator('body').innerText().catch(()=>'')).slice(-650));
  throw error;
}finally{
  if(context)await context.close();server.close();
  await rm(profile,{recursive:true,force:true,maxRetries:3});
}
