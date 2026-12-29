import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {practiceInkSource} from '../src/ink-records.js';

const require=createRequire(import.meta.url);
const {chromium,webkit}=require('playwright');
const {PDFDocument}=require('pdf-lib');

test('a cleared annotation stays distinct from a blank, a normal hit and a live flag',()=>{
  const rows=[
    {choice:5,keys:[5],blue:true,doubt:false},
    {choice:1,keys:[3],manual:true,blue:true,pencil:true,doubt:true},
    {choice:0,keys:[2],omitted:true,manual:true,doubt:false},
    {choice:4,keys:[4],manual:true,blue:true,doubt:true}
  ];
  const a={id:'A',revision:'edited',confirmed:true,parents:['prior'],wrong:[2,3],uncertain:[4],details:{}};
  const sheet={practiceRunId:'run',attempts:[a],topicPicks:{attempt:'A',rows}};
  const before=structuredClone(sheet);
  // The worksheet reader passes a view without parents, the other readers pass the saved attempt.
  const {parents,...view}=a;
  for(const attempt of [a,view]){
    const mark=n=>practiceInkSource(sheet,attempt,n).mark;
    assert.deepEqual(mark(1),{choice:5,keys:[5],wrong:false,doubt:false,blue:true});
    assert.deepEqual(mark(2),{choice:0,keys:[],wrong:true,doubt:false,pencil:true});
    assert.deepEqual(mark(3),{choice:0,keys:[2],wrong:true,doubt:false});
    assert.deepEqual(mark(4),{choice:0,keys:[],wrong:false,doubt:true});
  }
  assert.equal(practiceInkSource(sheet,{...view,id:'B'},2),undefined);
  assert.equal(practiceInkSource(sheet,view,5),undefined);
  const corrected={...view,details:{2:{choice:4,reason:''}}};
  assert.deepEqual(practiceInkSource(sheet,corrected,2).mark,{choice:4,keys:[],wrong:true,doubt:false,pencil:true});
  assert.deepEqual(sheet,before);
});

test('an empty editor or unrelated revision cannot manufacture a deletion',()=>{
  const original={choice:1,keys:[3],blue:true,doubt:true};
  const view={id:'A',revision:'v',confirmed:true,wrong:[1],details:{}};
  for(const saved of [
    {...view,parents:[]}, {...view,details:undefined,parents:['old']}, {...view,parents:['v']},
    {...view,revision:'different',parents:['old']}, {...view,gradedSubject:'영어',parents:['old']},
    {...view,details:{1:{choice:1,reason:''}},parents:['old']}
  ]){
    const sheet={attempts:[saved],practiceRunId:'R',topicPicks:{attempt:'A',rows:[original]}};
    assert.deepEqual(practiceInkSource(sheet,view,1),{topic:'R',mark:{...original,wrong:true}});
  }
});

test('board picks use printed serials, including the first English item, without borrowing topic ink',()=>{
  const original={choice:1,keys:[3],doubt:true,blue:true};
  const a={id:'en',revision:'e',gradedSubject:'영어',board:true,confirmed:true,wrong:[11,12],
    parents:['old'],boardPicks:{11:original,12:{choice:0,keys:[4],doubt:false,omitted:true}},details:{}};
  const sheet={attempts:[a],practiceRunId:'other',topicPicks:{attempt:'ko',rows:[original]}};
  assert.equal(practiceInkSource(sheet,a,1),undefined);
  assert.deepEqual(practiceInkSource(sheet,a,12),{mark:{...a.boardPicks[12],wrong:true}});
  for(const choice of [undefined,0,2,1]){
    a.details=choice===undefined?{}:{11:{choice,reason:'단순 실수'}};
    const {mark,topic}=practiceInkSource(sheet,a,11);
    assert.equal(topic,undefined);
    assert.deepEqual([mark.choice,mark.keys,!!mark.blue,mark.doubt,mark.wrong,!!mark.omitted],
      [choice??0,choice===1?[3]:[],choice===1,choice===1,true,false]);
  }
});

