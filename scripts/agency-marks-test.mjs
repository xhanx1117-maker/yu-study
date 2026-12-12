import assert from 'node:assert/strict';
import {chromium,webkit} from 'playwright';
import {testServer} from './test-server.mjs';

const engine=process.env.YU_TEST_ENGINE==='webkit'?webkit:chromium;
const server=testServer({sourceModules:true});
let context;
try{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  context=await engine.launchPersistentContext('',{hasTouch:true,isMobile:true,viewport:{width:390,height:844},deviceScaleFactor:2,reducedMotion:'reduce',
    ...(engine===chromium?{executablePath:process.env.YU_BROWSER}:{})});
  const page=await context.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const examples=[
    ['national','국가직','인사혁신처','2025','mpm.svg'],
    ['fire','소방간부후보생','소방청','2025','fire.png'],
    ['military','군무원','국방부','2025','mnd.svg'],
    ['police','경찰승진','경찰청','2025','police.svg'],
    ['seoul','서울시','인사혁신처','2019',''],
    ['local','지방직','인사혁신처','2025','mpm.svg'],
    ['assembly','국회직','국회사무처','2023','assembly.svg'],
    ['psat','PSAT 언어논리','인사혁신처','2026','psat.svg'],
    ['seven','국가직 7급 PSAT','인사혁신처','2024','psat.svg'],
    ['coast','해양경찰승진','경찰청','2025','']
  ];
  await page.goto(origin+'/yu-study/proof.html');
  await page.evaluate(async list=>{
    const {change}=await import('/proof-src/db.js');
    await change(s=>{
      for(const [i,[id,exam,agency,year]] of list.entries()){
        s.documents.push({id,exam,agency,year,grade:id==='seven'?'7급':id==='assembly'?'8급':'9급',subject:exam.includes('PSAT')?'국어':'행정법',title:year+' '+exam+(exam.includes('PSAT')?' 국어':' 행정법'),
          filename:id+'.pdf',hash:(i+1).toString(16).padStart(64,'0'),type:'기출문제지',scanned:true,count:20});
      }
    });
  },examples);
  await page.goto(origin+'/yu-study/');
  await page.locator('[data-menu="1"]').click();
  await page.locator('[data-card="national"]').waitFor();
  for(const [id,exam,,year,file] of examples){
    const card=page.locator('[data-card="'+id+'"]');
    const badge=card.locator('.card-agency--brand img');
    if(file){
      const src='/yu-study/agency/'+file;
      await badge.waitFor({state:'visible'});
      assert.equal(await badge.getAttribute('src'),src);
      assert.match(await badge.getAttribute('alt'),/시험 구분 마크/);
      if(id==='local'||id==='national')assert.match(await badge.getAttribute('alt'),new RegExp('^'+exam+' 시험 구분 마크: 대한민국 정부상징$'));
      await badge.evaluate(img=>img.decode());
      if(process.env.YU_MARK_SCREEN&&['assembly','seven','national'].includes(id))await card.screenshot({path:process.env.YU_MARK_SCREEN.replace(/\.png$/,id+'.png')});
      assert.ok((await badge.evaluate(img=>img.getBoundingClientRect().width))>=24);
    }else {
      assert.equal(await card.count(),1,exam);
      assert.equal(await badge.count(),0,exam);
    }
    assert.match(await card.locator('.material-title').innerText(),new RegExp(year));
  }
  if(process.env.YU_MARK_SCREEN)await page.screenshot({path:process.env.YU_MARK_SCREEN,fullPage:true});
  const category=page.locator('#lib-category');
  for(const [label,id] of [['국가직','national'],['지방직','local'],['서울시','seoul']]){
    await category.selectOption(label);
    await page.locator('[data-card="'+id+'"]').waitFor();
    assert.deepEqual(await page.locator('#library-results [data-card]').evaluateAll(xs=>xs.map(x=>x.dataset.card).sort()),id==='national'?['national','seven']:[id]);
  }
  await category.selectOption({label:'전체 범주'});
  const sw=await (await page.request.get(origin+'/yu-study/sw.js')).text();
  for(const [, , , , file] of examples.filter(x=>x[4]))assert.ok(sw.includes('"agency/'+file+'"'),file+' offline asset');
  await page.locator('[data-menu="4"]').click();
  const credits=page.locator('[data-settings-panel="agency-marks"]');
  await credits.locator('summary').click();
  assert.equal(await credits.locator('li').count(),6);
  assert.deepEqual(errors,[]);
  console.log('National and local share the same bundled Taegeuk; filters stay separate and Seoul and Coast Guard retain their badges.');
}finally{await context?.close();server.close()}
