import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {chromium,webkit} from 'playwright';
import {testServer} from '../scripts/test-server.mjs';

const engine=process.env.YU_TEST_ENGINE==='webkit'?webkit:chromium;
const executablePath=engine===chromium?process.env.YU_BROWSER:undefined;
const skip=!executablePath&&!existsSync(engine.executablePath())&&'Local browser required';

async function exercise(kind){
  let ticket;
  window.yuDevice={platform:'iPad',build:15};
  window.webkit={messageHandlers:{yuPad:{postMessage:async m=>{if(m.action==='open')ticket=m.ticket}}}};
  const {initial}=await import('/proof-src/model.js');
  const {transaction,state,entries}=await import('/proof-src/db.js');
  const {keyOf}=await import('/proof-src/ink-records.js');
  const {openWorkbook}=await import('/proof-src/workbook-board.js');
  const {dispatch}=await import('/proof-src/ipad-board.js');
  const split=kind==='split',mixed=kind==='mixed';
  const hash='a'.repeat(64),id='b'.repeat(64),created=new Date().toISOString();
  const sizes=split?Array(20).fill(4):[4,mixed?5:4,4,4];
  const refs=sizes.map((_,i)=>({doc:split&&i<10?'first':'demo',number:split?i%10+1:i+1}));
  const rows=[
    {choice:1,keys:[1],blue:true,doubt:false},
    mixed?{choice:5,keys:[5],doubt:false}:{choice:0,keys:[2],omitted:true,doubt:false},
    {choice:1,keys:[3],manual:true,blue:true,doubt:true},
    {choice:4,keys:[4],doubt:true}
  ];
  const a={id:'round',revision:'r',created,updated:created,confirmed:true,
    wrong:mixed?[3]:[2,3],uncertain:[4],details:{3:{choice:1,reason:''},4:{choice:4,reason:''}}};
  const sheet={id,hash,title:'연습',created,refs,attempts:[a],topicPractice:true,practiceRunId:'run',
    topicPicks:{attempt:a.id,rows},inkPaper:{hash,layout:{version:1,pages:1,sizes,targets:[],zones:[]}}};
  if(mixed)sheet.practiceOrigin='next';
  const page={attempt:a.id,hash,number:0,page:0,count:split?10:4,revision:'ink',parents:[],updated:created,
    grade:'old',manual:[1],keys:{1:[2]},marks:{1:{choice:2,blue:true,doubt:true}}};
  if(kind==='initial'){a.parents=[];delete a.details}
  if(kind==='clear'){
    Object.assign(rows[3],{manual:true,blue:true});
    sheet.attempts.push({...a,id:'other',revision:'board-grade',board:true,parents:['draft'],
      details:{3:{choice:2,reason:''},4:{choice:4,reason:''}},
      boardPicks:{1:rows[0],2:rows[1],3:{choice:2,keys:[3],doubt:false},4:{choice:4,keys:[4],doubt:true}}});
  }
  if(kind==='other')sheet.topicPicks.attempt='other';
  if(kind==='changed'){
    a.details[3].choice=2;
    a.wrong=[1,3];
  }
  if(kind==='stale'||kind==='overwrite'||kind==='board-clear'||split){
    a.board=true;
    if(kind==='overwrite'||kind==='board-clear'){
      a.boardPicks=Object.fromEntries(rows.map((row,i)=>[i+1,row]));
      if(kind==='overwrite')a.details[3]={choice:0,reason:'직접 수정'};
      else{a.parents=[page.grade];delete a.details[3]}
    }
    if(split){
      delete sheet.topicPicks;delete sheet.topicPractice;delete sheet.practiceRunId;
      sheet.numbering='subjects-3-v1';
      a.gradedSubject='영어';a.wrong=[11];a.uncertain=[];a.details={11:{choice:2,reason:''}};
      a.boardPicks=Object.fromEntries(Array.from({length:10},(_,i)=>[11+i,
        {choice:i?1:2,keys:[1],doubt:false,blue:i===0}]));
      a.boardPicks[12].blue=true;
      Object.assign(page,{grade:a.revision,keys:{},marks:{}});
      for(let i=1;i<=10;i++){page.keys[i]=[1];page.marks[i]={choice:i===1?2:1,blue:i===1}}
    }
  }
  if(kind==='invalid')rows[0]={choice:5,keys:[1],doubt:false};
  const doc={id:'demo',subject:split?'영어':'행정법',title:'연습',type:'기출문제지',hash,count:split?10:refs.length};
  const documents=split?[{...doc,id:'first',subject:'국어',hash:'c'.repeat(64)},doc]:[doc];
  const questions=refs.map((r,i)=>({...r,id:r.doc+'#'+r.number,text:'문항 '+r.number+'\n① A\n② B\n③ C\n④ D'+(sizes[i]===5?'\n⑤ E':'')}));
  const archive={...initial(),documents,questions,worksheets:[sheet]};
  await transaction(['files','meta'],'readwrite',({files,meta})=>{
    files.put(new Blob(['synthetic']),hash);meta.put(archive,'archive');
    if(kind==='stale'||kind==='overwrite'||kind==='board-clear'||split)meta.put(page,keyOf(page));
  });
  const snapshot=async()=>JSON.stringify([(await state()).worksheets,await entries('pencil:1:')]);
  const before=await snapshot();
  await openWorkbook({id,attemptId:a.id});
  const result=await dispatch(ticket,'open');
  if(result.startsWith('!:'))return result;
  const packet=JSON.parse(result),scope=packet.scope;
  const review=async n=>{
    const shown=await dispatch(ticket,'review',{scope,n});
    if(shown!=='ok')throw Error(shown);
    const text=document.querySelector('.pad-reading .review-solution').textContent;
    await dispatch(ticket,'review-close',{scope});
    return text.includes('직접 확인');
  };
  const labels=[await review(1),await review(3)];
  const unchanged=before===await snapshot();
  let fresh;
  if(kind==='base')fresh=JSON.parse(await dispatch(ticket,'fresh',{scope}));
  await dispatch(ticket,'leave',{scope:fresh?.scope||scope,action:'close'});
  if(kind==='clear'){
    document.body.innerHTML='<main id="app"></main><p id="notice" hidden></p><dialog id="modal"><div class="modal-backdrop"></div><div class="modal-panel"><form method="dialog"><span class="sheet-grip"></span><button>×</button></form><section></section></div></dialog>';
    const {openSheet}=await import('/proof-src/worksheet-ui.js');
    const {checkWorksheets}=await import('/proof-src/worksheet-model.js');
    const q=s=>document.querySelector(s);
    await openSheet(id,undefined,a.id);
    const clear=async(n,choice)=>{
      q('[data-toggle-grid]').click();
      const root=q('.quick-marks');
      root.open=true;root.ontoggle();
      root.querySelector('[data-quick="'+n+'"]').click();
      const selected=()=>root.querySelector('[data-picked="'+choice+'"]');
      const was=selected().getAttribute('aria-pressed');
      selected().click();
      const now=selected().getAttribute('aria-pressed');
      await q('#sheet-confirm').onclick();
      const saved=(await state()).worksheets[0];
      checkWorksheets([saved],new Map([[doc.id,doc]]));
      const selectedId=q('#sheet-attempt').value;
      ticket=null;
      await q('#sheet-pencil').onclick();
      if(!ticket)throw Error('Missing workbook');
      const opened=JSON.parse(await dispatch(ticket,'open'));
      const manualLabel=await review(n);
      await dispatch(ticket,'leave',{scope:opened.scope,action:'close'});
      return {was,now,selectedId,opened,manualLabel,saved:saved.attempts[0]};
    };
    const flagged=await clear(4,4),wrong=await clear(3,1);
    const final=(await state()).worksheets[0];
    await openWorkbook({id,attemptId:'other'});
    const other=JSON.parse(await dispatch(ticket,'open'));
    await dispatch(ticket,'leave',{scope:other.scope,action:'close'});
    return {packet,unchanged,flagged,wrong,other,
      kept:JSON.stringify([final.topicPicks,final.attempts[1]])===JSON.stringify([sheet.topicPicks,sheet.attempts[1]])};
  }
  return {packet,labels,unchanged,fresh};
}

