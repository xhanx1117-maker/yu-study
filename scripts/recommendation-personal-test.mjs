import assert from 'node:assert/strict';
import {mkdir,readFile} from 'node:fs/promises';
import path from 'node:path';
import {chromium,webkit} from 'playwright';
import {PDFDocument} from 'pdf-lib';
import {fixturePaper} from './bulk-fixture.mjs';
import {testServer} from './test-server.mjs';

const engine=process.env.YU_TEST_ENGINE==='webkit'?webkit:chromium;
const server=testServer({sourceModules:true});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const url='http://127.0.0.1:'+server.address().port+'/yu-study/';
const folder=process.env.YU_NEXT_SCREENS;
let ctx;
try{
  ctx=await engine.launchPersistentContext('',{
    headless:true,serviceWorkers:'block',hasTouch:true,isMobile:true,colorScheme:'dark',
    viewport:{width:1194,height:834},acceptDownloads:true,
    ...(engine===chromium?{executablePath:process.env.YU_BROWSER}:{})
  });
  const page=await ctx.newPage(),errors=[];
  await page.clock.install({time:new Date('2026-12-15T05:00:00Z')});
  page.setDefaultTimeout(18000);
  page.on('pageerror',e=>errors.push(e.message));
  page.on('dialog',d=>d.accept());
  await ctx.route('**/*',route=>new URL(route.request().url()).origin===new URL(url).origin?route.continue():route.abort());
  const paper=await fixturePaper(20),sources=[];
  for(let i=0;i<9;i++){
    const pdf=await PDFDocument.load(paper);
    pdf.setTitle('Fictional practice paper '+i);
    sources.push([...await pdf.save()]);
  }
  await page.goto(url+'proof.html');
  await page.evaluate(async sources=>{
    localStorage.setItem('yu-study:appearance','system');
    const {change,digestBytes}=await import('/proof-src/db.js');
    const {studyDay}=await import('/proof-src/study-events.js');
    const {saveGrade}=await import('/proof-src/paper-grading.js');
    const subject='행정학',files=[];
    for(const bytes of sources){
      const a=new Uint8Array(bytes);
      files.push([await digestBytes(a),new Blob([a],{type:'application/pdf'})]);
    }
    await change(s=>{
      const names=['정책평가','주민참여예산제도','지방교부세와 국고보조금'];
      s.books=[{id:'book',title:'연습 교재',subject,themes:names.map((title,i)=>({id:'t'+i,number:i+21,title}))}];
      s.targetExam={name:'국가직 9급',day:studyDay(new Date(Date.now()+128*86400000))};
      for(const [i,[hash]] of files.entries()){
        const year=String(2026-i),id='sample-'+i,session='trial-'+i,created=new Date().toISOString(),title=year+' 국가직 9급 '+subject;
        const detected={};
        for(let n=1;n<=20;n++){
          const j=(n-1)%6;
          detected[n]={reviewed:true,regions:[{page:1+Math.floor((n-1)/6),x:j<3 ? .027 : .51,y:.065+j%3*.262,w:.45,h:.18}]};
        }
        const d={id,session,year,heldYear:year,exam:'국가직',grade:'9급',form:'가',hash,title,subject,filename:title+'.pdf',
          type:'기출문제지',count:20,detected,created,tags:[]};
        s.documents.push(d);
        s.sessions.push({id:session,doc:id,date:created});
      }
      const last=s.documents.at(-1);
      saveGrade(s,last,last.session,[1,2],{finish:true,uncertain:[3]});
      for(const [i,n,t] of [[8,1,0],[8,2,0],[8,3,1],[2,5,0],[2,7,1],[2,8,2],[3,5,2],[4,9,2]]){
        const doc=s.documents[i].id,id=doc+'#'+n;
        let q=s.questions.find(q=>q.id===id);
        if(!q){q={id,doc,number:n,secondary:[],status:'미복습',regions:[],memo:''};s.questions.push(q)}
        q.theme='t'+t;
      }
    },files);
  },sources);
  const el=s=>page.locator(s),tap=async s=>el(s).first().tap(),main='#next-results [data-pick="0"] ';
  const current=async()=>page.evaluate(async()=>await (await import('/proof-src/db.js')).state());
  const before=await current();
  async function capture(phase,width=1194,height=834){
    await page.setViewportSize({width,height});
    await page.evaluate(async()=>{
      await document.fonts.ready;
      await Promise.allSettled(document.getAnimations().filter(a=>a.effect?.getTiming().iterations!==Infinity).map(a=>a.finished));
      await new Promise(requestAnimationFrame);
    });
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    const controls=await el('article.next-card button:visible, article.next-card .paper-output-menu > summary:visible').evaluateAll(rows=>rows.map(b=>{
      const r=b.getBoundingClientRect();return [r.width,r.height,r.left,r.right,innerWidth,r.top,r.bottom];
    }));
    assert.ok(controls.length&&controls.every(([w,h,l,r,vp])=>w>=44&&h>=44&&l>=0&&r<=vp+1),JSON.stringify(controls));
    // Opening print controls must leave a gap between stacked touch targets.
    for(const [i,[,,left,right,,top,bottom]] of controls.entries()){
      for(const [,,l,r,,t,b] of controls.slice(i+1)){
        assert.ok(right<=l||r<=left||bottom+4<=t||b+4<=top,JSON.stringify(controls));
      }
    }
    if(folder){
      await mkdir(folder,{recursive:true});
      await page.screenshot({path:path.join(folder,phase+'.png')});
    }
  }
  await page.goto(url);
  await tap('#home-next');await tap('[data-next-subject="행정학"]');
  await el(main+'[data-quick-run]').waitFor();
  const printMenu=main+'.paper-output-menu summary';
  assert.ok(await el(main+'[data-pick-print]').isHidden());
  await tap(printMenu);
  await el(main+'[data-pick-print]').waitFor();
  assert.match(await el(main+'h3').innerText(),/2024/);
  assert.match(await el(main+'[data-pick-print]').innerText(),/3문항/);
  assert.match(await el('.next-reserve summary').innerText(),/2회/);
  assert.ok(await el(main+'[data-pick-print]').evaluate(b=>b.getBoundingClientRect().bottom<=innerHeight));
  await capture('print-options');
  await tap(printMenu);
  await capture('ranked');
  const palette=()=>page.evaluate(()=>getComputedStyle(document.documentElement).colorScheme);
  assert.equal(await palette(),'dark');
  await tap(main+'.practice-details summary');
  assert.match(await el(main+'.practice-details').innerText(),/5번.*정책평가.*7번.*주민참여.*△ 정답.*8번.*지방교부세.*다른 기출 2회/s);
  await capture('basis',820,1180);
  await tap(main+'.practice-details summary');await tap('[data-more]');
  assert.equal(await el('.paper-compare [data-jump]').count(),3);
  await page.emulateMedia({colorScheme:'light',reducedMotion:'reduce'});
  await capture('compare-light',1024,768);
  assert.equal(await palette(),'light');
  assert.equal(await el(main+'h3').evaluate(h=>getComputedStyle(h.closest('article')).animationName),'none');
  await tap('[data-more]');await page.evaluate(()=>scrollTo(0,0));
  await capture('narrow',390,844);
  await page.evaluate(()=>{document.documentElement.style.fontSize='125%'});
  await capture('split-zoom',507,820);
  await page.evaluate(()=>{document.documentElement.style.fontSize=''});
  await page.setViewportSize({width:1194,height:834});
  await page.emulateMedia({colorScheme:'dark',reducedMotion:'no-preference'});
  await tap('.next-reserve summary');await tap('[data-reserved="0"]');
  assert.match(await el('.next-reserve summary').innerText(),/포함 중/);
  assert.match(await el(main+'h3').innerText(),/2026/);
  assert.equal(await el(main+'[data-pick-print]').count(),0);
  assert.match(await el(main+'.practice-meta').innerText(),/미풀이 20 \/ 20문항/);
  await tap('.next-reserve summary');await tap('[data-include-reserved]');
  assert.match(await el(main+'h3').innerText(),/2024/);
  const snapshot=await current();
  assert.deepEqual(snapshot.sessions,before.sessions);assert.deepEqual(snapshot.events,before.events);
  await tap(printMenu);await tap(main+'[data-pick-print]');await tap('#make-proof');
  await el('#modal section[aria-busy="false"] #proof-canvas canvas').waitFor();
  assert.equal(await el('#proof-reading').count(),1);
  const downloading=page.waitForEvent('download');await tap('#pdfsave');
  const answer=await PDFDocument.load(await readFile(await (await downloading).path()));
  assert.equal(answer.getPageCount(),1);
  await tap('#proof-keep[data-grade-sheet]');await el('#sheet-confirm').waitFor();
  assert.deepEqual((await current()).worksheets.at(-1).refs.map(r=>r.doc+'#'+r.number),['sample-2#5','sample-2#7','sample-2#8']);
  await tap('[data-serial="2"]');await tap('#sheet-confirm');
  await el('#modal .sheet-complete #sheet-score').waitFor();
  assert.match(await el('#sheet-score').innerText(),/채점 완료 · 2 \/ 3/);
  await tap('#modal form button');await el('#modal').waitFor({state:'hidden'});
  await el('.next-feedback summary').waitFor();
  const graded=await current();
  assert.equal(graded.worksheets.at(-1).attempts[0].confirmed,true);
  assert.ok(graded.events.some(e=>e.q==='sample-2#7'));
  assert.equal(graded.events.length,before.events.length+1);
  assert.deepEqual(graded.sessions.filter(a=>a.kind!=='worksheet'),before.sessions);
  await tap('.next-feedback summary');
  assert.match(await el('.next-feedback').innerText(),/3문항.*오답 1개/s);
  await tap('[data-clear-feedback]');await el('.next-feedback').waitFor({state:'detached'});
  assert.deepEqual((await current()).events,graded.events);
  assert.deepEqual(errors,[]);
  console.log('PASS '+engine.name()+' · recommendation, doubts, reserve, tablet layout, selected PDF, original references, feedback and reset');
}finally{
  await ctx?.close();await new Promise(resolve=>server.close(resolve));
}
