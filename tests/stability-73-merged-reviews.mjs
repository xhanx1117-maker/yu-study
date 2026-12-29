import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {createRequire} from 'node:module';
import {testServer} from '../scripts/test-server.mjs';

const require=createRequire(import.meta.url);
const {chromium,webkit}=require('playwright');
const engine=process.env.YU_TEST_ENGINE==='webkit'?webkit:chromium;
const executablePath=engine===chromium?process.env.YU_BROWSER:undefined;
const skip=!process.env.YU_TEST_ENGINE&&!executablePath&&!existsSync(engine.executablePath())&&'Local browser required';

async function fixture(t){
  const server=testServer({sourceModules:true});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  const origin='http://127.0.0.1:'+server.address().port;
  const context=await engine.launchPersistentContext('',{executablePath,serviceWorkers:'block'});
  t.after(()=>context.close());
  const page=await context.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  t.after(()=>assert.deepEqual(errors,[]));
  page.on('dialog',d=>d.type()==='confirm'?d.accept():d.dismiss());
  await page.route('**/*',route=>{
    const u=new URL(route.request().url());
    if(u.origin!==origin)return route.abort();
    if(u.pathname.endsWith('/pdf-lib.min.js'))return route.fulfill({path:require.resolve('pdf-lib/dist/pdf-lib.min.js'),contentType:'application/javascript'});
    if(u.pathname.endsWith('/400.css'))return route.fulfill({body:'',contentType:'text/css'});
    return route.continue();
  });
  await page.goto(origin+'/yu-study/proof.html');
  await page.evaluate(async()=>{
    const [db,backup,worksheet,book]=await Promise.all(['db','backup','worksheet-model','notebook-model'].map(n=>import('/proof-src/'+n+'.js')));
    const {PDFDocument}=await (await import('/proof-src/export.js')).loadLibrary();
    const pdf=await PDFDocument.create();
    pdf.addPage([600,800]).drawText('Synthetic practice');
    const file=new Blob([await pdf.save()],{type:'application/pdf'}),hash=await db.hash(file);
    const subject='행정법',doc={id:'d',title:'합성',filename:'test.pdf',hash,subject,count:3,
      type:'기출문제지',created:new Date().toISOString()};
    await db.change(s=>{
      s.documents.push(doc);
      for(const number of [1,2,3])s.questions.push({id:'d#'+number,doc:'d',number,theme:null,secondary:[],
        reviewed:true,status:'미복습',text:'Q'+number+' ① A ② B ③ C ④ D',
        regions:[{page:1,x:.04,y:.1,w:.9,h:.15}],solution:{answer:'1'}});
    },[[hash,file]]);
    const zip=async options=>(await backup.transferPackage(options)).blob;
    // A completed export is independent of the IDB blob we damage below.
    // Keep the copy limited to these small synthetic one-page archives.
    const exported=async options=>{
      const blob=await zip(options);
      if(blob.size>256*1024)throw Error('Unexpected fixture size');
      return new Blob([await blob.arrayBuffer()],{type:blob.type});
    };
    const open=async(blob,options={})=>{
      if(!await backup.restore(blob,options))throw Error('Unexpected restore cancellation');
    };
    const merge=(blob,choices)=>open(blob,{merge:true,interactive:false,choices});
    // Repeated occurrences of source 1 and an independent last item to toggle a flag.
    function sheet(s,id,choices){
      const rows=[...choices,1].map(choice=>({choice,doubt:false,keys:[1],...(!choice?{omitted:true}:{})}));
      const w={id:(1+(s.worksheets??=[]).length).toString(16).padStart(64,'0'),hash,title:id,
        refs:rows.map((_,i)=>({doc:doc.id,number:i===choices.length?2:1,occurrence:'copy'+i})),
        attempts:[],created:doc.created,topicPractice:true,practiceRunId:'run-'+id,topicPicks:{attempt:id,rows}};
      s.worksheets.push(w);
      return w;
    }
    function grade(s,w,corrected,flags=[]){
      const {rows,attempt}=w.topicPicks;
      const wrong=[],details={};
      rows.forEach(({choice},i)=>{
        if(choice===1)return;
        wrong.push(i+1);
        details[i+1]={choice:choice||(corrected?2:0),reason:'단순 실수'};
      });
      const current=w.attempts.find(a=>a.id===attempt);
      worksheet.markWorksheet(s,w.id,attempt,current?.revision||'',wrong,true,
        corrected?[...flags,rows.length]:flags,undefined,details);
    }
    window.lab={db,doc,backup,worksheet,book,zip,exported,open,merge,sheet,grade};
  });
  return page;
}

