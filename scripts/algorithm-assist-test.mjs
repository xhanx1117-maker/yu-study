// Synthetic data on a private origin. The host only issues board commands.
// Use the real explanation reader, grading, undo, storage and training signals.
import {chromium} from 'playwright';
import {PDFDocument} from 'pdf-lib';
import {once} from 'node:events';
import path from 'node:path';
import assert from 'node:assert/strict';
import {testServer} from './test-server.mjs';

const pdf=await PDFDocument.create();
pdf.addPage([600,800]);
const bytes=Array.from(await pdf.save());
const server=testServer({sourceModules:true}).listen(0,'127.0.0.1');
await once(server,'listening');
const origin='http://127.0.0.1:'+server.address().port;
let browser;
try{
  browser=await chromium.launch({executablePath:process.env.YU_BROWSER||undefined});
  const page=await browser.newPage({serviceWorkers:'block'});
  await page.route('**/*',route=>{
    const u=new URL(route.request().url());
    if(u.origin!==origin)return route.abort();
    if(u.pathname.endsWith('/pencil-frame-map.json'))return route.fulfill({json:{}});
    if(/\/vendor\/pdf(\.worker)?\.min\.mjs$/.test(u.pathname))
      return route.fulfill({path:path.join('node_modules/pdfjs-dist/legacy/build',path.basename(u.pathname)),
        contentType:'application/javascript'});
    return route.continue();
  });
  await page.clock.setFixedTime(new Date('2026-12-12T04:00:00Z'));
  await page.goto(origin+'/yu-study/proof.html');
  const output=await page.evaluate(async bytes=>{
    let ticket,scope;
    window.yuDevice={platform:'iPad',build:11};
    window.webkit={messageHandlers:{yuPad:{async postMessage(m){if(m.action==='open')ticket=m.ticket;return 'ok'}}}};
    const load=name=>import('/proof-src/'+name+'.js');
    const {nativePaper,dispatch}=await load('ipad-board'),{openWorkbook}=await load('workbook-board');
    const {state,change,hash,get}=await load('db'),{initial,validate}=await load('model');
    const {performanceIndex}=await load('performance'),{trainingSignals}=await load('training-signal');
    const {evidenceFor}=await load('analysis-policy'),{saveGrade}=await load('paper-grading');
    const {pencilPage}=await load('ink-store');
    const {diagnosisIndex}=await load('diagnosis-model'),{notebookIndex}=await load('notebook-model');
    const {recoveryEvidence}=await load('related-study'),{nextPapers}=await load('next-paper');
    const {recommendationData,reviewTargets}=await load('recommendation-focus');
    const resources={paperFor:()=>null,notesFor:()=>new Map(),virtual:[]};
    const check=(v,why)=>{if(!v)throw Error(why)};
    const theme={행정법:'law',국어:'b5-L06',영어:'b5-E17'};
    const created=new Date().toISOString(),prior=new Date(Date.now()-86400000).toISOString();
    const cases=[];
    for(const variant of ['retry','perfect','reverse','missing','late','normal']){
      const s=initial(),files=[];
      const file=async id=>{
        const blob=new Blob([new Uint8Array(bytes),'\n%'+id],{type:'application/pdf'}),key=await hash(blob);
        files.push([key,blob]);return key;
      };
      s.books=[{id:'book',subject:'행정법',title:'Test',themes:[{id:'law',title:'Test',number:1}]}];
      for(const subject of Object.keys(theme))for(const year of ['2024','2025','2026']){
        const id=year+subject,date=year==='2024'?prior:created,session=id+'-A',key=await file(id);
        const doc={id,subject,year,heldYear:year,title:year+' 국가직 9급 '+subject,exam:'국가직',grade:'9급',count:year==='2025'?10:20,form:'A',
          type:'기출문제지',filename:id+'.pdf',hash:key,size:files.at(-1)[1].size,created,tags:'',page:1,scanned:true,detected:{},session};
        s.documents.push(doc);
        if(year!=='2026')s.sessions.push({id:session,doc:id,date});else delete doc.session;
        for(let n=1;n<=doc.count;n++){
          const regions=[{page:1,x:.1,y:.03+.045*(n-1),w:.8,h:.04}],text=n+'. Test';
          doc.detected[n]={regions,text};
          s.questions.push({id:id+'#'+n,doc:id,number:n,theme:n<=3?theme[subject]:null,concept:n<=3?'Test':'',secondary:[],regions,text,status:'미복습',
            solution:{answer:'2',text:'Test explanation '+n}});
        }
        if(year==='2024'){
          saveGrade(s,doc,session,[1,2],{finish:true});
          s.sessions.at(-1).solvedAt=prior;
          s.sessions.at(-1).grading.updated=prior;
          for(const event of s.events)if(event.session===session)event.date=prior;
        }
      }
      const id=await file('bundle');
      const refs=['국어','영어'].flatMap(sub=>Array.from({length:10},(_,i)=>({doc:'2025'+sub,number:i+1})));
      s.worksheets=[{id,hash:id,created,title:'Test',numbering:'subjects-3-v1',refs,attempts:[],
        inkPaper:{hash:id,layout:{version:1,pages:1,sizes:Array(20).fill(4),targets:[],zones:[]}}}];
      await change(()=>s,files,true);
      const send=async(op,data={})=>{
        const raw=await dispatch(ticket,op,{scope,...data});
        check(!raw.startsWith('!:')&&raw!=='cancelled',op+' '+raw);
        const result=raw==='ok'?{}:JSON.parse(raw);
        if(result.scope)scope=result.scope;
        return result;
      };
      for(const subject of Object.keys(theme)){
        const board=subject!=='행정법',doc=s.documents.find(d=>d.id==='2025'+subject);
        const clean=subject===(variant==='reverse'?'국어':'영어');
        const perfect=variant==='perfect',retry=!clean&&(perfect||variant==='retry'||variant==='reverse');
        const offset=subject==='영어'?10:0;
        const start=async attemptId=>{
          if(board)return openWorkbook({id,subject,attemptId});
          const attempt=(await state()).sessions.find(a=>a.id===(attemptId||doc.session));
          await nativePaper({doc,attempt,file:await get('files',doc.hash),
            pdf:{numPages:1},positions:async()=>({pages:new Map(),numbers:new Map(),size:()=>4}),page:()=>1,
            signal:new AbortController().signal,valid:()=>true,baseDoc:d=>d,title:doc.title,roundName:()=>doc.id,
            manual:()=>false,isLocked:a=>!!a.grading?.confirmed,getMinutes:()=>undefined,leave:()=>{},
            newRound:async()=>{
              const fresh={id:doc.id+'-B',doc:doc.id,date:created};
              await change(v=>{v.sessions.push(fresh);v.documents.find(d=>d.id===doc.id).session=fresh.id});
              return fresh;
            }});
        };
        await start();
        await send('open');
        const pick=(n,choice)=>send('mark',{n,mark:{choice,doubt:false}});
        const read=async n=>{
          await send('review',{n});
          const shown=document.querySelector('.pad-reading[open] .review-solution');
          check(shown?.innerText.includes('Test explanation '+n),'reader did not show '+n+' '+shown?.innerText);
          await send('review-close');
        };
        const clock=(assisted,last=3)=>({v:1,seconds:14*last,items:Object.fromEntries(
          [1,2,3].slice(0,last).map(n=>[n,{seconds:14,quality:'focus',doubt:false,assisted}]))});
        const answers=Array(10).fill(2);
        if(!perfect){answers[4]=1;answers[5]=0}
        for(let n=1;n<=10;n++){
          if(n<=3){
            await pick(n,1);
            if(retry){answers[n-1]=1;continue}
            if(!clean){
              if(variant==='late')await send('pace',{pace:clock(false,n)});
              await read(n);
              if(variant==='normal')await send('pace',{pace:clock(true,n)});
            }
          }
          if(answers[n-1])await pick(n,answers[n-1]);
        }
        if(retry)await send('pace',{pace:clock(false)});
        const grade=()=>send('grade',{answers,minutes:12});
        let out=await grade();
        if(retry){
          check(out.wrong.join()===(perfect?'1,2,3':'1,2,3,5,6'),'initial wrong');
          // One path opens the reader, the other only sees the scored key.
          if(variant!=='reverse')for(const n of [1,2,3])await read(n);
          const reopen=async()=>{
            const saved=scope;
            await send('leave',{action:'close'});
            await start(saved);
            await send('open');
            check(scope===saved,'wrong round');
          };
          await reopen();
          const back=await send('ungrade');
          check(back.pace.seconds===42&&back.pace.items[1].seconds===14,'time changed at undo');
          await reopen();
          for(const n of [1,2,3]){answers[n-1]=2;await pick(n,2)}
          if(perfect)await send('pace',{pace:clock(false)});
          out=await grade();
        }
        if(!clean&&variant==='late')check((await dispatch(ticket,'pace',{scope,pace:clock(true)})).startsWith('!:'),'late write');
        check(out.wrong.join()===(perfect?'':'5,6'),'wrong or blank changed');
        const a=await state(),before=JSON.stringify(a);
        validate(a);
        const ix=performanceIndex(a),lookup=evidenceFor(a,ix.docs);
        const result=ix.attempts.find(r=>r.id===scope);
        check(result.score===(perfect?100:80)&&result.flags===0,'score or flags');
        const row=await pencilPage(scope,board?id:doc.hash,0,0);
        const g=board?a.worksheets[0].attempts.find(v=>v.id===scope):a.sessions.find(v=>v.id===scope).grading;
        check(row.grade===g.revision&&row.marks[1].choice===2&&row.keys[1][0]===2,'saved choice or key');
        check((g.pace?.seconds||0)===(!clean&&variant!=='missing'?42:0),'duration changed');
        check(!g.pace||Object.values(g.pace.items).every(m=>m.seconds===14&&m.quality==='focus'&&
          !!m.assisted===(variant==='normal'&&!clean)),'measured evidence changed');
        check(g.wrong.join()===(perfect?'':[5+offset,6+offset].join())&&
          (board?g.boardMinutes:g.minutes)===12,'score serials or minutes');
        const held=[1,2,3].filter(n=>lookup(doc.id,n,scope,n+offset,board).sample?.assisted);
        const signal=trainingSignals(ix,[{theme:theme[subject]}],{subject})[0];
        const diag=diagnosisIndex(a,notebookIndex(a,{resources}),resources).select(subject,'2026-12-11','2026-12-12');
        const recovery=recoveryEvidence(a,diag.evidence,resources,diag);
        const now=new Date(),plan=recommendationData(a,resources)(subject,now);
        const focus=reviewTargets(plan,subject).get(theme[subject]);
        const next=nextPapers(a,{subject},a.documents.filter(d=>d.subject===subject),new Set(a.documents.map(d=>d.hash)),resources,{now,plan})
          .find(p=>p.d.year==='2026');
        cases.push({variant,subject,held:held.length,fresh:signal.fresh,recovered:signal.improved,
          transfer:recovery.transfer,urgent:focus?.urgent,hits:next?.priorityHits.length});
        check(JSON.stringify(a)===before,'analysis changed saved data');
        if(retry){
          await send('fresh');
          await pick(1,2);
          await send('grade',{answers:[2,...Array(9).fill(0)]});
          const newer=await state();
          check(!evidenceFor(newer,ix.docs)(doc.id,1,scope,1+offset,board).sample?.assisted,'new round polluted');
        }
        await send('leave',{action:'close'});
      }
      if(variant==='normal'){
        await openWorkbook({id,attemptId:'new'});
        const info=await send('open');
        check(info.sizes.length===20,'whole paper');
        for(const n of [1,11]){
          if(n===11){await send('review',{n});await send('review-close')}
          await send('mark',{n,mark:{choice:2,doubt:false}});
        }
        await send('grade',{answers:Array.from({length:20},(_,i)=>i%10?0:2)});
        const v=await state(),lookup=evidenceFor(v,performanceIndex(v).docs);
        check(!lookup('2025국어',1,scope,1,true).sample?.assisted,'Korean contaminated');
        cases.push({variant:'whole',subject:'국어',held:Number(!!lookup('2025국어',1,scope,1,true).sample?.assisted)});
        cases.push({variant:'whole',subject:'영어',held:Number(!!lookup('2025영어',1,scope,11,true).sample?.assisted)});
        await send('leave',{action:'close'});
      }
    }
    return cases;
  },bytes);
  console.table(output);
  for(const c of output){
    if(c.variant==='whole'){assert.equal(c.held,c.subject==='영어'?1:0);continue}
    const clean=c.subject===(c.variant==='reverse'?'국어':'영어');
    assert.equal(c.held,clean?0:3);
    assert.equal(c.fresh,clean?3:0);
    assert.equal(c.recovered,clean);
    assert.equal(c.transfer,clean?2:0);
    assert.equal(c.urgent,!clean);
    assert.equal(c.hits,clean?0:1);
  }
}finally{
  await browser?.close();server.close();
}
