// All PDFs and responses in this test are synthetic. No saved exam, user
// profile, external service or answer document is needed.
import assert from 'node:assert/strict';
import {chromium,webkit} from 'playwright';
import {PDFDocument,StandardFonts,degrees,PDFName} from 'pdf-lib';
import {testServer} from './test-server.mjs';

const engine=process.env.YU_TEST_ENGINE==='webkit'?webkit:chromium;
const server=testServer({sourceModules:true});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const url='http://127.0.0.1:'+server.address().port+'/yu-study/';
const context=await engine.launchPersistentContext('',{headless:true,hasTouch:true,isMobile:true,locale:'ko-KR',
  viewport:{width:1280,height:881},deviceScaleFactor:1,serviceWorkers:'block',
  ...(engine===chromium&&process.env.YU_BROWSER?{executablePath:process.env.YU_BROWSER}:{})});
const errors=[];
const p=await context.newPage();
p.setDefaultTimeout(15000);
p.on('pageerror',e=>errors.push(e.message));
const loc=s=>p.locator(s).first();
const click=s=>loc(s).click();

async function original(){
  const pdf=await PDFDocument.create(),text=await pdf.embedFont(StandardFonts.Helvetica);
  const marks=await pdf.embedFont(StandardFonts.ZapfDingbats);
  const page=pdf.addPage([600,840]);
  for(let n=1;n<=3;n++){
    const y=780-252*(n-1);
    page.drawText(n+'. Choose one response.',{x:39,y,font:text,size:14});
    for(let j=1;j<=(n===2?5:4);j++){
      page.drawText('①②③④⑤'[j-1],{x:56,y:y-j*38,font:marks,size:15});
      page.drawText('Option '+j,{x:82,y:y-j*38,font:text,size:13});
    }
  }
  // ZapfDingbats has symbolic character codes, not WinAnsi. Supply
  // an explicit ToUnicode map as a real searchable exam PDF would.
  await pdf.flush();
  const dictionary=pdf.context.lookup(marks.ref);
  dictionary.delete(PDFName.of('Encoding'));
  const cmap='/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n'+
    '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /PencilSample def\n/CMapType 2 def\n'+
    '1 begincodespacerange\n<00> <FF>\nendcodespacerange\n1 beginbfrange\n<AC> <B0> <2460>\nendbfrange\n'+
    'endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend';
  dictionary.set(PDFName.of('ToUnicode'),pdf.context.register(pdf.context.flateStream(cmap)));
  return Array.from(await pdf.save());
}
async function seed(){
  await p.goto(url+'proof.html');
  const check=await p.evaluate(async bytes=>{
    const load=s=>import('/proof-src/'+s+'.js');
    const {initial,validate}=await load('model'),{change,hash}=await load('db');
    const blob=new Blob([new Uint8Array(bytes)],{type:'application/pdf'}),digest=await hash(blob);
    const created=new Date().toISOString(),id='test-paper',session='paper-attempt';
    const doc={id,title:'필기 검사용 행정법',filename:'test.pdf',count:3,exam:'국가직',year:'2026',form:'A',
      type:'기출문제지',subject:'행정법',hash:digest,size:blob.size,session,created,tags:'',page:1,scanned:true,detected:{}};
    const db=initial();
    db.documents.push(doc);db.sessions.push({id:session,doc:id,date:created});
    for(const number of [1,2,3]){
      const regions=[{page:1,x:.05,y:.04+.3*(number-1),w:.89,h:.275}];
      const text=number+'. Example '+number;
      doc.detected[number]={regions,text};db.questions.push({id:id+'#'+number,doc:id,number,
        theme:null,secondary:[],regions,text,solution:{answer:['2','5','4'][number-1]}});
    }
    validate(db);
    await change(()=>db,[[digest,blob]],true);
    const {openPdf}=await load('pdf'),{locateTargets}=await load('ink-targets');
    const pdf=await openPdf(blob);
    try{
      const index=await locateTargets(pdf,doc,doc.detected);
      return [1,2,3].map(n=>index.size(n));
    }finally{await pdf.destroy()}
  },await original());
  assert.deepEqual(check,[4,5,4]);
}
async function enter(){
  await p.goto(url);await click('[data-menu="1"]');await click('[data-card] .material-title');
  await loc('#pencil-toggle').waitFor();
}
const grade=()=>p.evaluate(async()=>{
  const {state,entries}=await import('/proof-src/db.js'),s=await state(),rows=await entries('pencil:1:');
  const g=s.sessions.find(a=>a.id===s.documents[0].session).grading;
  return {wrong:g?.wrong,confirmed:!!g?.confirmed,
    details:g?.details,count:s.events.length,strokes:rows.find(r=>r.page===1&&r.attempt===s.documents[0].session)?.strokes.length};
});
async function gestureProof(){
  const result=await p.evaluate(async()=>{
    const layer=document.querySelector('.ink-layer'),view=document.querySelector('.ink-viewport');
    const rect=()=>layer.getBoundingClientRect(),at=(x,y)=>[rect().left+x*rect().width,rect().top+y*rect().height];
    const count=()=>layer.querySelectorAll('.ink-strokes path').length;
    const choice=n=>document.querySelector('[data-ink-n="'+n+'"] b').textContent;
    const send=(kind,id,[clientX,clientY],pointerType='pen',width=2)=>{
      const ev=new PointerEvent('pointer'+kind,{bubbles:true,cancelable:true,clientX,clientY,pointerType,pointerId:id,width,button:0,buttons:kind==='up'?0:1});
      layer.dispatchEvent(ev);
    };
    const click=(a,b=a)=>{send('down',1,a);send('move',1,b);send('up',1,b)};
    const wait=n=>new Promise(resolve=>setTimeout(resolve,n));
    const touch=(name,id,x,y)=>send(name,id,[x,y],'touch',9);
    const tap=n=>{for(const name of ['down','up'])for(let i=0;i<n;i++)touch(name,i+5,250+i*52,388)};
    const first=at(63/600,93/840);
    click(first);const byTap=choice(1);click(first);const cleared=choice(1);click(first);
    click(first,[first[0]+120,first[1]+5]);const afterDrag=[choice(1),count()];
    const pt=at(.53,.21);
    click(pt,[pt[0]+2,pt[1]+1]);
    send('down',1,pt);touch('down',7,320,533);touch('move',7,210,370);
    send('move',1,at(.55,.2));send('up',1,at(.57,.23));touch('up',7,210,370);
    const strokes=count();await wait(140);
    tap(2);const undo=count();tap(3);const redo=count();
    const before=rect();
    touch('down',2,300,400);touch('down',3,500,400);
    for(let i=1;i<=10;i++){touch('move',2,300-i*10,400);touch('move',3,500+i*10,400)}
    touch('up',2,200,400);touch('up',3,600,400);
    const after=rect(),ratio=after.width/before.width;
    const slip=[(400-before.left)*ratio+after.left-400,(400-before.top)*ratio+after.top-400];
    const left=view.scrollLeft,top=view.scrollTop;
    touch('down',5,334,399);touch('move',5,254,325);await wait(100);touch('up',5,254,325);
    return {byTap,cleared,afterDrag,strokes,undo,redo,ratio,slip,pan:[view.scrollLeft-left,view.scrollTop-top]};
  });
  assert.deepEqual([result.byTap,result.cleared,result.afterDrag],['1','·',['1',1]]);
  assert.deepEqual([result.strokes,result.undo,result.redo],[3,2,3]);
  assert.ok(Math.abs(result.ratio-2)<.01&&result.slip.every(x=>Math.abs(x)<2.1));
  assert.deepEqual(result.pan,[80,74]);
  for(const [width,height]of [[820,1180],[1280,881]]){
    await p.setViewportSize({width,height});
    await p.waitForFunction(()=>{
      const a=document.querySelector('.ink-layer').getBoundingClientRect(),b=document.querySelector('.paper canvas').getBoundingClientRect();
      return ['x','y','width','height'].every(k=>Math.abs(a[k]-b[k])<1);
    });
  }
  await click('[data-pen=width]');await click('[data-pen=fit]');await click('[data-pen=width]');
  await click('[data-pen=black]');assert.ok(await loc('.ink-fly').isVisible());
  await click('[data-pen=black]');assert.ok(await loc('.ink-fly').isHidden());
  await p.setViewportSize({width:390,height:844});
  await click('[data-ink-n="3"]');await click('[data-back-to-paper]');
  await p.waitForFunction(()=>document.querySelector('.ink-viewport').getBoundingClientRect().top<230);
  await p.setViewportSize({width:1280,height:881});
}