test('ZIP merge in both directions keeps the score but not a cleared worksheet error',{skip},async t=>{
  const page=await fixture(t);
  const result=await page.evaluate(async()=>{
    const {db,doc,worksheet,zip,open,merge}=lab;
    const {finishPractice}=await import('/proof-src/topic-practice-store.js');
    const {worksheetDraft,worksheetOmissions}=await import('/proof-src/grade-drafts.js');
    const items=[3,2,1].map((number,i)=>({doc,number,title:doc.title,subject:doc.subject,content:doc.hash,size:i===2?5:4,answers:[1]}));
    const draft={token:crypto.randomUUID(),subject:doc.subject,origin:'diagnosis',marks:{0:{choice:1},1:{choice:0},2:{choice:2}}};
    await finishPractice('합성',draft,items,new AbortController().signal,{keys:{1:[1],2:[1],3:[1]},manual:[]});
    const read=async()=>{
      const s=await db.state(),w=s.worksheets[0],a=w.attempts[0];
      return {wrong:a.wrong,retry:worksheetOmissions(w,a),events:s.events.map(e=>e.q).sort(),
        errors:s.reviews.filter(r=>r.outcome==='오답').map(r=>r.q).sort()};
    };
    async function edit(choice){
      const w=(await db.state()).worksheets[0],a=w.attempts[0],d=worksheetDraft(w,a.id,{read:()=>null});
      d.details[2]={choice,reason:''};
      await db.change(s=>{
        d.prepareSave(s.worksheets);
        // Exercise a full regrade even on clients where only annotation changes do not recompute events.
        worksheet.markWorksheet(s,w.id,a.id,a.revision,[...d.wrong],true,choice?[1]:[],undefined,d.details);
      });
    }
    const initial=await read();
    await edit(2);
    const a=await zip(),corrected=await read();
    await edit(0);
    const b=await zip(),cleared=await read();
    await merge(a);
    const forward=await read();
    await open(a);
    const replaced=await read();
    await merge(b);
    const reverse=await read();
    await merge(b);
    await open(await zip());
    return {initial,corrected,cleared,forward,replaced,reverse,repeated:await read()};
  });
  const b={wrong:[2,3],retry:[2],events:['d#1'],errors:['d#1']};
  const a={wrong:[2,3],retry:[],events:['d#1','d#2'],errors:['d#1','d#2']};
  assert.deepEqual(result,{initial:b,corrected:a,cleared:b,forward:b,replaced:a,reverse:b,repeated:b});
});

