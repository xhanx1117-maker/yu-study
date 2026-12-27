// Real analysis editor over synthetic language worksheets in an empty IndexedDB.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {testServer} from './test-server.mjs';

const {chromium,webkit}=createRequire(import.meta.url)('playwright');
const engine=process.env.YU_ENGINE==='webkit'?webkit:chromium;
const server=testServer({sourceModules:true});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
let browser;
try{
  browser=await engine.launch({executablePath:process.env.YU_BROWSER});
  const page=await browser.newPage({locale:'ko-KR',reducedMotion:'reduce',viewport:{width:834,height:1194}});
  await page.goto('http://127.0.0.1:'+server.address().port+'/yu-study/proof.html');
  const data=await page.evaluate(async()=>{
    const {change,state}=await import('/proof-src/db.js');
    const {analysisControls,paceBreakdown}=await import('/proof-src/analysis-controls.js');
    document.body.innerHTML='<dialog id="modal"><div class="modal-backdrop"></div><div class="modal-panel"><form method="dialog"><button>닫기</button></form><section></section></div></dialog>';
    const date=new Date().toISOString(),sizes=[10,20,25];
    const time=(start,end)=>({v:1,seconds:50,items:{
      [start]:{seconds:37,quality:'focus',doubt:true},[end]:{seconds:13,quality:'low',doubt:false,assisted:true}}});
    await change(s=>{
      const docs=['국어','영어'].map((subject,i)=>({subject,id:'doc'+i,title:subject,type:'문제지',count:25,
        created:date,hash:String(8+i).repeat(64)}));
      s.documents.push(...docs);
      s.worksheets=sizes.map(n=>{
        const attempt=(key,gradedSubject,pace)=>({id:key+n,created:date,updated:date,confirmed:true,
          revision:'r'+key+n,wrong:[],gradedSubject,pace});
        return {id:String(n).padStart(64,'0'),hash:'a'.repeat(64),numbering:'subjects-3-v1',title:'연습 '+n,created:date,
          refs:docs.flatMap(d=>Array.from({length:n},(_,i)=>({doc:d.id,number:n-i}))),
          attempts:[attempt('en','영어',time(n+1,n*2)),attempt('ko','국어',time(1,n)),
            attempt('old',undefined,time(n+1,n*2)),attempt('mixed','영어',time(1,n+1))]};
      });
    });
    const clocks=async()=>JSON.stringify((await state()).worksheets.map(w=>w.attempts.map(a=>a.pace)));
    const before=await clocks();
    await analysisControls();
    const rows=[...document.querySelectorAll('[data-round-list] section')].map(el=>{
      const group=el.querySelector('.clock-chips');
      return [el.querySelector('select').getAttribute('aria-label'),[...group.children].map(c=>c.textContent),
        group.getAttribute('aria-label'),group.getAttribute('role'),el.querySelector('summary').textContent];
    });
    return {before,after:await clocks(),rows,original:paceBreakdown(time(21,40))};
  });
  console.log(engine.name(),JSON.stringify(data.rows));
  assert.equal(data.before,data.after);
  assert.match(data.original,/<b>21번 △<\/b>/);
  const row=label=>data.rows.find(([title])=>title===label+' 분석 목적');
  for(const n of [10,20,25]){
    const prefix='연습 '+n+' · ';
    for(const subject of ['국어','영어']){
      const [,chips,group,role,summary]=row(prefix+subject+' 1회');
      assert.deepEqual(chips,['1번 △ 약 37초',n+'번 해설 열람']);
      assert.equal(group,subject+' 문항별 시간');
      assert.equal(role,'group');
      assert.equal(summary,'문항별 시간 · 1문항 · 전체 약 50초');
    }
    assert.deepEqual(row(prefix+'기존 통합 1회')[1],[(n+1)+'번 △ 약 37초',n*2+'번 해설 열람']);
    assert.deepEqual(row(prefix+'영어 2회')[1],['1번 △ 약 37초',(n+1)+'번 해설 열람']);
  }
  console.log('PASS local numbers, unchanged clocks, legacy and mixed keys retained');
}finally{await browser?.close();server.close()}
