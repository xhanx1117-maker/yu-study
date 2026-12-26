import {checkScreenKey} from './screen-key.mjs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {PDFDocument} from 'pdf-lib';
import {chromium,webkit} from 'playwright';
import {testServer} from './test-server.mjs';
import {initial,validate} from '../src/model.js';
import {checkCatalog,checkQuestions} from '../src/official-model.js';

// Rendering large papers can outlast a single locator timeout on a busy runner.
// Allow the work to continue while its status changes, but never wait indefinitely.
async function waitForPreview(page){
  const selector='#modal section[aria-busy="false"] #pdfsave';
  const start=Date.now(),limit=120000,save=page.locator(selector);
  while(!await save.isVisible()){
    const status=await page.evaluate(()=>document.querySelector('#print-status')?.textContent||'');
    const left=limit-(Date.now()-start);
    if(left<=0)throw Error('Preview deadline reached: '+status);
    await page.waitForFunction(([selector,status])=>
      Boolean(document.querySelector(selector)?.getClientRects().length)||
      (document.querySelector('#print-status')?.textContent||'')!==status,
      [selector,status],{polling:150,timeout:Math.min(left,30000)});
  }
  console.log('Ready PDF preview in '+(Date.now()-start)+' ms');
}

const subjects=['국어','영어','행정법','행정학'],assets=[],s=initial(),date=new Date().toISOString();
const hints={theme:true,bookPage:true,memo:true,count:true,answers:true,source:true,number:true,order:'theme'};
s.printSettings=hints;s.officialPapers=[];
const answerFor=(subjectIndex,n)=>String(1+((subjectIndex+3*n+Math.floor(n/4))%4));
function asset(bytes,type){
  const data=Buffer.from(bytes),hash=createHash('sha256').update(data).digest('hex');
  assets.push({hash,data:[...data],type});return hash;
}
for(const [i,subject] of [...subjects,'행정학'].entries()){
  const pdf=await PDFDocument.create(),paperId='PRB-'+String(i+1).padStart(16,'0'),exam='국가직 9급';
  const doc={id:'session-source-'+i,title:'2025 '+exam+' '+subject+' 실전 예시',year:'2025',exam,subject,form:'가',
    type:'기출문제지',session:'seed-'+i,count:25,countKnown:true,officialPaperId:paperId,created:date,detected:{}};
  if(i===4){doc.year='2024';doc.title='2024 국가직 9급 행정학 추가 연습'}
  const rows=[];let page;
  for(let n=1;n<=25;n++){
    const slot=(n-1)%5;if(!slot)page=pdf.addPage([595,842]);
    const y=45+slot*140;
    page.drawText('Subject '+i+' question '+n,{size:11,x:38,y:842-y-15});
    page.drawText('A   B   C   D',{size:10,x:38,y:842-y-36});
    const stem='가상 발문 '+i+'번 과목의 '+n+'번 문제입니다.';
    doc.detected[n]={text:stem,reviewed:true,regions:[{page:Math.ceil(n/5),x:.05,y:y/842,w:.42,h:.06}]};
    const shared=i<2&&n<=2?'가상 공통 지문 '+subject:'';
    if(shared){
      if(n===1)page.drawText('Shared passage '+i,{size:10,x:38,y:818});
      doc.detected[n].regions.unshift({page:1,x:.05,y:.01,w:.42,h:.03,shared:true});
    }
    s.questions.push({id:doc.id+'#'+n,doc:doc.id,number:n,regions:[],secondary:[],theme:null,status:'미복습',memo:'숨겨야 할 힌트'});
    rows.push({number:n,id:paperId+'-Q'+n,parts:[shared,stem,'','가','나','다','라',''],answer:answerFor(i,n),status:'공개 정답',source:'가상',group:'',warnings:[]});
  }
  doc.hash=asset(await pdf.save(),'application/pdf');
  const contentHash=asset(JSON.stringify(rows),'application/json');
  const paper={id:paperId,examId:i===4?'EXM-2024-01':'EXM-2025-01',title:doc.title,year:doc.year,exam,sourceExam:exam,subjectCode:String(i+1),
    subjectName:subject,subject,form:'가',count:25,available:25,contentHash,pdfHash:doc.hash,answerHash:''};
  checkQuestions(paper,rows);s.officialPapers.push(paper);s.documents.push(doc);
  s.sessions.push({id:doc.session,doc:doc.id,date});
}
const swapFixture=structuredClone(s);
s.documents.pop();s.sessions.pop();s.officialPapers.pop();s.questions.splice(-25);
s.outputLog=[{id:'prior-print',at:date,type:'문제지',subjects,count:60,
  questions:s.officialPapers.flatMap(p=>Array.from({length:15},(_,i)=>p.id+'-Q'+(i+11)))}];
checkCatalog(s.officialPapers);validate(s);