test('Repeated sources use one valid representative and keep active, trashed and purged occurrences separate',{skip},async t=>{
  const page=await fixture(t);
  const results=await page.evaluate(async()=>{
    const {db,doc,worksheet,book,zip,open,merge,sheet,grade}=lab;
    const other=new Blob([await db.get('files',doc.hash),'\n% Other subject'],{type:'application/pdf'});
    const hash=await db.hash(other);
    const cases={first:[0,2],last:[2,0],empty:[0,0],right:[1,0],doubt:[0,1],several:[2,2,0],
      trash:[2,0],purged:[2,0],restored:[2,0],obsolete:[0],cross:[0,2]};
    await db.change(s=>{
      s.documents.push({...doc,hash,id:'other',subject:'영어'});
      for(const [id,marks] of Object.entries(cases)){
        const w=sheet(s,id,marks);
        if(id==='cross')w.refs[1].doc='other';
        grade(s,w,true,id==='doubt'?[2]:[]);
        if(id==='first')worksheet.markWorksheet(s,w.id,'earlier','',[1],true);
      }
      s.reviews.push({id:'personal',q:'d#1',date:new Date().toISOString(),status:'숙지 완료'});
      s.questions.find(q=>q.id==='d#1').status='숙지 완료';
      for(const id of ['obsolete','restored']){
        book.removeEvents(s,s.events.filter(e=>e.session===id+'/source-0'));
        book.restoreEvents(s,s.removedMistakes[0].id);
      }
    },[[hash,other]]);
    const a=await zip();
    await db.change(s=>{
      for(const w of s.worksheets)grade(s,w,false,w.title==='doubt'?[2]:[]);
      for(const id of ['purged','trash']){
        book.removeEvents(s,s.events.filter(e=>e.session===id+'/source-0'));
        if(id==='purged')book.changeTrash(s,book.trashEntries(s).map(x=>x.key),'purge');
      }
    });
    const b=await zip(),delta=await zip({recordsOnly:true});
    async function read(){
      const s=await db.state();
      return {reviews:s.reviews.filter(r=>r.q==='d#1').map(r=>[r.id,r.outcome||r.status,r.date]).sort(),
        other:s.reviews.filter(r=>r.q==='other#1').map(r=>[r.id,r.outcome]),
        active:s.events.map(e=>[e.session,e.instance]).sort(),trash:book.trashEntries(s).map(x=>x.key),
        purged:s.purgedAttempts,changes:s.mistakeChanges,status:s.questions.find(q=>q.id==='d#1').status,
        reasons:s.worksheets.map(w=>w.attempts[0].details)};
    }
    const expected=await read();
    await merge(a);
    const merged=await read();
    await open(a);
    await merge(delta);
    const reversed=await read();
    await merge(b);
    return {expected,merged,reversed,repeated:await read()};
  });
  const {expected}=results;
  assert.deepEqual(expected.reviews.map(([id,outcome])=>[id,outcome]),[
    ['earlier/q1','오답'],['first/q2','오답'],['last/q1','오답'],['personal','숙지 완료'],
    ['purged/q1','오답'],['restored/q1','오답'],['right/q1','정답'],['several/q2','오답'],['trash/q1','오답']
  ]);
  assert.deepEqual(expected.other,[['cross/q2','오답']]);
  assert.deepEqual(expected.active.map(([session])=>session),
    ['cross/source-1',...['earlier','first','last','restored','several'].map(id=>id+'/source-0')]);
  assert.equal(expected.trash.length,1);
  assert.equal(expected.purged.length,1);
  assert.equal(expected.status,'숙지 완료');
  for(const name of ['merged','reversed','repeated'])assert.deepEqual(results[name],expected,name);
});

test('Only proven ordinary blanks change on merge, independently of legacy, manual and board rows',{skip},async t=>{
  const page=await fixture(t);
  const rows=await page.evaluate(async()=>{
    const {db,zip,open,merge,sheet,grade}=lab;
    await db.change(s=>{
      for(const id of ['regular','positive','manual','key','legacy','other','board','draft','changedKeys','clearedChoice']){
        const w=sheet(s,id,[id==='clearedChoice'?2:0]);
        grade(s,w,true);
        const a=w.attempts[0],row=w.topicPicks.rows[0];
        if(id!=='positive')a.details[1].choice=0;
        if(id==='manual'||id==='key')row.manual=true;
        if(id==='key')a.keyOnlyBlanks={sheet:w.id,attempt:id,run:w.practiceRunId,rows:[{n:1,doc:'d',number:1,size:4,keys:[1]}]};
        if(id==='legacy')delete w.topicPicks;
        if(id==='other')w.topicPicks.attempt='unrelated';
        if(id==='board')a.board=true;
        if(id==='draft')a.confirmed=false;
      }
    });
    // An old archive can have a separate manual judgement on the same source.
    // Only the proven ordinary blank may be withdrawn from this mixed group.
    await db.change(s=>{
      const w=sheet(s,'mixed',[0,0,2]);
      w.topicPicks.rows[1].manual=true;
      grade(s,w,false);
      const review=s.reviews.find(r=>r.worksheetAttempt==='mixed');
      for(const n of [1,2])s.reviews.push({...review,id:'mixed/q'+n});
    });
    const full=await zip();
    await db.change(s=>{s.worksheets.find(w=>w.title==='changedKeys').topicPicks.rows[0].keys=[2]});
    const second=await zip();
    const read=async()=>{
      const s=await db.state();
      return [s.events.map(e=>e.session).sort(),
        s.reviews.filter(r=>r.outcome==='오답'&&r.worksheetAttempt!=='mixed').map(r=>r.worksheetAttempt).sort(),
        s.reviews.filter(r=>r.worksheetAttempt==='mixed').map(r=>[r.id,r.outcome]).sort()];
    };
    await open(full);
    const original=await read();
    await merge(second);
    const forward=await read();
    await open(second);
    await merge(full);
    return {original,forward,reverse:await read()};
  });
  const kept=['positive','manual','key','legacy','other','board','draft','changedKeys','clearedChoice'].sort();
  const expected=(ids,serials=[2,3])=>[[...ids,'mixed'].map(id=>id+'/source-0').sort(),ids,
    [...serials.map(n=>['mixed/q'+n,'오답']),['mixed/q4','정답']]];
  assert.deepEqual(rows.original,expected([...kept,'regular'].sort(),[1,2,3]));
  assert.deepEqual(rows.forward,expected(kept));
  assert.deepEqual(rows.reverse,expected(kept));
});

