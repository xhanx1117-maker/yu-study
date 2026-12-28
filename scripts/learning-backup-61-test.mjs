// Use disposable local origins. The app produces both source ZIPs and all round trips.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';

const require=createRequire(import.meta.url),{PDFDocument}=require('pdf-lib');
const engine=process.env.YU_ENGINE||'chromium';
const browser=await require('playwright')[engine].launchPersistentContext('',{
  executablePath:process.env.YU_BROWSER,serviceWorkers:'block',locale:'ko-KR'
});
try{
  const make=async name=>{
    const pdf=await PDFDocument.create();
    pdf.setTitle(name);
    for(let i=0;i<4;i++)pdf.addPage([600,800]);
    return [...await pdf.save()];
  };
  const bytes=await Promise.all(['shared','other'].map(make));
  const errors=[];
  await browser.route('**/*',r=>{
    const {hostname,pathname}=new URL(r.request().url());
    if(!/^db\d+\.invalid$/.test(hostname))return r.abort();
    if(pathname==='/')return r.fulfill({contentType:'text/html',body:'<!doctype html>'});
    if(/^\/src\/[\w-]+\.js$/.test(pathname))return r.fulfill({path:'.'+pathname,contentType:'application/javascript'});
    return r.fulfill({status:404,body:''});
  });
  let serial=0;
  async function library(){
    const page=await browser.newPage();
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto('https://db'+(++serial)+'.invalid/');
    await page.evaluate(async bytes=>{
      const {change,transaction,hash}=await import('/src/db.js');
      const {transferPackage,restore}=await import('/src/backup.js');
      const {saveGrade}=await import('/src/paper-grading.js');
      const {savePractice,readPractice}=await import('/src/topic-practice-store.js');
      const {practiceDraft}=await import('/src/topic-practice.js');
      const {openInk}=await import('/src/ink-store.js');
      const {verifyBrush}=await import('/src/ink-records.js');
      const {makeZip,openZip}=await import('/src/archive-zip.js');
      const blob=(data,type='application/zip')=>new Blob([Uint8Array.from(data)],{type});
      const files=bytes.map(x=>blob(x,'application/pdf')),hashes=await Promise.all(files.map(hash));
      const zip=async data=>new Map(await Promise.all((await openZip(blob(data))).map(async e=>[e.path,await e.blob('application/octet-stream')])));
      const json=async(map,path)=>JSON.parse(await map.get(path).text());
      const array=async b=>[...new Uint8Array(await b.arrayBuffer())];
      window.pack=async recordsOnly=>array((await transferPackage({recordsOnly})).blob);
      window.unpack=async data=>json(await zip(data),'archive.json');
      // Only the named edge cases below need re-packaging. Recalculate the
      // real metadata checksum so rejection happens inside the relevant guard.
      window.variant=async(data,kind)=>{
        const map=await zip(data),manifest=await json(map,'manifest.json');
        const a=await json(map,'archive.json'),p=a.pencil,d=p?.drafts.find(d=>!d.origin);
        const row=p?.rows.find(r=>r.attempt===d?.token);
        switch(kind){
          case 'noDrafts':a.pencil={drafts:[],rows:[],resets:[]};break;
          case 'marks':p.rows=p.rows.filter(r=>r!==row);delete d.pace;break;
          case 'ink':d.marks={};delete d.pace;break;
          case 'time':p.rows=p.rows.filter(r=>r!==row);d.marks={};break;
          case 'revision':d.revision='other';d.title='another';d.refs[0]=Object.fromEntries(Object.entries(d.refs[0]).reverse());break;
          case 'legacy':delete d.marks[0].doubt;break;
          case 'empty':p.rows=p.rows.filter(r=>r!==row);d.marks={};delete d.pace;break;
          case 'choice':d.marks[0].choice=4;break;
          case 'clock':d.pace.seconds++;break;
          case 'ref':d.refs[0].content=hashes[1];break;
          case 'keys':d.refs[0].answers='4';break;
          case 'retoken':row.attempt=d.token='different';break;
          case 'source':row.hash=hashes[1];break;
          case 'number':row.number=17;break;
          case 'independent':d.origin='next';break;
          case 'law':
            d.subject='행정법';row.attempt=d.token='law';row.hash=hashes[1];
            Object.assign(d.refs[0],{key:'other#16',stable:'other#16',content:hashes[1]});break;
          case 'alias':
            a.documents.find(doc=>doc.id==='shared').id='alias';
            for(const q of a.questions)if(q.doc==='shared'){q.doc='alias';q.id='alias#'+q.number}
            d.refs[0].key=d.refs[0].stable='alias#16';break;
          case 'duplicate':p.drafts.push({...d,origin:'next'});break;
          case 'version':manifest.version=2;break;
          case 'brush':row.inkBrush.sha256='0'.repeat(64);break;
          case 'sibling':row.revision='other';row.strokes[0].points[0]++;break;
          case 'child':row.parents=[row.revision];row.revision='child';row.strokes[0].points[0]++;break;
          case 'deleted':a.removedPaperRounds=[{id:'original',hash:hashes[0]}];break;
          default:throw Error(kind);
        }
        const meta=new Blob([JSON.stringify(a)]);
        map.set('archive.json',meta);manifest.metadataHash=await hash(meta);
        map.set('manifest.json',new Blob([JSON.stringify(manifest)]));
        return array(await makeZip([...map].map(([path,blob])=>({path,blob}))));
      };
      window.seed=async({token,extra,finished,original,independent,filesOnly,multi,finishedNumber=16,alternate})=>{
        const subject='행정학',created=new Date().toISOString(),choice=token==='A'?1:2;
        const source=alternate?'alternate':'shared',sourceHash=hashes[alternate?1:0];
        await change(s=>{
          for(const [i,id] of (extra?[source,'other']:[source]).entries()){
            const doc={id,hash:i?hashes[1]:sourceHash,subject:i?'행정법':subject,title:id,count:20,page:4,kind:'문제지',type:'모의고사',scanned:true};
            s.documents.push(doc);
            for(const number of [15,16,17])s.questions.push({id:id+'#'+number,doc:id,number,text:'synthetic',regions:[],secondary:[],memo:'',status:'미복습',solution:{answer:'2'}});
            if(!filesOnly&&(i||original)){
              const session=i?'additional':'original';
              doc.session=session;s.sessions.push({id:session,doc:id,date:created});
              saveGrade(s,doc,session,[],{finish:true,minutes:11});
            }
          }
          if(finished)s.worksheets=[{id:'f'.repeat(64),title:'graded',created,hash:sourceHash,topicPractice:true,
            refs:[{doc:source,number:finishedNumber}],practiceRunId:finished,
            topicPicks:{attempt:'done',rows:[{choice:2,keys:[2],doubt:false}]},
            attempts:[{id:'done',revision:'r1',confirmed:true,wrong:[],uncertain:[],created}]}];
        },(extra?[0,1]:[alternate?1:0]).map(i=>[hashes[i],files[i]]));
        if(original){
          const store=await openInk('original',hashes[0]);
          store.set(1,{strokes:[{tool:'sky',width:2,points:[400,400,500,400]}]});await store.flush();
        }
        const add=async(t,origin)=>{
          const draft=practiceDraft(subject,(multi?[15,16,17]:[16]).map(n=>({
            key:'shared#'+n,stable:'shared#'+n,content:hashes[0],size:4,answers:[2]
          })));
          draft.token=t;if(origin)draft.origin=origin;
          draft.marks[multi?1:0]={choice,doubt:false,pencil:true};
          draft.pace={v:1,seconds:17,items:{[multi?2:1]:{seconds:17,choice,quality:'focus',doubt:false}}};
          await savePractice(draft,undefined);
          const store=await openInk(t,hashes[0],16),rows=[[1,5000,1],[3,16000,0],[1,5000,0]];
          const sha256=await hash(new Blob(['inkBrush-v1\n'+JSON.stringify(rows)+'\nABC']));
          const page={page:4,projection:2,pencilKit:'QUJD',inkBrush:{v:1,rows,sha256},inkStack:[[0,1,1]],
            strokes:[{tool:'black',width:5,points:[choice*100,300,450,300]}]};
          await verifyBrush(page);
          store.set(4,page);await store.flush();
        };
        if(independent)await add('C','next');
        if(token)await add(token);
      };
      window.snapshot=async()=>{
        const data=await transaction(['meta','files','studyLog'],'readonly',(stores,read,done)=>{
          const result={};
          for(const [k,store] of Object.entries(stores)){
            read(store.getAllKeys(),v=>result[k+'Keys']=v);
            read(store.getAll(),v=>result[k]=v);
          }
          done(result);
        });
        data.files=await Promise.all(data.files.map(hash));
        return data;
      };
      window.merge=async(data,fail)=>{
        const proto=IDBObjectStore.prototype,put=proto.put,add=proto.add;
        let tripped=false;
        function wrap(fn){
          return function(value,key){
            const req=fn.apply(this,arguments);
            if(!tripped&&((fail==='files'&&this.name==='files')||(fail==='studyLog'&&this.name==='studyLog')||
              (fail==='meta'&&this.name==='meta'&&key==='archive'))){
              tripped=true;throw Error('injected '+fail);
            }
            return req;
          };
        }
        let concurrent;
        if(fail){proto.put=wrap(put);proto.add=wrap(add)}
        try{
          const local=fail==='race'?await readPractice('행정학'):null;
          return await restore(blob(data),{merge:true,interactive:false,onProgress(){
            if(local&&!concurrent)concurrent=savePractice({...local,title:'concurrent'},local.revision);
          }});
        }catch(e){return e.message}
        finally{if(fail){proto.put=put;proto.add=add}await concurrent}
      };
    },bytes);
    return {
      page,seed:opts=>page.evaluate(opts=>seed(opts),opts),snap:()=>page.evaluate(()=>snapshot()),
      pack:records=>page.evaluate(r=>pack(r),records),unpack:data=>page.evaluate(data=>unpack(data),data),
      vary:(data,kind)=>page.evaluate(([data,kind])=>variant(data,kind),[data,kind]),
      merge:(data,fail)=>page.evaluate(([data,fail])=>merge(data,fail),[data,fail])
    };
  }
  const a=await library(),b=await library();
  await a.seed({token:'A'});await b.seed({token:'B',extra:true,independent:true});
  const A=await a.pack(),B=await b.pack(),conflict=/이어 풀기.*병합.*양쪽 백업/;
  let count=0;
  async function refused(site,input,reason=conflict,fail){
    const before=await site.snap();
    assert.match(await site.merge(input,fail),reason);
    assert.deepEqual(await site.snap(),before,'partial restore '+(fail||reason));
    count++;
  }
  async function accept(site,input){
    assert.equal(await site.merge(input),true);count++;
  }
  await refused(a,B);await refused(b,A);
  await refused(b,await a.pack(true));
  await refused(a,await a.vary(A,'duplicate'));
  await refused(a,await a.vary(A,'independent'));
  for(const [site,zip] of [[a,B],[b,A]]){
    for(const kind of ['marks','ink','time'])await refused(site,await site.vary(zip,kind));
  }
  for(const kind of ['choice','ref','keys','clock','retoken'])await refused(a,await a.vary(A,kind));
  await refused(a,await a.vary(A,'version'),/형식|체크섬/);
  await refused(a,await a.vary(A,'brush'),/펜|필기/);
  await refused(a,await a.vary(A,'sibling'),/다르게 필기/);
  const independent=await b.vary(B,'independent');
  for(const store of ['files','meta','studyLog'])await refused(a,independent,new RegExp('injected '+store),store);
  const pencil=async site=>(await site.unpack(await site.pack())).pencil;
  const pa=await pencil(a);
  await accept(a,await a.vary(A,'legacy'));
  await accept(a,await b.vary(B,'empty'));
  await refused(a,await b.pack(true));
  assert.deepEqual((await pencil(a)).drafts.find(r=>r.token==='A'),pa.drafts[0]);
  await accept(a,A);await accept(a,await a.vary(A,'revision'));
  assert.deepEqual((await pencil(a)).rows.find(r=>r.attempt==='A'),pa.rows[0]);
  await accept(a,await a.vary(A,'child'));await accept(a,A);
  const child=await pencil(a);
  assert.equal(child.rows.find(r=>r.attempt==='A').revision,'child');
  await accept(a,independent);
  await accept(a,await b.vary(B,'law'));
  const mixed=await pencil(a);
  assert.deepEqual(mixed.rows.map(r=>r.attempt).sort(),['A','B','C','law']);
  assert.deepEqual(mixed.drafts.map(r=>r.token).sort(),['A','B','C','law']);
  assert.deepEqual(mixed.rows.find(r=>r.attempt==='A'),child.rows.find(r=>r.attempt==='A'));
  assert.equal((await a.snap()).studyLog.filter(r=>r.kind==='solved'&&r.session==='additional').length,1);
  assert.deepEqual(await pencil(b),(await b.unpack(B)).pencil);
  async function roundtrip(source){
    const expected=await pencil(source);
    for(const records of [false,true]){
      const site=await library();
      if(records)await site.seed({extra:true,filesOnly:true});
      await accept(site,await source.pack(records));
      assert.deepEqual(await pencil(site),expected);
      const actual=await site.snap();
      assert.equal(actual.metaKeys.filter(k=>k.startsWith('pencil:1:')).length,expected.rows.length);
      assert.equal(actual.metaKeys.filter(k=>k.startsWith('topics:practice:1:')).length,expected.drafts.length);
      for(const row of expected.rows)assert(actual.files.includes(row.hash));
      await site.page.close();
    }
  }
  await roundtrip(a);await roundtrip(b);
  const done=await library();await done.seed({token:'A',finished:'B'});
  await refused(done,await b.vary(B,'ref'));
  await refused(done,await b.vary(B,'source'));await refused(done,await b.vary(B,'number'));
  await accept(done,B);
  await accept(done,await b.vary(B,'alias'));
  const adopted=await pencil(done);
  assert.deepEqual(adopted.drafts.map(d=>d.token).sort(),['A','C']);
  assert.deepEqual(adopted.rows.map(r=>r.attempt).sort(),['A','B','C']);
  await refused(done,await b.vary(await b.pack(true),'number'));
  await roundtrip(done);
  const removed=await library();await removed.seed({original:true});
  const old=await removed.pack(),drop=await a.vary(A,'deleted');
  await accept(removed,drop);await accept(removed,old);
  const after=await removed.unpack(await removed.pack());
  assert.equal(after.removedPaperRounds[0].id,'original');
  assert(!after.sessions.some(r=>r.id==='original')&&!after.pencil.rows.some(r=>r.attempt==='original'));
  assert(!(await removed.snap()).metaKeys.some(k=>k.startsWith('pencil:1:original:')));
  await roundtrip(removed);
  const race=await library();await race.seed({token:'A'});
  const before=await race.snap();
  assert.match(await race.merge(independent,'race'),/복원 중 학습 기록이 변경/);
  const live=await race.snap();
  assert.deepEqual(live.files,before.files);assert.deepEqual(live.studyLog,before.studyLog);
  assert.deepEqual(live.metaKeys,before.metaKeys);
  assert.equal((await pencil(race)).drafts[0].title,'concurrent');
  count++;
  // A completed sheet can hide a local draft even when the ZIP contains no
  // pencil object. Its printed position is not the draft's source number.
  const local=await library(),final=await library(),matching=await library();
  await local.seed({token:'A',multi:true});
  await final.seed({finished:'A',finishedNumber:17});
  await matching.seed({finished:'A'});
  const pending=await local.pack(),foreign=await final.pack(),right=await matching.pack();
  assert.equal((await final.unpack(foreign)).pencil,undefined);
  await refused(local,foreign);await refused(final,pending);
  await refused(local,await final.pack(true));await refused(final,await local.pack(true));
  await refused(local,await final.vary(foreign,'noDrafts'));
  const initialDraft=await pencil(local);
  assert.equal(initialDraft.drafts[0].marks[1].choice,1);
  assert.equal(initialDraft.drafts[0].pace.items[2].seconds,17);
  for(const kind of ['marks','ink','time','independent']){
    const partial=await local.vary(pending,kind),site=await library();
    await accept(site,partial);
    await refused(site,foreign);await refused(final,partial);
    await accept(site,right);
    await site.page.close();
  }
  const alternate=await library();
  await alternate.seed({finished:'A',alternate:true});
  await refused(local,await alternate.pack());await refused(alternate,pending);
  const distinct=await library();await distinct.seed({finished:'other-run',finishedNumber:17});
  await accept(distinct,pending);
  assert.deepEqual(await pencil(distinct),initialDraft);
  await roundtrip(local);
  // Retrying with the correct source on the same connection must work, in
  // both directions. A previously finished owner must not create a new draft.
  await accept(local,right);await accept(local,right);await accept(matching,pending);
  const current=await local.unpack(await local.pack());
  assert.deepEqual(current.pencil,initialDraft);
  assert.equal(current.worksheets[0].refs[0].number,16);
  assert.equal(current.worksheets[0].practiceRunId,'A');
  const adoptedRows=await pencil(matching);
  assert.deepEqual(adoptedRows.rows,initialDraft.rows);assert.deepEqual(adoptedRows.drafts,[]);
  for(const records of [false,true]){
    const fresh=await library();
    if(records)await fresh.seed({filesOnly:true});
    await accept(fresh,await local.pack(records));
    const copy=await fresh.unpack(await fresh.pack());
    assert.deepEqual(copy.pencil,adoptedRows);
    assert.deepEqual(copy.worksheets[0],current.worksheets[0]);
    await fresh.page.close();
  }
  assert.deepEqual(errors,[]);
  console.log(engine,count,'ZIP checks passed');
}finally{await browser.close()}
