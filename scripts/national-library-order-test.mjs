import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {chromium,webkit} from 'playwright';
import {testServer} from './test-server.mjs';
const server=testServer({sourceModules:true});
const engine=process.env.YU_TEST_ENGINE==='webkit'?webkit:chromium;
const cases=[
 ['national7new','국가직','7급','2026'],
 ['national9old','국가직','9급','2018'],
 ['national9new','국가직','9급','2025'],
 ['national7old','국가직','7급','2020'],
 ['national-other','국가직','8급','2026'],
 ['local7new','지방직','7급','2026'],
 ['local9old','지방직','9급','2025'],
];
let context;
try{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const root='http://127.0.0.1:'+server.address().port+'/yu-study/';
 context=await engine.launchPersistentContext('',{headless:true,hasTouch:true,isMobile:true,viewport:{width:834,height:1194},reducedMotion:'reduce',
   ...(engine===chromium?{executablePath:process.env.YU_BROWSER}:{})});
 const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const docs=cases.map(([id,exam,grade,year])=>({id,exam,grade,year,subject:'행정법',type:'기출문제지',title:year+' '+exam+' '+grade+' 행정법',filename:id+'.pdf',count:20,countKnown:true,hash:createHash('sha256').update(id).digest('hex')}));
 await page.goto(root+'proof.html');
 await page.evaluate(async docs=>{const {change}=await import('/proof-src/db.js');await change(s=>{s.documents=docs;s.examTypes=['국가직','지방직']});},docs);
 await page.goto(root);await page.locator('[data-menu="1"]').tap();
 const cards=()=>page.locator('#library-results [data-card]').evaluateAll(xs=>xs.map(x=>x.dataset.card));
 const filters=page.locator('.library-primary-filters select');
 await filters.first().waitFor();
 assert.deepEqual(await filters.evaluateAll(xs=>xs.map(x=>x.id)),['lib-category','lib-grade','exam']);
 const category=page.locator('#lib-category'),grade=page.locator('#lib-grade');
 const [cx,gx]=await Promise.all([category.boundingBox(),grade.boundingBox()]);assert.ok(cx.x<gx.x);
 const assertCards=async expected=>{await page.waitForFunction(expected=>JSON.stringify([...document.querySelectorAll('#library-results [data-card]')].map(x=>x.dataset.card))===JSON.stringify(expected),expected);assert.deepEqual(await cards(),expected)};
 await category.selectOption('국가직');
 await assertCards(['national9new','national9old','national7new','national7old','national-other']);
 await grade.selectOption('7급');await assertCards(['national7new','national7old']);
 await grade.selectOption({label:'전체 급수'});
 await page.locator('[data-lib-year="2026"]').tap();await assertCards(['national7new','national-other']);
 await page.locator('[data-lib-year=""]').tap();
 await category.selectOption('지방직');await assertCards(['local7new','local9old']);
 await category.selectOption({label:'전체 범주'});
 const defaultOrder=await cards();
 assert.ok(defaultOrder.indexOf('national7new')<defaultOrder.indexOf('national9new'));
 assert.ok(defaultOrder.indexOf('local7new')<defaultOrder.indexOf('local9old'));
 assert.deepEqual(errors,[]);
 console.log('Category precedes grade; national 9/7/other group by grade before newest year; other filters retain their order.');
}finally{await context?.close();server.close()}