const server=testServer({sourceModules:true}),isWebKit=process.env.YU_TEST_ENGINE==='webkit';
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
const origin='http://127.0.0.1:'+server.address().port;let context,page;
try{
  context=await (isWebKit?webkit:chromium).launchPersistentContext('',{serviceWorkers:'block',headless:true,
    acceptDownloads:true,hasTouch:true,viewport:{width:834,height:1194},...(!isWebKit&&{executablePath:process.env.YU_BROWSER})});
  page=await context.newPage();page.setDefaultTimeout(30000);
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  async function seed(data){
  await page.goto(origin+'/seed.html');
  await page.evaluate(async({s,assets})=>{
    const db=await import('/proof-src/db.js');
    await db.change(()=>s,assets.map(a=>[a.hash,new Blob([Uint8Array.from(a.data)],{type:a.type})]),true);
  },{s:data,assets});
  }
  await seed(swapFixture);
  const current=()=>page.evaluate(async()=>(await import('/proof-src/db.js')).state());
  await page.goto(origin+'/yu-study/');
  const session=page.locator('#session-workspace'),shelf=page.locator('#round-workspace');
  await page.locator('#home-mock').click();
  await page.locator('[data-workspace="session"][aria-pressed=true]').waitFor();
  assert.equal(await session.locator('select[name=per]').count(),0);
  assert.equal(await session.locator('[data-total]').innerText(),'총 25문항');
  const selected=()=>session.locator('[data-pick][aria-pressed=true]').allTextContents();
  const pick=subject=>session.locator('[data-pick="'+subject+'"]').click();
  const all=session.locator('[data-pick-all]');
  assert.deepEqual(await selected(),['행정법']);
  await pick('행정법');
  assert.ok(await session.locator('[type=submit]').isDisabled());
  for(let i=1,previous=0;i<=15;i++){
    const mask=i^(i>>1);
    await pick(subjects[Math.log2(mask^previous)]);
    const expected=subjects.filter((_,bit)=>mask&(1<<bit));
    assert.deepEqual(await selected(),expected);
    assert.equal(await session.locator('[data-total]').innerText(),'총 '+25*expected.length+'문항');
    assert.equal(await session.locator('select[name=scope]').isDisabled(),!(mask&12));
    assert.equal(await all.getAttribute('aria-pressed'),String(mask===15));
    previous=mask;
  }
  assert.deepEqual(await selected(),['행정학']);
  await session.locator('form details summary').click();
  await session.locator('input[name=unprinted]').uncheck();
  await session.locator('button[type=submit]').click();
  await session.locator('.exam-adjust summary').click();
  const source=session.locator('.exam-reserve>div').first().locator('small').first();
  const first=await source.textContent();
  await session.locator('[data-swap="0"]').click();
  assert.notEqual(await source.textContent(),first);
  await session.locator('[data-undo="0"]').click();assert.equal(await source.textContent(),first);
  await session.locator('input[name=unprinted]').check();
  await session.locator('form details summary').click();
  await seed(s);await page.goto(origin+'/yu-study/');await page.locator('#home-mock').click();
  await all.click();assert.deepEqual(await selected(),subjects);
  await all.click();assert.deepEqual(await selected(),[]);
  await all.click();
  assert.match(await session.innerText(),/2025년 이후 국가직·지방직 9급/);
  await session.locator('button[type=submit]').click();
  await session.getByText('15문항 부족',{exact:true}).first().waitFor();
  assert.equal(await session.locator('[data-print-session]').count(),0);
  assert.equal(await session.locator('[data-total]').innerText(),'총 100문항');
  assert.equal(await session.getByText(/문항으로 연습/).count(),0);
  await session.getByRole('button',{name:'최근 출력 문항 허용'}).click();
  await session.locator('[data-print-session]').waitFor();
  assert.match(await session.innerText(),/총 100문항/);
  for(const width of [390,834]){
    await page.setViewportSize({width,height:width===390?844:1194});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }
  await session.locator('[data-print-session]').click();
  await waitForPreview(page);
  assert.equal((await current()).worksheets?.length||0,0);
  await page.locator('#proof-settings').click();await page.locator('#make-proof').waitFor();
  assert.ok(await page.locator('#print-admin-form').isChecked());
  assert.ok(await page.locator('#print-layout').isHidden());
  for(const key of ['theme','bookPage','memo','count','answers','source','number'])
    assert.equal(await page.locator('#modal [data-option="'+key+'"]').count(),0);
  await page.locator('#make-proof').click();await waitForPreview(page);
  const printedCode=(await page.locator('#print-status').textContent()).match(/MX-\d{5}/u)?.[0];
  assert.ok(printedCode,'mixed paper lookup code');
  const downloading=page.waitForEvent('download');await page.locator('#pdfsave').click();
  assert.match((await downloading).suggestedFilename(),/\.pdf$/i);
  await page.locator('#proof-keep[data-grade-sheet]').waitFor();
  assert.equal((await current()).worksheets.length,1);
  const saved=await current(),refs=saved.worksheets[0].refs;
  assert.equal(refs.length,100);assert.equal(new Set(refs.map(r=>r.doc+'#'+r.number)).size,100);
  assert.deepEqual(refs.map(r=>r.doc),s.documents.flatMap(d=>Array(25).fill(d.id)));
  assert.deepEqual(saved.printSettings,hints);
  assert.equal(saved.worksheets[0].numbering,'four-subject-v1');
  for(const i of [0,1]){
    const index=refs.findIndex(r=>r.doc===s.documents[i].id&&r.number===1);
    assert.deepEqual(refs[index+1],{doc:s.documents[i].id,number:2});
  }
  await page.locator('#modal form button').first().click();await session.locator('[data-session-shelf]').click();
  await shelf.locator('[data-round="0"]').click();await shelf.locator('[data-grade]').click();
  await page.locator('#modal[open] [data-mark-group]').first().waitFor();
  assert.equal(await page.locator('[data-mark-group]').count(),4);
  for(const serial of [1,26,51,76])await page.locator('[data-serial="'+serial+'"]').click();
  assert.match(await page.locator('#sheet-checked').innerText(),/오답 4개 선택 · 저장 전/);
  page.once('dialog',d=>d.dismiss());
  await page.locator('#modal form button').first().click();
  assert.equal(await page.locator('#modal[open] [data-serial][aria-pressed=true]').count(),4);
  await page.locator('.quick-marks summary').click();
  await page.locator('[data-quick="1"]').click();
  await page.locator('[data-picked="2"]').click();
  await page.locator('.quick-marks summary').click();
  page.once('dialog',d=>d.accept());await page.locator('#sheet-confirm').click();
  await page.locator('#sheet-score').filter({hasText:'96점'}).waitFor();
  await page.locator('[data-serial="7"]').click();
  page.once('dialog',d=>d.dismiss());
  await page.locator('#sheet-attempt').selectOption('new');
  assert.equal(await page.locator('[data-serial][aria-pressed=true]').count(),5);
  await page.locator('[data-serial="7"]').click();
  await page.reload();
  await page.locator('[data-menu="1"]').click();await page.locator('#query').fill(printedCode.toLowerCase().replace('-',''));
  await page.locator('#query').press('Enter');
  await page.locator('#sheet-score').filter({hasText:'96점'}).waitFor();
  await page.locator('[data-sheet-review]').click();
  await page.locator('.review-solution .review-pick').filter({hasText:'내 답 2번'}).waitFor();
  await page.locator('[data-review-filter="wrong"]').click();
  await page.locator('[data-review-next]').click();
  await page.locator('.review-problem h3').filter({hasText:'영어 1번'}).waitFor();
  assert.equal(await page.locator('.review-pick').count(),0);
  await page.locator('[data-review-back]').click();
  await page.locator('[data-sheet-review]').click();
  await page.locator('[data-review-filter="wrong"][aria-pressed="true"]').waitFor();
  await page.locator('.review-problem h3').filter({hasText:'영어 1번'}).waitFor();
  await page.locator('#modal form button').first().click();
  await page.locator('#modal').waitFor({state:'hidden'});
  await page.locator('[data-menu="0"]').click();await page.locator('#home-mock').click();
  await shelf.locator('[data-round="0"]').click();await shelf.locator('[data-miss="51"]').click();
  assert.equal(await shelf.locator('[data-number]').inputValue(),'50');
  assert.equal(await shelf.locator('[data-miss="51"]').innerText(),'행정법 1번');
  assert.equal(await shelf.locator('[data-number] option:checked').innerText(),'행정법 1번');
  assert.equal(await shelf.locator('.exam-report').getByText('24 / 25 정답',{exact:true}).count(),4);
  const final=await current();
  assert.deepEqual(final.events.map(e=>e.q).sort(),[0,25,50,75].map(i=>refs[i].doc+'#'+refs[i].number).sort());
  assert.deepEqual(final.printSettings,hints);
  // Build the complete 2027 practice sheet from 100 distinct source positions.
  await page.locator('[data-workspace="session"]').click();
  await session.locator('form summary').click();
  await session.locator('[name=unseen]').uncheck();
  await session.locator('[name=unprinted]').uncheck();
  await session.locator('form summary').click();
  await session.locator('button[type=submit]').click();
  await session.locator('[data-print-session]').click();
  await waitForPreview(page);
  async function checkFooters(subjectCount,authored=[]){
    const footers=await page.locator('#pdfpreview').evaluate(async link=>{
      const {openPdf,textContent}=await import('/proof-src/pdf.js');
      const pdf=await openPdf(await (await fetch(link.href)).blob()),out=[];
      try{
        for(let i=1;i<=pdf.numPages;i++){
          const sheet=await pdf.getPage(i),width=sheet.getViewport({scale:1}).width;
          const {items}=await textContent(sheet);
          out.push(items.filter(t=>t.str?.trim()&&t.transform[5]>0&&t.transform[5]<28&&
            Math.abs(t.transform[4]+t.width/2-width/2)<1).map(t=>t.str.trim()));
          sheet.cleanup();
        }
      }finally{await pdf.destroy()}
      return out;
    });
    let index=0;
    for(let i=0;i<subjectCount;i++){
      const count=Number(footers[index]?.[0]?.split('/')[1]);
      assert.ok(Number.isInteger(count)&&count>0&&index+count<=footers.length,JSON.stringify(footers));
      if(i<authored.length)assert.equal(count,authored[i]);
      for(let n=1;n<=count;n++)assert.deepEqual(footers[index++],[n+' / '+count]);
    }
    assert.equal(index,footers.length);
  }
  async function pdfFrom(button){
    const ready=page.waitForEvent('download');await page.locator(button).click();
    const pdf=await PDFDocument.load(await readFile(await (await ready).path()));
    for(const p of pdf.getPages()){
      assert.ok(Math.abs(p.getWidth()-595.28)<1&&Math.abs(p.getHeight()-841.89)<1);
    }
    return pdf;
  }
  const paper=await pdfFrom('#pdfsave');
  await checkFooters(subjects.length);
  const labels=subjects.flatMap(sub=>Array.from({length:25},(_,i)=>sub+' '+(i+1)+'번'));
  assert.deepEqual(paper.getSubject().split('\n').map(line=>line.split(' = ')[0]),labels);
  await page.locator('#proof-keep[data-grade-sheet]').waitFor();
  assert.equal((await current()).worksheets.length,2);
  const full=(await current()).worksheets[1];
  const answers=full.refs.map(r=>answerFor(s.documents.findIndex(d=>d.id===r.doc),r.number));
  await checkScreenKey(page,'#proof-answers',subjects,answers);
  await page.locator('#proof-reading').click();
  const reader=page.locator('.mock-reading'),picker=reader.locator('[data-review-number]');
  await reader.locator('.reading-answer').waitFor();
  for(const [idx,subject] of subjects.entries()){
    await reader.locator('[data-read-subject="'+subject+'"]').click();
    assert.deepEqual(await picker.locator('option').allTextContents(),labels.slice(idx*25,idx*25+25));
    const key=reader.locator('#mock-answers');
    assert.equal(await key.getAttribute('aria-label'),subject+' 정답표');
    await key.locator('b').filter({hasText:'…'}).first().waitFor({state:'hidden'});
    assert.deepEqual(await key.locator('b').allTextContents(),answers.slice(idx*25,idx*25+25));
  }
  for(const i of [0,1,24,25,26,49,50,74,75,99]){
    await reader.locator('[data-read-subject="'+subjects[Math.floor(i/25)]+'"]').click();
    await picker.selectOption(String(i+1));
    await reader.locator('.reading-answer').waitFor();
    assert.equal(await reader.locator('.correct-number').innerText(),answers[i]);
    const prompt=await reader.locator('.question-read').textContent(),n=full.refs[i].number;
    assert.ok(prompt.includes('가상 발문 '+Math.floor(i/25)+'번 과목의 '+n+'번 문제입니다.'));
    if(i<50&&n<=2)assert.ok(prompt.includes('가상 공통 지문 '+subjects[Math.floor(i/25)]));
  }
  await reader.locator('.source-picture summary').click();
  await reader.locator('.source-picture canvas').first().waitFor();
  await reader.locator('[data-review-back]').click();
  assert.equal(full.refs.length,100);assert.equal(new Set(full.refs.map(r=>r.doc+'#'+r.number)).size,100);
  assert.deepEqual(full.refs.map(r=>r.doc),s.documents.flatMap(d=>Array(25).fill(d.id)));
  await page.locator('#modal form button').first().click();await session.locator('[data-session-shelf]').click();
  await shelf.locator('[data-round="0"]').click();await shelf.locator('[data-grade]').click();
  await page.locator('#modal[open] [data-serial="100"]').waitFor();
  await checkScreenKey(page,'#sheet-answer-table',subjects,answers);
  const fields=page.locator('[data-serial]');
  assert.deepEqual(await fields.evaluateAll(nodes=>nodes.map(b=>b.getAttribute('aria-label').split(' · ')[0])),labels);
  for(const n of [1,26,51,76])assert.equal(await page.locator('[data-serial="'+n+'"] b').innerText(),'1');
  const show=page.locator('#sheet-key-toggle');
  assert.equal(await page.locator('.sheet-key').count(),0);
  await show.click();await page.locator('#sheet-key-toggle[aria-pressed=true]').waitFor();
  assert.deepEqual(await page.locator('.sheet-key').allTextContents(),answers);
  assert.ok(await page.locator('.sheet-key').first().evaluate(el=>{
    const style=getComputedStyle(el);
    return parseFloat(style.fontSize)>=20&&Number(style.fontWeight)>=650&&style.borderRadius==='0px'&&
      parseFloat(style.fontSize)>parseFloat(getComputedStyle(el.previousElementSibling).fontSize);
  }));
  await page.locator('[data-serial="1"]').click();
  assert.equal(await page.locator('[data-serial="26"]').getAttribute('aria-pressed'),'false');
  await page.locator('[data-grade-mode="uncertain"]').click();
  await page.locator('[data-serial="26"]').click();
  await page.locator('[data-serial="100"]').click();
  assert.equal(await page.locator('[data-serial="26"] .sheet-key').innerText(),answers[25]);
  for(const [width,height,columns] of [[834,1194,2],[1194,834,4],[768,1024,2],[1133,744,4],[820,1180,2]]){
    await page.setViewportSize({width,height});
    const layout=await page.locator('.session-grading').evaluate(async el=>{
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      const boxes=[...el.querySelectorAll('[data-serial]')].map(b=>b.getBoundingClientRect());
      const score=el.querySelector('#sheet-score').getBoundingClientRect();
      const toolbar=el.querySelector('.sheet-mode-bar').getBoundingClientRect(),footer=el.querySelector('.sheet-save').getBoundingClientRect();
      return {columns:new Set([...el.querySelectorAll('[data-mark-group]')].map(g=>g.getBoundingClientRect().left)).size,
        smallest:Math.min(...boxes.map(b=>Math.min(b.width,b.height))),overlap:score.bottom-toolbar.top,
        shown:boxes.filter(b=>b.top>=toolbar.bottom-1&&b.bottom<=footer.top+1&&b.top>0&&b.bottom<innerHeight).length};
    });
    assert.equal(layout.columns,columns);assert.ok(layout.smallest>=43.5&&layout.overlap<=1,width+' '+JSON.stringify(layout));
    assert.equal(layout.shown,100,width+' '+JSON.stringify(layout));
  }
  await page.setViewportSize({width:834,height:1194});
  await show.click();
  assert.equal(await page.locator('.sheet-key').count(),0);
  assert.equal(await fields.evaluateAll(buttons=>buttons.filter(b=>b.getAttribute('aria-pressed')==='true').length),3);
  await page.locator('.sheet-timing summary').click();
  await page.locator('[data-minutes="국어"]').fill('24');
  await page.locator('[data-minutes="영어"]').fill('30');
  // An interrupted grade in the same tab may recover marks, never the hidden answer key.
  await page.reload();await page.locator('#home-mock').click();
  await shelf.locator('[data-round="0"]').click();await shelf.locator('[data-grade]').click();
  await page.locator('#modal[open] [data-serial="100"]').waitFor();
  assert.equal((await current()).worksheets[1].attempts.length,0);
  assert.deepEqual(await page.locator('[data-serial][aria-pressed=true]').evaluateAll(list=>list.map(b=>b.dataset.serial)),['1','26','100']);
  assert.equal(await page.locator('.sheet-key').count(),0);
  assert.equal(await page.locator('[data-serial="26"]').getAttribute('class'),'uncertain');
  assert.equal(await page.locator('[data-minutes="영어"]').inputValue(),'30');
  let prompt='';
  page.once('dialog',d=>{prompt=d.message();return d.accept()});await page.locator('#sheet-confirm').click();
  assert.match(prompt,/행정법 · 표시 없음 → 25문항 모두 정답 처리/);
  assert.match(prompt,/영어 · 오답 0개 · △ 1개 · 30분/);
  await page.locator('#sheet-score').filter({hasText:'99점'}).waitFor();
  const result=await current(),attempt=result.worksheets[1].attempts[0];
  assert.deepEqual(attempt.wrong,[1]);assert.deepEqual(attempt.uncertain,[26,100]);
  assert.deepEqual(attempt.minutes,{국어:24,영어:30});
  assert.deepEqual(result.events.filter(e=>e.session.startsWith(attempt.id+'/')).map(e=>e.q),[full.refs[0].doc+'#'+full.refs[0].number]);
  assert.deepEqual(result.worksheets[0],final.worksheets[0]);
  assert.deepEqual(result.printSettings,hints);validate(result);
  // Round-trip the actual archive and merge it twice. A saved serial, source
  // ID, PDF hash or event must never depend on a title or the active picker.
  page.once('dialog',d=>d.accept());
  const restored=await page.evaluate(async()=>{
    const db=await import('/proof-src/db.js'),{transferPackage,restore}=await import('/proof-src/backup.js');
    const source=(await db.state()).documents[0];
    const key='reader:'+source.id;
    await db.putMeta(key,{id:source.id,hash:source.hash,page:2,zoom:1,x:0,y:127,windowY:0,pageWidth:778});
    const {blob}=await transferPackage();
    const file=new File([blob],'synthetic.zip',{type:'application/zip'});
    if(!await restore(file))throw Error('가상 백업 복원이 취소되었습니다.');
    for(let i=0;i<2;i++)await restore(file,{merge:true,interactive:false});
    const {worksheets,events}=await db.state(),hashes=[];
    for(const sheet of worksheets)hashes.push(await db.hash(await db.get('files',sheet.hash)));
    return {worksheets,events,hashes,position:await db.get('meta',key)};
  });
  assert.deepEqual(restored.worksheets,result.worksheets);
  assert.deepEqual(restored.hashes,result.worksheets.map(w=>w.hash));
  assert.equal(restored.position.pageWidth,778);
  assert.equal(restored.position.page,2);assert.equal(restored.position.y,127);
  assert.deepEqual(restored.events.map(e=>e.q).sort(),result.events.map(e=>e.q).sort());
  await page.reload();await page.locator('#home-mock').click();
  await shelf.locator('[data-round="0"]').click();
  assert.equal(await shelf.locator('[data-miss="1"]').innerText(),'국어 1번');
  assert.equal(await shelf.locator('[data-doubt="26"]').innerText(),'영어 1번');
  await shelf.locator('[data-doubt="26"]').click();
  assert.equal(await shelf.locator('[data-number]').inputValue(),'25');
  await shelf.locator('[data-question] .round-stem').filter({hasText:'1번 과목의 '+full.refs[25].number+'번'}).waitFor();
  assert.equal(await shelf.locator('[data-number] option:checked').innerText(),'영어 1번');
  // A project with only the requested PDFs can print, reopen and grade.
  for(const [format,indices] of [['admin-law-v1',[2]],['public-admin-v1',[3]],['admin-pair-v1',[2,3]]]){
    const sample=structuredClone(s),names=indices.map(i=>subjects[i]);
    const total=indices.length*25,heading=names.join('·');
    sample.outputLog=[];
    sample.documents=indices.map(i=>s.documents[i]);
    sample.questions=sample.questions.filter(q=>sample.documents.some(d=>d.id===q.doc));
    sample.sessions=indices.map(i=>s.sessions[i]);
    sample.officialPapers=indices.map(i=>s.officialPapers[i]);
    // Show both verified choices in the preview table and on the marking grid.
    const multiple=format==='public-admin-v1';
    if(multiple){
      const paper=structuredClone(sample.officialPapers[0]);
      const questions=JSON.parse(Buffer.from(assets.find(a=>a.hash===paper.contentHash).data).toString());
      questions.at(-1).answer='1,3';
      paper.contentHash=asset(JSON.stringify(questions),'application/json');
      checkQuestions(paper,questions);sample.officialPapers=[paper];
    }
    const files=new Set(sample.officialPapers.flatMap(p=>[p.contentHash,p.pdfHash]));
    validate(sample);
    await page.goto(origin+'/seed.html');
    await page.evaluate(async({sample,assets})=>{
      const db=await import('/proof-src/db.js');
      await db.change(()=>sample,assets.map(a=>[a.hash,new Blob([Uint8Array.from(a.data)],{type:a.type})]),true);
    },{sample,assets:assets.filter(a=>files.has(a.hash))});
    await page.goto(origin+'/yu-study/');
    await page.locator('#home-mock').click();
    await all.waitFor();
    if(indices.length===2){
      if((await selected()).length!==4)await all.click();
      await session.locator('button[type=submit]').click();
      await session.getByText('25문항 부족',{exact:true}).first().waitFor();
      assert.equal(await session.getByText('25문항 부족',{exact:true}).count(),2);
      await session.getByRole('button',{name:'행정법·행정학만 50문항 구성'}).click();
    }else{
      for(const subject of subjects)if((await selected()).includes(subject)!==names.includes(subject))await pick(subject);
      await session.locator('button[type=submit]').click();
    }
    await session.locator('.exam-results').waitFor();
    assert.equal(await session.locator('[data-print-session]').count(),1,await session.innerText());
    assert.equal(await session.locator('[data-session-title]').innerText(),heading+' 실전');
    assert.equal(await session.locator('[data-total]').innerText(),'총 '+total+'문항');
    assert.deepEqual(await session.locator('.exam-results strong').allTextContents(),names);
    assert.equal(await session.locator('.exam-evidence summary').innerText(),'기출 출처 확인');
    assert.ok((await session.locator('.exam-evidence').textContent()).includes('2025 국가직 25문항'));
    assert.equal(await session.locator('[data-session-shelf]').isVisible(),false);
    await session.locator('[data-print-session]').click();
    await waitForPreview(page);
    if(indices.length===2){
      for(const [width,height] of [[834,1194],[1194,834],[768,1024],[1024,768],[1133,744],[744,1133],[650,960],[390,844],[834,1194]]){
        await page.setViewportSize({width,height});
        const layout=await page.locator('#proof-result').evaluate(async result=>{
          await document.fonts.ready;
          await new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok)));
          const panel=result.closest('.modal-panel'),rect=panel.getBoundingClientRect();
          const buttons=[...result.querySelectorAll('button,a')].filter(el=>el.offsetHeight);
          const paper=result.querySelector('canvas').getBoundingClientRect();
          return {overflow:panel.scrollWidth-panel.clientWidth,
            clipped:buttons.filter(el=>el.getBoundingClientRect().bottom>rect.bottom+1).map(el=>el.id),
            width:paper.width,visible:paper.top>=rect.top-1&&paper.bottom<=rect.bottom+1};
        });
        assert.ok(layout.overflow<=1&&layout.clipped.length===0,width+' '+JSON.stringify(layout));
        if(width>=740)assert.ok(layout.visible&&layout.width>=370,width+' '+JSON.stringify(layout));
      }
    }
    const output=await pdfFrom('#pdfsave');
    await checkFooters(names.length);
    await page.locator('#proof-keep[data-grade-sheet]').waitFor();
    assert.equal((await current()).worksheets.length,1);
    const source=(await current()).worksheets[0];
    assert.ok(source.title.includes('제1회'));assert.equal(source.numbering,format);assert.ok(source.title.includes(heading+' 실전 '+total+'문항'));
    assert.deepEqual(source.refs.map(r=>r.doc),sample.documents.flatMap(d=>Array(25).fill(d.id)));
    const titles=names.flatMap(name=>Array.from({length:25},(_,i)=>name+' '+(i+1)+'번'));
    assert.deepEqual(output.getSubject().split('\n').map(line=>line.split(' = ')[0]),titles);
    const digits=source.refs.map(r=>multiple&&r.number===25?'*':answerFor(s.documents.findIndex(d=>d.id===r.doc),r.number));
    await checkScreenKey(page,'#proof-answers',names,digits.map(d=>d==='*'?'1·3':d));
    await page.locator('#proof-keep[data-grade-sheet]').click();
    await page.locator('#modal[open] [data-serial="25"]').waitFor();
    assert.equal(await page.locator('[data-serial]').count(),total);
    assert.equal(await page.locator('.sheet-key').count(),0);
    assert.equal((await current()).worksheets[0].attempts.length,0);
    await page.locator('[data-serial="20"]').click();
    const overlay=await page.evaluate(()=>history.state.at);
    page.once('dialog',d=>d.accept());
    await page.locator('#modal form button').first().click();
    await page.locator('#modal[open]').waitFor({state:'hidden'});
    await page.waitForFunction(at=>history.state?.at===at-1,overlay);
    await page.reload();await page.locator('#home-mock').click();
    await page.locator('[data-workspace="session"]').click();
    await all.waitFor();assert.deepEqual(await selected(),names);
    await page.locator('[data-workspace="shelf"]').click();
    await shelf.locator('[data-round="0"]').click();await shelf.locator('[data-grade]').click();
    await page.locator('#modal[open] [data-serial="25"]').waitFor();
    assert.equal(await page.locator('[data-mark-group]').count(),names.length);
    assert.deepEqual(await fields.evaluateAll(nodes=>nodes.map(b=>b.getAttribute('aria-label').split(' · ')[0])),titles);
    await show.click();await page.locator('#sheet-key-toggle[aria-pressed=true]').waitFor();
    assert.deepEqual(await page.locator('.sheet-key').allTextContents(),digits.map(d=>d==='*'?'1·3':d));
    if(multiple){
      const n=digits.indexOf('*')+1;
      assert.match(await page.locator('[data-serial="'+n+'"]').getAttribute('aria-label'),/정답 1번, 3번/);
      assert.doesNotMatch(await page.locator('#sheet-score').innerText(),/PDF/);
      await page.locator('#sheet-reading').click();
      const pair=page.locator('#mock-answers [data-to="'+n+'"] b');
      await pair.filter({hasText:'1·3'}).waitFor();
      await pair.click();
      assert.deepEqual(await page.locator('.mock-reading .correct-number').allTextContents(),['1','3']);
      await page.locator('.mock-reading [data-review-back]').click();
    }
    const miss=indices.length===1?1:26;
    await page.locator('[data-serial="'+miss+'"]').click();
    if(miss===26){
      assert.equal(await page.locator('[data-serial="1"]').getAttribute('aria-pressed'),'false');
      await page.locator('[data-grade-mode="uncertain"]').click();
      await page.locator('[data-serial="1"]').click();
    }
    page.once('dialog',d=>d.accept());await page.locator('#sheet-confirm').click();
    await page.locator('#sheet-score').filter({hasText:indices.length===1?'96점':'98점'}).waitFor();
    const recorded=await current(),attempt=recorded.worksheets[0].attempts[0];
    assert.deepEqual(attempt.wrong,[miss]);
    assert.deepEqual(attempt.uncertain||[],miss===26?[1]:[]);
    assert.deepEqual(recorded.events.map(e=>e.q),[source.refs[miss-1].doc+'#'+source.refs[miss-1].number]);
    validate(recorded);
    assert.deepEqual(await page.locator('[data-mark-group] .sheet-group-title small').allTextContents(),
      miss===26?['100점 · 오답 0개 · △ 1개','96점 · 오답 1개']:['96점 · 오답 1개']);
    const savedOverlay=await page.evaluate(()=>history.state.at);
    await page.locator('#modal form button').first().click();
    await page.waitForFunction(at=>history.state?.at===at-1,savedOverlay);
    assert.equal(await shelf.locator('[data-miss]').innerText(),names.at(-1)+' 1번');
    if(miss===26){
      assert.equal(await shelf.locator('[data-doubt]').innerText(),'행정법 1번');
      assert.deepEqual(await shelf.locator('.exam-results small').allTextContents(),['100점 · △ 1개','96점']);
      await shelf.locator('[data-doubt]').click();
      assert.equal(await shelf.locator('[data-number]').inputValue(),'0');
      await shelf.locator('[data-miss]').click();
      assert.equal(await shelf.locator('[data-number]').inputValue(),'25');
    }
  }
  // A private paper and randomly ordered bank sources can share one A4,
  // one key and one grading session. Neither language replaces the other.
  const {practiceFixture}=await import('./practice-fixture.mjs'),privatePapers=await practiceFixture();
  for(const selectedSubjects of [['영어','행정법','행정학'],subjects]){
    const sample=structuredClone(s);sample.outputLog=[];
    await page.goto(origin+'/seed.html');
    await page.evaluate(async({sample,assets})=>{
      const db=await import('/proof-src/db.js');
      await db.change(()=>sample,assets.map(a=>[a.hash,new Blob([Uint8Array.from(a.data)],{type:a.type})]),true);
    },{sample,assets});
    await page.goto(origin+'/yu-study/');await page.locator('#home-mock').click();
    await page.locator('#mock-draft-file').setInputFiles({name:'papers.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(privatePapers))});
    await session.locator('[data-practice]').waitFor();
    await all.click();if(selectedSubjects.length===3)await pick('국어');
    assert.deepEqual(await selected(),selectedSubjects);
    await session.locator('button[type=submit]').click();
    await session.locator('[data-print-session]').click();await waitForPreview(page);
    const mixed=await pdfFrom('#pdfsave'),sourceLabels=selectedSubjects.flatMap(name=>Array.from({length:25},(_,n)=>name+' '+(n+1)+'번'));
    await checkFooters(selectedSubjects.length,privatePapers.papers.filter(({paper})=>selectedSubjects.includes(paper.subject)).map(({paper})=>paper.pages));
    assert.deepEqual(mixed.getSubject().split('\n').map(v=>v.split(' = ')[0]),sourceLabels);
    await page.locator('#proof-keep[data-grade-sheet]').waitFor();
    const now=await current();validate(now);
    const saved=now.worksheets[0],answerDigits=saved.refs.map((ref,i)=>{
      const doc=now.documents.find(d=>d.id===ref.doc),sub=selectedSubjects[Math.floor(i/25)];
      assert.equal(doc.subject,sub);
      if(subjects.indexOf(sub)<2){
        assert.equal(ref.number,i%25+1);assert.ok(doc.practicePaper);
        return privatePapers.papers.find(v=>v.paper.subject===sub).paper.questions[i%25].answer;
      }
      assert.ok(!doc.practicePaper);return answerFor(subjects.indexOf(sub),ref.number);
    });
    await checkScreenKey(page,'#proof-answers',selectedSubjects,answerDigits);
    await page.locator('#proof-keep').click();await page.locator('#sheet-key-toggle').click();
    await page.locator('[data-serial="'+sourceLabels.length+'"] .sheet-key').waitFor();
    assert.deepEqual(await page.locator('.sheet-key').allTextContents(),answerDigits);
    await page.locator('#modal form button').first().click();await page.locator('#modal').waitFor({state:'hidden'});
  }
  console.log('PASS mixed private and past papers, 75 and 100 unique refs, answer sheets and position labels');
  console.log('PASS law alone, administration alone, administration pair without language files, matching PDFs, keys, serials and results');
  assert.deepEqual(errors,[]);
  console.log('PASS four paper sections, safe shortage, hidden hints, auto-storage, grading, reopen and wrong-answer navigation');
} catch(error){
  if(page)console.error(await page.locator('#notice,#session-workspace [role=status],#print-status').allTextContents());
  throw error;
} finally {await context?.close();await new Promise(ok=>server.close(ok))}
