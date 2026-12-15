import test from 'node:test';
import assert from 'node:assert/strict';
import {planWorkbook, MM,A4,printSettings,labelLineHeight} from '../src/workbook-layout.js';

const block=(id,w=90*MM,h=60*MM,extras={})=>({id,labels:[{role:'source',text:id}],parts:[{width:w,height:h,breaks:[],...extras}]});
const crops=plan=>plan.pages.flatMap(page=>page.placements.filter(p=>p.kind==='crop'));

test('90 × 60 mm stays 90 × 60 mm; order flows down left then right',()=>{
  const items=Array.from({length:8},(_,i)=>block('Q'+i)),p=planWorkbook(items,{});
  const placements=crops(p);
  assert.equal(placements.length,8);assert.ok(p.pages.length<4);
  assert.deepEqual(placements.map(v=>v.item),items.map(x=>x.id));
  for(const v of placements){assert.equal(v.scale,1);assert.equal(v.h,60*MM);assert.equal(v.w,90*MM)}
  assert.equal(placements[0].x,p.margin);assert.ok(p.pages[0].placements.some(v=>v.x>A4.width/2));
});
test('one column, mixed-width flow and individual page mode never auto-enlarge',()=>{
  const items=[block('short',42,40),block('wide',510,70),block('narrow',60,40)];
  for(const mode of ['auto','one','two','individual']){
    const p=planWorkbook(items,{mode});assert.equal(p.pages.length,mode==='individual'?3:1);
    assert.ok(crops(p).every(c=>c.scale===1));
    assert.ok(crops(p).every(c=>c.x>=p.margin && c.x+c.w<=p.width-p.margin+.01 && c.y+c.h<=p.bottom+.01));
  }
});
test('moves whole questions, uses natural breaks for long stems and covers uninterrupted content',()=>{
  const p=planWorkbook([block('before',240,500),block('next',240,340),block('long',500,1880,{breaks:[520,715,1140,1435]})],{});
  const all=crops(p),long=all.filter(c=>c.item==='long');
  assert.ok(all[1].x>p.width/2);assert.ok(long.length>=3);assert.equal(long[0].sourceY,0);
  assert.equal(long.at(-1).sourceY+long.at(-1).sourceH,1880);
  for(let i=1;i<long.length;i++)assert.ok(long[i].sourceY<=long[i-1].sourceY+long[i-1].sourceH+.001);
  assert.ok(p.pages.every(page=>page.placements.length));
});
test('oversized drawings tile with overlap and saved settings are range checked',()=>{
  assert.equal(printSettings({scale:0,margin:200}).scale,100);
  const p=planWorkbook([block('map',1150,600)],{mode:'two'});
  const panels=crops(p);assert.ok(panels.length>=3);assert.ok(panels.every(c=>c.scale===1));
  assert.equal(panels[0].sourceX,0);assert.equal(panels.at(-1).sourceX+panels.at(-1).sourceW,1150);
});

test('a B4 text column is normalized once per sheet and flows in reading order',()=>{
  const source={pageWidth:728,pageHeight:1031,laneWidth:333};
  const items=Array.from({length:6},(_,i)=>block('B'+i, i%2?300:331,245,source));
  const plan=planWorkbook(items,{}),placed=crops(plan);
  const ratio=Math.min(A4.width/728,A4.height/1031);
  assert.equal(printSettings().mode,'two');
  assert.equal(plan.pages.length,1);
  assert.equal(placed.length,6);
  assert.deepEqual(placed.map(v=>v.item),items.map(v=>v.id));
  for(const v of placed)assert.ok(Math.abs(v.scale-ratio)<.001);
  assert.ok(placed[2].x<A4.width/2 && placed[3].x>A4.width/2);
  assert.deepEqual(plan.pages[0].dividers,[{start:plan.top,end:plan.bottom}]);
});

test('only untouched legacy automatic settings move to the two-column preset',()=>{
  const old={...printSettings(),mode:'auto',margin:8,gap:4};
  assert.equal(printSettings(old).mode,'two');
  assert.equal(printSettings({...old,gap:6}).mode,'auto');
  assert.equal(printSettings({...old,settingsVersion:2}).mode,'auto');
});

