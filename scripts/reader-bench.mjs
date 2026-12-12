import assert from 'node:assert/strict';
import {chromium,webkit} from 'playwright';
import {createHash} from 'node:crypto';
import {initial,record} from '../src/model.js';
import {fixturePaper} from './bulk-fixture.mjs';
import {testServer} from './test-server.mjs';
// Measure a linked paper, key and solution on the same 834 × 1194 viewport.
// YU_TEST_DIST can point at a previous local build. Never read a real profile.
const tablet=process.env.YU_TEST_ENGINE==='webkit',server=testServer({sourceModules:true});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base='http://127.0.0.1:'+server.address().port,url=base+'/yu-study/';
const ctx=await (tablet?webkit:chromium).launchPersistentContext('',{headless:true,serviceWorkers:'block',...(tablet?{}:{executablePath:process.env.YU_BROWSER}),viewport:{width:834,height:1194},hasTouch:true,isMobile:tablet});
try{
  const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(15000);
  await page.addInitScript(()=>Object.defineProperty(navigator,'standalone',{configurable:true,value:true}));
  let spawned=0,active=0,peak=0;page.on('worker',w=>{spawned++;active++;peak=Math.max(active,peak);w.on('close',()=>active--)});
  const pdf=await fixturePaper(18),s=initial(),blobs=[];
  function document(id,title,type,extra={}){
    const bytes=Buffer.concat([pdf,Buffer.from('\n%'+id)]),hash=createHash('sha256').update(bytes).digest('hex');
    const d={id,title,type,hash,filename:title+'.pdf',size:bytes.length,subject:'행정법',year:'2026',exam:'국가직 9급',form:'가',round:'1',count:18,session:id+'-s',scanned:true,...extra};
    blobs.push([hash,[...bytes]]);s.documents.push(d);s.sessions.push({id:d.session,doc:id,date:'2026-01-01'});return d;
  }
  const paper=document('paper','가상 행정법 원문','시험지');
  document('key','가상 통합 최종 정답','정답지',{subject:'통합',combined:true,answerEdition:'최종',authority:'공식'});
  const sol=document('sol','가상 해설집','문제·해설 혼합'),wrong=document('old','잘못 분류한 자료','기출문제지',{round:'2'});
  document('admin','가상 행정학 원문','기출문제지',{subject:'행정학'});document('different','다른 책형','정답지',{form:'나'});
  document('shared','공유 해설 원본','해설지',{deleted:true,round:'2'});
  wrong.solutionIds=['shared'];record(s,paper,paper.session,[2]);record(s,wrong,wrong.session,[3]);
  s.questions[0].solution={doc:sol.id,page:2};s.questions[1].memo='보존';s.questions[0].regions=[{page:1,x:.04,y:.05,w:.4,h:.21}];
  for(let i=0;i<68;i++)document('trash'+i,'삭제 연습 '+i,'기타',{deleted:true});
  await page.goto(base+'/seed.html');
  await page.evaluate(async({s,blobs})=>{
    const db=await import('/proof-src/db.js');await db.change(()=>s,blobs.map(([hash,bytes])=>[hash,new Blob([new Uint8Array(bytes)],{type:'application/pdf'})]));
  },{s,blobs});
  await page.goto(url);
  async function nav(name){
    await page.locator('nav').getByRole('button',{name,exact:true}).click();
    await page.getByRole('heading',{name:name==='홈'?'학습 서재':name,exact:true}).waitFor();
    await page.locator('main:not([aria-busy=true])').waitFor();
  }
  const click=id=>page.locator('#'+id).click();
  const loaded=()=>page.waitForFunction(()=>document.querySelector('.paper canvas')?.width>350);

  await nav('자료실');await page.locator('[data-card="paper"] [data-open-material="paper"]').click();await loaded();
  await page.waitForFunction(()=>!document.querySelector('#app').inert);await page.waitForTimeout(400);
  const samples=[];
  for(const motion of ['no-preference','reduce']){
    await page.emulateMedia({reducedMotion:motion});
    for(let i=0;i<15;i++){
      const id=['key','sol','paper'][i%3];
      const row=await page.evaluate(async id=>{
        const root=document.querySelector('#app'),cv=()=>document.querySelector('.paper canvas'),old=cv();
        const button=document.querySelector('.workspace-tabs [data-open-material="'+id+'"]');
        if(!button)return {id,err:root.innerText.slice(0,180)};
        const next=()=>new Promise(r=>requestAnimationFrame(r));
        await next();
        const t=performance.now();
        button.click();
        let paint=0,blank=0,frames=0,peak=0,last=t;
        while(performance.now()-t<10000){
          await next();
          const now=performance.now();frames++;peak=Math.max(peak,now-last);last=now;
          const canvas=cv();if(!canvas||canvas.width<350)blank++;
          if(canvas!==old&&canvas?.width>350&&!root.inert){paint=now-t;break}
        }
        await Promise.allSettled(root.getAnimations({subtree:true}).filter(a=>a.effect.getTiming().iterations!==Infinity).map(a=>a.finished));
        return {id,paint:Math.round(paint),blank,frames,peak:Math.round(peak),settled:Math.round(performance.now()-t)};
      },id);
      if(row.err)throw Error(row.err);
      assert.ok(row.paint);samples.push({motion,...row});
    }
    const values=samples.filter(r=>r.motion===motion);
    // Median, second-highest, maximum. Worker counts are cumulative.
    const stats=key=>{const numbers=values.map(x=>x[key]).sort((a,b)=>a-b);return [numbers[7],numbers[13],numbers.at(-1)]};
    console.log(JSON.stringify({engine:tablet?'WebKit':'Chromium',motion,n:values.length,paint:stats('paint'),settle:stats('settled'),blank:stats('blank'),frameTime:stats('peak'),spawned,active,peak}));
  }
  await click('view-back');await page.locator('[data-card="paper"]').waitFor();await page.waitForTimeout(450);
  console.log('active after leave',active,'errors',errors);assert.deepEqual(errors,[]);
}finally{await ctx.close();server.close()}
