import test from 'node:test';
import assert from 'node:assert/strict';
import {inkTools,strokeColor,strokeOpacity,penOptions,usableStroke,toPage,inkPath,inkHistory,eraseInk,tapDecision} from '../src/ink-model.js';
import {decodeTargets,targetIndex,hitTarget,detectTargets,knownTargets,insideFrame,framesFor,inFrame,writingFrame} from '../src/ink-targets.js';
import {chooseAnswer,answerKeys,markAnswers,resultMarks,confirmedKeys} from '../src/ink-grade.js';
import {markShapes} from '../src/ink-art.js';
import {gradePigment} from '../scripts/pencil-grades.mjs';
import {validRecord,validTopicPicks,practiceInkSource,checkPencilBackup,packPencil,keyOf} from '../src/ink-records.js';
import {practiceIndex,practiceHistory,practiceDraft} from '../src/topic-practice.js';
import {printedPositions} from '../src/choice-positions.js';
import {questionFrames} from '../src/ink-frames.js';

const hash='f'.repeat(64),doc={id:'a',subject:'영어',hash,count:3};
const stroke=(points,tool='black',width=2)=>({tool,width,points});
const frame={x:.27,y:.4,w:.37,h:.23};

test('custom pigments and marker opacity round trip without changing tools, even after a split',()=>{
  const plain=stroke([10,10,990,10]),rich={...plain,rgb:0x000005};
  const marker={...plain,tool:'yellow',width:6,rgb:0x679a35,alpha:.31};
  assert.equal(strokeColor(plain),inkTools.black.color);
  assert.equal(strokeColor(rich),'#000005');
  assert.equal(strokeColor({...rich,rgb:0}),'#000000');
  assert.equal(strokeOpacity({...rich,alpha:.2}),1);
  assert.equal(strokeOpacity({...marker,alpha:undefined}),.39);
  assert.ok(usableStroke(JSON.parse(JSON.stringify(marker))));
  const parts=eraseInk([marker],[500,0],[500,400],1,11,true);
  assert.equal(parts.length,2);
  for(const part of parts){
    assert.equal(strokeColor(part),'#679a35');
    assert.equal(strokeOpacity(part),.31);
    assert.equal(part.tool,'yellow');
  }
  for(const rgb of ['url(#x)',null,1.02,-1,0x1000000]){
    assert.equal(usableStroke({...plain,rgb}),false);
    assert.equal(strokeColor({...plain,rgb}),inkTools.black.color);
  }
  for(const alpha of [null,'0.5',-1,2,NaN])assert.equal(usableStroke({...marker,alpha}),false);
});

test('positions are specific to exact source bytes and the matching question count',async()=>{
  const [hash,line]=printedPositions.entries().next().value;
  const size=Number(line.split(',')[2]),count=(line.split(',').length-3)/(size*3+5);
  const index=await knownTargets({hash,count});
  assert.equal(index.numbers.size,count);
  assert.equal(await knownTargets({hash,count:count-1}),undefined);
  assert.equal(await knownTargets({hash:hash.slice(0,63),count}),undefined);
  assert.equal(decodeTargets('0,1,4,0',1),undefined);
  assert.equal(framesFor('1,0,0,50,100',2,1),undefined);
  assert.equal(framesFor('1,0,0,10002,1000',1,1),undefined);
});