test('Document remapping, explicit version selection, cancellation and full/delta repair share the same winner',{skip},async t=>{
  const page=await fixture(t);
  const r=await page.evaluate(async()=>{
    const {db,doc,backup,exported:zip,open,merge,sheet,grade}=lab;
    const library=await zip();
    await db.change(s=>{grade(s,sheet(s,'mapped',[0,2,0]),true)});
    const a=await zip();
    await db.change(s=>{
      const w=s.worksheets[0];
      grade(s,w,false);
      // Make concurrent versions so neither wall clock nor input order decides.
      w.attempts[0].parents=[];
    });
    const b=await zip({known:new Set()});
    await open(library);
    await db.change(s=>{
      s.documents[0].id='local';
      for(const q of s.questions){q.doc='local';q.id='local#'+q.number}
    });
    const base=await zip();
    async function read(){
      const s=await db.state();
      return [s.documents.map(d=>d.id),s.worksheets[0].refs.map(r=>r.doc),
        s.reviews.filter(r=>r.outcome==='오답').map(r=>[r.id,r.q]),s.events.map(e=>[e.session,e.q]),
        await db.hash(await db.get('files',doc.hash))===doc.hash];
    }
    const out=[];
    for(const local of [true,false]){
      await open(base);
      await merge(local?b:a);
      const source=local?a:b;
      await db.transaction(['files'],'readwrite',({files})=>files.put(new Blob(['bad']),doc.hash));
      const before=JSON.stringify(await db.state());
      let key;
      try{await merge(source)}catch(e){if(!e.conflict)throw e;key=e.conflict.key}
      if(!key||before!==JSON.stringify(await db.state())||(await db.get('files',doc.hash)).size!==3)throw Error('conflict was not atomic');
      await merge(source,new Map([[key,local?'local':'incoming']]));
      out.push(await read());
    }
    await open(base);
    await merge(b);
    let key;
    try{await merge(a)}catch(e){if(!e.conflict)throw e;key=e.conflict.key}
    await merge(a,new Map([[key,'incoming']]));
    out.push(await read());
    const before=JSON.stringify(await db.state());
    window.confirm=()=>false;
    return {out,cancelled:!await backup.restore(b,{merge:true})&&before===JSON.stringify(await db.state())};
  });
  const expected=n=>[['local'],Array(4).fill('local'),[['mapped/q'+n,'local#1']],[['mapped/source-0','local#1']],true];
  assert.deepEqual(r.out,[expected(2),expected(2),expected(3)]);
  assert.equal(r.cancelled,true);
});

