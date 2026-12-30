// This module is copied only into a disposable simulator installation.
export async function seed(){
 const load=s=>import('./proof-src/'+s+'.js');
 const {initial,validate}=await load('model'),{change,hash,entries,state}=await load('db');
 const [{items,digest},array]=await Promise.all([fetch('./demo.json').then(r=>r.json()),fetch('./demo.pdf').then(r=>r.arrayBuffer())]);
 const blob=new Blob([array],{type:'application/pdf'});
 if(await hash(blob)!==digest)throw Error('fixture checksum');
 const created=new Date().toISOString(),id='sample-paper',session=crypto.randomUUID();
 const doc={id,title:'영어 기출문제',filename:'test.pdf',count:items.length,exam:'국가직',year:'2026',form:'A',
      type:'기출문제지',subject:'영어',hash:digest,size:blob.size,session,created,tags:'',page:1,scanned:true,detected:{}};
 const db=initial();
 db.documents.push(doc);db.sessions.push({id:session,doc:id,date:created});
 for(let i=0;i<items.length;i++){
   const {text,regions,answer}=items[i],number=i+1;
   doc.detected[number]={regions,text};db.questions.push({id:id+'#'+number,doc:id,number,theme:null,secondary:[],regions,text,solution:{answer}});
 }
 // Original, synthetic text. Exercise the normal saved-note path instead
 // of substituting a screenshot or a different review view for the test.
 db.studyNotes=[
   {id:'demo-verb',kind:'explanation',origin:'사용자',title:'조동사 뒤의 동사 형태',
    questionIds:[id+'#1'],created,sources:[],answer:'1',localPaperHash:digest,
    body:'빈칸 바로 앞의 will을 먼저 본다. 조동사 뒤에는 동사원형이 오므로 ① open이 맞다.\n\n빈칸 뒤의 the new reading room은 open의 목적어다.\n전체 해석\n도서관은 금요일에 주민들에게 새 열람실을 개방할 예정이다.',
    options:[{number:1,ox:'O',reason:'will 뒤에 동사원형 open이 와서 ‘개방할 예정이다’가 된다.'},
             {number:2,ox:'X',reason:'주어가 단수여도 will 뒤에는 -s를 붙이지 않는다.'},
             {number:3,ox:'X',reason:'진행형은 will be opening으로 쓴다. 빈칸 앞에 be가 없다.'},
             {number:4,ox:'X',reason:'과거형 opened는 will 바로 뒤에 올 수 없다.'}]},
   {id:'demo-order',kind:'explanation',origin:'사용자',title:'방문 순서 파악',
    questionIds:[id+'#2'],created,sources:[],answer:'2',localPaperHash:digest,
    body:'first를 확인한 뒤 문장에서 순서를 나타내는 before를 찾는다. 투어에 참가하기 전에 안내대에서 지도를 받으라고 했으므로 ②가 맞다.\n전체 해석\n정원 투어에 참가하기 전에 안내대에서 지도를 받으세요. 돌아오는 길에도 필요하니 가지고 계세요.'}
 ];
 validate(db);
 await change(()=>db,[[digest,blob]],true);
 window.probeState=async()=>{
   const db=await state(),rows=await entries('pencil:1:');
   const g=db.sessions.find(s=>s.id===session).grading;
   return {events:db.events.length,strokes:rows.find(r=>r.attempt===session&&r.page===1)?.strokes.length,wrong:g?.wrong,
     graded:g?.confirmed, blue:rows.find(r=>r.attempt===session&&r.page===0)?.marks?.[2]?.blue};
 };
 window.probeWait=async sel=>{
   for(let i=0;i<250;i++){
     let node=document.querySelector(sel);if(node&&!node.disabled)return node;
     await new Promise(r=>setTimeout(r,60));
   }
   throw Error(sel+': '+document.body.innerText.slice(-480));
 };
 window.probeOpen=async()=>{
   const btn=await window.probeWait('#pencil-toggle');
   btn.click();return 'clicked';
 };
 window.probeAnswers=items.map(({answer})=>Number(answer));
 document.querySelector('[data-menu="1"]').click();
 (await window.probeWait('[data-card] .material-title')).click();
 await window.probeWait('#pencil-toggle');
 return 'prepared';
}
// Disposable simulator only. Observe the product reader, modal and real IDB.
// Do not call seed() when relaunching to verify a completed deletion.
export async function recordedRounds(reenter,landscapeRun=''){
 const {initial,validate}=await import('./proof-src/model.js');
 const {state,change,entries,transaction,hash,get}=await import('./proof-src/db.js');
 const {saveGrade}=await import('./proof-src/paper-grading.js');
 const {markAnswers}=await import('./proof-src/ink-grade.js');
 const {openInk}=await import('./proof-src/ink-store.js');
 const receipt='check-recorded-rounds',id='sample-rounds';
 const expect=(ok,what)=>{if(!ok)throw Error('round checks: '+what)};
 const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 async function waitFor(read){
   const end=performance.now()+15000;
   do{
     const value=read();if(value)return value;
     await new Promise(requestAnimationFrame);
   }while(performance.now()<end);
   throw Error('round checks: stage timed out');
 }
 async function snapshot(){
   const s=validate(await state()),d=s.documents.find(x=>x.id===id);
   expect(d?.count===20&&d.hash===await hash(await get('files',d.hash)),'paper checksum');
   const log=await transaction(['studyLog'],'readonly',({studyLog},read,done)=>read(studyLog.getAll(),done));
   return {hash:d.hash,current:d.session,ids:s.sessions.map(a=>a.id),
     grades:s.sessions.map(a=>a.grading),events:s.events.map(e=>[e.session,e.id]),
     ink:(await entries('pencil:1:')).map(r=>[r.attempt,r.page,r.revision,r.marks||r.strokes]),
     log:log.filter(r=>!r.removed&&r.doc===id).map(r=>[r.session,r.kind,r.id]),
     removed:(s.removedPaperRounds||[]).map(r=>[r.id,r.hash]),memo:s.questions[0].memo};
 }
 if(landscapeRun){
   const key='check-recorded-landscape-run';
   expect((localStorage.getItem(key)===landscapeRun)===reenter,'unexpected landscape restart');
   if(!reenter)localStorage.setItem(key,landscapeRun);
 }
 if(!reenter){
   const [{items,digest},blob]=await Promise.all([fetch('./rounds.json').then(r=>r.json()),fetch('./rounds.pdf').then(r=>r.blob())]);
   expect(items.length===20&&await hash(blob)===digest,'fixture');
   const ids=Array.from({length:3},()=>crypto.randomUUID()),created=new Date().toISOString();
   const d={id,title:'영어 합성 시험',filename:'rounds.pdf',subject:'영어',type:'기출문제지',year:'2026',exam:'국가직',grade:'9급',
     count:20,countKnown:true,form:'A',created,tags:'',size:blob.size,hash:digest,page:4,scanned:true,session:ids[2],detected:{}};
   const s=initial(),keys={},sizes={};
   s.documents.push(d);
   items.forEach(({text,regions,answer},i)=>{
     const number=i+1;
     keys[number]=[Number(answer)];sizes[number]=number===19?5:4;
     d.detected[number]={text,regions};
     s.questions.push({id:id+'#'+number,doc:id,number,text,regions,theme:null,secondary:[],solution:{answer}});
   });
   s.questions[0].memo='sample note';
   s.sessions=ids.map(session=>({id:session,doc:id,date:created}));
   await change(()=>s,[[digest,blob]],true);
   const writes=[];
   // The study log belongs to the live archive passed into change().
   await change(live=>ids.forEach((session,i)=>{
     const n=18+i,marks={[n]:{choice:keys[n][0]%4+1,pencil:true}};
     const {ready,wrong,edits}=markAnswers(20,sizes,marks,keys,{scoreBlanks:true});
     expect(ready&&wrong.length===20&&Object.values(edits).filter(e=>e.note==='미응답').length===19,'one wrong and nineteen blanks');
     const grade=saveGrade(live,live.documents[0],session,wrong,{finish:true,edits,minutes:10+i}).revision;
     writes.push({session,grade,marks});
   }));
   for(const [i,{session,marks,grade}] of writes.entries()){
     const pen=await openInk(session,digest);
     pen.set(0,{count:20,grade,marks,keys});
     pen.set(4,{strokes:[{tool:'black',width:2+i,points:[6900,8500,8000,8720]}]});
     await pen.flush();
   }
   const before=await snapshot();
   expect(equal(before.ids,ids)&&before.current===ids[2]&&before.ink.length===6&&before.grades.every(g=>g.confirmed&&g.wrong.length===20)&&
     ids.every(key=>before.log.some(([session,kind])=>session===key&&kind==='solved')),'stored rounds');
   localStorage.setItem(receipt,JSON.stringify(before));
 }
 const before=JSON.parse(localStorage.getItem(receipt)),target=before?.ids?.[2];
 expect(target&&new Set(before.ids).size===3,'prior receipt');
 const after={...before,current:before.ids[1],ids:before.ids.slice(0,2),grades:before.grades.slice(0,2),removed:[[target,before.hash]]};
 for(const key of ['events','ink','log'])after[key]=before[key].filter(row=>row[0]!==target);
 let firstLoss='',guarded,opens=0;
 function lost(reason){
   if(firstLoss)return;
   firstLoss=reason;
   if(guarded?.isConnected)guarded.setAttribute('aria-label','[round-lost-'+reason+']');
   console.error('recorded round lost',reason);
   window.webkit?.messageHandlers?.yuPad?.postMessage({action:'roundProbeLoss',reason}).catch(()=>{});
 }
 function stillCurrent(){
   const select=document.querySelector('#sessions');
   return guarded?.isConnected&&document.querySelector('#round-trigger')===guarded&&
     select?.value===target&&select.options.length===3&&select.selectedIndex===2;
 }
 function readyToTap(button){
   const root=button.closest('#app'),panel=button.closest('#reader-panel');
   if(document.hidden||!root||!panel||button.disabled||button.closest('[inert]')||root.hasAttribute('aria-busy'))return false;
   if([root,panel].some(node=>node.getAnimations().some(a=>a.pending||a.playState==='running')))return false;
   const {x,y,width,height}=button.getBoundingClientRect();
   return width>0&&height>0&&[x,y,width,height].every(Number.isFinite)&&
     button.contains(document.elementFromPoint(x+width/2,y+height/2));
 }
 const verify=async (name,expected)=>{
   const opener=await waitFor(()=>document.querySelector('#sessions')?.value===expected.current&&
     !document.querySelector('#modal[open]')&&document.querySelector('#grading:not([inert]) #round-trigger'));
   expect(equal(await snapshot(),expected),name+' persistence');
   expect(document.querySelector('#sessions').options.length===expected.ids.length,'wrong round count');
   if(landscapeRun){
     await waitFor(()=>{
       expect(!firstLoss&&opener.isConnected&&document.querySelector('#sessions')?.value===expected.current,'reader changed');
       return readyToTap(opener);
     });
     if(name==='ready'||name==='cancelled')guarded=opener;
   }
   const timing=window.roundTapTimings?.length?' tap-ms '+window.roundTapTimings.join(','):'';
   opener.setAttribute('aria-label',opener.getAttribute('aria-label').split(' [check-')[0]+' [check-'+name+']'+timing);
 };
 expect(equal(await snapshot(),reenter?after:before),'relaunch identity');
 document.querySelector('[data-menu="1"]').click();
 (await waitFor(()=>document.querySelector('[data-card] .material-title[data-doc="'+id+'"]'))).click();
 await waitFor(()=>document.querySelector('#pg')?.max==='4'&&document.querySelector('#pg').value==='4'&&
   /(?:^|\D)0점/.test(document.querySelector('#paper-score')?.textContent)&&
   document.querySelector('#pencil-toggle small')?.textContent==='1/20'&&
   document.querySelector('#pencil-toggle')?.getAttribute('aria-label')==='필기 보기 · 저장한 필기 답안 20문항 중 1개');
 await verify(reenter?'reopened':'ready',reenter?after:before);
 if(reenter){localStorage.removeItem(receipt);return 'reopened'}
 const timings=[];
 let swipe,down,actions=0,choices=0;
 if(landscapeRun){
   // Freeze the first departure. Never navigate back, reseed, or manufacture a tap.
   const checkRoute=()=>{if(guarded&&!stillCurrent())lost('route')};
   const route=new MutationObserver(checkRoute);
   route.observe(document.body,{childList:true,subtree:true});
   window.addEventListener('pagehide',()=>{if(guarded)lost('pagehide')},{once:true});
   document.addEventListener('change',checkRoute,true);
   document.addEventListener('click',e=>{
     if(!guarded||!e.target.closest('#round-trigger'))return;
     if(!e.isTrusted||!stillCurrent()||!guarded.contains(e.target)||opens!==choices)lost('tap');
     else opens++;
   },true);
 }
 // Capture only. The real delete control must receive a separate physical tap.
 document.addEventListener('pointerup',e=>{
   if(e.isTrusted&&e.target.closest('.round-row[data-index="2"] .round-pick'))swipe=e.timeStamp;
 },true);
 document.addEventListener('pointerdown',e=>{
   if(e.isTrusted&&e.target.closest('.round-row[data-index="2"][data-revealed] .round-remove'))down=e.timeStamp;
 },true);
 document.addEventListener('click',e=>{
   if(e.target.closest('.round-row[data-index="2"] .round-remove')){
     actions++;
     if(Number.isFinite(down-swipe)&&down>=swipe)timings.push(Math.round(down-swipe));
     down=swipe=undefined;
   }
   if(!e.target.closest('#modal [data-delete-round],#modal [data-cancel-round]'))return;
   const confirming=!!e.target.closest('[data-delete-round]');
   choices++;
   if(landscapeRun&&(firstLoss||!stillCurrent()||opens!==choices||!e.isTrusted)){
     lost('confirmation');return;
   }
   const valid=actions===choices&&timings.length===choices&&choices===(confirming?2:1)&&
     document.querySelector('#modal[open] h2')?.textContent.includes('3회');
   if(!valid){if(landscapeRun)lost('confirmation');return}
   if(confirming)guarded=null;
   // Wait for the product's dialog close handler and asynchronous transaction.
   document.querySelector('#modal').addEventListener('close',()=>{
     requestAnimationFrame(()=>verify(confirming?'deleted':'cancelled',confirming?after:before)
       .catch(err=>console.error(err.message)));
   },{once:true});
 },true);
 window.roundTapTimings=timings;
 return 'ready';
}
export async function reopen(){
 const {state,entries,get,hash}=await import('./proof-src/db.js');
 const db=await state(),doc=db.documents.find(d=>d.id==='sample-paper');
 if(!doc||!doc.hash||await hash(await get('files',doc.hash))!==doc.hash)throw Error('missing original PDF');
 const rounds=db.sessions.filter(s=>s.doc===doc.id&&s.grading?.confirmed);
 const g=rounds.find(s=>s.grading.wrong.length===1);
 const skipped=rounds.find(s=>s.grading.wrong.length===19)?.grading;
 if(!skipped||skipped.details?.[1]?.choice!==0||skipped.details?.[1]?.note!=='미응답'||skipped.wrong.includes(2))throw Error('blank grading did not survive');
 if(!g||JSON.stringify(g.grading.wrong)!=='[1]')throw Error('missing grading');
 if(g.grading.minutes!==17||db.studyModes?.length)throw Error('countdown changed manual time or analysis policy');
 const rows=await entries('pencil:1:');
 if(g.grading.pace?.items?.[2]?.choice!==2||g.grading.pace?.items?.[4]?.doubt!==true||!rows.some(r=>r.attempt===g.id&&r.page===0&&r.pace?.items?.[4]?.doubt===true))throw Error('timing did not survive');
 if(!rows.some(r=>r.attempt===g.id&&r.page===1&&r.strokes.length===2))throw Error('missing ink');
 if(!rows.some(r=>r.attempt===g.id&&r.page===0&&r.marks?.[2]?.blue))throw Error('missing marked answer');
 return location.protocol+' relaunch: PDF checksum, wrong question, sketch and blue answer preserved';
}
export async function topicProbe(){
 const load=s=>import('./proof-src/'+s+'.js');
 const {state}=await load('db'),{nativeTopics}=await load('ipad-board');
 const s=await state(),doc=s.documents.find(d=>d.id==='sample-paper');
 const ns=[1,2,19],draft={token:crypto.randomUUID(),revision:'sample',position:0,marks:{}};
 const items=ns.map((n,i)=>({title:'연습지 A형',size:n===19?5:4,answers:[[1],[3],[4,5]][i]}));
 window.probeTopicFinished='';
 await nativeTopics({title:'테마별 기출',draft,items,archive:s,
  read:async i=>(await (await load('sheet-readings')).sheetReadings(s,{refs:[{doc:doc.id,number:ns[i]}]},{signal:new AbortController().signal}))[0],
  commit:async keys=>({sheet:{topicPicks:{rows:items.map((_,i)=>({...draft.marks[i],keys:keys[i+1]}))}}}),
  save:()=>{},flushed:async()=>{},valid:()=>true,signal:new AbortController().signal,
  leave:async action=>{
   const m=draft.marks;
   window.probeTopicFinished=[action,m[0]?.choice,m[1]?.choice,m[2]?.choice].join('-');
  }});
 return 'ok';
}
export async function workbookProbe(){
 const {createPaper}=await import('./proof-src/workbook-pdf.js');
 const {openWorkbook}=await import('./proof-src/workbook-board.js');
 const signal=new AbortController().signal;
 const refs=[2,1,3,4,5,6,7,8].map(number=>({doc:'sample-paper',number}));
 const sheet=await createPaper({title:'영어 · 기억 점검',origin:'next',refs,signal,status:{}});
 window.probeWorkbook=sheet.id;
 await openWorkbook({id:sheet.id,signal});
 return JSON.stringify([sheet.refs.length,sheet.inkPaper.layout.pages]);
}