test('every indexed heading and choice resolves uniquely at phone, tablet and zoom widths, including split items',()=>{
  let questions=0,choices=0,portions=0,five=0,split=0;
  for(const [hash,line]of printedPositions){
    assert.match(hash,/^[a-f0-9]{64}$/);
    const parts=line.split(','),[w,h,size]=parts.slice(0,3).map(Number);
    const count=(parts.length-3)/(5+3*size);
    assert.ok(Number.isInteger(count)&&count>0&&count<=300);
    const all=decodeTargets(line,count),idx=targetIndex(all,count),encoded=questionFrames.get(hash);
    assert.equal(idx.numbers.size,count);
    for(const [n,points]of idx.numbers){
      questions++;choices+=size;
      assert.equal(idx.size(n),size);
      if(size===5)five++;
      assert.deepEqual(points.map(p=>p.choice),Array.from({length:size+1},(_,k)=>k));
      const regions=framesFor(encoded,count,n);
      if(encoded){
        assert.ok(regions?.length);portions++;
        if(regions.length>1)split++;
        for(const r of regions){
          const frame=writingFrame(r,regions);
          const targets=points.filter(p=>p.page===r.page&&insideFrame(p,r));
          const marks={[n]:{choice:1,wrong:true,doubt:true,keys:[2,3,4,5]}};
          for(const shape of markShapes(targets,marks,h/w,{frame,graded:true})){
            const radius=shape.r;
            const ends=shape.points||[[shape.x-radius,shape.y-radius],[shape.x+radius,shape.y+radius]];
            for(const [x,y]of ends)assert.ok(insideFrame({x:x/1000,y:y*w/h/1000},frame),shape.kind+' cut at '+hash+' '+n);
          }
        }
      }
      for(const p of points){
        assert.ok(p.x>0&&p.y>0&&p.x<1&&p.y<1&&p.w>0&&p.w<.12&&p.h>0&&p.h<.06&&Number.isInteger(p.page)&&p.page>0);
        for(const width of [320,488,836,1250,2780]){
          const hit=hitTarget(idx.pages.get(p.page),p.x,p.y,width,width*h/w);
          assert.equal(hit,p);
        }
        if(!regions)continue;
        const r=regions.find(r=>r.page===p.page&&insideFrame(p,r));
        assert.ok(r,'item must include all of its printed buttons');
        const local=inFrame(p,r),options=idx.page(r.page,r,n);
        const hit=hitTarget(options,local.x,local.y,755,755*h*r.h/(w*r.w));
        assert.equal(hit?.choice,p.choice);
        assert.equal(hit?.n,n);
        const [x,y]=toPage(local.x,local.y,r);
        assert.ok(Math.abs(x-p.x*10000)<=.51&&Math.abs(y-p.y*10000)<=.51);
      }
    }
  }
  assert.ok(printedPositions.size>=337&&questions>=7350&&choices>=30750);
  assert.ok(portions>=6750&&split>0&&five>0);
  for(const hash of questionFrames.keys())assert.ok(printedPositions.has(hash));
});

test('tap zones refuse a tie, a nearby paragraph or a second ambiguous option',()=>{
  const a={n:1,choice:1,x:.1,y:.3,w:.012,h:.009},b={...a,choice:2,y:.31};
  assert.equal(hitTarget([a,b],.1,.305,800,1000),undefined);
  assert.equal(hitTarget([b,a],.1,.305,800,1000),undefined);
  assert.equal(hitTarget([b,a],.1,.309,800,1000),b);
  assert.equal(hitTarget([b,a],.13,.3,800,1000),undefined);
});
const line=(str,base,x=.09)=>({str,base,x,right:x+.014,h:.01,y:base-.01});
const sample=(extra=[])=>[{aspect:1.4,lines:[line('문 1.',.11,.06),line('①',.16),line('②',.19),line('③',.24),line('④',.31),...extra]}];

test('new PDFs require a single ordered set with no passage or example markers',()=>{
  assert.deepEqual(detectTargets(sample(),1).map(x=>x.choice),[0,1,2,3,4]);
  assert.deepEqual(detectTargets(sample([line('⑤',.37)]),1).map(x=>x.choice),[0,1,2,3,4,5]);
  assert.deepEqual(detectTargets(sample([line('①',.15)]),1),[]);
  assert.deepEqual(detectTargets(sample([line('보기 ②',.152)]),1),[]);
  assert.deepEqual(detectTargets([{aspect:1.4,lines:[]}],1),[]);
  const x=sample();x[0].lines[3].base=.18;
  assert.deepEqual(detectTargets(x,1),[]);
  assert.deepEqual(detectTargets(sample(),2),[]);
  assert.deepEqual(detectTargets(sample(),1,{1:{regions:[{page:1,x:0,y:0,w:1,h:.2}]}}),[]);
});

