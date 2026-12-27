// Drive the actual JavaScript board, grading transactions and pencil storage.
// The iPad message endpoint and the view consuming reviewSource are stand-ins.
import {chromium,webkit} from 'playwright';
import {testServer} from './test-server.mjs';
import {once} from 'node:events';

const server=testServer({sourceModules:true}).listen(0,'127.0.0.1');
await once(server,'listening');
const origin='http://127.0.0.1:'+server.address().port;
let browser,timer;
let stage='launch';
async function exercise(engine){
  stage='new page';
  const page=await browser.newPage({serviceWorkers:'block'});
  page.on('response',r=>{if(r.status()===404)console.error(new URL(r.url()).pathname)});
  page.on('pageerror',e=>console.error(e.message));
  page.on('console',m=>{
    if(m.type()==='error')console.error(m.text());
    if(m.type()==='debug'&&m.text().startsWith('proof:'))stage=m.text().slice(6);
  });
  await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin!==origin)return route.abort();
    if(url.pathname==='/yu-study/pencil-frame-map.json')return route.fulfill({json:{}});
    if(url.pathname==='/proof-src/ipad-review.js')
      return route.fulfill({contentType:'application/javascript',body:
        'export function createPadReview(){return {hide(){},async open(n,get,scope){'+
        'window.seen={scope,change:(await get(n)).answerChange};return true}}}'});
    return route.continue();
  });
  stage='open local proof';
  await page.goto(origin+'/yu-study/proof.html');
  stage='load source modules';
  // In the Windows WebKit fixture, IndexedDB rejected even tiny Blobs.
  // Its extra run uses size-only paper handles. Neither run requests PDF bytes.
  const sizeOnly=engine===webkit&&process.platform==='win32';
  const summary=await page.evaluate(async sizeOnly=>{
    const load=name=>import('/proof-src/'+name+'.js');
    const check=(ok,why)=>{if(!ok)throw Error(why)};
    window.yuDevice={platform:'iPad',build:'10'};
    let ticket,scope,editing=false;
    window.webkit={messageHandlers:{yuPad:{async postMessage(m){if(m.action==='open')ticket=m.ticket;return 'ok'}}}};
    const {nativePaper,dispatch}=await load('ipad-board'),{openWorkbook}=await load('workbook-board');
    const {change,state,hash}=await load('db'),{initial,validate}=await load('model');
    const {loadAnswerReview}=await load('answer-review'),{pencilPage}=await load('ink-store');
    const {snapshotPencil,checkPencilBackup,packPencil,restorePencil}=await load('ink-records');
    const {transaction}=await load('db');
    const created=new Date().toISOString(),s=initial(),files=[];
    async function fakeFile(id){
      const blob=new Blob(['%PDF-1.7\n'+id+'\n%%EOF'],{type:'application/pdf'}),key=await hash(blob);
      files.push([key,blob]);return key;
    }
    for(const [id,subject,count] of [['paper','행정법',6],['ko','국어',10],['en','영어',10]]){
      const digest=await fakeFile(id),session=id+'-A';
      const doc={id,title:id,filename:id+'.pdf',count,exam:'국가직',year:'2026',form:'A',
        type:'기출문제지',subject,hash:digest,size:files.at(-1)[1].size,session,created,tags:'',page:1,scanned:true,detected:{}};
      s.documents.push(doc);s.sessions.push({id:session,doc:id,date:created});
      for(let number=1;number<=count;number++){
        const regions=[{page:1,x:.05,y:.04+.08*(number-1),w:.89,h:.07}],text=number+'. Example';
        doc.detected[number]={regions,text};
        s.questions.push({id:id+'#'+number,doc:id,number,theme:null,secondary:[],regions,text,
          solution:{answer:id==='paper'&&number===6?'':'2'}});
      }
    }
    const doc=s.documents[0],sheetKey=await fakeFile('two subjects');
    const refs=['ko','en'].flatMap(doc=>Array.from({length:10},(_,i)=>({doc,number:10-i})));
    s.worksheets=[{id:sheetKey,hash:sheetKey,title:'Test',created,numbering:'subjects-3-v1',refs,attempts:[],
      inkPaper:{hash:sheetKey,layout:{version:1,pages:2,sizes:Array(20).fill(4),targets:[],zones:[]}}}];
    const stored=([key,file])=>[key,sizeOnly?{size:file.size}:file];
    console.debug('proof:seed local archive');
    await change(()=>s,files.map(stored),true);
    console.debug('proof:load round');
    const send=async(op,data={},fail=false)=>{
      console.debug('proof:dispatch '+op);
      const raw=await dispatch(ticket,op,{scope,...data});
      if(fail){check(raw.startsWith('!:'),op+' should fail');return raw}
      if(raw.startsWith('!:'))throw Error(op+' '+raw);
      const result=raw==='ok'?raw:JSON.parse(raw);
      if(result.scope)scope=result.scope;
      return result;
    };
    const pick=(n,choice,doubt=false,fail=false)=>send('mark',{n,mark:{choice,doubt}},fail);
    const close=()=>send('leave',{action:'close'});
    const open=async(id='paper-A')=>{
      const attempt=(await state()).sessions.find(a=>a.id===id);
      console.debug('proof:start native paper');
      await nativePaper({doc,attempt,file:files[0][1],pdf:{numPages:2},
        positions:async()=>({pages:new Map(),numbers:new Map(),size:()=>4}),
        valid:()=>true,signal:new AbortController().signal,title:doc.title,page:()=>1,roundName:()=>id,
        getMinutes:()=>undefined,baseDoc:d=>d,isLocked:a=>!!a.grading?.confirmed,manual:()=>editing,leave:()=>{},
        newRound:async()=>{
          const fresh={id:'paper-B',doc:doc.id,date:created};
          await change(v=>{v.sessions.push(fresh);v.documents[0].session=fresh.id});
          return fresh;
        }});
      return send('open');
    };
    const review=async(id,subject)=>{
      const archive=await state(),sheet=archive.worksheets[0],before=JSON.stringify(archive);
      const result=await loadAnswerReview(id.startsWith('paper-')?
        {doc,archive,attempt:archive.sessions.find(a=>a.id===id)}:
        {sheet,archive,subject,attempt:sheet.attempts.find(a=>a.id===id)});
      check(JSON.stringify(archive)===before,'review mutated grades');
      return result;
    };
    async function failOnce(action){
      const old=IDBObjectStore.prototype.put;
      let fired=false;
      try{
        IDBObjectStore.prototype.put=function(value,key){
          if(!fired&&this.name==='meta'&&value?.page===0&&value.attempt===scope){
            fired=true;throw Error('synthetic write failure');
          }
          return old.apply(this,arguments);
        };
        const failure=await action();
        check(fired,'did not exercise the fault '+failure);
      }finally{IDBObjectStore.prototype.put=old}
    }

    await open();
    const a=scope,source=()=>pencilPage(a,doc.hash,0,0);
    const batch={sequence:1,members:[1,2],pages:[1,2].map(page=>({page,strokes:[],pencilKit:''}))};
    await send('inkBatch',batch);await send('inkBatch',batch);
    await failOnce(()=>pick(1,1,false,true));
    check(!(await source()).marks[1],'failed mark leaked');
    await pick(1,1);await pick(1,1);await pick(1,0);await close();
    await open();
    await pick(1,2);await pick(2,2);await pick(2,1);
    await pick(3,1);await pick(3,2,true);await pick(4,1);await pick(4,2);
    await send('pace',{pace:{v:1,seconds:5,items:{4:{seconds:5,quality:'low',assisted:true,doubt:false}}}});
    await pick(5,2);await pick(5,0);await pick(6,1);await pick(6,2);
    await send('review',{n:4});
    check(!window.seen.change&&window.seen.scope===a,'shown before grade or missing scope');
    check(!(await review(a)).rows.length,'ungraded');
    const answers=[2,1,2,2,0,2],confirmations={6:[2]};
    await send('grade',{answers:[1,1,2,2,0,2]},true);
    const hold=await send('grade',{answers});
    check(hold.pending?.join()==='6','unexpected pending keys '+JSON.stringify(hold));
    await failOnce(()=>send('grade',{answers,confirmations},true));
    check(!(await source()).grade&&!(await state()).sessions[0].grading,'partial commit');
    const done=await send('grade',{answers,confirmations});
    check(done.wrong.join()==='2,5'&&done.manual.join()==='6','score, blank, manual key');
    const changes=await review(a);
    check(changes.gained===1&&changes.lost===1&&changes.rows.map(r=>r.serial).join()==='1,2','original '+JSON.stringify(changes));
    await send('review',{n:2});
    check(window.seen.change?.outcome==='lost'&&window.seen.scope===a,'original review');
    await send('grade',{answers,confirmations},true);
    check((await state()).events.filter(e=>e.session===a).length===1,'blank or duplicate error');
    await send('fresh');
    const b=scope;
    await send('mark',{scope:a,n:1,mark:{choice:4,doubt:false}},true);
    await pick(1,2);await pick(1,3);await pick(6,2);
    const bAnswers=[3,0,0,0,0,2];
    await send('grade',{answers:bAnswers});await send('grade',{answers:bAnswers,confirmations});
    check((await review(b)).lost===1&&(await review(a)).gained===1,'round B affected A');
    await send('ungrade');
    check(!(await review(b)).rows.length,'undo');
    await pick(1,2);bAnswers[0]=2;
    await send('grade',{answers:bAnswers});await send('grade',{answers:bAnswers,confirmations});
    check(!(await review(b)).rows.length,'exposed answers counted');
    await close();
    await open(a);
    await send('review',{n:1});
    check(window.seen.change?.first===1&&window.seen.change.final===2,'reopened');
    editing=true;
    await send('review',{n:1});
    check(!window.seen.change,'manual edit pending');
    editing=false;
    await close();

    const startSheet=async(subject,attemptId)=>{
      await openWorkbook({id:sheetKey,subject,attemptId});
      const info=await send('open');
      check(info.sizes.length===10,'wrong subject slice');
      return info.scope;
    };
    const ko=await startSheet('국어');
    await pick(1,2);await pick(1,4);
    await send('grade',{answers:[4,...Array(9).fill(0)]});
    check((await review(ko)).lost===1,'Korean');
    await close();
    const en=await startSheet('영어');
    await send('mark',{scope:ko,n:1,mark:{choice:4,doubt:false}},true);
    await pick(1,1);await pick(1,2);await pick(2,2);await pick(2,1);
    // A successful explanation may arrive before the native pace packet.
    await pick(3,1);await send('review',{n:3});await pick(3,2);
    const sheetAnswers=[2,1,2,...Array(7).fill(0)];
    await failOnce(()=>send('grade',{answers:sheetAnswers},true));
    check(!(await pencilPage(en,sheetKey,0,0)).grade&&
      !(await state()).worksheets[0].attempts[1].confirmed,'sheet partial commit');
    const english=await send('grade',{answers:sheetAnswers});
    check(english.wrong.join()==='2,4,5,6,7,8,9,10','English score');
    const mixed=await review(en,'영어');
    check(mixed.gained===1&&mixed.lost===1&&mixed.rows.map(r=>r.serial).join()==='11,12'&&
      mixed.rows[0].sourceNumber===10&&mixed.rows[0].label==='영어 1번','sheet '+JSON.stringify(mixed));
    check(!(await review(en,'국어')).rows.length&&!(await review(ko,'영어')).rows.length,'cross-subject');
    await send('review',{n:1});
    check(window.seen.scope===en&&window.seen.change?.serial===11&&window.seen.change.local===1,'English review');
    await close();

    const archive=await state(),snapshot={};
    validate(archive);
    await transaction(['meta'],'readonly',({meta},read)=>snapshotPencil(meta,read,snapshot));
    const backup=JSON.parse(JSON.stringify(packPencil(archive,snapshot.pencil)));
    checkPencilBackup(backup);
    await transaction(['meta'],'readwrite',({meta},read)=>restorePencil(meta,read,archive,backup,false));
    check(JSON.stringify(await review(en))===JSON.stringify(mixed)&&
      JSON.stringify(await review(a))===JSON.stringify(changes),'restored output');
    const korean=JSON.stringify(archive.worksheets[0].attempts[0]);
    await startSheet('영어',en);
    await send('review',{n:2});
    check(window.seen.change?.serial===12,'reopened sheet');
    await send('ungrade');
    check(!(await review(en)).rows.length&&(await review(ko)).lost===1,'ungrade crossed subjects');
    await pick(2,2);sheetAnswers[1]=2;
    await send('grade',{answers:sheetAnswers});
    const after=await state();
    validate(after);
    check(JSON.stringify(after.worksheets[0].attempts[0])===korean&&
      !(await review(en)).rows.length&&(await review(ko)).lost===1,'regrade crossed subjects');
    await close();
    // An ordinary generated paper can repeat a source number. A new
    // grading round must have its own picks and leave the first one intact.
    const key=await fakeFile('generated');
    const generated={id:key,hash:key,title:'Review',created,attempts:[],refs:[
      {doc:doc.id,number:2,occurrence:'one'},{doc:doc.id,number:2,occurrence:'two'},
      {doc:doc.id,number:3}],inkPaper:{hash:key,layout:{version:1,pages:1,sizes:[4,4,4],targets:[],zones:[]}}};
    await change(v=>{v.worksheets.push(generated)},[stored(files.at(-1))]);
    await openWorkbook({id:key});
    const first=(await send('open')).scope;
    await pick(1,2);await pick(1,1);await pick(2,4);await pick(2,2);
    await send('grade',{answers:[1,2,0]});
    await send('review',{n:2});
    check(window.seen.change?.serial===2&&window.seen.change.outcome==='gained','duplicate source index');
    const second=(await send('fresh')).scope;
    await pick(1,1);await pick(1,2);
    await send('grade',{answers:[2,0,0]});
    await close();
    const latest=await state(),w=latest.worksheets.find(v=>v.id===key);
    validate(latest);
    const readGenerated=id=>loadAnswerReview({sheet:w,attempt:w.attempts.find(a=>a.id===id),archive:latest});
    const one=await readGenerated(first),two=await readGenerated(second);
    check(one.lost===1&&one.gained===1&&two.lost===0&&two.gained===1,'generated A/B');
    return {original:changes.rows.length,english:mixed.rows.length,korean:(await review(ko)).rows.length,
      generated:[one.rows.length,two.rows.length],
      rollbacks:3,restored:true,regrades:2};
  },sizeOnly);
  console.log(engine.name(),sizeOnly?'size-only':'blob','answer review bridge passed',summary);
}

try{
  const engine=process.env.YU_TEST_ENGINE==='webkit'?webkit:chromium;
  browser=await engine.launch({headless:true,timeout:15000,executablePath:engine===chromium?process.env.YU_BROWSER:undefined});
  await Promise.race([exercise(engine),new Promise((_,reject)=>{
    timer=setTimeout(()=>reject(Error('Timed out at '+stage)),20000);
  })]);
}finally{
  clearTimeout(timer);
  await browser?.close();
  server.close();
}
