import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {mkdir} from 'node:fs/promises';
import path from 'node:path';
import {testServer} from './test-server.mjs';
import {bankSource} from '../src/official-model.js';
const require=createRequire(import.meta.url);
const {chromium,webkit}=require('playwright'),{PDFDocument}=require('pdf-lib'),Zip=require('jszip');

async function fixture(){
  const zip=new Zip(),pdf=await PDFDocument.create(),page=pdf.addPage([595,842]);
  page.drawText('1. Sample question',{x:40,y:750});page.drawText('2. Second question',{x:40,y:580});
  const asset=bytes=>{const key=createHash('sha256').update(bytes).digest('hex');zip.file('assets/'+key,bytes);return key};
  const id='PRB-1234567890ABCDEF';
  const rows=[1,2].map(number=>({id:id+'-Q'+number,number,parts:['','가상 문항 '+number,'','보기1','보기2','','',''],group:'',
    answer:'2',source:'정답표',status:'공개 정답',warnings:[],crosscheck:'일치'}));
  const paper={id,examId:'EXM-2026-01',subjectCode:'1',subjectName:'행정학개론',year:'2026',subject:'행정학',exam:'국가직 9급',sourceExam:'국가직 9급',
    form:'가',title:'2026 국가직 9급 행정학개론 (가상 시험)',count:2,available:2,contentHash:asset(Buffer.from(JSON.stringify(rows))),pdfHash:asset(await pdf.save()),answerHash:''};
  zip.file('catalog.json',JSON.stringify({format:'yu-study-mpm',version:1,source:bankSource,papers:[paper]}));
  return {name:'synthetic.zip',mimeType:'application/zip',buffer:await zip.generateAsync({type:'nodebuffer'})};
}