test('movement, a held tip and an eraser can never select an option',()=>{
  const target={n:4,choice:2},tap={tool:'black',start:target,end:target,duration:95};
  assert.equal(tapDecision(tap),'answer');
  assert.equal(tapDecision({...tap,moved:true}),'draw');
  assert.equal(tapDecision({...tap,held:true}),'none');
  assert.equal(tapDecision({...tap,tool:'eraser'}),'erase');
  assert.notEqual(tapDecision({...tap,end:undefined}),'answer');
  assert.notEqual(tapDecision({...tap,duration:440}),'answer');
  assert.notEqual(tapDecision({...tap,end:{n:5,choice:2}}),'answer');
  assert.notEqual(tapDecision({...tap,button:2}),'answer');
});

test('normalized paths, point taps, saved widths, clipping and per-tool limits',()=>{
  assert.deepEqual(toPage(-1,2,frame),[2700,6300]);
  assert.deepEqual(toPage(.5,.5,frame),[4550,5150]);
  assert.equal(inkPath([3000,2000],1.4),'M300 280l.01 0');
  assert.match(inkPath([10,10,30,40,50,60],1.5),/Q.+L5 9$/);
  const opt=penOptions({tool:'red',sizes:{red:2.3,black:-8,sky:Infinity,yellow:700,eraser:32},part:true,position:{x:2,y:-1}});
  assert.equal(opt.sizes.red,2.3);assert.equal(opt.sizes.black,inkTools.black.min);
  assert.equal(opt.sizes.sky,inkTools.sky.size);assert.equal(opt.sizes.yellow,inkTools.yellow.max);
  assert.equal(opt.sizes.eraser,32);assert.deepEqual(opt.position,{x:1,y:0});
  assert.equal(penOptions(null).tool,'black');
  for(const s of [stroke([0,1,3]),stroke([0,10001]),stroke([10,null]),stroke([3,4],'eraser'),stroke([3,4],'sky',Infinity)])assert.equal(usableStroke(s),false);
  assert.ok(usableStroke(stroke([0,5000,10000,10000])));
});

test('partial erasing intersects the complete sweep and splits a sparse line without eating its neighbours',()=>{
  const a=stroke([0,5000,10000,5000]),dot=stroke([2500,100]),list=[a,dot];
  assert.equal(eraseInk(list,[400,200],[9800,120],1.4,20,false),list);
  const swipe=partial=>eraseInk(list,[5000,9000],[5000,100],1.4,18,partial);
  assert.deepEqual(swipe(false),[dot]);
  const pieces=swipe(true);
  assert.deepEqual(pieces,[stroke([0,5000,4900,5000]),stroke([5100,5000,10000,5000]),dot]);
  assert.equal(pieces[2],dot);
  assert.deepEqual(eraseInk(list,[2500,100],[2500,100],1.4,18,true),[a]);
  assert.deepEqual(eraseInk(list,[0,5000],[10000,5000],1.4,18,true),[dot]);
  assert.deepEqual(a.points,[0,5000,10000,5000]);
});

test('one undo for a whole swipe, redo invalidated by a new stroke, bounded stack',()=>{
  const h=inkHistory(2);let value=0;
  for(const n of [1,2,3])h.push(1,n-1,n,v=>{value=v});
  assert.equal(h.undo(),1);assert.equal(value,2);
  h.undo();assert.equal(value,1);assert.equal(h.canUndo,false);
  h.redo();assert.equal(value,2);assert.ok(h.canRedo);
  h.push(1,2,6,v=>{value=v});assert.equal(h.canRedo,false);
  h.clear();assert.equal(h.canUndo,false);
});

