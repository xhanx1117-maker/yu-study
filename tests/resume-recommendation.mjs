import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {chromium,webkit} from 'playwright';
import {testServer} from '../scripts/test-server.mjs';

const engine=process.env.YU_TEST_ENGINE==='webkit'?webkit:chromium;
const executablePath=engine===chromium?process.env.YU_BROWSER:undefined;
const skip=!executablePath&&!existsSync(engine.executablePath())&&'Install Playwright WebKit or set YU_BROWSER to Chrome';

// A fresh origin and storage per case. Only the native host is simulated.
// Use the app's own worksheet checks, answer store, grading and reader.
async function fixture(){
  document.body.innerHTML='<main id="app"><button id="begin">시작</button></main><p id="notice"></p>'+
    '<dialog id="modal"><div class="modal-backdrop"></div><div class="modal-panel">'+
    '<form method="dialog"><button>닫기</button></form><section></section></div></dialog>';
  window.yuDevice={platform:'iPad',build:9};
  window.tickets=[];
  window.webkit={messageHandlers:{yuPad:{postMessage:async m=>{if(m.action==='open')tickets.push(m.ticket)}}}};
  const {initial}=await import('/proof-src/model.js');
  const {transaction,hash,state}=await import('/proof-src/db.js');
  const {checkWorksheets}=await import('/proof-src/worksheet-model.js');
  const {startDrill}=await import('/proof-src/study-drill.js');
  const {openWorkbook}=await import('/proof-src/workbook-board.js');
  const {dispatch}=await import('/proof-src/ipad-board.js');
  const s=initial(),subject='행정법',title=subject+' · 기억 점검';
  const doc={id:'sample',title:'가상',subject,count:3,hash:'a'.repeat(64),kind:'문제지'};
  s.documents=[doc];
  s.questions=[1,2,3].map(number=>({id:doc.id+'#'+number,doc:doc.id,number,subject,
    text:['첫째','둘째','셋째'][number-1]+' 가상 문제입니다.\n① 가\n② 나\n③ 다\n④ 라',solution:{answer:'1'}}));
  const attempt=(id,day,confirmed=false)=>{
    const created='2026-01-0'+day+'T00:00:00Z';
    return {id,board:true,confirmed,created,updated:created,wrong:[],uncertain:[],revision:'rev-'+id};
  };
  const file=new Blob(['paper']),key=await hash(file);
  const idFor=token=>hash(new Blob(['topic practice 1',token]));
  const sheet=async(token,numbers,attempts)=>({id:await idFor(token),hash:key,practiceRunId:token,
    practiceOrigin:'next',title,created:attempts[0].created,attempts,refs:numbers.map(number=>({doc:doc.id,number})),
    inkPaper:{hash:key,layout:{version:1,pages:2,sizes:[4,4],targets:[],zones:[]}}});
  const first=await sheet('one',[1,2],[attempt('A',1),attempt('B',2,true)]);
  s.worksheets=[first,await sheet('two',[2,1],[attempt('R',3)]),await sheet('three',[1,3],[attempt('T',4)])];
  const save=async archive=>{
    checkWorksheets(archive.worksheets,new Map([[doc.id,doc]]));
    await transaction(['meta','files'],'readwrite',({meta,files},read,done)=>{
      meta.put(archive,'archive');files.put(file,key);files.put(file,doc.hash);done(true);
    });
  };
  await save(s);
  const start=(onStart,refs=first.refs)=>startDrill({refs,archive:s,opener:document.querySelector('#begin'),origin:'next',title,onStart});
  window.demo={s,first,attempt,save,state,openWorkbook,start,idFor,subject};
  window.openPacket=async()=>{
    const ticket=tickets.shift();
    window.send=(op,data)=>dispatch(ticket,op,data);
    return JSON.parse(await send('open',{}));
  };
}

