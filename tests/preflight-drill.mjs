import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {chromium,webkit} from 'playwright';
import {testServer} from '../scripts/test-server.mjs';

const engine=process.env.YU_TEST_ENGINE==='webkit'?webkit:chromium;
const executablePath=engine===chromium?process.env.YU_BROWSER:undefined;
const skip=!executablePath&&!existsSync(engine.executablePath())&&'Install Playwright WebKit or set YU_BROWSER to Chrome';

async function isolated(t){
  const server=testServer({sourceModules:true});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  const origin='http://127.0.0.1:'+server.address().port;
  // In-memory WebKit on Windows cannot write a Blob into IndexedDB.
  // Give it an isolated, automatically removed profile for this test.
  const opts={reducedMotion:'reduce',locale:'ko-KR'};
  const browser=engine===webkit?await engine.launchPersistentContext('',opts):await engine.launch({executablePath});
  t.after(()=>browser.close());
  const page=await browser.newPage(opts);
  page.setDefaultTimeout(5000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  t.after(()=>assert.deepEqual(errors,[]));
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  await page.goto(origin+'/yu-study/proof.html');
  await page.evaluate(async()=>{
    document.body.innerHTML='<main id="app"></main><p id="notice"></p>';
    window.yuDevice={platform:'iPad',build:9};
    window.tickets=[];
    window.webkit={messageHandlers:{yuPad:{postMessage:async m=>{if(m.action==='open')tickets.push(m.ticket)}}}};
    const {initial}=await import('/proof-src/model.js');
    const {transaction}=await import('/proof-src/db.js');
    const {startDrill}=await import('/proof-src/study-drill.js');
    const subject='영어',choices=['red','blue','green','yellow'];
    const doc={id:'sample',title:'가상 원문',subject,count:7,year:'2025',hash:'a'.repeat(64),kind:'문제지'};
    const make=(n,answer='1',body='Question '+n,opts=choices,d=doc)=>({
      id:d.id+'#'+n,doc:d.id,number:n,subject,text:n+'. '+body+'\n'+opts.map((o,i)=>'①②③④'[i]+' '+o).join('\n'),
      ...(answer?{solution:{answer}}:{})
    });
    const s=initial();
    s.documents=[doc,{...doc,id:'copy',form:'B',hash:'b'.repeat(64)}];
    s.questions=Array.from({length:7},(_,i)=>make(i+1));
    await transaction(['files'],'readwrite',({files})=>{
      for(const d of s.documents)files.put(new Blob(['fake',d.id]),d.hash);
    });
    const run=async(qs,refs=qs.map(q=>q.id))=>{
      const opener=document.createElement('button');
      document.querySelector('#app').append(opener);
      const archive={...s,questions:qs},before=JSON.stringify(archive);
      let result;
      try{
        await startDrill({archive,refs,opener,origin:'next',title:'가상',
          onUnavailable:()=>{result=[]},
          onStart:(id,items)=>{result=items.map(i=>[i.key,i.answers.join(',')]);opener.remove()}});
        if(JSON.stringify(archive)!==before)throw Error('source was changed');
        return result;
      }finally{opener.remove()}
    };
    window.demo={s,doc,make,run,choices};
  });
  return page;
}

async function blindBoard(t){
  const page=await isolated(t);
  await page.evaluate(async()=>{
    const {s,doc}=demo;
    const db=await import('/proof-src/db.js');
    const {openInk}=await import('/proof-src/ink-store.js');
    const {keyOf,blindDraftKey}=await import('/proof-src/ink-records.js');
    const {nativePaper,dispatch}=await import('/proof-src/ipad-board.js');
    const attempt={id:'round',doc:doc.id,date:'2026-10-22'};
    s.sessions=[attempt];
    await db.putMeta('archive',s);
    const ink=await openInk(attempt.id,doc.hash);
    ink.set(1,{strokes:[{tool:'sky',width:1,points:[10,20,30,42]}],pencilKit:'YWJj'});
    await ink.flush();
    const drawing=ink.get(1);
    const pageKey=keyOf({...drawing,page:0});
    const draftKey=blindDraftKey('round');
    const launch=async()=>{
      const live=(await db.state()).sessions[0];
      await nativePaper({doc,attempt:live,pdf:{numPages:2},file:new Blob(['fake']),
        positions:async()=>({size:()=>4,pages:new Map(),numbers:new Map()}),
        signal:new AbortController().signal,getMinutes:()=>7,valid:()=>true,page:()=>1,
        baseDoc:d=>d,manual:()=>false,isLocked:a=>!!a.grading?.confirmed,
        roundName:()=>'1회',title:'영어',leave:action=>{demo.left=action}});
      demo.send=async(op,data={})=>{
        const reply=await dispatch(tickets.at(-1),op,{scope:'round',...data});
        if(reply.startsWith('!:'))throw Error(reply);
        return reply;
      };
      return JSON.parse(await demo.send('open'));
    };
    Object.assign(demo,{db,launch,pageKey,draftKey,drawing,drawingKey:keyOf(drawing),
      begin:()=>{demo.out=demo.send('leave',{action:'blind:7'}).catch(e=>e.message)},
      read:key=>db.get('meta',key)});
    await launch();
    for(let n=1;n<=6;n++)await demo.send('mark',{n,mark:{choice:n===2?2:1,doubt:n===2}});
    demo.original=await demo.read(pageKey);
    demo.begin();
  });
  await page.waitForFunction(()=>document.querySelector('.blind-review[open]')||document.querySelector('#notice').textContent);
  assert.equal(await page.locator('#notice').textContent(),'');
  return page;
}

test('blind retry hides original picks, restores draft, grades only original and preserves native drawing',{skip},async t=>{
  const page=await blindBoard(t);
  const styles=readFileSync('index.html','utf8').matchAll(/href="\.\/(src\/[\w-]+\.css)"/gu);
  const css=path=>readFileSync(path,'utf8').replace(/@import ['"]\.\/([\w-]+\.css)['"];/gu,(_,name)=>css('src/'+name));
  for(const [,path] of styles)await page.addStyleTag({content:css(path)});
  await page.setViewportSize({width:834,height:1194});
  const front=page.locator('.blind-review');
  await front.locator('article').getByText(/Question 2/).first().waitFor();
  for(const size of [{width:834,height:1194},{width:1194,height:834},{width:375,height:667}]){
    await page.setViewportSize(size);
    const audit=await front.evaluate(d=>{
      const area=d.getBoundingClientRect();
      return area.x>=0&&area.right<=innerWidth+1&&area.bottom<=innerHeight+1&&
        d.scrollWidth<=d.clientWidth+1&&d.scrollHeight<=d.clientHeight+1&&d.querySelector('header').offsetWidth>=d.clientWidth-2&&
        [...d.querySelectorAll('footer button')].every(b=>b.getBoundingClientRect().height>=44);
    });
    assert.ok(audit,JSON.stringify(size));
    if(process.env.YU_BLIND_SHOT&&size.width===1194)await page.screenshot({path:process.env.YU_BLIND_SHOT});
  }
  assert.equal(await front.locator('[aria-pressed=true],canvas,.answer-key').count(),0);
  assert.doesNotMatch(await front.textContent(),/정답|오답|해설|Question 1/);
  const pick=async n=>front.locator('[data-choices] [data-pick="'+n+'"]').click();
  await pick(1);
  await front.locator('[data-choices] [aria-pressed=true]').waitFor();
  await front.locator('[data-close]').click();
  assert.equal(await page.evaluate(()=>demo.out),'ok');
  assert.equal(await page.evaluate(async()=>{
    const {original,pageKey,read,db}=demo;
    return JSON.stringify(await read(pageKey))===JSON.stringify(original)&&!(await db.state()).sessions[0].grading;
  }),true);
  await page.evaluate(async()=>{await demo.launch();demo.begin()});
  await front.locator('[data-choices] [data-pick="1"][aria-pressed=true]').waitFor();
  await front.locator('[data-next]').click();
  assert.match(await front.locator('small').textContent(),/영어 7번/);
  await pick(1);
  await front.locator('[data-choices] [aria-pressed=true]').waitFor();
  await front.locator('[data-grade]').click();
  await page.waitForFunction(()=>document.querySelector('.blind-result')||!document.querySelector('.blind-review[aria-busy]'));
  assert.match(await front.textContent(),/정답 5 \/ 7/);
  assert.match(await front.textContent(),/미응답 → 1번 정답/);
  await front.locator('[data-close]').click();
  assert.equal(await page.evaluate(()=>demo.out),'ok');
  const check=await page.evaluate(async()=>{
    const {db,read,pageKey,drawingKey,drawing,draftKey,original}=demo;
    const g=(await db.state()).sessions[0].grading,record=await read(pageKey);
    const {observations}=await import('/proof-src/practice-history.js');
    const archive=await db.state(),attempt=archive.sessions[0],doc=archive.documents[0];
    const seen=observations({doc,attempt,record,archive},new Map([[doc.id,doc]]));
    return [g.wrong,g.minutes,g.blindReview?.grade===g.revision,g.blindReview?.rows.map(r=>[r.serial,r.original,r.retry]),
      seen.length,seen.filter(r=>!r.correct).length,
      (await read(draftKey))===undefined,JSON.stringify(record.marks)===JSON.stringify(original.marks),
      JSON.stringify(await read(drawingKey))===JSON.stringify(drawing),record.grade===g.revision,demo.left];
  });
  assert.deepEqual(check,[[2,7],7,true,[[2,2,1],[7,0,1]],6,1,true,true,true,true,'paper']);
});

test('blind commit rejects foreign draft and rolls grade and page back together',{skip},async t=>{
  const page=await blindBoard(t);
  await page.locator('[data-choices] [data-pick="1"]').click();
  await page.locator('[data-choices] [aria-pressed=true]').waitFor();
  await page.evaluate(async()=>demo.db.putMeta(demo.draftKey,{foreign:true}));
  await page.locator('[data-grade]').click();
  await page.waitForFunction(()=>!document.querySelector('.blind-review[aria-busy]'));
  assert.match(await page.locator('.blind-review [role=status]').textContent(),/달라졌어요/);
  await page.locator('[data-close]').click();
  assert.equal(await page.evaluate(()=>demo.out),'ok');
  assert.deepEqual(await page.evaluate(async()=>{
    const {db,pageKey,read,original,draftKey}=demo;
    return [!!(await db.state()).sessions[0].grading,JSON.stringify(original)===JSON.stringify(await read(pageKey)),
      await read(draftKey),demo.left];
  }),[false,true,{foreign:true},'close']);
});

test('blind draft is not silently applied to edited answers and ordinary grading still works',{skip},async t=>{
  const page=await blindBoard(t);
  await page.locator('[data-choices] [data-pick="1"]').click();
  await page.locator('[data-choices] [aria-pressed=true]').waitFor();
  await page.locator('[data-close]').click();
  assert.equal(await page.evaluate(()=>demo.out),'ok');
  await page.evaluate(async()=>{
    await demo.launch();
    await demo.send('mark',{n:2,mark:{choice:3,doubt:true}});
    demo.begin();
  });
  await page.locator('[data-grade]').getByText('다시 시작').waitFor();
  assert.equal(await page.locator('[data-pick]').count(),0);
  await page.locator('[data-grade]').click();
  await page.locator('[data-choices] [data-pick="1"]').waitFor();
  assert.equal(await page.locator('[data-pick][aria-pressed=true]').count(),0);
  await page.locator('[data-close]').click();
  assert.equal(await page.evaluate(()=>demo.out),'ok');
  const result=await page.evaluate(async()=>{
    const {launch,read,db,draftKey,pageKey,drawing,drawingKey}=demo;
    await launch();
    const grade=JSON.parse(await demo.send('grade',{answers:[1,3,1,1,1,1,0],minutes:5,blind:{attach:true}}));
    await demo.send('leave',{action:'paper'});
    return [grade.wrong,(await read(pageKey)).marks[2].choice,(await read(draftKey))===undefined,
      !!(await db.state()).sessions[0].grading.blindReview,JSON.stringify(await read(drawingKey))===JSON.stringify(drawing)];
  });
  assert.deepEqual(result,[[2,7],3,true,false,true]);
});

test('blind undo keeps original choices, invalidates comparison and does not leak draft into pencil snapshot',{skip},async t=>{
  const page=await blindBoard(t);
  await page.locator('[data-choices] [data-pick="1"]').click();
  await page.locator('[data-choices] [aria-pressed=true]').waitFor();
  const snapshot=await page.evaluate(async()=>{
    const {snapshotPencil}=await import('/proof-src/ink-records.js');
    const {db,read,draftKey}=demo;
    const result=await db.transaction(['meta'],'readonly',({meta},read,done)=>{
      const out={};snapshotPencil(meta,read,out);done(out);
    });
    const id=(await read(draftKey)).revision;
    return [JSON.stringify(result).includes(id),JSON.stringify(result).includes(demo.drawing.revision)];
  });
  assert.deepEqual(snapshot,[false,true]);
  await page.locator('[data-grade]').click();
  await page.locator('.blind-result').first().waitFor();
  await page.locator('[data-close]').click();
  assert.equal(await page.evaluate(()=>demo.out),'ok');
  const result=await page.evaluate(async()=>{
    const {read,launch,pageKey,drawing,drawingKey,original,db}=demo;
    const before=await launch();
    const after=JSON.parse(await demo.send('ungrade'));
    const page0=await read(pageKey),round=(await db.state()).sessions[0];
    await demo.send('leave',{action:'paper'});
    return [before.graded,after.graded,!!page0.grade,!!round.grading?.blindReview,!!page0.practiceTrace,
      page0.marks[2].choice===original.marks[2].choice,JSON.stringify(await read(drawingKey))===JSON.stringify(drawing)];
  });
  assert.deepEqual(result,[true,false,false,false,false,true,true]);
});

test('blind workbook uses printed English numbers and never grades the Korean half',{skip},async t=>{
  const page=await isolated(t);
  await page.evaluate(async()=>{
    const {s,doc,make,choices}=demo;
    const {putMeta,state}=await import('/proof-src/db.js');
    const {openWorkbook}=await import('/proof-src/workbook-board.js');
    const {dispatch}=await import('/proof-src/ipad-board.js');
    const when='2026-12-24T08:00:00Z';
    doc.count=10;
    const korean={...doc,id:'k',subject:'국어',hash:'c'.repeat(64)};
    s.documents=[korean,doc];
    s.questions=s.documents.flatMap(d=>Array.from({length:10},(_,i)=>({
      ...make(i+1,'1',d.subject+' 문제 '+(i+1),choices,d),subject:d.subject
    })));
    const refs=s.questions.map(({doc,number})=>({doc,number}));
    const id='pair',attemptId='english';
    s.worksheets=[{id,title:'합성 모의고사',numbering:'subjects-3-v1',refs,hash:doc.hash,created:when,
      attempts:[{id:attemptId,board:true,gradedSubject:'영어',confirmed:false,wrong:[],created:when,updated:when,revision:'old'}],
      inkPaper:{hash:doc.hash,layout:{version:1,pages:2,sizes:refs.map(()=>4),targets:[],zones:[]}}}];
    await putMeta('archive',s);
    await openWorkbook({id,attemptId});
    const send=async(op,data={})=>{
      const result=await dispatch(tickets.at(-1),op,{scope:attemptId,...data});
      if(result.startsWith('!:'))throw Error(result);
      return result;
    };
    if(JSON.parse(await send('open')).sizes.length!==10)throw Error('mixed subjects');
    for(let n=1;n<=10;n++)await send('mark',{n,mark:{choice:n===3?3:1,doubt:n===3}});
    demo.out=send('leave',{action:'blind:8'}).catch(e=>e.message);
    demo.state=state;
  });
  await page.waitForFunction(()=>document.querySelector('.blind-review[open]')||document.querySelector('#notice').textContent);
  assert.equal(await page.locator('#notice').textContent(),'');
  assert.match(await page.locator('.blind-review small').textContent(),/영어 3번 · 1 \/ 1/);
  assert.doesNotMatch(await page.locator('.blind-review').textContent(),/국어|영어 13번/);
  await page.locator('[data-choices] [data-pick="1"]').click();
  await page.locator('[data-choices] [aria-pressed=true]').waitFor();
  await page.locator('[data-grade]').click();
  await page.waitForFunction(()=>document.querySelector('.blind-result')||!document.querySelector('.blind-review[aria-busy]'));
  assert.match(await page.locator('.blind-review').textContent(),/정답 9 \/ 10/);
  await page.locator('[data-close]').click();
  assert.equal(await page.evaluate(()=>demo.out),'ok');
  assert.deepEqual(await page.evaluate(async()=>{
    const a=(await demo.state()).worksheets[0].attempts[0];
    return [a.gradedSubject,a.wrong,a.blindReview?.rows[0].serial,Object.keys(a.boardPicks).map(Number)];
  }),['영어',[13],13,[11,12,13,14,15,16,17,18,19,20]]);
});

test('next drill checks all eligible copies before picking a representative',{skip},async t=>{
  const page=await isolated(t);
  const cases=await page.evaluate(async()=>{
    const {s,make,run,choices}=demo;
    const a=make(4,'1','Same passage'),b=make(5,'2','Same passage'),c=make(6,'1','Same passage');
    const other=make(7,'1','Other passage');
    const shuffled=(key)=>make(4,key,'Same passage',['blue','red','green','yellow'],s.documents[1]);
    const absent=make(5,'','Same passage');
    const normal=s.questions.slice(0,3);
    let repeated;
    try{await run([a],[a.id,a.id])}catch(e){repeated=e.message}
    return {
      all:await run(s.questions),conflict:await run([...normal,a,b,c,other]),reverse:await run([other,b,c,a,...normal]),
      none:await run([b,a]),duplicate:await run([a,c]),missing:await run([absent,a]),missingLast:await run([a,absent]),
      unkeyed:await run([absent]),permuted:await run([a,shuffled('2')]),permutedFirst:await run([shuffled('2'),a]),
      wrongText:await run([a,shuffled('1')]),different:await run([a,other,make(5,'2','Same passage',[...choices.slice(0,3),'pink'])]),
      repeated
    };
  });
  const expected=(...ns)=>ns.map(n=>['sample#'+n,'1']);
  assert.deepEqual(cases.all,expected(1,2,3,4,5,6,7));
  assert.deepEqual(cases.conflict,expected(1,2,3,7));
  assert.deepEqual(cases.reverse,expected(7,1,2,3));
  for(const name of ['none','unkeyed','wrongText'])assert.deepEqual(cases[name],[],name);
  for(const name of ['duplicate','missing','missingLast','permuted'])assert.deepEqual(cases[name],expected(4),name);
  assert.deepEqual(cases.permutedFirst,[['copy#4','2']]);
  assert.deepEqual(cases.different,[...expected(4,7),['sample#5','2']]);
  assert.match(cases.repeated,/같은 문항/);
});

async function mountCard(t,{quick=false,missing=[5],conflict=false,scope=false}={}){
  const page=await isolated(t);
  await page.evaluate(async({quick,missing,conflict,scope})=>{
    const {s,doc,make,choices}=demo;
    const {putMeta,hash}=await import('/proof-src/db.js');
    const {mountNext}=await import('/proof-src/next-paper-ui.js');
    const when=new Date(Date.now()-10*86400000).toISOString();
    Object.assign(doc,{session:'orig',grade:'9급',exam:'국가직',title:'2025 국가직 9급 영어'});
    s.documents=[doc];
    s.sessions=[{id:'orig',doc:doc.id,date:when,solvedAt:when,grading:{total:7,confirmed:true,wrong:[1,2,3,4,5,6,7],updated:when}}];
    s.events=s.questions.map(q=>({id:q.id,session:'orig',date:when,number:q.number,q:q.id,doc:q.doc}));
    if(quick){
      const copy={id:'copy',title:'2024 지방직 9급 영어',count:20,type:'기출문제지',heldYear:2024,year:'2024',
        subject:doc.subject,exam:'지방직',grade:'9급',hash:'b'.repeat(64),kind:'문제지'};
      s.documents.push(copy);
      s.books=[{id:'book',subject:'영어',title:'가상',themes:[{id:'topic',subject:'영어',title:'가상',number:1}]}];
      s.questions[0].theme='topic';
      for(let n=1;n<=20;n++)s.questions.push({...make(n,'1','New question '+n,choices,copy),theme:n<=5?'topic':null});
    }
    const target=s.documents.at(-1),key=n=>target.id+'#'+n;
    if(scope){
      const {ruleEntry,setRule}=await import('/proof-src/question-scope.js');
      s.questions[2]=make(3,'1','우리말을 영어로 잘못 옮긴 것은?');
      setRule(s,ruleEntry(doc,5),'skip');
    }
    for(const n of missing)delete s.questions.find(q=>q.id===key(n)).solution;
    if(conflict){
      const a=s.questions.find(q=>q.id===key(4)),b=s.questions.find(q=>q.id===key(5));
      b.text=a.text.replace(/^4\./,'5.');b.solution={answer:'2'};
    }
    // If and only if the card starts the exact planned sequence, the
    // existing workbook is resumed. No PDF generation is needed.
    const refs=Array.from({length:quick?5:7},(_,i)=>({doc:target.id,number:i+1}))
      .filter(r=>!missing.includes(r.number)&&!(conflict&&[4,5].includes(r.number))&&!(scope&&[3,5].includes(r.number)));
    const id=await hash(new Blob(['topic practice 1','run']));
    if(refs.length)s.worksheets=[{id,title:'기존 회차',refs,practiceOrigin:'next',practiceRunId:'run',
      hash:target.hash,created:when,attempts:[{id:'existing',board:true,confirmed:false,wrong:[],created:when,updated:when,revision:'1'}],
      inkPaper:{hash:target.hash,layout:{version:1,pages:1,sizes:refs.map(()=>4),targets:[],zones:[]}}}];
    await putMeta('archive',s);
    const box=document.createElement('div');document.querySelector('#app').append(box);
    window.opened=[];
    await mountNext(box,s,doc,id=>opened.push(id),s,{mode:quick?'weak':'auto'},()=>{},undefined,undefined,
      {launch:id=>opened.push(id)});
  },{quick,missing,conflict,scope});
  return page;
}

for(const [name,params,label,ns] of [
  ['full review',{missing:[]},'7문항 풀기 · 약 10분',[1,2,3,4,5,6,7]],
  ['2027 filtered review',{missing:[],scope:true},'5문항 풀기 · 약 7분',[1,2,4,6,7]],
  ['review without a key',{missing:[5]},'6문항 풀기 · 약 8분',[1,2,3,4,6,7]],
  ['conflicting review copies',{missing:[],conflict:true},'5문항 풀기 · 약 7분',[1,2,3,6,7]],
  ['quick without a key',{quick:true,missing:[3]},'추천 4문항 풀기 · 약 6분',[1,2,4,5]]
]){
  test(name+' shows and opens exactly the verified sequence',{skip},async t=>{
    const page=await mountCard(t,params);
    const start=page.locator(params.quick?'[data-quick-run]':'[data-start-revisit]');
    assert.equal(await start.innerText(),label);
    if(params.quick){
      assert.equal(await page.textContent('[data-pick-print]'),'추천 4문항만 출력');
      assert.deepEqual(await page.locator('.practice-details li b').allTextContents(),ns.map(n=>n+'번'));
      assert.match(await page.textContent('[data-open]'),/28분/);
    }else assert.equal(await page.textContent('[data-revisit] .practice-meta'),'이전 오답 '+ns.length);
    await start.click();
    await page.waitForFunction(()=>tickets.length);
    const result=await page.evaluate(async()=>{
      const packet=JSON.parse(await window.yuStudyPadDispatch(tickets[0],'open',{}));
      const {state}=await import('/proof-src/db.js');
      const saved=await state();
      return [packet.scope,packet.locked,packet.sizes.length,saved.worksheets[0].refs.map(r=>r.number)];
    });
    assert.deepEqual(result,['existing',false,ns.length,ns]);
  });
}

test('2027 · restore a manual skip from the recommendation without losing the automatic exclusion',{skip},async t=>{
  const page=await mountCard(t,{scope:true,missing:[]});
  await page.locator('.question-exclusions summary').click();
  await page.locator('[data-include-question]').click();
  await page.waitForFunction(()=>document.querySelector('[data-start-revisit]')?.textContent.startsWith('6문항'));
  assert.equal(await page.locator('[data-include-question]').count(),0);
  const result=await page.evaluate(async()=>{
    const {state}=await import('/proof-src/db.js');
    const s=await state();
    return [s.questionPreferences[0].mode,s.events.length,s.worksheets[0].refs.map(r=>r.number)];
  });
  assert.deepEqual(result,['available',7,[1,2,4,6,7]]);
});

for(const change of ['shrink','replace','answer','late conflict','file']){
  test('a changed '+change+' requires a fresh card tap',{skip},async t=>{
    const quick=change==='replace'||change==='file';
    const page=await mountCard(t,{quick,missing:change==='shrink'?[]:[3]});
    await page.evaluate(async({change,quick})=>{
      const {state,putMeta,transaction}=await import('/proof-src/db.js');
      const s=await state(),q=n=>s.questions.find(v=>v.id===(quick?'copy#':'sample#')+n);
      if(change==='shrink')delete q(5).solution;
      if(change==='replace'){q(3).solution={answer:'1'};delete q(4).solution}
      if(change==='answer')q(1).solution={answer:'2'};
      if(change==='late conflict'){q(3).text=q(4).text.replace(/^4\./,'3.');q(3).solution={answer:'2'}}
      if(change==='file')await transaction(['files'],'readwrite',({files})=>files.delete(s.documents.at(-1).hash));
      await putMeta('archive',s);
    },{change,quick});
    await page.click(quick?'[data-quick-run]':'[data-start-revisit]');
    await page.waitForFunction(()=>document.querySelector('#notice').textContent||tickets.length);
    assert.match(await page.textContent('#notice'),/새 추천/);
    assert.equal(await page.evaluate(()=>tickets.length),0);
    assert.equal(await page.locator('.study-drill').count(),0);
    if(change==='shrink')assert.match(await page.textContent('[data-start-revisit]'),/6문항/);
    if(change==='late conflict')assert.match(await page.textContent('[data-start-revisit]'),/5문항/);
    if(change==='replace')assert.deepEqual(await page.locator('.practice-details li b').allTextContents(),['1번','2번','3번','5번']);
  });
}

test('zero valid items hides the drill while the original stays directly accessible',{skip},async t=>{
  const missing=[1,2,3,4,5,6,7];
  const review=await mountCard(t,{missing});
  assert.equal(await review.locator('[data-start-revisit]').count(),0);
  assert.match(await review.innerText('#app'),/미풀이 원본이 없습니다/);
  const quick=await mountCard(t,{missing,quick:true});
  assert.equal(await quick.locator('[data-quick-run],[data-pick-print]').count(),0);
  assert.equal(await quick.locator('[data-print-paper],[data-pdf]').count(),2);
  await quick.click('[data-open]');
  await quick.waitForFunction(()=>opened.length);
  assert.deepEqual(await quick.evaluate(()=>opened),['copy']);
});

test('transfer counts follow the selected references and only visible subsets are checked',{skip},async t=>{
  const page=await isolated(t);
  const out=await page.evaluate(async()=>{
    const {prepareCards}=await import('/proof-src/drill-preflight.js');
    const {s,doc}=demo;
    const ref=number=>({doc:doc.id,number});
    delete s.questions[1].solution;
    delete s.questions[5].text;
    const due=[1,2,4,6].map(n=>({latest:ref(n),miss:n!==4,rating:n===4?2:1}));
    const review={type:'review',refs:[1,2,3,4,6].map(ref)};
    const order=[review];
    await prepareCards(s,order,[],{schedule:{due},limit:1});
    const {count,transfer,misses,uncertain,refs}=order[0];
    const row={d:doc,quick:[1,3],estimate:{minutes:10}};
    const list=[row,row,row,row];
    await prepareCards(s,[row],list,{limit:3,pace:{base:new Map([['영어',{seconds:83}]])}});
    const empty=[{type:'review',refs:[ref(2)]},row];
    await prepareCards(s,empty,[row],{schedule:{due},limit:1});
    return {count,transfer,misses,uncertain,numbers:refs.map(r=>r.number),original:review.refs.length,
      checked:list.map(r=>!!r.preview),alternative:empty[0]===row,unchanged:!row.preview};
  });
  assert.deepEqual(out,{count:2,transfer:1,misses:1,uncertain:1,numbers:[1,3,4],original:5,
    checked:[true,true,true,false],alternative:true,unchanged:true});
});

test('2027 · only new automatic sets filter original question numbers, including a late text read',{skip},async t=>{
  const page=await isolated(t);
  const result=await page.evaluate(async()=>{
    const {s,make,doc}=demo;
    const {readDrills,prepareCards}=await import('/proof-src/drill-preflight.js');
    const {setRule,ruleEntry}=await import('/proof-src/question-scope.js');
    doc.subject='국어';
    s.documents=[doc];
    s.questions=[make(6,'1','㉠～㉣의 한자로 적절하지 않은 것은?'),make(2,'1','다음 글에서 추론할 수 있는 것은? 한자(漢字)'),
      make(4,'1','다음 시조의 주제는?'),make(1,'1','직접 제외'),make(7,'1','문맥상 의미는?')];
    setRule(s,ruleEntry(doc,1),'skip');
    const keys=s.questions.map(q=>q.id),before=JSON.stringify(s);
    const read=async(origin,draft)=>{
      const [set]=await readDrills(s,[keys],{origin,draft});
      return set.items.map(r=>r.number);
    };
    const review={type:'review',refs:keys.slice(0,4)},order=[review];
    const due=[2,7].map(number=>({latest:{doc:doc.id,number},miss:true}));
    await prepareCards(s,order,[],{schedule:{due},limit:1});
    const out={next:await read('next'),diagnosis:await read('diagnosis'),direct:await read('topic'),
      draft:await read('next',{refs:keys.map(key=>({key,stable:key}))}),
      filled:order[0].preview.refs.map(r=>r.number)};
    return {...out,preserved:before===JSON.stringify(s)};
  });
  assert.deepEqual(result,{next:[2,7],diagnosis:[2,7],direct:[6,2,4,1,7],draft:[6,2,4,1,7],filled:[2,7],preserved:true});
});

test('2027 · reader preference persists, stale draw cannot launch, restoring the original is reversible',{skip},async t=>{
  const page=await isolated(t);
  await page.evaluate(async()=>{
    const {s,doc}=demo;
    const {putMeta}=await import('/proof-src/db.js');
    const {readDrills}=await import('/proof-src/drill-preflight.js');
    const {showScopeButton}=await import('/proof-src/question-scope-ui.js');
    await putMeta('archive',s);
    const [set]=await readDrills(s,[['sample#2']],{origin:'next',card:true});
    window.preview=set.preview;
    const host=document.querySelector('#app');
    host.innerHTML='<div class="lesson-source"></div>';
    showScopeButton(host,{doc,number:2},s);
  });
  const restored=async()=>page.evaluate(async()=>{
    const {state}=await import('/proof-src/db.js');
    const {recheckDrill,readDrills}=await import('/proof-src/drill-preflight.js');
    const s=await state(),[now]=await readDrills(s,[['sample#2']],{origin:'next'});
    return [s.questionPreferences[0].mode,now.items.length,!!await recheckDrill(window.preview)];
  });
  await page.getByRole('button',{name:/에서 제외/}).click();
  await page.getByRole('button',{name:/다시 포함/}).waitFor();
  assert.deepEqual(await restored(),['skip',0,false]);
  await page.getByRole('button',{name:/다시 포함/}).click();
  await page.getByRole('button',{name:/에서 제외/}).waitFor();
  assert.deepEqual(await restored(),['available',1,false]);
});

test('focus uses only due grades, preserves the current set, and respects document & passage identity',{skip},async t=>{
  const page=await isolated(t);
  const out=await page.evaluate(async()=>{
    const {dueExtras,openFocus}=await import('/proof-src/confidence-view.js');
    const subject='영어',doc='a';
    const refs=[1,2,3].map(number=>({doc,number}));
    const grade=(number,override={},delay=1)=>({overdue:delay,last:'2026-12-01',
      latest:{number,doc,session:'a1',kind:'grade',correct:false,...override}});
    const schedule={docs:new Map([[doc,{subject}],['b',{subject:'국어'}]]),today:'2026-12-02',
      keyFor:(_,n)=>n===5?1:n,bodyOf:(_,n)=>n===6?'1':String(n),passageOf:(_,n)=>[1,7].includes(n)?'same':'',
      due:[grade(1),grade(2),grade(4,{doc:'b'}),grade(5),grade(6),grade(7),grade(8,{correct:true}),
        grade(9,{kind:'review'}),grade(10,{},-1),{...grade(11),last:'2026-12-02'},grade(12),
        grade(13,{correct:true,uncertain:true}),grade(14),grade(15)]};
    const added=dueExtras(schedule,refs,subject);
    const attempt={id:'p',board:true},title='practice';
    const rows=[{sheet:{refs:refs.concat(added),title,parentPaper:'round',attempts:[attempt]},attempt}];
    return [added.map(r=>r.number),dueExtras(schedule,[],subject).length,dueExtras(schedule,refs.slice(0,1),subject).length,
      dueExtras(schedule,Array(7).fill(refs[0]),subject).length,!!openFocus(rows,title,refs,'round'),!!openFocus(rows,title,refs,'other'),
      !!openFocus(rows,title,[...refs,...added].reverse(),'other'),!!openFocus(rows,title,[{doc,number:98}],'round')];
  });
  assert.deepEqual(out,[[12,13,14],0,1,1,true,false,true,false]);
});

test('2027 · grade recap jump, voluntary reflection and training priorities stay separate from score',{skip},async t=>{
  const page=await isolated(t);
  await page.evaluate(async()=>{
    const {s,doc}=demo;
    const {putMeta}=await import('/proof-src/db.js');
    const {confidenceView,focusOrder,focusRefs}=await import('/proof-src/confidence-view.js');
    const {confidenceRows}=await import('/proof-src/answer-review.js');
    const grading={confirmed:true,total:7,revision:'g-1',wrong:[1,2,3,5,6,7],details:{}};
    const attempt={id:'round',doc:doc.id,grading,date:new Date().toISOString()};
    s.sessions=[attempt];
    const record={page:0,number:0,count:7,attempt:attempt.id,grade:grading.revision,revision:'r-1',hash:doc.hash,
      parents:[],updated:attempt.date,marks:{},keys:{}};
    for(let n=1;n<=7;n++){
      const choice=n===4?1:2;
      record.marks[n]={choice,doubt:n===1||n===4};
      record.keys[n]=[1];
      grading.details[n]={choice,state:n===4?'정답':'오답',...(n===4?{uncertain:true}:{})};
    }
    const input={doc,attempt,record,archive:s};
    const {keyOf}=await import('/proof-src/ink-records.js');
    const {readerFocus}=await import('/proof-src/confidence-view.js');
    const view=document.createElement('div'),life=new AbortController();
    view.innerHTML='<div class="mock-head"><button data-note-size></button></div>';
    document.body.append(view);
    await putMeta(keyOf(record),record);
    await readerFocus(view,life.signal,input);
    if(view.querySelector('[data-reader-focus]')?.getAttribute('aria-label')!=='영어 오늘 집중훈련')throw Error('missing drill');
    const earlier=readerFocus(view,life.signal,input);
    await readerFocus(view,life.signal,{...input,subject:'국어'});
    await earlier;
    if(view.querySelector('[data-reader-focus]'))throw Error('stale subject');
    life.abort();view.remove();
    const box=confidenceView(input,i=>window.jumped=i);
    document.querySelector('#app').append(box);box.open=true;
    window.practiceOrder=archive=>focusRefs(focusOrder(confidenceRows(input),archive,doc.subject),
      s.questions.map(q=>({doc,number:q.number,answers:[q.number===5?2:1]}))).map(r=>r.number);
    await putMeta('archive',s);
  });
  await page.getByRole('button',{name:'1번 △ 오답 해설 열기',exact:true}).click();
  assert.equal(await page.evaluate(()=>window.jumped),1);
  assert.equal(await page.locator('.reflect-sure').count(),5);
  await page.getByRole('button',{name:'3번 확신했음',exact:true}).click();
  await page.locator('.reflect-sure[aria-pressed=true]').waitFor();
  const saved=await page.evaluate(async()=>{
    const {state}=await import('/proof-src/db.js');
    const s=await state();return [practiceOrder(s),s.sessions.length,s.sessions[0].grading.wrong,s.answerReflections.length];
  });
  assert.deepEqual(saved,[[3,2,6,7,1,4],1,[1,2,3,5,6,7],1]);
  const reflection=page.getByRole('combobox',{name:'4번 회고',exact:true});
  await reflection.selectOption('guess');
  await page.waitForFunction(()=>document.querySelector('.judgment-list select[aria-label="4번 회고"]').classList.contains('noted'));
  assert.deepEqual(await page.evaluate(async()=>{
    const s=await (await import('/proof-src/db.js')).state();
    return [s.answerReflections[1].reason,s.sessions[0].grading.wrong];
  }),['guess',[1,2,3,5,6,7]]);
  await reflection.selectOption('');
  await page.waitForFunction(()=>!document.querySelector('.judgment-list select[aria-label="4번 회고"]').disabled);
  // A new priority must not reorder a live draft with the same sources.
  await page.evaluate(async()=>{
    const {change}=await import('/proof-src/db.js');
    const {ruleEntry,setRule}=await import('/proof-src/question-scope.js');
    await change(s=>{
      const doc=s.documents[0];
      setRule(s,ruleEntry(doc,5),'skip');
      s.worksheets=[{id:'prior',title:'영어 · 오늘 집중훈련',practiceRunId:'prior-token',practiceOrigin:'diagnosis',
        refs:[1,2,3,4,6,7].map(number=>({doc:doc.id,number})),hash:doc.hash,created:new Date().toISOString(),
        attempts:[{id:'old',board:true,confirmed:false,wrong:[],created:'2026-12-30',updated:'2026-12-30',revision:'1'}],
        inkPaper:{hash:doc.hash,layout:{version:1,pages:1,sizes:Array(6).fill(4),targets:[],zones:[]}}}];
    });
  });
  const resumed=await page.evaluate(async()=>{
    const {state}=await import('/proof-src/db.js');
    const {resumeDrills}=await import('/proof-src/study-drill.js');
    const archive=await state();
    const box=document.createElement('div');document.body.append(box);
    const open=async subject=>{
      await resumeDrills(box,{archive,subject,origin:'next'});
      return box.querySelectorAll('[data-paper-do="resume"]').length;
    };
    const count=[await open('국어'),await open('영어')];
    count.push(box.querySelector('b')?.textContent);
    archive.worksheets[0].attempts[0].confirmed=true;
    count.push(await open('영어'));
    box.remove();return count;
  });
  assert.deepEqual(resumed,[0,1,'영어 · 오늘 집중훈련',0]);
  await page.locator('.launch-focus').click();
  await page.waitForFunction(()=>tickets.length||document.querySelector('#notice')?.textContent);
  const scope=await page.evaluate(async()=>{
    if(!tickets.length)return document.querySelector('#notice').textContent;
    const packet=JSON.parse(await window.yuStudyPadDispatch(tickets[0],'open',{}));
    return [packet.scope,packet.locked,packet.sizes.length];
  });
  assert.deepEqual(scope,['old',false,6]);
});