const keys={1:[1],2:[2,3],3:[5]},sizes={1:4,2:4,3:5};
const marks={1:{choice:2,doubt:true},2:{choice:3,doubt:true},3:{choice:5}};

test('pick, change, △ and undo a pick are independent and reject out-of-range input',()=>{
  let a=chooseAnswer({},1,2,20,4);
  assert.equal(a[1].choice,2);assert.equal(chooseAnswer(a,1,5,20,4),a);
  assert.equal(chooseAnswer(a,21,1,20,4),a);assert.equal(chooseAnswer(a,0,2,20,4),a);
  a=chooseAnswer(a,1,0,20,4);a=chooseAnswer(a,1,3,20,4);
  assert.deepEqual(a[1],{choice:3,doubt:true});
  a=chooseAnswer(a,1,3,20,4);assert.deepEqual(a[1],{choice:0,doubt:true});
  assert.deepEqual(chooseAnswer(a,1,0,20,4),{});
});

test('empty or partial sets never become a grade, even when every answered question is correct',()=>{
  for(const count of [20,25,40]){
    const sizes={},keys={},full={};
    for(let n=1;n<=count;n++){sizes[n]=4;keys[n]=[n%4+1];full[n]={choice:n%4+1}}
    for(let n=1;n<=count;n++){
      const g=markAnswers(count,sizes,{...full,[n]:{doubt:true}},keys);
      assert.deepEqual(g.missing,[n]);
      assert.equal(g.ready,false);assert.equal(g.wrong,undefined);
      const pending=markAnswers(count,sizes,full,{...keys,[n]:[5]});
      assert.deepEqual(pending.pending,[n]);assert.equal(pending.ready,false);
    }
    assert.equal(markAnswers(count,sizes,{},keys).missing.length,count);
    const ready=markAnswers(count,sizes,full,keys);
    assert.ok(ready.ready);assert.deepEqual(ready.wrong,[]);
    assert.equal(Object.keys(ready.edits).length,count);
  }
  assert.equal(markAnswers(0,{},{},{}).ready,false);
  assert.equal(markAnswers(3,{},marks,keys).ready,false);
});

test('automatic grading keeps choice, wrong and unsure separate, with the full accepted set',()=>{
  const g=markAnswers(3,sizes,marks,keys);
  assert.deepEqual(g.wrong,[1]);assert.deepEqual(g.uncertain,[2]);
  assert.deepEqual(Object.values(g.edits).map(m=>m.choice),[2,3,5]);
  assert.equal(g.edits[1].uncertain,undefined);assert.equal(g.edits[2].uncertain,true);
  const record={marks,keys,grade:'saved'};
  const grading={confirmed:true,revision:'saved',total:3,wrong:g.wrong,details:g.edits};
  const results=resultMarks(record,grading);
  assert.deepEqual(results[1],{choice:2,doubt:true,wrong:true,keys:[1]});
  assert.deepEqual(results[2],{choice:3,doubt:true,wrong:false,keys:[2,3]});
  assert.equal(resultMarks(record,{...grading,revision:'changed'})[1].keys,undefined);
  assert.equal(resultMarks(record,{...grading,confirmed:false}),marks);
});

test('different subject, form bytes, duplicate number, provisional, conflicted and unnumbered keys cannot be used silently',()=>{
  const row=(n,answer)=>({number:n,doc,answer:{answer,status:'최종'}});
  assert.deepEqual(answerKeys([row(1,'1'),row(3,'5'),row(2,'③, ②')],doc,sizes),keys);
  for(const wrong of [{...doc,subject:'국어'},{...doc,id:'b'},{...doc,hash:'a'.repeat(64)}]){
    assert.throws(()=>answerKeys([{...row(1,'1'),doc:wrong}],doc,sizes));
  }
  for(const n of [0,4,-1,2.5])assert.throws(()=>answerKeys([row(n,'2')],doc,sizes));
  assert.throws(()=>answerKeys([row(1,'1'),row(1,'1')],doc,sizes));
  for(const r of [row(1,'5'),row(1,'정답없음'),{...row(1,'3'),warning:'다른 자료'},
    {doc,number:1,notes:[{answer:'2',provisionalKey:true}]},{doc,number:1,answer:{answer:'3',status:'검토 필요'}}])
    assert.deepEqual(answerKeys([r],doc,sizes),{});
});