test('reopen a graded workbook without borrowing adjacent answers or stale labels',{skip},async t=>{
  const server=testServer({sourceModules:true});
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  const origin='http://127.0.0.1:'+server.address().port;
  t.after(()=>server.close());
  const cases=['base','mixed','other','changed','stale','overwrite','split','invalid','initial','clear','board-clear'];
  for(const kind of cases)await t.test(kind,async t=>{
    const context=await engine.launchPersistentContext('',{executablePath,serviceWorkers:'block'});
    t.after(()=>context.close());
    const p=context.pages()[0]||await context.newPage(),errors=[];
    if(kind==='clear'){
      await p.emulateMedia({reducedMotion:'reduce'});
      p.on('dialog',d=>d.type()==='confirm'&&d.message().startsWith('이번 회차의 채점 기록을 수정할까요?')?d.accept():d.dismiss());
    }
    p.on('pageerror',e=>errors.push(e.message));
    await p.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
    await p.goto(origin+'/yu-study/proof.html');
    const result=await p.evaluate(exercise,kind);
    assert.deepEqual(errors,[]);
    if(kind==='invalid')return assert.match(result,/^!:표시한 답/);
    assert.equal(typeof result,'object',String(result));
    const {packet:q,labels,unchanged,fresh}=result,m=q.marks;
    assert.equal(unchanged,true);
    assert.equal(q.scope,'round');
    if(kind==='base'||kind==='mixed'||kind==='initial'){
      const five=kind==='mixed';
      assert.deepEqual(Object.values(m).map(v=>v.choice),[1,five?5:0,1,4]);
      assert.deepEqual(Object.values(m).map(v=>v.wrong),[false,!five,true,false]);
      assert.deepEqual(Object.values(m).map(v=>v.keys),[[1],[five?5:2],[3],[4]]);
      assert.deepEqual(Object.values(m).map(v=>v.omitted),[false,!five,false,false]);
      assert.deepEqual(Object.values(m).map(v=>v.blue),[true,false,true,false]);
      assert.deepEqual(Object.values(m).map(v=>v.doubt),[false,false,true,true]);
      assert.deepEqual(q.manual,[3]);assert.deepEqual(labels,[false,true]);
      if(kind==='base'){assert.ok(fresh);assert.notEqual(fresh.scope,q.scope);assert.deepEqual(fresh.manual,[]);assert.deepEqual(fresh.marks,{})}
    }else if(kind==='split'){
      assert.equal(q.sizes.length,10);
      assert.deepEqual([m[1].choice,m[1].blue,m[1].wrong,m[1].keys],[2,true,true,[1]]);
      assert.equal(m[2].blue,true);
      assert.deepEqual(q.manual,[1]);assert.deepEqual(labels,[true,false]);
    }else if(kind==='clear'){
      const {flagged,wrong,other,kept}=result;
      assert.equal(kept,true);
      assert.deepEqual(q.manual,[3,4]);
      assert.deepEqual(flagged.saved.details,{3:{choice:1,reason:''}});
      assert.deepEqual(wrong.saved.details,{});
      assert.deepEqual(flagged.saved.parents,['r']);
      assert.deepEqual(wrong.saved.parents,['r',flagged.saved.revision]);
      assert.notEqual(wrong.saved.revision,flagged.saved.revision);
      for(const {was,now,selectedId,opened,manualLabel,saved} of [flagged,wrong]){
        assert.deepEqual([was,now,selectedId,opened.scope],['true','false','round','round']);
        assert.deepEqual([saved.wrong,saved.uncertain],[[2,3],[4]]);
        assert.deepEqual(opened.marks[1],m[1]);
        assert.deepEqual(opened.marks[2],m[2]);
        assert.deepEqual(opened.marks[4],{choice:0,keys:[],blue:false,doubt:true,wrong:false,omitted:false});
        assert.equal(manualLabel,false);
      }
      assert.deepEqual(flagged.opened.marks[3],m[3]);
      assert.deepEqual(flagged.opened.manual,[3]);
      assert.deepEqual(wrong.opened.manual,[]);
      assert.deepEqual(wrong.opened.marks[3],{choice:0,keys:[],blue:false,doubt:false,wrong:true,omitted:false});
      assert.deepEqual([other.scope,other.marks[3].choice,other.manual],['other',2,[]]);
    }else if(kind==='overwrite'||kind==='board-clear'){
      assert.deepEqual(q.manual,[]);assert.deepEqual(labels,[false,false]);
      assert.deepEqual(m[3],{choice:0,wrong:true,keys:[],blue:false,doubt:false,omitted:false});
      assert.deepEqual([m[1].choice,m[1].blue,m[2].omitted],[1,true,true]);
    }else{
      assert.deepEqual(q.manual,[]);assert.deepEqual(labels,[false,false]);
      assert.deepEqual([m[1].choice,m[1].keys,m[1].blue,m[1].doubt],[0,[],false,false]);
      assert.deepEqual([m[3].choice,m[3].keys,m[3].blue,m[3].doubt],[kind==='changed'?2:1,[],false,false]);
      assert.equal(m[2].omitted,false);
    }
  });
});