async function gradeProof(){
  await click('#finish-grade');
  assert.match(await loc('.ink-hint').innerText(),/미응답/);
  assert.equal((await grade()).confirmed,false);
  await click('[data-ink-n="2"]');await click('[data-ink-pick="5"]');await click('[data-ink-pick="0"]');
  await click('[data-ink-n="3"]');await click('[data-ink-pick="4"]');
  await click('#finish-grade');await loc('.ink-show-result').waitFor();
  const r=await grade();
  assert.equal(r.confirmed,true);assert.deepEqual(r.wrong,[1]);assert.equal(r.details[2].uncertain,true);
  assert.deepEqual(Object.values(r.details).map(q=>q.choice),[1,5,4]);
  assert.equal(r.count,1);assert.equal(r.strokes,3);
  const colors=()=>p.locator('[data-ink-mark=choice] circle').evaluateAll(cs=>cs.map(c=>c.getAttribute('fill')).sort());
  assert.deepEqual(await colors(),['#101113','#101113','#101113','#da2b30']);
  assert.equal(await p.locator('[data-ink-mark=slash]').count(),1);
  await click('.ink-show-result');assert.deepEqual(await colors(),['#101113','#101113','#101113']);
  await click('.ink-show-result');
  await click('#newSession');
  await p.waitForFunction(()=>document.querySelector('.ink-layer')&&!document.querySelector('.ink-show-result'));
  assert.equal(await p.locator('.ink-strokes path').count(),0);
  assert.deepEqual(await colors(),[]);
  await loc('#sessions').selectOption('paper-attempt');await loc('.ink-show-result').waitFor();
  assert.equal(await p.locator('.ink-strokes path').count(),3);
}
async function printProof(){
  const pdf=await PDFDocument.create();
  for(const rotation of [0,90,180,270]){
    const page=pdf.addPage([540,740]);
    page.setCropBox(31,24,460,690);page.setRotation(degrees(rotation));
    page.drawText('Synthetic '+rotation,{x:44,y:28,size:7});
  }
  const proof=await p.evaluate(async bytes=>{
    const {openPdf,paint}=await import('/proof-src/pdf.js');
    const {annotatedCopy}=await import('/proof-src/ink-print.js');
    const {targetIndex}=await import('/proof-src/ink-targets.js');
    const original=new Blob([new Uint8Array(bytes)],{type:'application/pdf'});
    const pdf=await openPdf(original);
    let copy;
    try{
      const pages=[1,2,3,4].map(page=>({page,strokes:[
        {tool:'sky',width:6,points:[3500,2000,6500,2000]},
        {tool:'yellow',width:18,points:[2800,7500,7700,7500]}
      ]}));
      const marks={1:{choice:1,keys:[2],wrong:true}};
      const targets=targetIndex(pages.flatMap(({page})=>[
        {page,n:1,choice:1,x:.2,y:.33,w:.04,h:.03},
        {page,n:1,choice:2,x:.72,y:.54,w:.04,h:.03}
      ]),1);
      const blob=await annotatedCopy(original,pdf,pages,targets,marks,true);
      copy=await openPdf(blob);
      const output=[];
      for(let page=1;page<=4;page++){
        const c=document.createElement('canvas');
        await paint(copy,page,c,800);
        const ctx=c.getContext('2d'),pixel=(x,y)=>Array.from(ctx.getImageData(Math.round(c.width*x),Math.round(c.height*y),1,1).data);
        output.push([pixel(.185,.33),pixel(.705,.54),pixel(.45,.20),pixel(.45,.75),pixel(.51,.49)]);
        c.width=c.height=1;
      }
      return output;
    }finally{await pdf.destroy();await copy?.destroy()}
  },Array.from(await pdf.save()));
  for(const [ink,correct,sky,yellow,empty]of proof){
    assert.ok(ink.slice(0,3).every(c=>c<55),JSON.stringify(proof));
    assert.ok(correct[0]>180&&correct[1]<85&&correct[2]<85);
    assert.ok(sky[2]>155&&sky[0]<110);
    assert.ok(yellow[0]>225&&yellow[1]>196&&yellow[2]<208);
    assert.deepEqual(empty,[255,255,255,255]);
  }
}
async function storageProof(){
  const result=await p.evaluate(async()=>{
    const {openInk,pencilSaved}=await import('/proof-src/ink-store.js');
    const {change}=await import('/proof-src/db.js');
    const id='ink-conflict';
    let hash;
    await change(s=>{
      const doc=s.documents.find(d=>d.id==='test-paper');
      hash=doc.hash;
      s.sessions.unshift({id,doc:doc.id,date:doc.created});
    });
    const [first,second]=await Promise.all([openInk(id,hash),openInk(id,hash)]);
    const strokes=[];
    for(let i=0;i<120;i++){
      strokes.push({tool:'black',points:[10+i,500,800,800],width:2});
      first.set(1,{strokes:[...strokes]});
    }
    first.set(2,{strokes:strokes.slice(2,3)});
    await first.flush();second.set(1,{strokes:[]});
    let conflict=false;
    try{await second.flush()}catch{conflict=true}
    const saved=await pencilSaved(id,hash);
    return [conflict,...saved.map(r=>r.strokes.length)];
  });
  assert.deepEqual(result,[true,120,1]);
}
async function topicProof(){
  await p.goto(url);
  await click('#home-topics');await loc('.tp-item').waitFor();
  const before=await loc('.tp-facets').innerText();
  await click('[data-reset-status]');await click('[data-scope=all]');
  await loc('#modal[open]').waitFor({state:'hidden'});
  const cleared=await loc('.tp-facets').innerText();
  assert.notEqual(cleared,before);
  assert.deepEqual((await grade()).wrong,[1]);
  await click('[data-reset-status]');await click('[data-scope=undo]');
  await loc('#modal[open]').waitFor({state:'hidden'});
  assert.equal(await loc('.tp-facets').innerText(),before);
  await click('[data-begin]');await click('[data-pencil]');
  await loc('.tp-ink-view .ink-layer').waitFor();
  const pos=await loc('.tp-ink-view .ink-layer').boundingBox();
  await p.mouse.move(pos.x+pos.width*.45,pos.y+pos.height*.33);
  await p.mouse.down();await p.mouse.move(pos.x+pos.width*.65,pos.y+pos.height*.35,{steps:6});await p.mouse.up();
  await loc('.ink-strokes path').waitFor();
  await click('[data-bar] [data-pick="2"]');await click('[data-doubt]');
  await click('[data-save]');await click('[data-resume]');
  await loc('.tp-ink-view .ink-strokes path').waitFor();
  assert.equal(await loc('[data-bar] [data-pick="2"]').getAttribute('aria-pressed'),'true');
  await click('[data-next]');await loc('.tp-ink-view .ink-layer').waitFor();
  await click('[data-bar] [data-pick="1"]');
  await click('[data-grade]');await click('[data-submit]');await loc('[data-summary-read]').waitFor();
  // Open the full set on the handwritten, correct-but-flagged first item.
  // The optional wrong-only filter must reach the tap-only second item.
  await click('[data-summary-read]');
  await loc('.ink-look summary').filter({hasText:'내 필기 보기'}).waitFor();
  assert.equal(await loc('[data-review-number]').inputValue(),'1');
  assert.equal(await loc('[data-read-filter]').inputValue(),'');
  await loc('[data-read-filter]').selectOption('오답');
  assert.equal(await p.locator('[data-review-number] option').count(),1);
  await loc('.ink-look summary').filter({hasText:'내 답안 보기'}).waitFor();
  assert.equal(await loc('[data-review-number]').inputValue(),'2');
  await click('.ink-look summary');
  await loc('.ink-look [data-ink-mark=choice]').waitFor();
  assert.equal(await p.locator('.ink-look .ink-strokes path').count(),0);
  assert.equal(await p.locator('.ink-look [data-ink-mark=slash]').count(),1);
  await loc('[data-read-filter]').selectOption('');
  assert.equal(await p.locator('[data-review-number] option').count(),2);
  await click('[data-review-prev]');
  await loc('.ink-look .ink-strokes path').waitFor();
  assert.equal(await p.locator('.ink-look .ink-strokes path').count(),1);
  assert.equal(await p.locator('.ink-look [data-ink-mark=flag]').count(),1);
  assert.deepEqual((await grade()).wrong,[1]);
}
try{
  await seed();await printProof();await storageProof();await enter();
  await click('#pencil-toggle');await loc('.ink-layer').waitFor();
  await gestureProof();await gradeProof();await topicProof();
  assert.deepEqual(errors,[]);
  console.log('PASS: synthetic Pencil, touch, zoom, grading, rounds, concurrent writes and four PDF rotations');
}finally{await context.close();server.close()}