test('a local key can only fill the exact current set of pending questions in the current round',()=>{
  const available={1:[1],3:[5]};
  const combined=confirmedKeys(available,[2],{2:[3,2]},sizes);
  assert.deepEqual(combined,keys);
  assert.equal(available[2],undefined);
  for(const bad of [{},{1:[4]},{2:[5]},{2:[1,1]},{2:[]},{1:[1],2:[3]}])
    assert.equal(confirmedKeys(available,[2],bad,sizes),undefined);
  assert.equal(confirmedKeys(keys,[2],{2:[3]},sizes),undefined);
  assert.equal(confirmedKeys(keys,[],{},sizes),undefined);
  assert.ok(markAnswers(3,sizes,marks,combined).ready);
});

test('only confirmed errors display a red correction, including accepted alternatives, clipped to the correct item',()=>{
  const points=Array.from({length:5},(_,choice)=>({choice,n:1,page:1,x:.4,y:.42+.04*choice,w:.013,h:.009}));
  points.push({...points[0],n:2,x:.73});
  const m={1:{choice:1,keys:[2,4],wrong:true,doubt:true},2:{choice:1,wrong:true}};
  const visible=(graded)=>markShapes(points,m,1.4,{graded,frame});
  assert.deepEqual(visible(false).map(v=>v.kind),['flag','choice']);
  assert.equal(visible(true).filter(v=>v.kind==='slash').length,1);
  assert.deepEqual(visible(true).filter(v=>v.kind==='choice').map(v=>[v.digit,v.color]),[[1,'#101113'],[2,'#da2b30'],[4,'#da2b30']]);
  m[1].wrong=false;
  assert.deepEqual(visible(true).map(v=>v.kind),['flag','choice']);
});

test('red pencil is stable for accepted alternatives, absent on draft or undecided records',()=>{
  const targets=[0,1,2,3,4,5].map(choice=>({n:1,choice,x:.24,y:.1+choice*.02,w:.018,h:.01,page:1}));
  const shapes=(m,graded=true)=>markShapes(targets,{1:m},1.4,{graded});
  const ok={choice:5,keys:[4,5],wrong:false,doubt:true,blue:true};
  const shown=shapes(ok);
  assert.deepEqual(shown.map(s=>s.kind),['ring','flag','choice']);
  assert.ok(shown[1].points.every(([x])=>x<shown[0].left+shown[0].sw*.066));
  assert.deepEqual(shown,shapes(ok));
  assert.equal(shown[2].digit,5);
  assert.equal(shown[2].color,'#299fdc');
  assert.deepEqual(shapes(ok,false).map(s=>s.kind),['flag','choice']);
  for(const m of [{},{choice:0},{choice:1,keys:[]},{choice:3,keys:[4]},{...ok,omitted:true}]){
    assert.ok(!shapes(m).some(s=>s.file));
  }
  const blank=shapes({choice:0,wrong:true,omitted:true,keys:[2,3]});
  assert.deepEqual(blank.map(s=>s.kind),['slash','choice','choice']);
  assert.deepEqual(blank.slice(1).map(s=>s.digit),[2,3]);
  assert.equal(new Set(Array.from({length:8},(_,i)=>markShapes(
    [{...targets[0],n:i+1}],{[i+1]:ok},1.4,{graded:true})[0].file)).size,8);
});

