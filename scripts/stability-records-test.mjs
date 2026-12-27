import assert from 'node:assert/strict';
import {mkdtemp,readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const require=createRequire(import.meta.url),{chromium}=require('playwright'),{PDFDocument}=require('pdf-lib');
const profile=await mkdtemp(join(tmpdir(),'yu-records-')),origin='https://records.test';
const pdf=await PDFDocument.create();
pdf.addPage().drawText('Synthetic paper');
const bytes=[...await pdf.save()];
let context;
async function launch(){
  context=await chromium.launchPersistentContext(profile,{
    headless:true,executablePath:process.env.YU_BROWSER,serviceWorkers:'block',
    args:['--disable-background-networking','--disable-sync']
  });
  await context.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.origin!==origin)return route.abort();
    if(url.pathname==='/')return route.fulfill({body:'<!doctype html><title>Storage test</title>',contentType:'text/html'});
    if(!/^\/src\/[\w-]+\.js$/.test(url.pathname))return route.abort();
    return route.fulfill({body:await readFile(new URL('..'+url.pathname,import.meta.url)),contentType:'text/javascript'});
  });
}
async function tab(){
  const page=await context.newPage();
  page.on('dialog',d=>d.accept());
  await page.goto(origin);
  await page.evaluate(async()=>{
    const modules=['db','paper-grading','ink-store','study-events','notebook-model','backup','archive-zip',
      'recall-store','recall-model','grade-drafts','worksheet-model'];
    Object.assign(window,...await Promise.all(modules.map(m=>import('/src/'+m+'.js'))));
    window.round=async id=>(await state()).sessions.find(a=>a.id===id);
    window.grade=async(id,wrong,flags,expected)=>{
      const revision=expected??(await round(id)).grading?.revision??'';
      await change(s=>{saveGrade(s,s.documents[0],id,wrong,{finish:true,uncertain:flags,expected:revision})});
    };
    window.snapshot=()=>transaction(['meta','files','studyLog'],'readonly',(stores,read,done)=>{
      const result={};
      for(const [name,store] of Object.entries(stores)){
        read(store.getAllKeys(),keys=>{result[name+'Keys']=keys});
        if(name!=='files')read(store.getAll(),rows=>{result[name]=rows});
      }
      done(result);
    });
  });
  return page;
}
const snap=p=>p.evaluate(async()=>{
  const result=await snapshot();
  result.files=await Promise.all(result.filesKeys.map(async k=>hash(await get('files',k))));
  return result;
});
try{
  await launch();
  const a=await tab(),b=await tab();
  await a.evaluate(async bytes=>{
    const file=new Blob([Uint8Array.from(bytes)],{type:'application/pdf'}),key=await hash(file);
    await change(s=>{
      s.documents.push({id:'paper',title:'가상 시험지',hash:key,count:4,countKnown:true,subject:'영어',type:'기출문제지',session:'old'});
      s.sessions.push({id:'old',doc:'paper',date:new Date().toISOString()});
    },[[key,file]]);
    await grade('old',[],[]);
    await grade('old',[1],[2]);
    window.first=(await state()).events[0];
    window.original=(await transferPackage()).blob;
    await grade('old',[],[1]);
    await grade('old',[1],[3]);
    window.second=(await state()).events[0];
    window.regraded=(await transferPackage()).blob;
  },bytes);
  const checkMerge=()=>a.evaluate(async()=>{
    const s=await state(),log=(await snapshot()).studyLog;
    return {wrong:s.sessions[0].grading.wrong,flags:[...uncertainNumbers(s.sessions[0])],
      notebook:s.events.map(e=>e.instance===second.instance),oldRemoved:log.find(r=>r.id===occurrenceId(first))?.removed,
      active:log.filter(r=>r.kind==='wrong').map(r=>r.id===occurrenceId(second))};
  });
  const expected={wrong:[1],flags:[3],notebook:[true],oldRemoved:true,active:[true]};
  await a.evaluate(()=>restore(original));
  await b.evaluate(async()=>{window.preview=(await state()).events});
  for(const key of ['regraded','regraded','original']){
    await a.evaluate(key=>restore(window[key],{merge:true,interactive:false}),key);
    assert.deepEqual(await checkMerge(),expected,key);
  }
  const beforeRemoval=await snap(a);
  await assert.rejects(b.evaluate(()=>change(s=>{removeEvents(s,preview)})),/오답 기록이 변경/);
  assert.deepEqual(await snap(a),beforeRemoval);
  // A retired occurrence cannot evict a distinct re-registration. Neither
  // the trash nor an explicit purge can be reversed by an old active copy.
  for(const purge of [false,true]){
    const hidden=await a.evaluate(async purge=>{
      await restore(regraded);
      await change(s=>{
        removeEvents(s,s.events);
        if(purge)changeTrash(s,trashEntries(s).map(e=>e.key),'purge');
      });
      await restore(original,{merge:true,interactive:false});
      await restore(regraded,{merge:true,interactive:false});
      const s=await state();
      return [s.events.length,trashEntries(s).length,s.purgedAttempts?.length||0];
    },purge);
    assert.deepEqual(hidden,purge?[0,0,1]:[0,1,0]);
  }
  console.log('Regrade, duplicate and reverse merges, trash and purge passed.');
  await a.evaluate(async()=>{await restore(regraded)});
  await a.exposeFunction('concurrentSave',kind=>b.evaluate(async kind=>{
    if(kind==='grade')return grade('old',[4],[2]);
    writer.set(0,{count:4,marks:{2:{choice:3,doubt:true}}});
    await writer.flush();
  },kind));
  const race=kind=>a.evaluate(async kind=>{
    // A second tab saves while the first ZIP read is outstanding.
    const input=new File([original],'backup.zip'),slice=input.slice.bind(input);
    input.slice=(...args)=>{
      delete input.slice;
      const chunk=slice(...args),read=chunk.arrayBuffer.bind(chunk);
      chunk.arrayBuffer=async()=>{await concurrentSave(kind);return read()};
      return chunk;
    };
    let rejected=false;
    try{await restore(input)}catch(e){if(!/변경|바뀌/.test(e.message))throw e;rejected=true}
    return rejected;
  },kind);
  assert.equal(await race('grade'),true);
  assert.deepEqual(await a.evaluate(async()=>{
    const current=await round('old');
    return [current.grading.wrong,[...uncertainNumbers(current)],(await state()).events.map(e=>e.number)];
  }),[[4],[2],[4]]);
  await a.evaluate(async()=>{await restore(regraded)});
  await a.evaluate(()=>{
    window.repack=async(file,edit)=>{
      const members=await openZip(file),parts=new Map();
      for(const entry of members)parts.set(entry.path,await entry.blob());
      const data=JSON.parse(await parts.get('archive.json').text()),manifest=JSON.parse(await parts.get('manifest.json').text());
      await edit(data,manifest,parts);
      parts.set('archive.json',new Blob([JSON.stringify(data)]));
      manifest.metadataHash=await hash(parts.get('archive.json'));
      parts.set('manifest.json',new Blob([JSON.stringify(manifest)]));
      return makeZip([...parts].map(([path,blob])=>({path,blob})));
    };
  });
  const intact=await snap(a);
  const malformed=await a.evaluate(async()=>{
    const accepted=[];
    for(const [name,edit] of Object.entries({
      missingWrong:g=>delete g.wrong,missingDetails:g=>delete g.details,
      missingRevision:g=>delete g.revision,duplicate:g=>g.wrong.push(1),
      invalidFlag:g=>g.details[2].uncertain='true',invalidChoice:g=>g.details[2].choice=22,
      missingState:g=>delete g.details[2].state
    })){
      const broken=await repack(original,s=>edit(s.sessions[0].grading));
      for(const merge of [false,true]){
        try{await restore(broken,{merge});accepted.push(name)}catch(e){if(!/채점/.test(e.message))throw e}
      }
    }
    return accepted;
  });
  assert.deepEqual(malformed,[]);
  assert.deepEqual(await snap(a),intact);
  await assert.rejects(a.evaluate(()=>restore(original.slice(0,-8))),/ZIP/);
  await assert.rejects(a.evaluate(async()=>restore(await repack(original,(_,m,p)=>p.delete('files/'+m.files[0])))),/ZIP/);
  await assert.rejects(a.evaluate(async()=>restore((await transferPackage({recordsOnly:true})).blob)),/변경분/);
  await assert.rejects(a.evaluate(()=>restore(original,{interactive:false})),/확인/);
  const interrupted=await a.evaluate(async()=>{
    const damaged=await repack(original,async(s,m,parts)=>{
      const path='files/'+m.files[0],extra=new Blob([parts.get(path),'\n% additional synthetic page\n']);
      const key=await hash(extra);
      s.documents.unshift({...s.documents[0],id:'extra',hash:key,session:'extra-round'});
      s.sessions.unshift({id:'extra-round',doc:'extra'});
      m.files.unshift(key);
      parts.set('files/'+key,extra);
      parts.set(path,new Blob(['truncated']));
    });
    const stages=[];
    try{await restore(damaged,{onProgress:n=>stages.push(n)})}catch(e){
      if(!/손상된 백업 원본/.test(e.message))throw e;
      return stages;
    }
  });
  assert.deepEqual(interrupted,[1]);
  assert.deepEqual(await snap(a),intact);
  const legacy=await a.evaluate(async()=>{
    const older=await repack(original,s=>{
      delete s.studyLog;
      delete s.sessions[0].grading.parents;
      delete s.events[0].instance;
      s.sessions[0].grading.details={};
    });
    await restore(older);
    const log=(await snapshot()).studyLog;
    return [(await round('old')).grading.wrong,log.filter(r=>r.kind==='wrong'&&r.legacy).length];
  });
  assert.deepEqual(legacy,[[1],1]);
  console.log('Concurrent grading during ZIP read, incomplete inputs and legacy restore passed.');

  // Hold the first round open in one tab and start another in the second.
  await a.evaluate(async()=>{
    await restore(regraded);
    window.stale=await round('old');
    const doc=(await state()).documents[0];
    paperDrafts.remember(doc,stale,new Set([2]),new Set([1]),new Set([1]),new Set([3]));
    paperDrafts.flushPending();
  });
  await b.evaluate(async()=>{
    await change(s=>{
      s.sessions.push({id:'new',doc:'paper',date:new Date().toISOString()});
      s.documents[0].session='new';
    });
    window.writer=await openInk('new',(await state()).documents[0].hash);
  });
  await a.evaluate(async()=>{window.late=await openInk('new',(await state()).documents[0].hash)});
  // A page-zero answer changes only the study revision, not the archive.
  assert.equal(await race('answer'),true);
  assert.deepEqual(await a.evaluate(async()=>{
    const s=await state(),d=s.documents[0];
    return [d.session,(await pencilPage('new',d.hash,0,0)).marks,!!paperDrafts.read(d,s.sessions[0])];
  }),['new',{2:{choice:3,doubt:true}},true]);
  await Promise.all([
    b.evaluate(async()=>{
      writer.set(0,{count:4,marks:{2:{choice:1}}});
      writer.set(0,{count:4,marks:{2:{choice:4,doubt:true},3:{choice:1}}});
      await writer.flush();
    }),
    a.evaluate(()=>grade('old',[4],[2],stale.grading.revision))
  ]);
  const saved=await snap(a);
  await assert.rejects(a.evaluate(()=>grade('old',[2],[1],stale.grading.revision)),/다른 창/);
  assert.equal(await a.evaluate(async()=>{
    const s=await state();
    return paperDrafts.read(s.documents[0],s.sessions[0]);
  }),undefined);
  // The grade and the answer snapshot must either both commit or both roll back.
  for(const page of [a,b])await page.evaluate(()=>{
    window.finish=async(store,fail=false)=>{
      let record;
      const marks={2:{choice:4,doubt:true},3:{choice:1}};
      await change(s=>{
        const g=saveGrade(s,s.documents[0],'new',[3],{expected:'',finish:true,uncertain:[2],
          edits:{2:{choice:4,uncertain:true,state:'정답',reason:'',note:''},3:{choice:1,state:'오답',reason:'',note:''}}});
        record=store.confirm({count:4,marks,keys:{2:[4],3:[3]},grade:g.revision});
      },[],false,(meta,read)=>{
        record.save(meta,read);
        if(fail)read(meta.get('archive'),()=>meta.add('conflict','archive'));
      });
      record.accept();
    };
  });
  await assert.rejects(a.evaluate(()=>finish(late)),/다른 창/);
  assert.deepEqual(await snap(a),saved);
  await assert.rejects(b.evaluate(()=>finish(writer,true)),/ConstraintError|already exists/);
  assert.deepEqual(await snap(a),saved);
  await b.evaluate(()=>finish(writer));
  const completed=await snap(a);
  await assert.rejects(a.evaluate(async()=>{
    late.set(0,{count:4,marks:{2:{choice:2}}});
    await late.flush();
  }),/다른 창/);
  await assert.rejects(a.evaluate(()=>late.retry()),/다른 창/);
  assert.deepEqual(await snap(a),completed);
  const marks=await a.evaluate(async()=>{
    const s=await state(),d=s.documents[0],answer=await pencilPage('new',d.hash,0,0);
    return [d.session,...s.sessions.map(r=>[r.grading.wrong,[...uncertainNumbers(r)]]),
      answer.grade===s.sessions[1].grading.revision,answer.marks,s.events.map(e=>e.id)];
  });
  assert.deepEqual(marks,['new',[[4],[2]],[[3],[2]],true,{2:{choice:4,doubt:true},3:{choice:1}},['old#4','new#3']]);
  console.log('Two rounds, stale grades, late answers, retry and IDB constraint rollback passed.');

  const sheet=await a.evaluate(async()=>{
    const id=await hash(new Blob(['synthetic worksheet']));
    await change(s=>{
      keepWorksheet(s,{id,title:'가상 복습지',hash:s.documents[0].hash,created:new Date().toISOString(),
        attempts:[],refs:[{doc:'paper',number:4},{doc:'paper',number:3}]});
    });
    return id;
  });
  const writes=await Promise.allSettled([a,b].map((page,i)=>page.evaluate(({sheet,i})=>
    change(s=>{markWorksheet(s,sheet,'retry','',[1+i],true,[2-i])}),{sheet,i})));
  const winner=writes.findIndex(r=>r.status==='fulfilled');
  assert.ok(winner>=0);
  assert.match(writes[1-winner].reason.message,/다른 창/);
  assert.deepEqual(await a.evaluate(async()=>{
    const s=await state(),[w]=s.worksheets,[r]=w.attempts;
    return [w.attempts.length,r.wrong,r.uncertain,s.events.filter(e=>e.session==='retry/source-0').map(e=>e.number)];
  }),[1,[1+winner],[2-winner],[4-winner]]);
  await b.evaluate(async()=>{window.oldDeck=await loadDeck()});
  await a.evaluate(async()=>{
    const prior=await loadDeck(),card={...parseDraft({subject:'행정법',kind:'short',front:'가상 문제',answer:'가상 답'}),
      id:'mine-test',created:Date.now(),priority:0,log:[],...freshRevision()};
    validateDeck(await saveDeck(prior,{...prior,cards:[card]}));
  });
  await assert.rejects(b.evaluate(()=>saveDeck(oldDeck,oldDeck)),/다른 창/);
  const persisted=await snap(a);
  await context.close();
  await launch();
  const restarted=await tab();
  assert.deepEqual(await snap(restarted),persisted);
  assert.deepEqual(persisted.files,persisted.filesKeys);
  console.log('Worksheet race, recall conflict and full browser restart passed.');
}finally{await context?.close()}