test('recommendation uses the matched workbook attempt through grading',{skip},async t=>{
  const server=testServer({sourceModules:true});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  const origin='http://127.0.0.1:'+server.address().port;
  const browser=await engine.launch({executablePath});
  t.after(()=>browser.close());
  async function setup(t){
    const page=await browser.newPage({hasTouch:true,reducedMotion:'reduce',locale:'ko-KR'});
    t.after(()=>page.close());
    page.setDefaultTimeout(5000);
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    t.after(()=>assert.deepEqual(errors,[]));
    await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
    await page.goto(origin+'/yu-study/proof.html');
    await page.evaluate(fixture);
    const open=async()=>{
      await page.waitForFunction(()=>tickets.length);
      return page.evaluate(()=>openPacket());
    };
    return {page,open};
  }
  await t.test('A retains answers and time, grades, reads, regrades and explicitly starts fresh',async t=>{
    const {page,open}=await setup(t);
    await page.evaluate(()=>demo.openWorkbook({id:demo.first.id,attemptId:'A'}));
    assert.equal((await open()).scope,'A');
    assert.deepEqual(await page.evaluate(async()=>[
      await send('mark',{scope:'A',n:2,mark:{choice:3},pace:{v:1,seconds:12,items:{2:{quality:'focus',seconds:12,assisted:true,doubt:false}}}}),
      await send('leave',{action:'close'})
    ]),['ok','ok']);
    await page.evaluate(()=>demo.start());
    const resumed=await open();
    assert.equal(resumed.scope,'A');
    assert.equal(resumed.locked,false);
    assert.equal(resumed.marks[2].choice,3);
    assert.equal(resumed.pace.seconds,12);
    assert.equal(resumed.pace.items[2].assisted,true);
    const grade=choice=>page.evaluate(async choice=>{
      for(const [n,c] of [[1,1],[2,choice]]){
        const res=await send('mark',{scope:'A',n,mark:{choice:c}});
        if(res!=='ok')throw Error(res);
      }
      const result=JSON.parse(await send('grade',{scope:'A',answers:[1,choice],confirmations:{}}));
      return [result.wrong,await send('leave',{action:'paper'})];
    },choice);
    assert.deepEqual(await grade(3),[[2],'ok']);
    assert.equal(await page.textContent('.tp-finish h2'),'1 / 2 정답');
    await page.click('[data-drill-read]');
    assert.equal(await page.getAttribute('#mock-answers [data-to="2"]','data-mark'),'오답');
    await page.click('[data-review-back]');
    await page.click('[data-paper-undo]');
    const undo=await open();
    assert.equal(undo.scope,'A');
    assert.equal(undo.locked,false);
    assert.deepEqual(await grade(1),[[],'ok']);
    assert.equal(await page.textContent('.tp-finish h2'),'2 / 2 정답');
    await page.click('[data-paper-view]');
    const view=await open();
    assert.equal(view.scope,'A');
    assert.equal(view.locked,true);
    assert.equal(await page.evaluate(()=>send('leave',{action:'paper'})),'ok');
    await page.click('[data-paper-new]');
    const fresh=await open();
    assert.equal(fresh.locked,false);
    assert.deepEqual(fresh.marks,{});
    const [a,b,c]=await page.evaluate(async()=>{
      const saved=await demo.state();
      return saved.worksheets[0].attempts;
    });
    assert.equal(a.id,'A');
    assert.equal(a.confirmed,true);
    assert.deepEqual(b,await page.evaluate(()=>demo.first.attempts[1]));
    assert.equal(c.id,fresh.scope);
    assert.ok(!['A','B'].includes(c.id));
  });
  await t.test('identical titles keep different question order and content separate',async t=>{
    const {page,open}=await setup(t);
    for(const [i,scope] of [[1,'R'],[2,'T']]){
      await page.evaluate(i=>demo.start(undefined,demo.s.worksheets[i].refs),i);
      assert.equal((await open()).scope,scope);
      assert.equal(await page.evaluate(()=>send('leave',{action:'close'})),'ok');
    }
  });
  await t.test('a partial paper grid cannot take over a valid pencil attempt',async t=>{
    const {page,open}=await setup(t);
    await page.evaluate(async()=>{
      demo.first.attempts.push({...demo.attempt('grid',5),wrong:[2]},
        {...demo.attempt('manual',6),board:false,uncertain:[1]});
      await demo.save(demo.s);
      await demo.start();
    });
    assert.equal((await open()).scope,'A');
    assert.deepEqual(await page.evaluate(async()=>(await demo.state()).worksheets),await page.evaluate(()=>demo.s.worksheets));
  });
  for(const change of ['attempt','worksheet','revision']){
    await t.test('stale '+change+' cannot open B or create a replacement',async t=>{
      const {page}=await setup(t);
      const expected=await page.evaluate(async change=>{
        const current=structuredClone(demo.s);
        if(change==='attempt')current.worksheets[0].attempts.shift();
        if(change==='worksheet')current.worksheets.shift();
        if(change==='revision')current.worksheets[0].attempts[0].revision='changed';
        await demo.start(()=>demo.save(current));
        return current.worksheets;
      },change);
      await page.waitForFunction(()=>tickets.length||document.querySelector('[data-retry]'));
      assert.equal(await page.evaluate(()=>tickets.length),0);
      assert.equal(await page.locator('[data-single]').count(),0);
      assert.deepEqual(await page.evaluate(async()=>(await demo.state()).worksheets),expected);
    });
  }
  await t.test('a validated legacy draft with a saved ink page keeps its original answer and question view',async t=>{
    const {page}=await setup(t);
    const ids=await page.evaluate(async()=>{
      const {practiceDraft}=await import('/proof-src/topic-practice.js');
      const {savePractice}=await import('/proof-src/topic-practice-store.js');
      const {openInk}=await import('/proof-src/ink-store.js');
      const button=document.querySelector('#begin');
      let draft,selected;
      await demo.start(async(id,rows)=>{
        draft={...practiceDraft(demo.subject,rows),origin:'next',marks:{0:{choice:2}}};
        await savePractice(draft);
        const ink=await openInk(draft.token,rows[0].doc.hash,1);
        ink.set(1,{strokes:[],projection:2});
        await ink.flush();
        button.remove();
      });
      document.querySelector('#app').append(button);
      await demo.start(id=>{selected=id});
      return [selected,await demo.idFor(draft.token),demo.first.id];
    });
    assert.equal(ids[0],ids[1]);
    assert.notEqual(ids[0],ids[2]);
    await page.waitForSelector('.tp-question');
    assert.match(await page.getAttribute('[data-jump="0"]','aria-label'),/2 선택/);
    assert.deepEqual(await page.evaluate(async()=>(await demo.state()).worksheets),await page.evaluate(()=>demo.s.worksheets));
  });
  await t.test('theme summary uses the returned round even when another is appended before leaving',async t=>{
    const {page,open}=await setup(t);
    await page.evaluate(async()=>{
      const {mountTopicPractice}=await import('/proof-src/topic-practice-ui.js');
      const {indexPractice,savePractice}=await import('/proof-src/topic-practice-store.js');
      const {practiceDraft}=await import('/proof-src/topic-practice.js');
      const s=structuredClone(demo.s);
      s.documents[0].year='2026';
      s.worksheets=[];
      const index=await indexPractice(s,demo.subject);
      const rows=demo.first.refs.map(r=>index.byKey.get(r.doc+'#'+r.number));
      await savePractice({...practiceDraft(demo.subject,rows),title:'가상 테마',token:demo.first.practiceRunId});
      mountTopicPractice(document.querySelector('#app'),s,{remember:()=>{},initialSubject:demo.subject});
    });
    await page.waitForSelector('[data-resume]');
    await page.evaluate(async()=>{
      const sheet=demo.first;
      sheet.practiceOrigin='theme';
      sheet.attempts.pop();
      await demo.save(demo.s);
    });
    await page.click('[data-resume]');
    assert.equal((await open()).scope,'A');
    assert.deepEqual(await page.evaluate(async()=>{
      await send('mark',{scope:'A',n:1,mark:{choice:1}});
      const result=JSON.parse(await send('grade',{scope:'A',answers:[1,0],confirmations:{}}));
      const s=await demo.state();
      s.worksheets[0].attempts.push(demo.attempt('B',2,true));
      await demo.save(s);
      return [result.wrong,await send('leave',{action:'paper'})];
    }),[[2],'ok']);
    assert.equal(await page.textContent('.tp-finish h2'),'1 / 2 정답');
    assert.equal(await page.locator('[data-summary-missed]').count(),1);
    await page.click('[data-summary-read]');
    assert.equal(await page.getAttribute('#mock-answers [data-to="2"]','data-mark'),'오답');
  });
});
