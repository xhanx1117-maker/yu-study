import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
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
  const paper={id,examId:'EXM-2026-01',subjectCode:'1',subjectName:'행정학개론',year:'2026',subject:'행정학',exam:'가상 시험',sourceExam:'가상 시험',
    form:'가',title:'2026 가상 시험 행정학개론',count:2,available:2,contentHash:asset(Buffer.from(JSON.stringify(rows))),pdfHash:asset(await pdf.save()),answerHash:''};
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
  const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
  await page.goto('http://127.0.0.1:'+server.address().port+'/yu-study/');
  await page.getByRole('heading',{name:'학습 서재'}).waitFor();
  for(const size of [{width:390,height:844},{width:820,height:1180},{width:1180,height:820}]){
    await page.setViewportSize(size);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  }
  await page.locator('#home-bank').click();
  const file=await fixture();
  await page.locator('#bank-file').setInputFiles(file);
  await page.locator('[data-bank-row]').first().waitFor();
  await page.locator('#bank-file').setInputFiles(file);
  await page.waitForFunction(()=>document.querySelector('#notice')?.textContent.includes('기존 1책형'));
  await page.locator('[data-bank-row]').first().click();
  await page.locator('#bank-number').selectOption('2');
  assert.match(await page.locator('#bank-question').innerText(),/가상 문항 2/);
  await page.locator('#bank-read').click();
  await page.locator('[data-n="2"]').click();
  await page.locator('#save').click();
  await page.waitForFunction(()=>document.querySelector('#notice')?.textContent.includes('오답을 저장'));
  assert.match(await page.locator('#paper-score').innerText(),/전체 채점/);
  page.once('dialog',d=>d.accept());await page.locator('#finish-grade').click();
  await page.waitForFunction(()=>document.querySelector('#paper-score')?.textContent.includes('50점'));
  await page.getByRole('button',{name:'학습 기록',exact:true}).click();
  await page.getByText(/1 \/ 2 · 50점/).waitFor();
  await page.getByRole('button',{name:'설정',exact:true}).click();
  const pending=page.waitForEvent('download');await page.locator('#backup').click();const backup=await (await pending).path();
  const chooser=page.waitForEvent('filechooser');await page.locator('#restore').click();
  page.once('dialog',d=>d.accept());await (await chooser).setFiles(backup);
  await page.waitForFunction(()=>document.querySelector('#notice')?.textContent.includes('복원했습니다'));
  await page.getByRole('button',{name:'홈',exact:true}).click();await page.locator('#home-bank').click();
  await page.locator('[data-bank-row]').first().click();await page.locator('#bank-read').click();
  await page.waitForFunction(()=>document.querySelector('#paper-score')?.textContent.includes('50점'));
  assert.deepEqual(errors,[]);console.log('PASS: three viewports, bank import/retry, paper source, scoring, history and full backup restore.');
}finally{await context?.close();server.close();}
