// Measure committed DOM and first painted opportunity independently of motion duration.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {testServer} from './test-server.mjs';

const server=testServer({sourceModules:true});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({headless:true,executablePath:process.env.YU_BROWSER});
try {
  const page=await browser.newPage({viewport:{width:820,height:1180},hasTouch:true});
  await page.goto(base+'/yu-study/proof.html');
  await page.evaluate(async()=>{
    const {change}=await import('/proof-src/db.js');
    await change(s=>{
      const subs=['행정법','행정학'];
      s.books=subs.map((subject,b)=>({id:'book-'+b,title:'검증용 교재 '+b,subject,themes:Array.from({length:b?171:81},(_,i)=>({id:b+'-t-'+i,title:'가상 테마 '+i,number:String(i+1)}))}));
      const text='검증용 복습 자료입니다. '.repeat(24);
      for(let i=0;i<250;i++){
        const id='test-'+i,subject=subs[i%2],session='s-'+i,date='2026-04-01T12:00:00Z';
        s.documents.push({id,session,title:'검증 자료 '+i,subject,year:'2026',exam:'국가직',count:20});
        s.sessions.push({id:session,doc:id,date});
        for(let n=1;n<=8;n++){
          const q=id+'#'+n;s.questions.push({id:q,doc:id,number:n,secondary:[],theme:i%2+'-t-'+n,regions:[],status:'미복습',memo:'',text:text+(n===8?'기준문구':'')});
          s.events.push({id:'e-'+q,q,doc:id,session,number:n,date});
        }
      }
    });
  });
  await page.goto(base+'/yu-study/');await page.locator('#home-search').waitFor();
  const data=await page.evaluate(async()=>{
    const frame=()=>new Promise(requestAnimationFrame);
    const app=document.querySelector('#app');
    async function complete(){
      if(app.getAttribute('aria-busy')==='true')await new Promise(resolve=>{
        const obs=new MutationObserver(()=>{if(app.getAttribute('aria-busy')!=='true'){obs.disconnect();resolve()}});
        obs.observe(app,{attributes:true,attributeFilter:['aria-busy']});
      });
    }
    const routes=[],tabs=[],input=[],paste=[];
    let toolHeight,dom,themeInputs;
    for(let i=0;i<10;i++){
      document.querySelector('[data-menu="0"]').click();await complete();await frame();
      let t=performance.now();document.querySelector('[data-menu="2"]').click();await complete();
      if(i>=2)routes.push(performance.now()-t);
      const filters=document.querySelector('#filters');
      toolHeight=filters.getBoundingClientRect().height;dom=app.getElementsByTagName('*').length;themeInputs=app.querySelectorAll('[data-ft]').length;
      t=performance.now();app.querySelector('[data-subject="행정법"]').click();
      if(i>=2)tabs.push(performance.now()-t);
      filters.open=true;await frame();await frame();
      const search=app.querySelector('#f-search'),list=app.querySelector('.notebook-list');
      const changed=new Promise(resolve=>{const o=new MutationObserver(()=>{o.disconnect();resolve()});o.observe(list,{childList:true,subtree:true})});
      t=performance.now();search.value='기준문구';search.dispatchEvent(new Event('input',{bubbles:true}));await changed;
      if(i>=2)input.push(performance.now()-t);await frame();
      const reset=new Promise(resolve=>{const o=new MutationObserver(()=>{o.disconnect();resolve()});o.observe(list,{childList:true,subtree:true})});
      t=performance.now();search.value='복습';search.dispatchEvent(new InputEvent('input',{inputType:'insertFromPaste',data:'복습',bubbles:true}));await reset;
      if(i>=2)paste.push(performance.now()-t);await frame();
    }
    const summary=v=>{const a=v.sort((x,y)=>x-y);return {p50:+((a[3]+a[4])/2).toFixed(1),p95:+a.at(-1).toFixed(1)}};
    return {papers:250,wrongQuestions:2000,themes:252,samples:routes.length,routeMs:summary(routes),subjectMs:summary(tabs),searchMs:summary(input),pasteMs:summary(paste),closedToolbarPx:toolHeight,initialNodes:dom,hiddenThemeInputs:themeInputs};
  });
  assert.equal(data.samples,8);console.log(JSON.stringify(data));
}finally{await browser.close();await new Promise(resolve=>server.close(resolve))}