test('the red pencil keeps its open tail clear of a tightly spaced first option',()=>{
  const t=[{n:1,choice:0,x:.11,y:.115,w:.018,h:.008,page:1},
    {n:1,choice:1,x:.12,y:.125,w:.013,h:.0095,page:1}];
  const [s,disk]=markShapes(t,{1:{choice:1,wrong:false,keys:[1]}},1.4,{graded:true});
  assert.equal(s.kind,'ring');
  for(let i=0;i<8;i++){
    const pixels=gradePigment(true,i);
    assert.deepEqual(pixels,gradePigment(true,i));
    let end=0,count=0;
    for(let k=3;k<pixels.length;k+=4){
      if(!pixels[k])continue;
      const u=((k>>2)%256+.5)/256,v=((k>>10)+.5)/256;
      assert.ok(Math.hypot(u-.5,v-.5)>.24);
      if(v>.91&&u>.6)end++;
      count++;
      assert.ok(Math.hypot(s.left+u*s.sw-disk.x,s.top+v*s.sh-disk.y)>disk.r+.5);
    }
    assert.ok(count>7600&&end>0&&end<24);
  }
});

test('one pencil mark per item across pages, including extracts without a printed heading',()=>{
  const targets=[0,1,2,3,4].map(choice=>({n:1,choice,x:.05,y:.19+choice*.1,w:.015,h:.01,page:choice?2:1}));
  for(const blank of [false,true])for(const noHeading of [false,true]){
    const idx=targetIndex(targets.slice(+noHeading),1);
    const m={1:{choice:blank?0:2,wrong:blank,keys:[2]}};
    const shapes=[1,2].flatMap(page=>markShapes(idx.page(page),m,1.4,{graded:true}));
    const stamps=shapes.filter(s=>s.file);
    assert.equal(stamps.length,1);
    assert.equal(stamps[0].kind,blank?'slash':'ring');
    const placed=stamps[0];
    if(noHeading)assert.ok(placed.left+placed.sw<50-8);
    else assert.ok(placed.top<.19*1400);
    assert.equal(shapes.filter(s=>s.kind==='choice').length,1);
  }
});

const rec={attempt:'round:a',hash,page:0,number:0,revision:'r2',updated:'2026-01-02T12:00:00Z',parents:['r1'],marks,keys,count:3,grade:'saved',manual:[1]};
const page={attempt:'round:a',hash,page:1,number:0,revision:'x',updated:rec.updated,parents:[],strokes:[stroke([10,15,21,9])]};
test('per-session and per-topic keys cannot overlap, corrupt ink or answer snapshots are rejected',()=>{
  const variants=[rec,page,{...page,number:1},{...page,hash:'b'.repeat(64)},{...page,page:2},{...page,attempt:'round:b'}];
  assert.equal(new Set(variants.map(keyOf)).size,variants.length);
  for(const r of variants)assert.ok(validRecord(r));
  for(const r of [{...rec,count:2},{...rec,manual:[4]},{...rec,manual:[2,2]},{...rec,number:1},
    {...rec,marks:{0:{choice:1}}},{...rec,keys:{1:[6]}},{...page,strokes:[stroke([1,2,10001,4])]},
    {...page,hash:'../unknown'},{...page,revision:null},{...page,page:-1}])assert.equal(validRecord(r),false);
  const pack={rows:[rec,page],drafts:[],resets:[{subject:'행정법',at:1,updated:rec.updated,revision:'version',rows:{q:1},previous:{at:0}}]};
  assert.doesNotThrow(()=>checkPencilBackup(pack));assert.doesNotThrow(()=>checkPencilBackup());
  assert.throws(()=>checkPencilBackup({...pack,rows:[rec,rec]}));
  assert.throws(()=>checkPencilBackup({...pack,resets:[{...pack.resets[0],subject:'기타'}]}));
  assert.throws(()=>checkPencilBackup({...pack,drafts:[{subject:'행정법',position:-1}]}));
  const archive={documents:[doc],sessions:[{doc:doc.id,id:page.attempt}],worksheets:[{practiceRunId:'topics'}]};
  const topic={...page,number:1,attempt:'topics'};
  assert.deepEqual(packPencil(archive,{...pack,rows:[...variants,topic]}).rows,[rec,page,variants[4],topic]);
});
test('saved topic answers and notes stay attached to the exact attempt and renumbered graded serial',()=>{
  const sheet={practiceRunId:'run1',topicPractice:true,refs:[{doc:'a',number:7},{doc:'b',number:18}],
    topicPicks:{attempt:'try1',rows:[{choice:2,keys:[1],doubt:true},{choice:4,keys:[4,5],doubt:false}]}};
  assert.ok(validTopicPicks(sheet));
  const attempt={id:'try1',wrong:[1],uncertain:[],details:{}};
  assert.equal(practiceInkSource(sheet,{...attempt,id:'try2'},1),undefined);
  assert.deepEqual(practiceInkSource(sheet,attempt,1),{topic:'run1',mark:{choice:2,doubt:true,keys:[1],wrong:true}});
  assert.deepEqual(practiceInkSource(sheet,attempt,2).mark.keys,[4,5]);
  assert.deepEqual(practiceInkSource(sheet,{...attempt,details:{1:{choice:3}}},1).mark.keys,[]);
  assert.equal(validTopicPicks({...sheet,refs:[]}),false);
  assert.equal(validTopicPicks({...sheet,practiceRunId:null}),false);
  assert.equal(validTopicPicks({}),true);
});