const server=testServer({sourceModules:true});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const engine=process.env.YU_TEST_ENGINE==='webkit'?webkit:chromium;
let context;
try{
  context=await engine.launchPersistentContext('',{headless:true,...(engine===chromium?{executablePath:process.env.YU_BROWSER}:{}),
    hasTouch:true,viewport:{width:390,height:844},acceptDownloads:true});
  const page=await context.newPage();page.setDefaultTimeout(16000);
  const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.error(e.stack||e.message)});
  page.on('console',message=>{if(message.type()==='error')console.error(message.text())});
  await page.goto('http://127.0.0.1:'+server.address().port+'/yu-study/',{waitUntil:'domcontentloaded',timeout:30000});
  await page.getByRole('heading',{name:'학습 서재'}).waitFor();
  for(const size of [{width:390,height:844},{width:820,height:1180},{width:1180,height:820}]){
    await page.setViewportSize(size);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    if(process.env.YU_CAPTURE_DIR){await mkdir(process.env.YU_CAPTURE_DIR,{recursive:true});await page.screenshot({path:path.join(process.env.YU_CAPTURE_DIR,'home-'+size.width+'.png')})}
  }
  async function openBank(){
    await page.locator('[data-menu="1"]').click();
    const management=page.locator('.library-management');
    if(!await management.evaluate(d=>d.open))await management.locator('summary').click();
    await page.locator('#library-bank').click();
  }
  await openBank();
  const file=await fixture();
  await page.locator('#bank-file').setInputFiles(file);
  await page.locator('[data-bank-row]').first().waitFor();
  await page.locator('#bank-file').setInputFiles(file);
  await page.waitForFunction(()=>document.querySelector('#notice')?.textContent.includes('기존 1책형'));
  await page.locator('[data-bank-row]').first().click();
  await page.locator('#bank-number').selectOption('2');
  assert.match(await page.locator('#bank-question').innerText(),/가상 문항 2/);
  await page.locator('#bank-explain').click();
  const reply={format:'yu-study-response',version:1,items:[{kind:'explanation',questionIds:['PRB-1234567890ABCDEF-Q2'],title:'검증용 해설',body:'예시입니다.',answer:'2',
    options:[{number:1,ox:'X',reason:'첫째 보기 설명'},{number:2,ox:'O',reason:'둘째 보기 설명'}]}]};
  await page.locator('#exchange-input').fill(JSON.stringify(reply));await page.locator('#exchange-preview').click();await page.locator('#exchange-save').click();
  await page.locator('#exchange-status').getByText(/1개 저장/).waitFor();
  await page.getByRole('button',{name:'닫기',exact:true}).click();
  await page.locator('[data-bank-row]').first().click();
  await page.locator('#bank-read').click();
  await page.locator('[data-n="2"]').click();
  assert.match(await page.locator('#paper-score').innerText(),/전체 채점/);
  page.once('dialog',d=>d.accept());await page.locator('#finish-grade').click();
  await page.waitForFunction(()=>document.querySelector('#paper-score')?.textContent.includes('50점'));
  await page.getByRole('button',{name:'학습 기록',exact:true}).click();
  await page.getByText(/1 \/ 2 · 50점/).waitFor();
  await page.getByRole('button',{name:'홈',exact:true}).click();assert.equal(await page.locator('#home-notes').count(),0);
  await page.locator('#home-mock').click();await page.locator('[data-workspace="legacy"]').click();
  await page.locator('#mock-sub').selectOption('행정학');await page.locator('#mock-form summary').click();await page.locator('#mock-unseen').uncheck();assert.equal(await page.locator('#mock-n').count(),0);
  await page.locator('#mock-form button').click();await page.locator('#mock-print').click();await page.locator('#make-proof').click();
  await page.locator('#proof-keep').click();await page.getByText('보관됨 · 맞춤 문제지에서 채점').waitFor();
  // The worksheet can finish saving while its print preview is still rendering.
  const printDialog=page.locator('dialog[open]').filter({has:page.locator('#proof-result')});
  await printDialog.locator('[aria-busy="false"]').waitFor();
  await printDialog.getByRole('button',{name:'닫기',exact:true}).click();
  await printDialog.waitFor({state:'hidden'});
  await page.getByRole('button',{name:'학습 기록',exact:true}).click();await page.locator('#history-workbook').click();await page.locator('[data-sheet]').click();
  await page.locator('[data-serial="2"]').click();page.once('dialog',d=>d.accept());await page.locator('#sheet-confirm').click();
  await page.locator('#sheet-score').getByText(/50점/).waitFor();
  await page.locator('#sheet-answer-table').click();
  const keys=page.locator('.mock-reading[data-overview] #mock-answers button');
  await keys.last().waitFor();assert.equal(await keys.count(),2);
  assert.equal(await keys.last().getAttribute('data-mark'),'오답');
  await page.locator('[data-review-back]').click();
  await page.getByRole('button',{name:'닫기',exact:true}).click();
  await page.getByRole('button',{name:'설정',exact:true}).click();
  const pending=page.waitForEvent('download');await page.locator('#backup').click();const backup=await (await pending).path();
  const chooser=page.waitForEvent('filechooser');await page.locator('#restore').click();
  page.once('dialog',d=>d.accept());await (await chooser).setFiles(backup);
  await page.waitForFunction(()=>document.querySelector('#notice')?.textContent.includes('복원했습니다'));
  await page.getByRole('button',{name:'홈',exact:true}).click();await openBank();
  await page.locator('[data-bank-row]').first().click();await page.locator('#bank-read').click();
  await page.waitForFunction(()=>document.querySelector('#paper-score')?.textContent.includes('50점'));
  await page.getByRole('button',{name:'학습 기록',exact:true}).click();await page.locator('#history-workbook').click();await page.locator('[data-sheet]').click();
  await page.locator('#sheet-score').getByText(/50점/).waitFor();
  await page.getByRole('button',{name:'닫기',exact:true}).click();
  await page.getByRole('button',{name:'홈',exact:true}).click();await openBank();
  await page.locator('[data-bank-row]').first().click();await page.locator('#bank-explain').click();
  const generated={kind:'mockQuestion',variant:'기출 변형',questionIds:['PRB-1234567890ABCDEF-Q1'],title:'검토할 창작 문항',body:'가상 사례의 선택지를 고르세요.',
    choices:['예시 가','예시 나'],answer:'1',solution:'별도 정답 근거',optionReasons:['가의 이유','나의 이유']};
  await page.locator('#exchange-input').fill(JSON.stringify({format:'yu-study-response',version:1,items:[generated]}));
  await page.locator('#exchange-preview').click();await page.locator('#exchange-save').click();await page.locator('#exchange-status').getByText(/1개 저장/).waitFor();
  await page.getByRole('button',{name:'닫기',exact:true}).click();await page.getByRole('button',{name:'홈',exact:true}).click();await page.locator('#home-mock').click();
  const review=page.locator('details').filter({has:page.locator('summary',{hasText:'신규·변형 문항 검토'})});
  await review.locator('summary').click();await review.getByRole('button',{name:/검토할 창작 문항/}).click();
  await page.locator('#note-verified').check();await page.locator('#note-save').click();
  await page.getByRole('button',{name:'홈',exact:true}).click();await page.locator('#home-mock').click();await page.locator('[data-workspace="legacy"]').click();
  await page.locator('#mock-sub').selectOption('행정학');assert.equal(await page.locator('#mock-n').count(),0);await page.locator('#mock-kind').selectOption('mixed');assert.equal(await page.locator('#mock-mix').count(),0);
  await page.locator('#mock-form summary').click();await page.locator('#mock-unseen').uncheck();await page.locator('#mock-recent').uncheck();await page.locator('#mock-form button').click();
  await page.locator('#mock-status').getByText(/3 \/ 25문항/).waitFor();await page.locator('#mock-print').click();
  await page.locator('.print-more summary').click();await page.locator('#print-orientation').selectOption('landscape');await page.locator('#make-proof').click();await page.locator('#proof-keep').click();
  await page.getByText('보관됨 · 맞춤 문제지에서 채점').waitFor();
  const audit=await page.evaluate(async()=>{const {state,get}=await import('/proof-src/db.js'),s=await state(),w=s.worksheets.find(x=>x.title.includes('혼합')),g=s.documents.find(d=>d.generatedItem);
    const {openPdf}=await import('/proof-src/pdf.js'),pdf=await openPdf(await get('files',w.hash));try{const box=(await pdf.getPage(1)).getViewport({scale:1});
      return {refs:w.refs.length,answer:g.generatedItem.answer,body:g.detected[1].text,subject:g.subject,landscape:box.width>box.height};
    }finally{await pdf.destroy()}});
  assert.deepEqual([audit.refs,audit.answer,audit.subject,audit.landscape],[3,'1','행정학',true]);assert.doesNotMatch(audit.body,/별도 정답 근거|가의 이유/);
  assert.deepEqual(errors,[]);console.log('PASS: three viewports, booklet import/retry, paper grading, JSON explanations, mock draft review, reconstructed and reviewed mixed papers, landscape output, serial grading, separate key and restore.');
}finally{await context?.close();server.close();}