// Serve local modules only. Replace startup with an isolated archive,
// synthetic PDF, answer coordinates and a stub for the native host.
async function mount(context,legacy=false){
  const origin='https://selection.invalid',errors=[];
  const page=await context.newPage();
  page.on('pageerror',e=>errors.push(e.message));
  page.on('dialog',dialog=>dialog.type()==='confirm'&&dialog.message().startsWith('이번 회차의 채점 기록을 수정할까요?')
    ?dialog.accept():dialog.dismiss());
  await context.route('**/*',route=>{
    const {origin:host,pathname:path}=new URL(route.request().url());
    if(host!==origin){errors.push(host);return route.abort()}
    if(path==='/src/app.js')return route.fulfill({body:'',contentType:'text/javascript'});
    if(path==='/pencil-frame-map.json')return route.fulfill({json:{}});
    if(path==='/pencil-map.json')return route.fulfill({json:map});
    if(/^\/vendor\/pdf(\.worker)?\.min\.mjs$/.test(path))
      return route.fulfill({path:require.resolve('pdfjs-dist/legacy/build/'+path.split('/').at(-1)),contentType:'text/javascript'});
    if(path==='/'||/^\/src\/[\w-]+\.(js|css)$/.test(path))
      return route.fulfill({path:fileURLToPath(new URL('..'+(path==='/'?'/index.html':path),import.meta.url))});
    return route.fulfill({status:404,body:''});
  });
  const pdf=await PDFDocument.create(),paper=pdf.addPage([600,800]);
  const map={},sizes=[5,4,4];
  for(let i=0;i<sizes.length;i++)paper.drawText('Item '+(i+1),{x:35,y:700-190*i,size:12});
  await page.goto(origin);
  const hash=await page.evaluate(async({raw,sizes,legacy})=>{
    let ticket;
    window.yuDevice={platform:'iPad',build:16};
    window.webkit={messageHandlers:{yuPad:{postMessage:async m=>{if(m.action==='open')ticket=m.ticket}}}};
    const {change,state,hash,entries,putMeta}=await import('/src/db.js');
    const {keyOf,validRecord}=await import('/src/ink-records.js');
    const {openSheet}=await import('/src/worksheet-ui.js');
    const {openWorkbook}=await import('/src/workbook-board.js');
    const {dispatch}=await import('/src/ipad-board.js');
    const {checkWorksheets}=await import('/src/worksheet-model.js');
    const file=new Blob([Uint8Array.from(raw)],{type:'application/pdf'}),h=await hash(file);
    const id='b'.repeat(64),created=new Date().toISOString();
    const doc={id:'doc',subject:'행정법',hash:h,title:'연습',count:3,type:'기출문제지',created};
    const a={id:'roundA',created,revision:'r1',confirmed:true,wrong:[2],details:{2:{choice:1,reason:''}}};
    const b={...a,id:'roundB',created:new Date(Date.parse(created)-1000).toISOString(),revision:'r2',details:{2:{choice:4,reason:''}}};
    const w={id,title:'연습',hash:h,created,topicPractice:true,practiceRunId:'run',attempts:[a,b],
      refs:sizes.map((_,i)=>({doc:doc.id,number:i+1})),
      topicPicks:{attempt:a.id,rows:[{choice:5,keys:[5],doubt:false,pencil:true},
        {choice:1,keys:[3],manual:true,blue:true,doubt:true,pencil:true},{choice:2,keys:[2],doubt:false,pencil:true}]},
      inkPaper:{hash:h,layout:{version:1,pages:1,targets:[],zones:[],sizes}}};
    if(legacy){
      delete a.details;
      a.wrong=[1,2];
      w.topicPicks.rows[0]={choice:0,keys:[5],omitted:true,doubt:false,pencil:true};
    }
    const questions=w.refs.map(({number:n})=>({doc:doc.id,id:doc.id+'#'+n,number:n,subject:doc.subject,reviewed:true,
      text:'Q'+n+' ① alpha ② beta ③ gamma ④ delta'+(n===1?' ⑤ epsilon':''),
      regions:[{page:1,x:.03,y:(35+190*(n-1))/800,w:.92,h:.18}],...(n===2?{}:{solution:{answer:n===1?'5':'2'}})}));
    const stroke={attempt:w.practiceRunId,hash:h,number:2,page:1,revision:'ink',parents:[],updated:created,
      strokes:[{tool:'black',width:2,points:[2300,3500,3000,3620]}]};
    if(!validRecord(stroke))throw Error('Invalid synthetic stroke');
    await change(s=>{s.documents.push(doc);s.questions.push(...questions);(s.worksheets??=[]).push(w)},[[h,file]]);
    await putMeta(keyOf(stroke),stroke);
    window.openRound=round=>openSheet(id,undefined,round);
    window.snapshot=async()=>JSON.stringify([await state(),await entries('pencil:1:')]);
    window.afterSave=async()=>{
      const archive=await state(),sheet=archive.worksheets[0],round=sheet.attempts[0];
      checkWorksheets([sheet],new Map([[doc.id,doc]]));
      const {practiceEntry,practiceHistory,practiceIndex}=await import('/src/topic-practice.js');
      const {sheetReadings}=await import('/src/sheet-readings.js');
      const {explainPractice}=await import('/src/topic-practice-run.js');
      const rows=await sheetReadings(archive,sheet,{signal:new AbortController().signal});
      const items=rows.map(r=>practiceEntry(r,{doc,sourceId:doc.id,title:doc.title,subject:doc.subject,agency:'',form:''}));
      const index=practiceIndex(items,practiceHistory(archive)),i=index.rows.findIndex(r=>r.number===2);
      window.theme=()=>explainPractice(archive,index.rows,document.body.appendChild(document.createElement('button')),i+1);
      await openWorkbook({id,attemptId:a.id});
      const packet=JSON.parse(await dispatch(ticket,'open'));
      await dispatch(ticket,'leave',{scope:packet.scope,action:'close'});
      return {round,kept:JSON.stringify([sheet.topicPicks,sheet.attempts[1]])===JSON.stringify([w.topicPicks,b]),
        first:packet.marks[1],packet:packet.marks[2],manual:packet.manual,latest:index.rows[i].last};
    };
    return h;
  },{raw:[...await pdf.save()],sizes,legacy});
  map[hash]=sizes.flatMap((size,i)=>Array.from({length:size+1},(_,k)=>[i+1,k,1,55+75*k,100+i*190,16,16,600,800]));
  return {page,errors};
}

