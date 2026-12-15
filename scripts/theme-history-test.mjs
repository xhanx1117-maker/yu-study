// Exercise the real history screen in a disposable profile with made-up books and PDFs.
import assert from 'node:assert/strict';
import {chromium,webkit} from 'playwright';
import {testServer} from './test-server.mjs';
import {fixturePaper} from './bulk-fixture.mjs';

const engine=process.env.YU_TEST_ENGINE==='webkit'?webkit:chromium;
const server=testServer({sourceModules:true});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const url='http://127.0.0.1:'+server.address().port+'/yu-study/';
let browser;
try{
  browser=await engine.launchPersistentContext('',{
    headless:true,hasTouch:true,isMobile:true,serviceWorkers:'block',colorScheme:'dark',
    reducedMotion:'reduce',viewport:{width:1180,height:820},
    ...(engine===chromium?{executablePath:process.env.YU_BROWSER}:{})
  });
  const page=await browser.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(15000);
  await page.goto(url+'proof.html');
  const older=await page.evaluate(async files=>{
    const {change,hash}=await import('/proof-src/db.js');
    const {saveGrade}=await import('/proof-src/paper-grading.js');
    const {studyDay}=await import('/proof-src/study-events.js');
    const assets=await Promise.all(files.map(async bytes=>{
      const pdf=new Blob([new Uint8Array(bytes)],{type:'application/pdf'});
      return [await hash(pdf),pdf];
    }));
    const recent=new Date().toISOString(),old=new Date(Date.now()-14*86400000).toISOString();
    await change(s=>{
      const theme=(id,number,title)=>({id,number,title});
      s.books.push(
        {id:'law-book',subject:'행정법',title:'가상 법령 목차',themes:[
          theme('law-open','01','공방 허가'),theme('law-post','08','게시판 공고'),
          theme('law-old','21','이전 심사'),theme('law-note','31','별도 기록'),
          theme('law-extra','41','보조 분류')]},
        {id:'admin-book',subject:'행정학',title:'가상 운영 목차',parts:[
          {id:'admin-part',title:'운영 절차',chapters:[
            {id:'admin-ch',title:'마을 도서관 기획',themes:[
              theme('admin-plan','001','열람실 계획'),theme('admin-cost','002','서가 예산')]}]}]}
      );
      function paper(index,id,subject,count,at,primary,wrong,finish=true){
        const session=id+'-round';
        const doc={id,subject,session,hash:assets[index][0],title:'가상 문제지 '+id,year:String(2026-index),
          type:'기출문제지',exam:'국가직 9급',form:'가',created:at,scanned:true,count,countKnown:true,detected:{}};
        const attempt={id:session,doc:id,date:at};
        s.documents.push(doc);s.sessions.push(attempt);
        for(let number=1;number<=count;number++){
          const slot=(number-1)%6;
          const regions=[{page:Math.ceil(number/6),x:slot<3?.03:.51,y:.06+(slot%3)*.262,w:.42,h:.17}];
          doc.detected[number]={regions,reviewed:true,text:'가상 문항 '+number};
          s.questions.push({id:id+'#'+number,doc:id,number,theme:primary(number),
            secondary:index===0&&number===2?['law-extra']:[],status:'미복습',memo:'',regions,reviewed:true});
        }
        saveGrade(s,doc,session,wrong,{finish,uncertain:index===0?[3]:[]});
        if(finish)attempt.solvedAt=at;
        attempt.grading.updated=at;
        for(const e of s.events)if(e.session===session)e.date=at;
      }
      // A flagged correct answer belongs in the denominator. Item 16 has no primary theme.
      paper(0,'law','행정법',16,recent,n=>n<=5?'law-open':n<=15?'law-post':null,[2,4,6,8,10,16]);
      paper(1,'admin','행정학',10,recent,n=>n<=5?'admin-plan':'admin-cost',[1,7]);
      paper(2,'older','행정법',4,old,()=>'law-old',[3]);
      paper(3,'notes','행정법',9,recent,n=>n<=4?'law-note':null,[1,2,3,4,5,6,7,8,9],false);
    },assets);
    return studyDay(old);
  },await Promise.all([16,10,4,9].map(async n=>[...await fixturePaper(n)])));

  const el=selector=>page.locator(selector);
  const ready=selector=>el('#app:not([inert]) '+selector).first().waitFor();
  const root=el('#history-themes'),sort=el('#history-theme-sort');
  const card=subject=>root.locator('article[data-theme-subject="'+subject+'"]');
  const law=card('행정법'),admin=card('행정학');
  const rows=host=>host.locator('button[data-theme-row]');
  const names=host=>rows(host).locator('.th-name').allTextContents();
  const subject=value=>el('[data-h-sub="'+value+'"]').tap();
  const period=value=>el('[data-period="'+value+'"]').tap();
  const level=value=>el('button[data-theme-level="'+value+'"]').tap();
  async function fits(width,height){
    await page.setViewportSize({width,height});
    await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
    assert.ok(await root.evaluate(panel=>document.documentElement.scrollWidth<=innerWidth+1&&
      panel.scrollWidth<=panel.clientWidth+1&&
      [...panel.querySelectorAll('[data-theme-row]')].every(b=>b.scrollWidth<=b.clientWidth+1)),
    'theme history overflows at '+width+'×'+height);
  }
  await page.goto(url);
  await el('[data-menu="3"]').tap();await ready('#history-themes');
  await period('7일');await level('theme');
  assert.equal(await sort.inputValue(),'rate');
  await law.waitFor();await admin.waitFor();
  const current=await names(law);
  assert.match(current[0],/공방 허가/);assert.match(current[1],/게시판 공고/);
  assert.doesNotMatch(current.join(' '),/보조 분류|이전 심사|별도 기록|서가 예산/);
  assert.match(await rows(law).first().innerText(),/40\s*%/);
  assert.match(await rows(law).nth(1).innerText(),/30\s*%/);
  assert.match(await law.innerText(),/미분류/);
  assert.match((await names(admin)).join(' '),/서가 예산/);
  await fits(1180,820);
  await sort.selectOption('misses');
  assert.match((await names(law))[0],/게시판 공고/);
  await sort.selectOption('entries');
  assert.match((await names(law))[0],/별도 기록/);
  assert.doesNotMatch((await names(law)).join(' '),/보조 분류/);
  await fits(820,1180);
  assert.equal(await law.locator('.th-unknown .th-bar span').evaluate(el=>el.style.width),'100%');
  assert.equal(await law.locator('.th-unknown .th-result b').innerText(),'6회');
  await sort.selectOption('rate');await level('unit');
  assert.match((await names(law))[0],/1\s*[~–～]\s*10/);
  assert.match(await rows(law).first().innerText(),/33\s*%/);
  assert.match((await names(admin))[0],/마을 도서관 기획/);
  assert.match(await rows(admin).first().innerText(),/20\s*%/);
  await fits(820,1180);
  await subject('행정학');await admin.waitFor();
  assert.equal(await law.isVisible(),false);
  const metrics=el('#history-stats .diag-metrics');
  assert.equal(await metrics.evaluate(node=>node.style.getPropertyValue('--accuracy')),'80%');
  await subject('영어');assert.equal(await root.isVisible(),false);
  assert.equal(await metrics.getAttribute('data-graded'),null,'no accuracy ring for an ungraded subject');
  await subject('행정법');await law.waitFor();assert.equal(await admin.isVisible(),false);
  await level('theme');await period('30일');
  assert.match((await names(law)).join(' '),/이전 심사/);
  await el('#history-more-period').selectOption('직접 지정');
  for(const input of await el('#history-dates input').all())await input.fill(older);
  await el('#history-dates button').tap();
  assert.equal(await rows(law).count(),1);
  assert.match((await names(law))[0],/이전 심사/);
  assert.match(await rows(law).first().innerText(),/25\s*%/);
  await period('7일');await subject('');await admin.waitFor();
  assert.doesNotMatch((await names(law)).join(' '),/이전 심사/);
  await subject('행정법');await sort.selectOption('rate');
  await rows(law).filter({hasText:'공방 허가'}).tap();
  const detail=law.locator('[data-theme-detail]');
  await detail.waitFor();await fits(375,715);
  const source=detail.locator('[data-theme-source]').first();
  await source.waitFor();await source.tap();await ready('#sessions');
  assert.equal(await el('#sessions').inputValue(),'law-round');
  assert.ok(['2','4'].includes(await el('#rn').inputValue()),'open a missed item of the selected theme');
  await el('#view-back').tap();await ready('#history-themes');await detail.waitFor();
  assert.equal(await el('[data-h-sub="행정법"]').getAttribute('aria-pressed'),'true');
  assert.equal(await el('[data-period="7일"]').getAttribute('aria-pressed'),'true');
  await fits(1024,768);
  await detail.locator('[data-theme-print]').tap();
  await el('#print-count').filter({hasText:'출력 대상 2문항'}).waitFor();
  assert.equal(await el('#make-proof').isEnabled(),true);
  await el('#modal form button').tap();await el('#modal').waitFor({state:'hidden'});
  await detail.locator('[data-theme-collect]').tap();await ready('#collect-sub');
  assert.equal(await el('#collect-sub').inputValue(),'행정법');
  await el('#collect-chips [data-remove="law-open"]').waitFor();
  assert.equal(await el('#collect-chips [data-remove]').count(),1);
  assert.deepEqual(errors,[]);
  console.log(engine.name()+': theme rates, wrong counts, notebook marks, ranges, subjects, book units, navigation, print selection and collection passed');
}finally{
  await browser?.close();server.close();
}