test('Conflicting worksheet, review or session owners roll back the archive, ink, log and staged file repair',{skip},async t=>{
  const page=await fixture(t);
  const results=await page.evaluate(async()=>{
    const {db,doc,exported:zip,open,merge,sheet,grade}=lab;
    const {keyOf}=await import('/proof-src/ink-records.js');
    await db.change(s=>{
      grade(s,sheet(s,'owned',[0]),true);
      s.sessions.push({id:'paper',doc:'d',date:doc.created});
    });
    const old=await zip();
    await db.change(s=>{grade(s,s.worksheets[0],false)});
    const latest=await zip();
    const conflicts=[
      s=>{s.reviews[0].worksheetAttempt='another'},
      s=>{s.reviews[0].q='d#2'},
      s=>{s.reviews[0].id='owned/q2'},
      s=>{s.sessions[0].worksheetId='e'.repeat(64)},
      s=>{s.worksheets.push({...s.worksheets[0],id:'f'.repeat(64)})},
      s=>{s.events[0].q='d#2'}
    ];
    const rejected=[];
    for(const [index,corrupt] of conflicts.entries()){
      await open(old);
      await db.change(corrupt);
      rejected.push(await zip(index%2?{known:new Set()}:undefined));
    }
    await open(latest);
    const ink={attempt:'paper',number:0,page:1,hash:doc.hash,parents:[],revision:'local-page',updated:doc.created,
      strokes:[{tool:'black',width:1.7,points:[1,20,2,21]}],projection:2};
    await db.putMeta(keyOf(ink),ink);
    await db.transaction(['files'],'readwrite',({files})=>files.put(new Blob(['bad']),doc.hash));
    async function snapshot(){
      const rows=await db.transaction(['meta','files','studyLog'],'readonly',(stores,read,done)=>{
        const data={};
        for(const [name,store] of Object.entries(stores)){
          read(store.getAllKeys(),keys=>data[name+'Keys']=keys);
          if(name!=='files')read(store.getAll(),values=>data[name]=values);
        }
        done(data);
      });
      for(const key of rows.filesKeys)rows[key]=await db.hash(await db.get('files',key));
      return JSON.stringify(rows);
    }
    const before=await snapshot(),checks=[];
    for(const blob of rejected){
      let message='';
      try{await merge(blob)}catch(e){message=e.message}
      checks.push([message,before===await snapshot()]);
    }
    return {checks,ink:(await db.get('meta',keyOf(ink)))?.revision};
  });
  assert.equal(results.ink,'local-page');
  assert.equal(results.checks.length,6);
  for(const [i,[message,unchanged]] of results.checks.entries()){
    assert.match(message,/원본 연결이 달라 병합을 중단/,String(i));
    assert.ok(unchanged,String(i));
  }
});

test('Two staged corrections of one source keep only the proven representative in either merge order',{skip},async t=>{
  const page=await fixture(t);
  const result=await page.evaluate(async()=>{
    const {db,worksheet,sheet,open,zip,merge}=lab;
    const ids=['carry','direct','different','single','manual','keyConflict','changed','missing','matchesKey',
      'tooHigh','unknownFive','knownFive','sizeConflict','malformed'];
    function step(n){
      return db.change(s=>{
        if(!n)for(const id of ids){
          const w=sheet(s,id,[id==='direct'?2:0,1]);
          w.refs[1].number=2;
          w.refs[2].number=id==='different'?3:1;
          w.topicPicks.rows[2]={choice:0,omitted:true,doubt:false,keys:[1]};
          if(id==='manual')w.topicPicks.rows[0].manual=true;
          if(id==='knownFive'||id==='sizeConflict')w.topicPicks.sizes=[5,4,4];
          if(id==='malformed')w.topicPicks.sizes=[5];
        }
        for(const w of s.worksheets){
          const id=w.title;
          if(n===2&&id==='keyConflict')w.topicPicks.rows[0].keys=[4];
          if(n===2&&id==='sizeConflict')w.topicPicks.sizes[0]=4;
          const first=id==='direct'?2:!n||id==='single'?0:
            ({matchesKey:1,tooHigh:6,unknownFive:5,knownFive:5,malformed:5,changed:n===2?4:2}[id]??2);
          worksheet.markWorksheet(s,w.id,id,w.attempts[0]?.revision||'',[1,3],true,n===1?[2]:[],undefined,
            {1:{choice:first,reason:''},3:{choice:n===2?3:0,reason:''}});
        }
        if(n===2)s.reviews=s.reviews.filter(r=>r.id!=='missing/q3');
      });
    }
    async function read(){
      const s=await db.state();
      return Object.fromEntries(ids.map(id=>[id,{
        grade:s.worksheets.find(w=>w.title===id).attempts[0],
        events:s.events.filter(e=>e.session===id+'/source-0').map(e=>[e.q,e.instance]).sort(),
        errors:s.reviews.filter(r=>r.worksheetAttempt===id&&r.outcome==='오답').map(r=>[r.id,r.q,r.date]).sort()
      }]));
    }
    await step(0);
    await step(1);
    const a=await zip(),before=await read();
    await step(2);
    const b=await zip(),latest=await read();
    await merge(a);
    const forward=await read();
    await open(a);
    await merge(b);
    const reverse=await read();
    await merge(b);
    return {before,latest,forward,reverse,repeated:await read()};
  });
  const {before,latest}=result;
  assert.deepEqual(before.carry.errors.map(r=>r[0]),['carry/q1']);
  assert.deepEqual(latest.carry.errors.map(r=>r[0]),['carry/q3']);
  assert.deepEqual(latest.carry.grade.wrong,[1,3]);
  assert.equal(latest.carry.events.length,1);
  const expected=structuredClone(latest);
  for(const id of ['manual','keyConflict','changed','missing','matchesKey','tooHigh','unknownFive','sizeConflict','malformed'])
    expected[id].errors=[...before[id].errors,...latest[id].errors];
  for(const name of ['forward','reverse','repeated'])assert.deepEqual(result[name],expected,name);
});