async function exercise(context,reason){
  const {page,errors}=await mount(context);
  const edit=await page.evaluate(async reason=>{
    await window.openRound('roundA');
    document.querySelector('[data-toggle-grid]').click();
    const root=document.querySelector('.quick-marks');
    root.open=true;root.ontoggle();
    if(reason)root.querySelector('[data-cause="단순 실수"]').click();
    const selected=()=>root.querySelector('[data-picked="1"]');
    const was=selected().getAttribute('aria-pressed');
    selected().click();
    const now=selected().getAttribute('aria-pressed');
    await document.querySelector('#sheet-confirm').onclick();
    return [was,now];
  },reason);
  assert.deepEqual(edit,['true','false']);
  const before=await page.evaluate(()=>window.snapshot());
  const {round,kept,packet,manual,latest}=await page.evaluate(()=>window.afterSave());
  assert.equal(kept,true);
  assert.deepEqual(round.parents,['r1']);
  assert.deepEqual(round.details,reason?{2:{choice:0,reason:'단순 실수'}}:{});
  assert.deepEqual(round.wrong,[2]);
  assert.deepEqual(packet,{choice:0,keys:[],wrong:true,doubt:false,blue:false,omitted:false});
  assert.deepEqual(manual,[]);
  const read=async(withInk=true)=>{
    await page.waitForFunction(()=>document.querySelector('.review-solution .answer-badge'));
    if(withInk){
      await page.locator('.ink-look summary').click();
      await page.locator('.ink-preview .ink-layer').first().waitFor();
    }
    return page.evaluate(()=>{
      const text=s=>document.querySelector(s)?.textContent??null;
      return {pick:text('.review-pick'),key:text('.review-solution .answer-badge'),state:text('.review-mark'),
        label:text('.ink-look summary'),stroke:!!document.querySelector('.ink-preview .ink-strokes path'),
        marks:[...document.querySelectorAll('.ink-preview [data-ink-mark]')].map(x=>[x.dataset.inkMark,x.textContent,x.querySelector('circle')?.getAttribute('fill')??null])};
    });
  };
  const fromSheet=async(selector,n,withInk)=>{
    await page.locator(selector).click();
    if(n)await page.selectOption('[data-review-number]',String(n));
    const view=await read(withInk);
    await page.locator('[data-review-back]').click();
    await page.locator('#sheet-reading').waitFor();
    return view;
  };
  await page.evaluate(()=>window.openRound('roundA'));
  const reading=await fromSheet('#sheet-reading',2);
  const review=await fromSheet('[data-sheet-review]');
  const correct=await fromSheet('#sheet-reading',3);
  await page.evaluate(()=>window.openRound('roundB'));
  const other=await fromSheet('[data-sheet-review]',null,false);
  await page.evaluate(()=>new Promise(resolve=>{
    const modal=document.querySelector('#modal');
    modal.addEventListener('close',()=>resolve(),{once:true});modal.close();
  }));
  await page.evaluate(()=>window.theme());
  const theme=await read();
  assert.deepEqual(errors,[]);
  assert.equal(before,await page.evaluate(()=>window.snapshot()));
  assert.deepEqual([other.pick,other.label],['내 답 4번',null]);
  assert.equal(correct.key,'등록한 정답 2번');
  assert.deepEqual(correct.marks,[['ring','',null],['choice','2','#101113']]);
  const cleared={pick:null,key:'정답 미확보',state:'오답',label:'내 필기 보기',stroke:true,marks:[['slash','',null]]};
  assert.deepEqual({reading,review,theme},{reading:cleared,review:cleared,theme:cleared});
  assert.equal(latest.choice,packet.choice);
  assert.deepEqual(latest.ink,{topic:'run',mark:{choice:0,keys:[],doubt:false,pencil:true,wrong:true}});
}