// A separate SIM-only rehearsal. The second launch must prove the first
// launch closed successfully before even navigating to the stored paper.
export async function contentEnglish(run,resume){
 const {state,change,entries,transaction,hash,get,putMeta}=await import('./proof-src/db.js');
 const {validate}=await import('./proof-src/model.js');
 const id='sample-content-english',storage='content-english-receipt';
 const expect=(ok,reason)=>{if(!ok)throw Error('English check: '+reason)};
 const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const n20=Array.from({length:20},(_,i)=>i+1);
 const [{digest,items},file]=await Promise.all([fetch('./english.json').then(r=>r.json()),fetch('./english.pdf').then(r=>r.blob())]);
 expect(run&&items.length===20&&items[0].answer==='1'&&await hash(file)===digest,'fixture identity');
 async function waitFor(read,reason){
   const end=performance.now()+15000;
   do{
     const value=read();if(value)return value;
     await new Promise(r=>setTimeout(r,60));
   }while(performance.now()<end);
   throw Error('English check: '+reason);
 }
 async function snapshot(){
   const s=validate(await state()),d=s.documents.find(d=>d.id===id);
   expect(d?.count===20&&d.hash===digest&&await hash(await get('files',digest))===digest,'saved PDF');
   const rounds=s.sessions.filter(a=>a.doc===id);
   expect(rounds.length===3&&new Set(rounds.map(a=>a.id)).size===3&&d.session===rounds[2].id,'three rounds');
   const ink=await entries('pencil:1:');
   const log=await transaction(['studyLog'],'readonly',({studyLog},read,done)=>read(studyLog.getAll(),done));
   return rounds.map(a=>({round:a,ink:ink.filter(r=>r.attempt===a.id),
     events:s.events.filter(r=>r.session===a.id),log:log.filter(r=>!r.removed&&r.session===a.id)}));
 }
 // The simulator is terminated as soon as the close label appears. Keep
 // an independent receipt in the transactional store, with explicit readback.
 // Do not rely on WebKit flushing localStorage on forced process termination.
 const prior=await get('meta',storage);
 if(!resume){
   const {markAnswers}=await import('./proof-src/ink-grade.js');
   const {saveGrade}=await import('./proof-src/paper-grading.js');
   const {openInk}=await import('./proof-src/ink-store.js');
   const ids=[0,1,2].map(()=>crypto.randomUUID()),created=new Date().toISOString();
   const keys={},sizes={},marks={18:{choice:1}};
   let grade;
   await change(s=>{
     expect(!prior&&!localStorage.getItem(storage)&&s.documents.every(d=>['sample-paper','sample-rounds'].includes(d.id)),'unexpected seed');
     const doc={id,title:'영어 합성 연습',filename:'english.pdf',subject:'영어',type:'기출문제지',year:'2026',
       exam:'국가직',grade:'9급',form:'B',count:20,countKnown:true,hash:digest,size:file.size,created,tags:'',
       session:ids[2],page:4,scanned:true,detected:{}};
     s.documents.push(doc);
     items.forEach(({text,answer,regions},i)=>{
       const number=i+1;
       doc.detected[number]={text,regions};
       s.questions.push({id:id+'#'+number,doc:id,number,text,regions,solution:{answer},theme:null,secondary:[]});
       keys[number]=[Number(answer)];sizes[number]=number===19?5:4;
     });
     s.sessions.push(...ids.map(session=>({id:session,doc:id,date:created})));
     const {ready,wrong,edits}=markAnswers(20,sizes,marks,keys,{scoreBlanks:true});
     expect(ready&&wrong.length===20,'previous grade');
     grade=saveGrade(s,doc,ids[0],wrong,{finish:true,edits,minutes:11}).revision;
   },[[digest,file]]);
   const first=await openInk(ids[0],digest),second=await openInk(ids[1],digest);
   first.set(0,{count:20,grade,keys,marks});
   first.set(1,{strokes:[{tool:'black',width:2,points:[3000,2000,5000,2100]}]});
   second.set(0,{count:20,marks:{19:{choice:3,doubt:true}},
     pace:{v:1,seconds:37,items:{19:{quality:'focus',seconds:37,choice:3,doubt:true}}}});
   second.set(4,{strokes:[{tool:'sky',width:3,points:[4000,7400,7000,7500]}]});
   await Promise.all([first.flush(),second.flush()]);
 }
 expect(!resume||prior?.run===run&&prior.hash===digest,'missing close receipt');
 const initial=await snapshot(),[one,two,three]=initial;
 expect(one.round.grading?.confirmed&&one.events.length===1&&one.events[0].number===18&&
   one.log.filter(r=>r.kind==='solved').length===1&&one.ink.length===2&&one.ink[0].grade===one.round.grading.revision&&
   one.ink[0].page===0&&one.ink[0].marks[18].choice===1&&one.ink[1].page===1&&one.ink[1].strokes.length===1&&
   two.ink.length===2&&two.ink[0].page===0&&two.ink[0].pace.seconds===37&&two.ink[0].marks[19].choice===3&&
   two.ink[0].marks[19].doubt&&two.ink[1].page===4&&two.ink[1].strokes.length===1&&!two.round.grading,'previous rounds');
 if(resume)expect(same(initial,prior.saved),'relaunch changed stored rounds');
 else expect(!three.round.grading&&!three.round.solvedAt&&!three.ink.length&&!three.events.length&&!three.log.length,'new round');
 function verify(saved){
   expect(same(saved.slice(0,2),initial.slice(0,2)),'previous rounds changed');
   const [,,{round,ink,events,log}]=saved,g=round.grading,row=ink[0];
   expect(round.id===three.round.id&&g?.confirmed&&round.solvedAt&&g.total===20&&same(g.wrong,n20)&&
     g.details[1].choice===2&&n20.slice(1).every(n=>g.details[n].choice===0&&g.details[n].note==='미응답'),'grade or omissions');
   expect(ink.length===1&&row.hash===digest&&row.page===0&&row.number===0&&row.count===20&&
     g.revision&&row.grade===g.revision&&same(row.keys[1],[1])&&same(Object.keys(row.marks),['1'])&&
     row.marks[1].choice===2&&!row.marks[1].doubt&&same(row.pace,g.pace),'answer or ink');
   expect(events.length===1&&events[0].number===1&&events[0].q===id+'#1'&&
     log.filter(r=>r.kind==='solved').length===1,'wrong event or duplicate completion');
 }
 if(resume)verify(initial);
 let selected=0,opened=0;
 document.addEventListener('click',e=>{
   if(e.target.closest('.round-row[data-index="2"] .round-pick'))selected++;
   if(e.target.closest('#pencil-toggle'))opened++;
 },true);
 // The reader and its panel can still be moving after the round list loads.
 // Publish the UI signal only when the first real tap can target a settled button.
 function roundButton(){
   const button=document.querySelector('#app:not([inert]):not([aria-busy]) #reader-panel #grading:not([inert]) #round-trigger');
   if(!button||button.disabled||document.querySelector('#sessions')?.value!==three.round.id)return;
   for(const node of [button.closest('#app'),button.closest('#reader-panel')]){
     if(node.getAnimations().some(a=>a.pending||a.playState==='running'))return;
   }
   return button;
 }
 const label=(button,name)=>button.setAttribute('aria-label',button.getAttribute('aria-label').split(' [c60-')[0]+' [c60-'+name+']');
 const calls=[],dispatches=op=>calls.filter(c=>c.op===op);
 const flushedBetween=(a,b)=>calls.slice(calls.indexOf(a)+1,calls.indexOf(b))
   .some(c=>c.op==='flush'&&c.scope===three.round.id&&c.ok);
 let graded;
 window.englishAttach=async(scope,source)=>{
   expect(scope===three.round.id&&source===digest&&selected===1&&opened===1,'selected scope');
   if(resume){
     expect(same(await snapshot(),initial),'reopening changed data');
     return 'restored';
   }
   // Observe the original promise. Do not inject replies, delay or retry a write.
   const send=window.yuStudyPadDispatch;
   window.yuStudyPadDispatch=(token,op,data)=>{
     const result=send(token,op,data);
     const call={op,scope:data?.scope,n:data?.n,choice:data?.mark?.choice,action:data?.action};
     calls.push(call);
     result.then(reply=>{call.ok=!reply.startsWith('!:')},()=>{call.ok=false});
     return result;
   };
   return 'armed';
 };
 window.englishGraded=async()=>{
   graded=await snapshot();verify(graded);
   const [pick]=dispatches('mark'),[grade]=dispatches('grade');
   expect(dispatches('mark').length===1&&pick.n===1&&pick.choice===2&&pick.scope===three.round.id&&pick.ok&&
     dispatches('grade').length===1&&grade.scope===three.round.id&&grade.ok&&flushedBetween(pick,grade),'submission order');
   return 'graded';
 };
 window.englishClosed=async()=>{
   await waitFor(()=>dispatches('leave')[0]?.ok!==undefined,'leave reply');
   const saved=await snapshot();verify(saved);
   expect(graded&&same(saved,graded)&&calls.every(c=>c.ok)&&dispatches('leave')[0].action==='paper'&&
     ['mark','grade','leave'].every(op=>dispatches(op).length===1)&&flushedBetween(dispatches('grade')[0],dispatches('leave')[0])&&
     !calls.some(c=>['ink','inkBatch','inkTail','fresh','ungrade'].includes(c.op)),'close or duplicate write');
   const receipt={run,hash:digest,saved};
   await putMeta(storage,receipt);
   expect(same(await get('meta',storage),receipt),'receipt readback');
   const button=await waitFor(()=>document.querySelector('#pencil-toggle small')?.textContent==='1/20'&&roundButton(),'reader return');
   label(button,'closed');
   return 'closed';
 };
 document.querySelector('[data-menu="1"]').click();
 (await waitFor(()=>document.querySelector('[data-card] .material-title[data-doc="'+id+'"]'),'library')).click();
 const button=await waitFor(()=>document.querySelector('#pg')?.max==='4'&&
   (resume?document.querySelector('#pencil-toggle small')?.textContent==='1/20':document.querySelector('#pg').value==='4')&&
   roundButton(),'round menu');
 label(button,resume?'resume':'ready');
 return 'ready';
}
