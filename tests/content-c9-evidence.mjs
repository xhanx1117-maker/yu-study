import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync,readFileSync} from 'node:fs';
import {chromium,webkit} from 'playwright';
import {testServer} from '../scripts/test-server.mjs';
import {practiceFixture,withLessons} from '../scripts/practice-fixture.mjs';
import {validatePractice} from '../src/practice-paper.js';
import {validateLessons} from '../src/practice-lessons.js';

const engine=process.env.YU_TEST_ENGINE==='webkit'?webkit:chromium;
const executablePath=engine===chromium?process.env.YU_BROWSER:undefined;
const skip=!executablePath&&!existsSync(engine.executablePath())&&'Install Playwright WebKit or set YU_BROWSER to Chrome';
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');

async function examples(){
  const data=await practiceFixture();
  for(const item of data.papers){
    const {paper}=item;
    const en=paper.subject==='영어';
    const shared=(en?'Alpha. Beta. Gamma. Delta. ':'가정. 진술. 전제. 결론. ')+(en?'Sample text. ':'가상 지문. ').repeat(160);
    paper.b5Version=1;
    for(const q of paper.questions)q.b5=[en?'E13':q.number===2?'L07':'L06'];
    for(const q of paper.questions.slice(0,2)){
      q.passage=shared;
      q.underlines=[[0,2]];
    }
    item.paperHash=digest(paper);
  }
  return withLessons(data).papers.map(({paper,lessons,pdfHash,paperHash})=>{
    for(const card of lessons.cards.slice(0,2)){
      const text=paper.questions[card.number-1].passage;
      card.links=text.split(' ').slice(0,4).map(quote=>({at:text.indexOf(quote),quote}));
      card.focus=card.links[card.number-1];
    }
    const doc={id:paper.subject,subject:paper.subject,count:25,hash:pdfHash,practiceHash:paperHash,
      practicePaper:validatePractice(paper),practiceLessons:lessons,lessonHash:digest(lessons)};
    validateLessons(doc);
    return doc;
  });
}

test('graded reader keeps the active option and its passage proof together across taps and shared stems',{skip},async t=>{
  const server=testServer({sourceModules:true});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  const origin='http://127.0.0.1:'+server.address().port;
  const browser=await engine.launch({executablePath});
  t.after(()=>browser.close());
  const page=await browser.newPage({hasTouch:true,reducedMotion:'reduce',viewport:{width:680,height:820}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(5000);
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  await page.goto(origin+'/yu-study/proof.html');
  await page.addStyleTag({content:readFileSync(new URL('../src/ipad-review.css',import.meta.url),'utf8')});
  await page.evaluate(async documents=>{
    window.webkit??={};
    window.webkit.messageHandlers={yuPad:{postMessage:async()=>{}}};
    const {createPadReview}=await import('/proof-src/ipad-review.js');
    const {b5ByCode}=await import('/proof-src/b5-types.js');
    const reader=createPadReview('test');
    window.read=(subject,n)=>reader.open(n,number=>{
      const doc=documents.find(d=>d.subject===subject),q=doc.practicePaper.questions[number-1];
      const row={doc,number,notes:[],topics:[b5ByCode.get(q.b5[0])],answer:{answer:q.answer,status:'창작 모의고사 정답'}};
      return {row,archive:{documents},mark:{choice:4,keys:[+q.answer],wrong:true}};
    });
  },await examples());
  const read=(subject,n)=>page.evaluate(args=>window.read(...args),[subject,n]);
  const tap=selector=>page.locator(selector).tap();
  const state=()=>page.evaluate(()=>{
    const selected=s=>document.querySelector(s);
    const mark=selected('.review-original mark'),box=selected('.review-problem').getBoundingClientRect();
    return {
      original:selected('[data-analyze][aria-pressed=true]')?.dataset.analyze,
      option:selected('.lesson-option.is-selected')?.dataset.option,
      proof:selected('[data-proof][aria-pressed=true]')?.dataset.proof,
      quote:[...document.querySelectorAll('.review-original mark')].map(m=>m.textContent).join(''),
      visible:!!mark&&mark.getBoundingClientRect().top>=box.top&&mark.getBoundingClientRect().bottom<=box.bottom
    };
  });
  const empty={original:undefined,option:undefined,proof:undefined,quote:'',visible:false};
  for(const [subject,n,focus,other] of [['영어',1,'Alpha.','Gamma.'],['영어',2,'Beta.','Gamma.'],
    ['국어',1,'가정.','전제.'],['국어',2,'진술.','전제.']]){
    await read(subject,n);
    assert.deepEqual(await state(),empty);
    await tap('[data-lesson="core"]');
    await tap('[data-proof="0"]');
    assert.deepEqual(await state(),{...empty,proof:'0',quote:focus,visible:true});
    await tap('[data-reject="4"]');
    assert.deepEqual(await state(),{original:'4',option:'4',proof:'4',quote:subject==='영어'?'Delta.':'결론.',visible:true});
    await tap('[data-compare="2"]');
    assert.deepEqual(await state(),{...empty,option:'2',original:'2'});
    await tap('[data-proof="3"]');
    assert.deepEqual(await state(),{original:'3',option:'3',proof:'3',quote:other,visible:true});
    await tap('[data-analyze="3"]');
    assert.deepEqual(await state(),empty);
    await tap('[data-proof="1"]');
    assert.equal((await state()).original,'1');
    await tap('[data-proof="1"]');
    assert.deepEqual(await state(),{...empty,option:'1',original:'1'});
    await tap('[data-proof="2"]');
  }
  assert.deepEqual(errors,[]);
});