const engine=process.env.YU_TEST_ENGINE==='webkit'?webkit:chromium;
const executablePath=engine===chromium?process.env.YU_BROWSER:undefined;
const skip=!executablePath&&!existsSync(engine.executablePath())&&'Local browser required';
async function isolated(t){
  const context=await engine.launchPersistentContext('',{executablePath,serviceWorkers:'block',locale:'ko-KR',
    hasTouch:true,reducedMotion:'reduce',viewport:{width:1194,height:834}});
  t.after(()=>context.close());
  return context;
}
for(const reason of [false,true])test(engine.name()+' clear and reopen a topic answer '+(reason?'with reason':'without reason'),
  {skip},async t=>exercise(await isolated(t),reason));

test(engine.name()+' a legacy answer without details and an actual omission remain distinct',{skip},async t=>{
  const {page,errors}=await mount(await isolated(t),true);
  const before=await page.evaluate(()=>window.snapshot());
  const {first,packet,manual,latest}=await page.evaluate(()=>window.afterSave());
  assert.deepEqual(first,{choice:0,wrong:true,keys:[5],blue:false,doubt:false,omitted:true});
  assert.deepEqual(packet,{choice:1,wrong:true,keys:[3],blue:true,doubt:true,omitted:false});
  assert.deepEqual(manual,[2]);
  assert.equal(latest.choice,1);
  await page.evaluate(()=>window.openRound('roundA'));
  await page.locator('#sheet-reading').click();
  await page.selectOption('[data-review-number]','1');
  await page.locator('.review-solution .answer-badge').waitFor();
  assert.equal(await page.locator('.review-pick').count(),0);
  await page.selectOption('[data-review-number]','2');
  assert.equal(await page.locator('.review-pick').innerText(),'내 답 1번');
  await page.locator('.ink-look summary').click();
  const choices=page.locator('.ink-preview [data-ink-mark=choice]');
  await choices.first().waitFor();
  assert.deepEqual(await choices.evaluateAll(nodes=>nodes.map(n=>[n.textContent,n.querySelector('circle').getAttribute('fill')])),
    [['1','#299fdc'],['3','#da2b30']]);
  assert.equal(await page.locator('.ink-preview [data-ink-mark=flag]').count(),1);
  assert.deepEqual(errors,[]);
  assert.equal(before,await page.evaluate(()=>window.snapshot()));
});

async function legacyEditor(t){
  const {page,errors}=await mount(await isolated(t),true);
  const before=await page.evaluate(()=>window.snapshot());
  const inspect=()=>page.evaluate(async()=>{
    const {state}=await import('/src/db.js');
    const {paperResult}=await import('/src/workbook-ui.js');
    const {sheetOmissions}=await import('/src/workbook-board.js');
    const w=(await state()).worksheets[0],a=w.attempts[0];
    return [sheetOmissions(w,a),paperResult(w,a),document.querySelector('[data-omit]')?.textContent??null,
      document.querySelector('#sheet-score').textContent];
  });
  const open=()=>page.evaluate(async()=>{
    await window.openRound('roundA');
    document.querySelector('[data-toggle-grid]').click();
    const root=document.querySelector('.quick-marks');
    root.open=true;root.ontoggle();
    root.querySelector('[data-quick="2"]').click();
    return [document.querySelector('#sheet-confirm').disabled,root.querySelector('[data-picked="1"]').ariaPressed];
  });
  const save=()=>page.evaluate(()=>document.querySelector('#sheet-confirm').onclick());
  assert.deepEqual(await open(),[true,'true']);
  assert.equal(await page.evaluate(()=>window.snapshot()),before);
  return {page,errors,before,inspect,open,save};
}

