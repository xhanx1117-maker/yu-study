import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {chromium,webkit} from 'playwright';

const engine=process.env.YU_TEST_ENGINE==='webkit'?webkit:chromium;
const executablePath=engine===chromium?process.env.YU_BROWSER:undefined;
const skip=!executablePath&&!existsSync(engine.executablePath())&&'Local browser required';
const origin='https://daily-test.invalid';
const html=readFileSync('index.html','utf8').replace('<script type="module" src="./src/app.js"></script>','');
const pdf=import.meta.resolve('pdfjs-dist/legacy/build/pdf.min.mjs'),pdfium=import.meta.resolve('@embedpdf/pdfium');
const assets=new Map([
  ['pdf.min.mjs',pdf],['pdf.worker.min.mjs',new URL('pdf.worker.min.mjs',pdf)],
  ['pdfium.js',new URL('index.browser.js',pdfium)],['pdfium.wasm',new URL('pdfium.wasm',pdfium)],
  ['ts-fsrs.mjs',import.meta.resolve('ts-fsrs')],['pdf-lib.min.js',import.meta.resolve('pdf-lib/dist/pdf-lib.min.js')]
]);

async function serve(route){
  const url=new URL(route.request().url()),path=url.pathname;
  if(url.origin!==origin)return route.abort();
  if(path==='/')return route.fulfill({body:html,contentType:'text/html;charset=utf-8'});
  if(path==='/src/ink-frames.js'||path==='/src/choice-positions.js')
    return route.fulfill({contentType:'text/javascript',body:'export const questionFrames=new Map(),printedPositions=new Map()'});
  if(/^\/src\/[\w-]+\.(css|js)$/.test(path))return route.fulfill({path:path.slice(1),contentType:path.endsWith('.js')?'text/javascript':'text/css'});
  if(path==='/pencil-map.json'||path==='/pencil-frame-map.json')
    return route.fulfill({json:path==='/pencil-map.json'?await route.request().frame().page().evaluate(()=>window.geometry):{}});
  if(path==='/vendor/print-font/400.css')return route.fulfill({contentType:'text/css',body:''});
  const asset=path.slice(8);
  if(/^standard_fonts\/[\w.-]+\.(pfb|ttf)$/.test(asset))return route.fulfill({path:fileURLToPath(new URL('../../'+asset,pdf))});
  if(assets.has(asset))return route.fulfill({path:fileURLToPath(assets.get(asset)),
    contentType:asset.endsWith('.wasm')?'application/wasm':'text/javascript'});
  if(path==='/brand-v32-96.png')return route.fulfill({path:'public/brand-v32-96.png'});
  return route.fulfill({status:404,body:''});
}

async function seed(){
  window.yuDevice={platform:'iPad',build:16};
  window.geometry={};
  window.tickets=[];
  window.webkit={messageHandlers:{yuPad:{postMessage:async m=>{if(m.action==='open')tickets.push(m.ticket);return 'ok'}}}};
  const db=await import('/src/db.js'),{initial,validate}=await import('/src/model.js');
  const {PDFDocument}=await (await import('/src/export.js')).loadLibrary();
  const archive=initial(),files=[];
  for(const [i,subject] of ['영어','행정학','행정법','국어'].entries()){
    const id='sample'+i,session='source'+i,date=new Date(Date.now()-[12,18,15,13][i]*86400000).toISOString();
    const doc=await PDFDocument.create(),boxes=[],wrong=[];
    for(let number=1;number<=20;number++){
      const line=(number-1)%4,page=1+Math.floor((number-1)/4);
      const sheet=line?doc.getPages().at(-1):doc.addPage([600,800]);
      sheet.drawText('Sample '+i+' question '+number,{x:40,y:753-line*180});
      for(let j=0;j<=4;j++){
        const x=60+76*j,y=96+line*180;
        boxes.push([number,j,page,x,y,16,16,600,800]);
        sheet.drawText(String(j),{x,y:800-y,size:12});
      }
      const q=id+'#'+number;
      archive.questions.push({id:q,doc:id,number,subject,theme:null,secondary:[],reviewed:true,status:'미복습',
        solution:{answer:'1'},text:number+'. Sample\n① A\n② B\n③ C\n④ D',
        regions:[{page,x:.05,y:(22+180*line)/800,w:.9,h:.17}]});
      if(number<=13){wrong.push(number);archive.events.push({id:session+'#'+number,session,number,q,doc:id,date})}
    }
    const file=new Blob([await doc.save()],{type:'application/pdf'}),hash=await db.hash(file);
    files.push([hash,file]);geometry[hash]=boxes;
    archive.documents.push({id,session,hash,title:'연습 '+subject,subject,count:20,type:'기출문제지',created:date,detected:{}});
    archive.sessions.push({id:session,doc:id,date,solvedAt:date,grading:{total:20,wrong,confirmed:true,updated:date,revision:'grade'+i}});
  }
  validate(archive);
  await db.transaction(['meta','files'],'readwrite',stores=>{
    stores.meta.put(archive,'archive');for(const [hash,file] of files)stores.files.put(file,hash);
  });
  window.ask=async(op,data={})=>{
    const reply=await window.yuStudyPadDispatch(tickets.at(-1),op,data);
    if(reply.startsWith('!:'))throw Error(reply);
    return reply==='ok'?reply:JSON.parse(reply);
  };
  window.readState=db.state;
  await import('/src/app.js');
}

