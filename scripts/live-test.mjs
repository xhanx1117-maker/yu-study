import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
const require=createRequire(import.meta.url);
const {chromium}=require('playwright'),{PDFDocument}=require('pdf-lib');
const Zip=require('jszip');
const {version}=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8'));
const url=process.env.YU_LIVE_URL||'https://xhanx1117-maker.github.io/yu-study/';
assert.equal(url,'https://xhanx1117-maker.github.io/yu-study/');
let phase='launch';
function step(name){phase=name;console.log('Live check: '+name)}
const deadline=setTimeout(()=>{console.error('Live verification exceeded 180 seconds during '+phase);process.exit(1)},180000);
deadline.unref();
let browser;
try{
  browser=await chromium.launch({headless:true,executablePath:process.env.YU_BROWSER});
  let context,page,response;
  // Allow Pages/CDN propagation, using a fresh profile for each version check.
  for(let attempt=0;attempt<10;attempt++){
    context=await browser.newContext({viewport:{width:834,height:1194},hasTouch:true,isMobile:true});
    page=await context.newPage();page.setDefaultTimeout(20000);
    response=await page.goto(url);
    assert.equal(response.status(),200);
    await page.getByRole('heading',{name:'학습 서재'}).waitFor();
    await page.getByRole('button',{name:'설정',exact:true}).click();
    try{await page.getByText('기기 저장 · v'+version).waitFor({timeout:3000});break}
    catch(error){await context.close();if(attempt===9)throw error;await new Promise(resolve=>setTimeout(resolve,5000))}
  }
  step('published version '+version+' · import and grade');
  const errors=[],failed=[];
  page.on('pageerror',error=>errors.push(error.message));
  context.on('requestfailed',req=>{if(req.url().startsWith(url)&&failed.length<12)failed.push([new URL(req.url()).pathname,req.failure()?.errorText])});
  context.on('response',res=>{if(res.status()>=400&&res.url().startsWith(url)&&failed.length<12)failed.push([new URL(res.url()).pathname,res.status()])});
  await page.getByRole('button',{name:'홈',exact:true}).click();
  const pdf=await PDFDocument.create();
  pdf.addPage([595,842]).drawText('1. Fictional deployment check',{x:40,y:720});
  const choosing=page.waitForEvent('filechooser');
  await page.locator('#pdf-files').tap();
  await (await choosing).setFiles({name:'2026 영어 검증.pdf',mimeType:'application/pdf',buffer:Buffer.from(await pdf.save())});
  await page.locator('#add').click();
  await page.locator('[data-doc]').click();
  await page.waitForFunction(()=>document.querySelector('#reginfo')?.textContent.includes('영역 1개'));
  await page.locator('[data-n="1"]').click();
  page.once('dialog',dialog=>dialog.accept());
  await page.locator('#finish-grade').click();
  await page.waitForFunction(()=>document.querySelector('#paper-score')?.textContent.includes('점') && !document.querySelector('#paper-score')?.textContent.includes('표시'));
  step('offline cache installation');
  // An install that fails leaves serviceWorker.ready pending indefinitely.
  // Verify the actual cached entry for this release before cutting the network.
  let registration;
  try{
    const until=Date.now()+90000;
    while(!registration&&Date.now()<until){
      registration=await page.evaluate(async()=>{
        const build=document.querySelector('meta[name="yu-study-build"]').content;
        const name='yu-study-shell-'+build,reg=await navigator.serviceWorker.getRegistration();
        if(reg?.active?.state!=='activated'||!await caches.has(name))return null;
        const entry=await (await caches.open(name)).match(new URL('index.html',document.baseURI));
        return entry?.ok?{scope:reg.scope,script:reg.active.scriptURL}:null;
      });
      if(!registration)await new Promise(resolve=>setTimeout(resolve,500));
    }
    assert.ok(registration,'Published shell did not finish installing');
  }catch(error){
    const state=await page.evaluate(async()=>{
      const reg=await navigator.serviceWorker.getRegistration(),counts={};
      for(const k of (await caches.keys()).filter(k=>k.startsWith('yu-study-shell-')))counts[k]=(await (await caches.open(k)).keys()).length;
      return {build:document.querySelector('meta[name="yu-study-build"]').content,installing:reg?.installing?.state,
        waiting:reg?.waiting?.state,active:reg?.active?.state,controller:navigator.serviceWorker.controller?.state,counts};
    });
    console.error('Offline install state',JSON.stringify({state,failed,errors}));throw error;
  }
  const manifest=await page.evaluate(async()=>{
    const href=document.querySelector('link[rel=manifest]').href,data=await (await fetch(href)).json();
    return {name:data.name,start:new URL(data.start_url,href).href,scope:new URL(data.scope,href).href,display:data.display};
  });
  assert.deepEqual(manifest,{name:'Yu: study',start:url,scope:url,display:'standalone'});
  step('published install, touch, favicon and navigation artwork');
  const iconUrls=await page.evaluate(async()=>{
    const manifestUrl=document.querySelector('link[rel=manifest]').href;
    const {icons}=await (await fetch(manifestUrl)).json();
    return [...icons.map(icon=>new URL(icon.src,manifestUrl).href),
      document.querySelector('link[rel="apple-touch-icon"]').href,
      document.querySelector('link[rel="icon"]').href,document.querySelector('#brand-home img').src];
  });
  const sources=['icon-192.png','icon-512.png','apple-touch-icon.png','brand-v32-48.png','brand-v32-96.png'];
  assert.equal(iconUrls.length,sources.length);
  await Promise.all(sources.map(async(source,i)=>{
    assert.ok(iconUrls[i].startsWith(url),'Icon must resolve within the installed app');
    const response=await context.request.get(iconUrls[i]);
    assert.equal(response.status(),200,iconUrls[i]);
    const expected=await readFile(new URL('../public/'+source,import.meta.url));
    const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
    assert.equal(sha(await response.body()),sha(expected),'Published artwork '+source);
    console.log('Verified public icon',iconUrls[i],sha(expected));
  }));
  assert.equal(registration.scope,url);
  assert.equal(registration.script,url+'sw.js');
  await page.waitForFunction(()=>navigator.serviceWorker.controller?.state==='activated');
  step('published version, network update check and apply with no pending release');
  const release=await (await context.request.get(new URL('version.json',url).href)).json();
  const loadedBuild=await page.locator('meta[name="yu-study-build"]').getAttribute('content');
  assert.equal(await page.locator('meta[name="yu-study-version"]').getAttribute('content'),version);
  assert.deepEqual(release,{version,build:loadedBuild});
  await page.getByRole('button',{name:'설정',exact:true}).click();
  for(const id of ['check-update','apply-update']){
    await page.locator('#'+id).click();
    await page.waitForFunction(()=>document.querySelector('#update-result')?.dataset.state==='current');
    assert.ok((await page.locator('#update-result').innerText()).includes('v'+version));
  }
  step('offline relaunch and study report');
  await context.setOffline(true);
  const offline=await page.reload();
  assert.equal(offline.fromServiceWorker(),true);
  await page.getByRole('heading',{name:'학습 서재'}).waitFor();
  await page.getByRole('button',{name:'오답노트',exact:true}).click();
  await page.locator('#study-log').click();
  await page.waitForFunction(()=>document.querySelector('#study-summary')?.textContent.includes('고유 오답 1문항'));
  await page.locator('#study-format').selectOption('JSON');
  const daily=page.waitForEvent('download');await page.locator('#study-export').click();
  const report=JSON.parse(await readFile(await (await daily).path(),'utf8'));
  assert.equal(report.timeZone,'Asia/Seoul');assert.equal(report.summary.occurrences,1);
  assert.equal(report.days[0].subjects[0].name,'영어');assert.equal(report.summary.completedPapers,1);
  const overlay=await page.evaluate(()=>history.state.at);
  await page.locator('#modal form button').click();
  await page.waitForFunction(at=>history.state?.at===at-1,overlay);
  await page.locator('[data-subject="영어"]').click();
  await page.locator('#filters > summary').click();
  const search=page.locator('#f-search');await search.focus();
  step('offline composition and question viewer');
  const ime=await context.newCDPSession(page);
  await search.evaluate(el=>{window.releaseInput=el});
  await ime.send('Input.imeSetComposition',{text:'ㄱ',selectionStart:1,selectionEnd:1});
  await page.waitForTimeout(350);
  assert.ok(await search.evaluate(el=>el===window.releaseInput&&el===document.activeElement));
  assert.equal(await page.locator('[data-q]').count(),1);
  await ime.send('Input.imeSetComposition',{text:'구름',selectionStart:2,selectionEnd:2});
  await ime.send('Input.insertText',{text:'구름'});
  await page.waitForFunction(()=>!document.querySelector('[data-q]'));
  await search.fill('검증');await page.locator('[data-q]').waitFor();
  assert.ok(await search.evaluate(el=>el===window.releaseInput&&el===document.activeElement));
  await ime.detach();
  await page.locator('[data-detail]').first().click();
  await page.locator('.crops canvas').waitFor();
  assert.ok(await page.evaluate(()=>document.elementFromPoint(5,5)?.classList.contains('modal-backdrop')));
  await page.touchscreen.tap(5,5);await page.locator('#modal').waitFor({state:'hidden'});
  step('offline A4 preview');
  await page.locator('#print').click();await page.locator('#make-proof').click();
  await page.locator('#proof-canvas canvas').waitFor();
  assert.equal(await page.locator('[data-q]').count(),1);
  await page.locator('#modal form button').click();
  await page.getByRole('button',{name:'자료실',exact:true}).click();
  await page.locator('.library-management>summary').click();
  await page.locator('#resource-audit').click();await page.locator('#res-legacy').click();
  await page.locator('#audit-run').waitFor();await page.locator('#missing-json').waitFor();
  await page.locator('#modal form button').click();
  step('offline ZIP import and study routes');
  await page.locator('#bring').click();
  const corpus=await PDFDocument.create();
  corpus.addPage([728,1031]).drawText('1. Fictional offline archive question',{x:32,y:902});
  const member=await corpus.save(),zip=new Zip();
  zip.file('2025/국가직9급/행정법_나.pdf',member);zip.file('2025/국가직9급/행정법_나_사본.pdf',member);
  await page.locator('#bulk-files').setInputFiles({name:'릴리스-검증.zip',mimeType:'application/zip',buffer:await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'})});
  await page.locator('#bulk-register').waitFor();
  assert.match(await page.locator('#bulk-counts').innerText(),/신규 1 · 등록 0 · 중복 1 · 실패 0/);
  await page.locator('#bulk-register').click();
  await page.waitForFunction(()=>document.querySelector('#scan-counts')?.textContent.includes('분석 완료 1'));
  await page.locator('#bulk-library').click();
  await page.waitForFunction(()=>document.querySelectorAll('[data-doc]').length===2);
  assert.equal(await page.locator('#kind-tabs').count(),0);
  await page.locator('.library-management>summary').click();await page.locator('#manage-originals').click();
  await page.locator('#file-kind').selectOption('해설지');await page.getByText('표시할 자료가 없습니다.').waitFor();
  await page.locator('#scope-back').click();await page.waitForFunction(()=>!document.querySelector('#file-kind')&&document.querySelectorAll('[data-doc]').length===2);
  step('offline question search, selection and A4 output');
  await page.locator('.library-filters > summary').click();
  await page.locator('#lib-question').fill('offline archive');
  await page.locator('#library-question-form button[type=submit]').click();
  const hit=page.locator('.search-question');
  await hit.locator('mark').waitFor();
  assert.equal(await hit.count(),1);
  assert.match(await page.locator('#library-result-count').innerText(),/시험지 1개 · 일치 문항 1개/);
  await hit.locator('[data-search-check]').check();
  await page.locator('#print-search-selection').click();
  await page.locator('#make-proof').click();
  await page.locator('#proof-canvas canvas').waitFor();
  const sheetDownload=page.waitForEvent('download');
  await page.locator('#pdfsave').click();
  const saved=await PDFDocument.load(await readFile(await (await sheetDownload).path()));
  const {width,height}=saved.getPage(0).getSize();
  assert.equal(saved.getPageCount(),1);
  assert.ok(Math.abs(width-595.28)<1&&Math.abs(height-841.89)<1);
  await page.locator('#modal form button').click();
  assert.ok(await hit.locator('[data-search-check]').isChecked());
  await page.getByRole('button',{name:'설정',exact:true}).click();
  assert.equal(await page.locator('main > footer').textContent(),'Made by Yuchan.');
  await page.getByRole('button',{name:'홈',exact:true}).click();await page.locator('#home-weak').click();
  await page.locator('[data-subject="영어"]').click();await page.locator('[data-period="전체"]').click();
  assert.match(await page.locator('#diag-stats .diag-metrics').innerText(),/1문항/);
  await page.getByRole('button',{name:'홈',exact:true}).click();await page.locator('#home-mock').click();
  step('offline practice by subject');
  await page.locator('[data-workspace="session"]').click();
  for(const [name,count] of [['행정학',50],['행정법',25],['국어',50],['영어',75],['',100],['',0],['',100]]){
    await page.locator('#session-workspace '+(name?'[data-pick="'+name+'"]':'[data-pick-all]')).click();
    assert.equal(await page.locator('#session-workspace [data-total]').innerText(),'총 '+count+'문항');
  }
  await page.locator('#session-workspace [type=submit]').click();
  await page.locator('#session-workspace .exam-results').waitFor();
  assert.equal(await page.locator('#session-workspace .exam-results .need').count(),4);
  assert.equal(await page.locator('[data-print-session]').count(),0);
  await page.locator('[data-workspace="legacy"]').click();await page.locator('#mock-sub').selectOption('all');assert.equal(await page.locator('#mock-sub').inputValue(),'all');
  assert.match(await page.locator('#custom-scope').innerText(),/2025년 이후 국가직·지방직 9급/);
  await page.locator('#mock-sub').selectOption('행정법');
  assert.equal(await page.locator('#custom-scope').isVisible(),false);
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({version,url,status:response.status(),registration,manifest,verified:['native PDF picker','local PDF storage','question extraction','wrong-answer record','offline reload','offline notebook rendering','subject tab','offline native Korean composition and committed search','offline detail backdrop tap','offline workbook preview','offline nested ZIP import, deduplication and question analysis','offline unified exam list, original file management and settings footer','subject-period diagnosis, administration-only practice, four-subject configuration and explicit shortages']}));
}finally{
  await browser?.close();
  clearTimeout(deadline);
}