test('caption bands move with the question and both columns leave the footer clear',()=>{
  const source=block('wrapped',244,390);
  source.labels.push({role:'detail',text:'Long theme '.repeat(14)});
  for(const mode of ['two','one','individual','original','auto']){
    const plan=planWorkbook([block('short',244,360),source,block('last',244,425)],{mode});
    for(const page of plan.pages){
      for(const crop of page.placements.filter(p=>p.kind==='crop')){
        const label=page.placements.filter(p=>p.kind==='label'&&p.item===crop.item).at(-1);
        assert.ok(label && label.x===crop.x);
        assert.ok(crop.y-label.y-labelLineHeight(label.size)>=4.99);
        assert.ok(crop.y+crop.h<=plan.footer.baseline-plan.footer.size-7.99);
      }
      assert.ok(page.dividers.every(r=>r.end<=plan.bottom+.01));
    }
  }
  const bare=block('unnumbered');bare.labels=[];
  const plan=planWorkbook([bare],{});assert.equal(crops(plan)[0].y,plan.top);
});

test('optional final two-column balance keeps sizes, order, captions, gaps and appendix',()=>{
  const items=[100,130,80,60].map((h,i)=>block('q'+i,180,h));
  const appendix={...block('answers',350,80),newPage:true,full:true};
  const original=planWorkbook([...items,appendix],{}),balanced=planWorkbook([...items,appendix],{balance:true});
  assert.equal(original.pages.length,2);
  assert.equal(balanced.pages.length,2);
  assert.deepEqual(original.pages[1],balanced.pages[1]);
  assert.ok(crops(original).slice(0,4).every(p=>p.x===original.margin));
  const left=balanced.pages[0].placements.filter(p=>p.x===balanced.margin);
  const right=balanced.pages[0].placements.filter(p=>p.x>balanced.width/2);
  assert.deepEqual(left.map(p=>p.item),['q0','q0','q1','q1']);
  assert.deepEqual(right.map(p=>p.item),['q2','q2','q3','q3']);
  const geometry=plan=>crops(plan).map(({item,scale,w,h,sourceY,sourceH})=>({item,scale,w,h,sourceY,sourceH}));
  assert.deepEqual(geometry(original),geometry(balanced));
  for(const lane of [left,right]){
    assert.equal(lane[0].y,balanced.top);
    for(let i=1;i<lane.length;i++)assert.ok(lane[i].y>=lane[i-1].y+lane[i-1].h-.001);
    assert.ok(lane.at(-1).y+lane.at(-1).h<=balanced.bottom+.01);
  }
  assert.deepEqual(planWorkbook(items,{mode:'one',balance:true}),planWorkbook(items,{mode:'one'}));
});
test('a continuation, an oversized item and mixed-width pages are never rebalanced',()=>{
  for(const items of [
    [block('a',220,1900),block('b',220,35),block('c',220,35)],
    [block('a',220,860),block('b',220,75)],
    [block('a',420,90),block('b',220,35),block('c',220,35)]
  ])assert.deepEqual(planWorkbook(items,{balance:true}),planWorkbook(items,{}));
});

test('per-subject footers include continuation pages and never mix subjects or cover content',()=>{
  const exam=(subject,id,height)=>({...block(id,225,height),subject});
  const items=[exam('국어','k',1850),exam('영어','e',100),exam('행정법','l',150),exam('행정학','a',170)];
  for(const orientation of ['portrait','landscape']){
    for(const mode of ['one','two','auto','individual']){
      const plan=planWorkbook(items,{orientation,mode,balance:true});
      const count=plan.pages.length-3;
      assert.ok(count>=2);
      assert.deepEqual(plan.pages.map(p=>p.footerText),[
        ...Array.from({length:count},(_,i)=>(i+1)+' / '+count),'1 / 1','1 / 1','1 / 1'
      ]);
      for(const page of plan.pages){
        assert.ok(page.placements.every(p=>items.find(row=>row.id===p.item).subject===page.subject));
        assert.ok(page.placements.every(p=>p.y+p.h<=plan.footer.baseline-plan.footer.size-7.99));
      }
      const long=crops(plan).filter(p=>p.item==='k');
      assert.equal(long[0].sourceY,0);
      assert.equal(long.at(-1).sourceY+long.at(-1).sourceH,1850);
    }
  }
});

test('page counts follow subject identities without changing worksheet order',()=>{
  const items=['행정학','행정법','행정학'].map((subject,i)=>({...block(String(i)),subject}));
  const plan=planWorkbook(items,{mode:'original'});
  assert.deepEqual(plan.pages.map(page=>page.footerText),['1 / 2','1 / 1','2 / 2']);
  assert.deepEqual(crops(plan).map(p=>p.item),['0','1','2']);
  const plain=planWorkbook(items.map(({subject,...item})=>item),{mode:'individual'});
  assert.deepEqual(plain.pages.map(page=>page.footerText),['1 / 3','2 / 3','3 / 3']);
});
