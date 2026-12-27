import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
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
  const browser=await engine.launch({executablePath});
  t.after(()=>browser.close());
  const page=await browser.newPage({reducedMotion:'reduce',locale:'ko-KR'});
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

async function mountCard(t,{quick=false,missing=[5],conflict=false}={}){
  const page=await isolated(t);
  await page.evaluate(async({quick,missing,conflict})=>{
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
    for(const n of missing)delete s.questions.find(q=>q.id===key(n)).solution;
    if(conflict){
      const a=s.questions.find(q=>q.id===key(4)),b=s.questions.find(q=>q.id===key(5));
      b.text=a.text.replace(/^4\./,'5.');b.solution={answer:'2'};
    }
    // If and only if the card starts the exact planned sequence, the
    // existing workbook is resumed. No PDF generation is needed.
    const refs=Array.from({length:quick?5:7},(_,i)=>({doc:target.id,number:i+1}))
      .filter(r=>!missing.includes(r.number)&&!(conflict&&[4,5].includes(r.number)));
    const id=await hash(new Blob(['topic practice 1','run']));
    if(refs.length)s.worksheets=[{id,title:'기존 회차',refs,practiceOrigin:'next',practiceRunId:'run',
      hash:target.hash,created:when,attempts:[{id:'existing',board:true,confirmed:false,wrong:[],created:when,updated:when,revision:'1'}],
      inkPaper:{hash:target.hash,layout:{version:1,pages:1,sizes:refs.map(()=>4),targets:[],zones:[]}}}];
    await putMeta('archive',s);
    const box=document.createElement('div');document.querySelector('#app').append(box);
    window.opened=[];
    await mountNext(box,s,doc,id=>opened.push(id),s,{mode:quick?'weak':'auto'},()=>{},undefined,undefined,
      {launch:id=>opened.push(id)});
  },{quick,missing,conflict});
  return page;
}

for(const [name,params,label,ns] of [
  ['full review',{missing:[]},'7문항 풀기 · 약 10분',[1,2,3,4,5,6,7]],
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
