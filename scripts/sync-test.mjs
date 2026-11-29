import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {testServer} from './test-server.mjs';
const require=createRequire(import.meta.url),{chromium,webkit}=require('playwright'),{PDFDocument}=require('pdf-lib'),Zip=require('jszip');
const {readFile}=await import('node:fs/promises');
const server=testServer({sourceModules:true});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const home='http://127.0.0.1:'+server.address().port+'/yu-study/',engine=process.env.YU_TEST_ENGINE==='webkit'?webkit:chromium;
const launch={headless:true,...(engine===chromium?{executablePath:process.env.YU_BROWSER}:{})};
const remote=new Map(),contexts=[],errors=[];let originals=0;
const headers={'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,PUT,OPTIONS','access-control-allow-headers':'Authorization, Content-Type, Content-Range, X-Upload-Content-Type, X-Upload-Content-Length','access-control-expose-headers':'Location,Range'};
const driveServer=createServer(async(req,res)=>{
  try{
    const url=new URL(req.url,'http://localhost'),send=value=>{res.writeHead(200,{...headers,'content-type':'application/json'});res.end(JSON.stringify(value))};
    if(req.method==='OPTIONS'){res.writeHead(204,headers);res.end();return}
    assert.equal(req.headers.authorization,'Bearer fixture-only');
    if(url.pathname.endsWith('/about'))return send({user:{permissionId:'fixture-account',displayName:'가상 학습자'}});
    if(req.method==='GET'&&url.pathname==='/drive/v3/files'){
      assert.equal(url.searchParams.get('spaces'),'appDataFolder');return send({files:[...remote.values()].map(({id,appProperties})=>({id,appProperties}))});
    }
    if(req.method==='GET'){const row=remote.get(url.pathname.split('/').at(-1));res.writeHead(200,{...headers,'content-type':row.mimeType});res.end(row.bytes);return}
    assert.equal(url.searchParams.get('uploadType'),'multipart');const chunks=[];for await(const bytes of req)chunks.push(bytes);
    const buf=Buffer.concat(chunks),sep=Buffer.from('\r\n\r\n'),boundary=req.headers['content-type'].split('boundary=')[1];
    const start=buf.indexOf(sep)+4,marker=Buffer.from('\r\n--'+boundary),end=buf.indexOf(marker,start),metadata=JSON.parse(buf.subarray(start,end));
    assert.deepEqual(metadata.parents,['appDataFolder']);const offset=buf.indexOf(sep,end)+4,stop=buf.indexOf(marker,offset);
    const id=String(remote.size+1);remote.set(id,{...metadata,id,bytes:buf.subarray(offset,stop)});if(metadata.appProperties.kind==='asset')originals++;return send({id});
  }catch(e){errors.push(e.message);res.writeHead(500,headers);res.end()}
});
await new Promise(resolve=>driveServer.listen(0,'127.0.0.1',resolve));
async function device(){
  const context=await engine.launchPersistentContext('',{...launch,serviceWorkers:'block',acceptDownloads:true,viewport:{width:390,height:844}});contexts.push(context);
  // WebKit's routing inspector omits binary request bodies. Receive the real
  // multipart HTTP bytes at a loopback stand-in for the private Drive service.
  await context.addInitScript(port=>{
    const send=window.fetch.bind(window);window.fetch=(url,opts)=>typeof url==='string'&&url.startsWith('https://www.googleapis.com/')?
      send('http://127.0.0.1:'+port+url.slice('https://www.googleapis.com'.length),opts):send(url,opts);
  },driveServer.address().port);
  await context.route('https://accounts.google.com/gsi/client',r=>r.fulfill({contentType:'application/javascript',body:
    "window.google={accounts:{oauth2:{initTokenClient:o=>({requestAccessToken:()=>o.callback({access_token:'fixture-only',expires_in:3600})}),hasGrantedAllScopes:()=>true}}}"}));
  const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(18000);
  await page.goto(home);await page.getByRole('heading',{name:'학습 서재'}).waitFor();return page;
}
async function seed(page,id){
  const pdf=await PDFDocument.create();pdf.addPage().drawText('Synthetic '+id);const bytes=[...await pdf.save()];
  await page.evaluate(async({id,bytes})=>{
    const {change,hash}=await import('/proof-src/db.js'),{saveGrade}=await import('/proof-src/paper-grading.js');
    const file=new Blob([Uint8Array.from(bytes)],{type:'application/pdf'}),k=await hash(file);
    await change(s=>{const d={id,hash:k,title:'가상 '+id,count:2,subject:'행정법',year:'2026',exam:'가상 시험',type:'기출문제지'};s.documents.push(d);s.sessions.push({id:'round-'+id,doc:id});
      saveGrade(s,d,'round-'+id,[2],{finish:true})},[[k,file]]);
  },{id,bytes});
}
async function edit(page,key,value){return page.evaluate(async({key,value})=>{
  const {change}=await import('/proof-src/db.js');await change(s=>{s.questions.find(q=>q.id==='a#2')[key]=value});
},{key,value})}
const snapshot=page=>page.evaluate(async()=>{const {state}=await import('/proof-src/db.js'),s=await state();return {docs:s.documents.length,events:s.events.length,q:s.questions.find(q=>q.id==='a#2')}});
async function settings(page,panel){
  await page.getByRole('button',{name:'설정',exact:true}).click();
  const d=page.locator('details[data-settings-panel="'+panel+'"]');if(!await d.evaluate(n=>n.open))await d.locator('summary').first().click();
}
async function saveFile(page,button){
  const pending=page.waitForEvent('download');await page.locator(button).click();const f=await (await pending).path();
  if(button==='#sync-save')await page.getByRole('button',{name:'닫기',exact:true}).click();return f;
}
async function pickFile(page,button,file){const chosen=page.waitForEvent('filechooser');await page.locator(button).click();await (await chosen).setFiles(file)}
async function merge(page,file,choice){
  page.once('dialog',d=>d.accept());await pickFile(page,'#sync-merge',file);
  if(choice)await page.locator('#merge-'+choice).click();
  await page.getByText('복원했습니다.',{exact:true}).waitFor();await settings(page,'file-sync');
}
async function records(page){await page.locator('#sync-records').click();return saveFile(page,'#sync-save')}
async function connect(page){
  await settings(page,'drive');await page.locator('#drive-client').fill('123-test.apps.googleusercontent.com');
  await page.locator('#drive-connect').click();await page.getByRole('button',{name:'Google 계정 연결',exact:true}).click();
  await page.locator('#drive-status').getByText(/연결됨/).waitFor();
}
async function sync(page){await page.locator('#drive-now').click();await page.locator('#drive-status').getByText(/동기화 완료/).waitFor()}
try{
  const a=await device(),b=await device();await seed(a,'a');await settings(a,'file-sync');await settings(b,'file-sync');
  const early=await records(a);await pickFile(b,'#sync-merge',early);await b.getByText(/원본 파일 1개가 더 필요/).waitFor();assert.equal((await snapshot(b)).docs,0);
  const initial=await saveFile(a,'#backup');await merge(b,initial);
  await seed(a,'b');await edit(a,'memo','아이패드 메모');await edit(b,'status','숙지 완료');
  await b.locator('#sync-list').click();const inv=await saveFile(b,'#sync-save');await settings(a,'file-sync');
  await pickFile(a,'#sync-delta',inv);const delta=await saveFile(a,'#sync-save');
  const parts=await Zip.loadAsync(await readFile(delta));assert.equal(Object.keys(parts.files).filter(p=>p.startsWith('files/')).length,1);
  await merge(b,delta);await merge(b,delta);const merged=await snapshot(b);assert.equal(merged.docs,2);assert.equal(merged.events,2);
  assert.equal(merged.q.memo,'아이패드 메모');assert.equal(merged.q.status,'숙지 완료');
  await merge(a,await records(b));
  await edit(a,'memo','첫 기기 수정');await edit(b,'memo','두 번째 기기 수정');await merge(b,await records(a),'local');
  await merge(a,await records(b));assert.equal((await snapshot(a)).q.memo,'두 번째 기기 수정');
  await b.evaluate(async()=>{const {change}=await import('/proof-src/db.js'),{removeEvents}=await import('/proof-src/notebook-model.js');await change(s=>{removeEvents(s,[s.events.find(e=>e.q==='a#2')])})});
  await merge(a,await records(b));assert.equal((await snapshot(a)).events,1);
  await a.evaluate(async()=>{const {change}=await import('/proof-src/db.js'),{trashEntries,changeTrash}=await import('/proof-src/notebook-model.js');await change(s=>{changeTrash(s,trashEntries(s).map(r=>r.key),'restore')})});
  await merge(b,await records(a));assert.equal((await snapshot(b)).events,2);
  await connect(a);await sync(a);assert.equal(originals,2);
  await edit(b,'memo','동기화한 기록');await connect(b);await sync(b);assert.equal(originals,2);await sync(a);assert.equal((await snapshot(a)).q.memo,'동기화한 기록');
  const c=await device();await connect(c);await sync(c);assert.equal((await snapshot(c)).events,2);assert.equal(originals,2);
  await c.locator('#drive-disconnect').click();assert.match(await c.locator('#drive-status').innerText(),/해제/);
  await settings(c,'projects');await c.locator('#project-new').click();await c.locator('#profile-name').fill('별도 가상 프로젝트');await c.locator('#profile-save').click();
  await c.getByRole('heading',{name:'학습 서재'}).waitFor();assert.equal((await snapshot(c)).docs,0);
  await settings(c,'projects');await c.locator('.project-list .row').filter({hasText:'9급 일반행정'}).getByRole('button',{name:'열기'}).click();
  await c.getByRole('heading',{name:'학습 서재'}).waitFor();assert.equal((await snapshot(c)).docs,2);
  // Two booklets may share one PDF. Check both IDs, positions and history after merging twice.
  async function shared(page,forms){
    return page.evaluate(async forms=>{
      const {change,hash,putMeta}=await import('/proof-src/db.js'),{saveGrade}=await import('/proof-src/paper-grading.js');
      const blob=new Blob(['shared synthetic booklets'],{type:'application/pdf'}),k=await hash(blob);
      await change(s=>{for(const [id,form] of forms){const d={id,form,title:'동일 파일 책형 '+form,hash:k,type:'시험지',subject:'행정학',exam:'국가직 9급',year:'2026',count:2};
        s.documents.push(d);s.sessions.push({id:'round-'+id,doc:id});saveGrade(s,d,'round-'+id,[1],{finish:true});
      }},[[k,blob]]);
      for(const [id,form] of forms)await putMeta('reader:'+id,{id,hash:k,page:form==='가'?1:2,zoom:1,x:0,y:0,windowY:0});
    },forms);
  }
  await shared(a,[['a-first','가'],['a-second','나']]);await shared(b,[['b-first','가']]);await settings(a,'file-sync');
  const booklets=await saveFile(a,'#backup');await settings(b,'file-sync');await merge(b,booklets);await merge(b,booklets);
  const linked=await b.evaluate(async()=>{
    const {state,get}=await import('/proof-src/db.js'),{queryStudy}=await import('/proof-src/study-query.js'),s=await state();
    const ids=s.documents.filter(d=>d.form).map(d=>d.id).sort(),rows=await queryStudy('2000-01-01','2099-12-31');
    return {ids,position:(await get('meta','reader:a-second'))?.page,rows:rows.filter(r=>r.kind==='wrong'&&r.session.startsWith('round-a-')).map(r=>[r.session,r.doc]).sort()};
  });
  assert.deepEqual(linked,{ids:['a-second','b-first'],position:2,rows:[['round-a-first','b-first'],['round-a-second','a-second']]});
  assert.deepEqual(errors,[]);console.log('PASS: file inventory, differential/records-only exchange, missing sources, duplicate replay, divergent edits, OAuth UI + simulated Drive REST on three isolated devices, project isolation');
}finally{await Promise.all(contexts.map(c=>c.close()));driveServer.close();server.close()}