test('Validate raw events on both sides before duplicate and trash suppression',{skip},async t=>{
  const page=await fixture(t);
  const result=await page.evaluate(async()=>{
    const {db,doc,worksheet,book,sheet,exported:zip,open,merge}=lab;
    const library=await zip();
    const grade=(s,c)=>{
      const w=s.worksheets[0],a=w.attempts[0];
      worksheet.markWorksheet(s,w.id,'D',a?.revision||'',[1,2,3],true,c?[4]:[],undefined,
        {1:{choice:2,reason:'단순 실수'},2:{choice:c,reason:''},3:{choice:c,reason:''}});
    };
    await db.change(s=>{
      const w=sheet(s,'D',[2,0,0]);
      w.refs[2].number=2;
      w.refs[3].number=3;
      grade(s,0);
      worksheet.markWorksheet(s,w.id,'T','',[3],true);
      book.removeEvents(s,s.events.filter(e=>e.session==='T/source-0'));
    });
    await db.change(s=>{grade(s,2)});
    const a=await zip();
    await db.change(s=>{grade(s,0)});
    const b=await zip();
    await open(library);
    await db.change(s=>{
      s.documents[0].id='local';
      for(const q of s.questions){q.doc='local';q.id='local#'+q.number}
    });
    await merge(b);
    const mapped=await zip();
    const event=s=>s.events.find(e=>e.id==='D/source-0#1');
    async function snapshot(){
      const rows=await db.transaction(['meta','studyLog','files'],'readonly',(stores,read,done)=>{
        const out={};
        for(const [key,store] of Object.entries(stores)){
          read(store.getAllKeys(),v=>out[key+'Keys']=v);
          if(key!=='files')read(store.getAll(),v=>out[key]=v);
        }
        done(out);
      });
      return db.hash(new Blob([JSON.stringify(rows),await db.get('files',doc.hash)]));
    }
    const results={};
    for(const [name,edit] of Object.entries({
      q:(s,e)=>{e.q='d#3'},
      number:(s,e)=>{e.number=3},
      session:(s,e)=>{e.session='T/source-0'},
      identity:(s,e)=>{e.number=3;e.q='d#3'},
      physical:(s,e)=>{e.id='D/source-0#3'},
      hidden:(s,e)=>{book.removeEvents(s,[e]);e.q='d#3'}
    })){
      await open(a);
      await db.change(s=>{
        edit(s,event(s));
        s.sessions.push({id:'onlyInBad',doc:doc.id,date:doc.created});
      });
      const bad=await zip();
      for(const [direction,local,incoming] of [['incoming',b,bad],['local',bad,b],['mapped',mapped,bad]]){
        await open(local);
        const original=await snapshot();
        let error='';
        try{await merge(incoming)}catch(e){error=e.message}
        results[name+'-'+direction]=[error,original===await snapshot(),(await db.state()).sessions.some(x=>x.id==='onlyInBad')];
      }
    }
    await open(a);
    await db.change(s=>{s.events.push({...event(s)})});
    const invalid=await zip();
    await open(b);
    const before=await snapshot();
    let duplicate='';
    try{await merge(invalid)}catch(e){duplicate=e.message}
    const unchanged=before===await snapshot();
    await merge(b);
    await merge(a);
    const s=await db.state();
    return {results,duplicate,unchanged,events:s.events.map(e=>e.id),trash:book.trashEntries(s).map(x=>x.event.id)};
  });
  assert.match(result.duplicate,/백업 ID 오류/);
  assert.equal(result.unchanged,true);
  assert.deepEqual(result.events,['D/source-0#1']);
  assert.deepEqual(result.trash,['T/source-0#2']);
  assert.equal(Object.keys(result.results).length,18);
  for(const [name,[error,intact,sentinel]] of Object.entries(result.results)){
    assert.match(error,/원본 연결이 달라 병합을 중단/,name);
    assert.ok(intact,name);
    assert.equal(sentinel,name.endsWith('-local'),name);
  }
});