// Let the app's own midnight timer run while the previous day's query is
// queued. The lock performs only reads on this test's isolated study log.
async function crossMidnight(){
  const {transaction}=await import('/src/db.js'),{studyDay}=await import('/src/study-events.js');
  const D=Date,today=studyDay(new D()),midnight=D.parse(today+'T00:00:00+09:00')+86400000;
  const race=window.dayRace={days:[today,studyDay(new D(midnight))],queries:[],done:0,stale:false};
  const getAll=IDBIndex.prototype.getAll;
  IDBIndex.prototype.getAll=function(range){
    const result=getAll.apply(this,arguments);
    if(this.objectStore.name==='studyLog'&&this.name==='day'){
      race.queries.push(range.lower);
      result.transaction.addEventListener('complete',()=>race.done++);
    }
    return result;
  };
  const metrics=document.querySelector('.today-metrics');
  new MutationObserver(()=>{
    if(race.queries.includes(race.days[1])&&metrics.querySelector('dd')?.textContent==='1')race.stale=true;
  }).observe(metrics,{childList:true,subtree:true});
  document.querySelector('#modal').addEventListener('close',()=>{
    const start=D.now();
    window.Date=class extends D{
      static now(){return midnight-145+D.now()-start}
      constructor(...args){super(...(args.length?args:[Date.now()]))}
    };
    transaction(['studyLog'],'readwrite',({studyLog},read)=>{
      function hold(){
        if(race.queries.length<2&&D.now()-start<1500)read(studyLog.get('absent'),hold);
        else race.overlap=race.queries.length===2&&race.done===0;
      }
      hold();
    });
  },{once:true,capture:true});
}

