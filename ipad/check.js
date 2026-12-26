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