test('reset hides marks for the selected source and its duplicate copies, preserving historical results, new grades and drafts',()=>{
  const make=(key,distinct)=>({key,stable:'src#'+key,number:1,doc:{id:key},agency:'국가직',subject:'행정학',year:'2024',grade:'9급',
    quality:1,title:key,content:'v1',size:4,answers:[3],verdict:'same',ids:['a'],distinct});
  const list=[make('a','duplicate'),make('b','duplicate'),make('c','unique')];
  const snapshot=practiceHistory({events:[{q:'b',date:'2026-01-01'},{q:'c',date:'2026-01-01'}]});
  const statuses=reset=>practiceIndex(list.map(x=>({...x})),snapshot,reset).rows.map(r=>r.status).sort();
  const at=Date.parse('2026-01-02');
  assert.deepEqual(statuses({at:0,rows:{'src#a':at}}),['미풀이','오답']);
  assert.deepEqual(statuses({at}),['미풀이','미풀이']);
  assert.deepEqual(statuses({at:0}),['오답','오답']);
  assert.equal(snapshot.results.size,2);
  snapshot.results.set('a',{state:'정답',at:at+1,choice:3});
  assert.deepEqual(statuses({at}),['미풀이','정답']);
  const draft={...practiceDraft('행정학',list),pencil:true,marks:{0:{choice:3,doubt:true}},revision:'active'};
  assert.doesNotThrow(()=>checkPencilBackup({rows:[],resets:[],drafts:[draft]}));
});

test('explicit iPad submission scores omitted answers without inventing choices or keys',()=>{
  const size={1:4,2:4,3:5},marks={2:{choice:2},3:{doubt:true}},keys={1:[3],2:[2],3:[2,5]};
  const score=(m=marks,k=keys)=>markAnswers(3,size,m,k,{scoreBlanks:true});
  assert.equal(markAnswers(3,size,marks,keys).ready,false);
  const r=score();
  assert.deepEqual(r.wrong,[1,3]);
  assert.deepEqual(r.uncertain,[]);
  assert.deepEqual(r.edits[1],{choice:0,state:'오답',reason:'',note:'미응답'});
  assert.equal(r.edits[2].state,'정답');
  assert.deepEqual(score({}).wrong,[1,2,3]);
  assert.deepEqual(score({}, {...keys,1:undefined}).pending,[1]);
  for(const choice of [-1,5,1.5,'1',null])assert.equal(score({1:{choice}}).ready,false);
});