test(engine.name()+' first clear survives a cancelled save and a tab draft without destroying the stroke',{skip},async t=>{
  const {page,errors,before,open,save}=await legacyEditor(t);
  await page.locator('.quick-marks [data-picked="1"]').click();
  await page.evaluate(async()=>{
    const ask=window.confirm;
    window.confirm=()=>false;
    try{await document.querySelector('#sheet-confirm').onclick()}finally{window.confirm=ask}
  });
  assert.equal(await page.evaluate(()=>window.snapshot()),before);
  assert.deepEqual(await open(),[false,'false']);
  await save();
  const {round,kept,first,packet,manual,latest}=await page.evaluate(()=>window.afterSave());
  assert.ok(kept&&first.omitted);
  assert.deepEqual(round.parents,['r1']);
  assert.deepEqual(round.details,{});
  assert.deepEqual(round.wrong,[1,2]);
  assert.deepEqual(packet,{choice:0,keys:[],wrong:true,doubt:false,blue:false,omitted:false});
  assert.deepEqual(manual,[]);
  assert.equal(latest.choice,0);
  assert.deepEqual(await open(),[true,'false']);
  await page.locator('#sheet-reading').click();
  await page.selectOption('[data-review-number]','2');
  await page.locator('.review-solution .answer-badge').waitFor();
  await page.locator('.ink-look summary').click();
  await page.locator('.ink-preview .ink-strokes path').first().waitFor({state:'attached'});
  assert.equal(await page.locator('.review-pick').count(),0);
  assert.deepEqual(await page.locator('.ink-preview [data-ink-mark]').evaluateAll(nodes=>nodes.map(n=>n.dataset.inkMark)),['slash']);
  assert.deepEqual(JSON.parse(await page.evaluate(()=>window.snapshot()))[1],JSON.parse(before)[1]);
  assert.deepEqual(errors,[]);
});

test(engine.name()+' a reason edit preserves another answer and correcting a blank updates every retry entry',{skip},async t=>{
  const {page,errors,before,inspect,open,save}=await legacyEditor(t);
  const blanks=[[1],{missed:1,wrong:1,flags:0},'미응답 1문항 풀기'];
  assert.deepEqual((await inspect()).slice(0,3),blanks);
  await page.locator('.quick-marks [data-quick="1"]').click();
  await page.locator('.quick-marks [data-cause="단순 실수"]').click();
  await save();
  const first=await page.evaluate(()=>window.afterSave());
  assert.deepEqual(first.round.details,{1:{choice:0,reason:'단순 실수'},2:{choice:1,reason:''}});
  assert.ok(first.first.omitted&&first.kept);
  assert.deepEqual(first.packet,{choice:1,wrong:true,keys:[3],blue:true,doubt:true,omitted:false});
  assert.deepEqual(first.manual,[2]);
  assert.equal(first.latest.choice,1);
  assert.deepEqual(await open(),[true,'true']);
  const prior=await inspect();
  assert.deepEqual(prior.slice(0,3),blanks);
  assert.match(prior[3],/미응답 1 포함/);
  await page.locator('.quick-marks [data-quick="1"]').click();
  await page.locator('.quick-marks [data-picked="2"]').click();
  await save();
  const now=await inspect();
  assert.deepEqual(now.slice(0,3),[[],{missed:0,wrong:2,flags:0},null]);
  assert.doesNotMatch(now[3],/미응답/);
  assert.match(now[3],/1 \/ 3/);
  const next=await page.evaluate(()=>window.afterSave());
  assert.ok(next.kept);
  assert.equal(next.round.created,first.round.created);
  assert.deepEqual(next.round.wrong,[1,2]);
  assert.deepEqual(next.first,{choice:2,wrong:true,keys:[],doubt:false,blue:false,omitted:false});
  assert.deepEqual(next.packet,first.packet);
  assert.deepEqual(JSON.parse(await page.evaluate(()=>window.snapshot()))[1],JSON.parse(before)[1]);
  assert.deepEqual(errors,[]);
});

test(engine.name()+' failed confirmation rolls back the first clear and a stale draft cannot overwrite a newer grade',{skip},async t=>{
  const {page,errors,save}=await legacyEditor(t);
  await page.locator('.quick-marks [data-picked="1"]').click();
  const advance=stage=>page.evaluate(async stage=>{
    const {change}=await import('/src/db.js');
    await change(s=>{
      if(stage==='missing')s.documents[0].deleted=true;
      else{
        delete s.documents[0].deleted;
        const a=s.worksheets[0].attempts[0];
        a.revision='newer';a.parents=['r1'];a.details={2:{choice:4,reason:''}};
      }
    });
    return window.snapshot();
  },stage);
  for(const [stage,message] of [['missing',/원본 시험지를 복구/],['newer',/채점 기록이 바뀌었습니다/]]){
    const saved=await advance(stage);
    await save();
    assert.match(await page.locator('#notice').textContent(),message);
    assert.equal(await page.evaluate(()=>window.snapshot()),saved);
    assert.equal(await page.locator('#sheet-confirm').isDisabled(),false);
  }
  assert.deepEqual(errors,[]);
});