test('Home reflects the exact completed daily attempt when its result closes',{skip},async t=>{
  let directList;
  for(const kind of ['paper','resume','close','perfect','blank','switch','replace','leave','discard','resume-discard','midnight'])await t.test(kind,async t=>{
    const small=kind.startsWith('resume'),portrait=engine===webkit,errors=[];
    const discard=kind.endsWith('discard'),midnight=kind==='midnight',switched=discard||kind==='switch'||midnight;
    const ctx=await engine.launchPersistentContext('',{executablePath,hasTouch:true,isMobile:true,
      locale:'ko-KR',timezoneId:'Asia/Seoul',serviceWorkers:'block',reducedMotion:'reduce',
      viewport:small?{width:720,height:520}:portrait?{width:834,height:1194}:{width:1194,height:834},
      colorScheme:portrait?'dark':'light'});
    t.after(()=>ctx.close());
    await ctx.route('**/*',serve);
    const p=await ctx.newPage();
    p.setDefaultTimeout(8000);
    p.on('pageerror',e=>errors.push(e.message));
    t.after(()=>assert.deepEqual(errors,[]));
    await p.goto(origin);
    await p.evaluate(seed);
    const ready='#app:not([inert]) #home-daily';
    await p.waitForSelector(ready);
    const count=()=>p.locator('.today-metrics dd').first().textContent();
    assert.equal(await count(),'0');
    await p.tap('#daily-open');
    await p.tap('#daily-pencil');
    await p.waitForFunction(()=>tickets.length===1);
    const first=await p.evaluate(()=>ask('open'));
    assert.equal(first.sizes.length,10);
    if(small){
      await p.evaluate(async scope=>{
        await ask('mark',{scope,n:1,mark:{choice:1,blue:false,doubt:false}});
        await ask('leave',{scope,action:'close'});
      },first.scope);
      await p.waitForSelector(ready+' #daily-primary');
      await p.evaluate(()=>window.scrollTo(0,60));
      await p.tap('#daily-primary');
      await p.waitForFunction(()=>tickets.length===2);
      const resumed=await p.evaluate(()=>ask('open'));
      assert.equal(resumed.scope,first.scope);assert.equal(resumed.marks[1].choice,1);
    }
    const number=midnight?4:discard?2:small?7:1;
    const before=await p.evaluate(async({scope,kind,number})=>{
      const answers=Array(10).fill(1);
      if(kind!=='perfect')answers[number-1]=kind==='blank'?0:2;
      for(const [i,choice] of answers.entries())if(choice)await ask('mark',{scope,n:i+1,mark:{choice,blue:false,doubt:false}});
      const grade=await ask('grade',{scope,answers,confirmations:{}});
      const data=await readState(),w=data.worksheets.find(s=>s.attempts.some(a=>a.id===scope));
      const ref=w.refs[number-1],source=data.documents.find(d=>d.id===ref.doc);
      window.renders=0;
      window.dailyBefore=document.querySelector('#home-daily .daily-main');
      new MutationObserver(changes=>{
        for(const c of changes)for(const node of c.addedNodes)if(node.querySelector?.('#home-daily'))renders++;
      }).observe(document.querySelector('#app'),{childList:true});
      await ask('leave',{scope,action:kind==='close'?'close':'paper'});
      return {wrong:grade.wrong,source:source.session,subject:source.subject,number:ref.number,
        stored:JSON.stringify([data.worksheets,data.events]),omitted:!!w.attempts.at(-1).boardPicks[number].omitted};
    },{scope:first.scope,kind,number});
    assert.deepEqual(before.wrong,kind==='perfect'?[]:[number]);
    assert.equal(before.omitted,kind==='blank');
    let y,ink;
    const savedInk=()=>p.evaluate(async()=>JSON.stringify(await (await import('/src/db.js')).entries('pencil:1:')));
    if(kind!=='close'){
      await p.waitForSelector('#modal[open] #sheet-score');
      assert.equal(await p.locator('#sheet-attempt').inputValue(),first.scope);
      assert.match(await p.locator('#sheet-score').textContent(),kind==='perfect'?/10 \/ 10/:/9 \/ 10/);
      assert.equal(await p.evaluate(()=>renders),0);
      assert.equal(await p.evaluate(()=>dailyBefore.isConnected),true);
      if(kind==='blank'){
        assert.match(await p.locator('#sheet-score').textContent(),/미응답 1/);
        assert.equal(await p.locator('[data-omit]').isVisible(),true);
      }
      if(kind==='switch'||midnight){
        await p.selectOption('#sheet-attempt','new');
        await p.waitForFunction(()=>document.querySelector('#sheet-pencil')?.textContent==='필기 풀이');
        if(midnight)await p.evaluate(crossMidnight);
        await p.evaluate(()=>document.querySelector('#modal').addEventListener('close',()=>{
          document.querySelector('#home-history').focus({preventScroll:true});
        },{once:true}));
      }
      if(discard){
        ink=await savedInk();
        await p.tap('[data-sheet-review]');
        assert.equal(await p.locator('.review-pick').first().innerText(),'내 답 2번');
        await p.tap('#modal button[aria-label="닫기"]');
        assert.equal(await p.locator('#sheet-attempt').inputValue(),first.scope);
        await p.tap('[data-toggle-grid]');
        await p.waitForFunction(()=>document.querySelector('#sheet-attempt')?.value==='new');
        await p.tap('[data-serial="3"]');
        p.once('dialog',d=>d.dismiss());
        await p.tap('#modal button[aria-label="닫기"]');
        assert.equal(await p.locator('#modal[open] #sheet-attempt').inputValue(),'new');
        assert.equal(await p.evaluate(()=>renders),0);
        assert.equal(await p.evaluate(()=>dailyBefore.isConnected),true);
        p.once('dialog',d=>d.accept());
      }
      if(kind==='leave'){
        await p.evaluate(()=>{document.querySelector('#modal').close();document.querySelector('#home-next').click()});
        await p.waitForSelector('#app:not([inert]) #next-back');
        assert.equal(await p.evaluate(()=>renders),0);return;
      }
      if(kind==='replace'){
        await p.evaluate(async()=>{
          const {modal}=await import('/src/ui.js'),dialog=document.querySelector('#modal');
          const closed=new Promise(done=>dialog.addEventListener('close',()=>done(true),{once:true}));
          dialog.close();modal('<h2>다른 화면</h2>');
          await closed;
        });
        assert.equal(await p.locator('#modal[open] h2').textContent(),'다른 화면');
        assert.equal(await p.evaluate(()=>renders),0);return;
      }
      y=await p.evaluate(()=>scrollY);
      if(small)assert.ok(y>0);
      await p.tap('#modal button[aria-label="닫기"]');
    }
    await p.waitForSelector('dialog[open]',{state:'hidden'});
    if(midnight)await p.waitForFunction(()=>dayRace.done>=2);
    await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true)))));
    if(midnight){
      const race=await p.evaluate(()=>dayRace);
      assert.deepEqual(race.queries,race.days);
      assert.ok(race.overlap);
      assert.equal(race.stale,false);
      assert.deepEqual(await p.locator('.today-metrics dd').allTextContents(),['0','0']);
      t.diagnostic('자정 전후 통계 조회 겹침 · 익일 0/0 · '+await p.locator('#home-daily .daily-main strong').textContent());
      assert.equal(await p.locator('#home-queue [data-queue-open]').count(),0);
    }
    if(switched){
      assert.equal(await p.evaluate(()=>renders),0);
      await p.waitForFunction(()=>document.querySelector('#home-queue').hidden);
      assert.equal(await p.locator('#home-queue [data-queue-open]').count(),0);
      assert.equal(await p.locator('#home-daily .daily-main strong').textContent(),'오늘의 복습 10문항');
      if(discard)assert.equal(await savedInk(),ink);
    }else await p.waitForFunction(()=>renders>0);
    await p.waitForSelector(ready);
    assert.equal(await p.evaluate(()=>renders),switched?0:1);
    assert.equal(await count(),['perfect','blank','midnight'].includes(kind)?'0':'1');
    assert.equal(await p.evaluate(async()=>{const d=await readState();return JSON.stringify([d.worksheets,d.events])}),before.stored);
    if(kind!=='close'){
      assert.equal(await p.evaluate(()=>scrollY),y);
      if(kind==='switch'||midnight)assert.equal(await p.evaluate(()=>document.activeElement.id),'home-history');
      else assert.equal(await p.evaluate(()=>document.activeElement.matches('#home-daily .daily-main')),true);
    }
    if(kind==='perfect'||kind==='blank')return;
    if(kind==='paper')directList=await p.locator('.recent-wrong').innerHTML();
    if(kind==='switch'&&directList)assert.equal(await p.locator('.recent-wrong').innerHTML(),directList);
    const recent=p.locator('[data-home-wrong="0"]').first();
    assert.ok((await recent.textContent()).includes(before.subject));
    await recent.tap();
    await p.waitForSelector('#app:not([inert]) #sessions');
    assert.equal(await p.locator('#sessions').inputValue(),before.source);
    assert.equal(await p.locator('#rn').inputValue(),String(before.number));
    assert.equal(await p.locator('#pg').inputValue(),String(Math.ceil(before.number/4)));
    t.diagnostic('원문 회차 '+before.source+' · '+before.subject+' '+before.number+'번 · 복귀 스크롤 '+(y??'기본'));
  });
});
