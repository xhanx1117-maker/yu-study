import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {chromium,webkit} from 'playwright';
import {testServer} from './test-server.mjs';

const engine=process.env.YU_TEST_ENGINE==='webkit'?webkit:chromium;
const server=testServer({sourceModules:true});
const cases=[
  ['verbal',{exam:'민경채 PSAT',title:'PSAT 언어논리'}],
  ['seven',{exam:'PSAT 7급',title:'추가 시험'}],
  ['legacy',{title:'국가직 국어',filename:'2024_7급_언어논리.pdf',classificationLocked:true}],
  ['file',{originalFilename:'2024_7급_psat.pdf'}],
  ['known',{track:'psat-verbal',subject:'국어',title:'7급 PSAT 언어논리',exam:'7급 PSAT'}],
  ['korean',{subject:'국어',exam:'국가직 9급'}],
  ['other',{subject:'행정법',exam:'국가직 7급'}],
  ['data',{title:'자료해석',exam:'7급 PSAT'}],
  ['judgment',{title:'7급 PSAT 상황판단'}],
  ['hidden',{title:'PSAT 언어논리',libraryHidden:true}],
  ['deleted',{title:'7급 PSAT',deleted:'2026-01-01'}]
];
const docs=cases.map(([id,meta])=>({id,exam:'기타',title:'가상 시험',type:'기출문제지',year:'2024',
  subject:'미분류',count:25,hash:createHash('sha256').update(id).digest('hex'),...meta}));
let context;
try{
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const base='http://127.0.0.1:'+server.address().port+'/yu-study/';
  context=await engine.launchPersistentContext('',{headless:true,hasTouch:true,isMobile:true,
    viewport:{width:834,height:1194},serviceWorkers:'block',reducedMotion:'reduce',
    ...(engine===chromium?{executablePath:process.env.YU_BROWSER}:{})});
  const page=await context.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(8000);
  await page.goto(base+'proof.html');
  await page.evaluate(async docs=>{
    const {change}=await import('/proof-src/db.js');
    await change(s=>{s.documents=docs});
  },docs);
  const saved=()=>page.evaluate(async()=>(await (await import('/proof-src/db.js')).state()).documents);
  const before=await saved();
  await page.goto(base);await page.locator('[data-menu="1"]').tap();
  async function check(ids){
    await page.waitForFunction(n=>document.querySelectorAll('#library-results [data-card]').length===n,ids.length);
    const actual=await page.locator('#library-results [data-card]').evaluateAll(cards=>cards.map(c=>c.dataset.card));
    assert.deepEqual(actual.sort(),[...ids].sort());
  }
  const seven=['known','legacy','seven','file'],psat=[...seven,'verbal'];
  await page.locator('[data-lib-sub="국어"]').tap();await check([...psat,'korean']);
  assert.match(await page.locator('[data-card="legacy"] .material-title').innerText(),/PSAT 언어논리/);
  await page.locator('#query').fill('psat');await check(psat);
  await page.locator('#query').fill('PSAT 7급');await check(seven);
  await page.locator('#query').fill('');await check([...psat,'korean']);
  await page.locator('#lib-grade').selectOption('7급');await check(seven);
  await page.locator('[data-lib-sub="행정법"]').tap();await check(['other']);
  assert.deepEqual(await saved(),before);assert.deepEqual(errors,[]);
  console.log(engine.name(),'PASS Korean PSAT filters, search, visibility and unchanged documents');
}finally{await context?.close();server.close()}
