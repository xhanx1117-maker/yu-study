import test from 'node:test';
import assert from 'node:assert/strict';
import {b5ById,b5Catalog} from '../src/b5-types.js';
import {guidePage,topicTitle} from '../src/guide-catalog.js';
import {guideBooks,combinedHash,revisedGuideHash,numberedLawHash} from '../src/guide-editions.js';
import {guideRects,guideSteps,optionFocus,guideFocus} from '../src/guide-focus.js';
import * as lessons from '../src/guide-steps.js';
import evidence from '../src/step-evidence-index.js';
import {optionPages,readingPages} from '../src/option-guides.js';
import {lines} from '../src/guide-notelines.js';
import {options} from '../src/guide-option-markers.js';
import {priorities} from '../src/guide-priorities.js';
import pins from '../src/option-guide-pins.js';

const topics=new Map();
for(const subject of ['행정법','행정학']){
  const law=subject==='행정법';
  guideBooks[subject].starts.forEach((_,i)=>{
    const number=String(i+1).padStart(law?2:3,'0'),id=(law?'AL-':'PA-')+number;
    topics.set(id,{number,id,subject});
  });
}
function reader(key,subject,catalog=topics){
  const lists=pins[key].split(' ').map((cell,index)=>optionPages(cell,subject,catalog)
    .map(page=>({...page,optionRef:{key,index}})));
  return readingPages(lists,subject,catalog,priorities);
}

test('all reviewed actions resolve in their own column in both sizes and the combined volume',async()=>{
  assert.deepEqual(Object.keys(lessons.links).sort(),Object.keys(evidence).sort());
  assert.deepEqual(Object.keys(lessons.stages).sort(),b5Catalog.map(t=>t.code).sort());
  for(const theme of b5Catalog){
    const t=guidePage(theme);
    for(const hash of [guideBooks[t.subject].hash,combinedHash,revisedGuideHash[t.subject]]){
      const focus=await guideFocus(hash,t,[]);
      assert.equal(focus.page,t.start);
      assert.equal(focus.choices.length,3);
      assert.equal(new Set(focus.choices.map(r=>r[0][1])).size,3);
    }
  }
  for(const [key,spans] of Object.entries(evidence)){
    const steps=guideSteps(key,spans.length,lessons);
    assert.equal(steps.length,spans.length);
    assert.deepEqual(guideSteps(key,spans.length+1,lessons),[]);
    const subjects=new Set();
    for(const [i,step] of steps.entries()){
      assert.ok(step.length&&step.length===lessons.links[key][i].length,key);
      for(const line of step){
        const t=guidePage(b5ById.get(line[0]));
        subjects.add(t.subject);
        for(const hash of [revisedGuideHash[t.subject],combinedHash,guideBooks[t.subject].hash])
          assert.ok(guideRects(hash,t,line)?.length,key);
      }
    }
    assert.equal(subjects.size,1);
  }
  // The first action in this logic problem uses the second printed rule.
  assert.equal(lessons.links['8755a9b352c37ef35200e1019c05c68f'][0][0],lessons.stages.L07[1]);
  assert.deepEqual(lessons.links.f8487281a1aa4af0ff83e90152a745fa.flat(),lessons.stages.E13);
  assert.deepEqual(guideSteps('unreviewed',3,lessons),[]);
});

test('a different edition, page or topic and incomplete rectangles cannot acquire a mark',async()=>{
  const t=guidePage(b5ById.get('b5-E13')),hash=revisedGuideHash.영어;
  const line=lessons.lines[lessons.stages.E13[0]];
  assert.ok((await guideFocus(hash,t,[],line)).pages.get(t.start).length);
  assert.equal(await guideFocus(revisedGuideHash.국어,t,[],line),undefined);
  assert.equal(guideRects('other',t,line),undefined);
  assert.equal(guideRects(hash,{...t,start:t.start+1},line),undefined);
  assert.equal(guideRects(hash,{...t,id:'b5-E12'},line),undefined);
  for(const raw of [[],[1,2,3],[1,2,3,10001],[3,2,3,4],[1,2,3,2],[0,null,100,101],[-1,2,3,4]])
    assert.equal(guideRects(hash,t,[t.id,t.start,raw]),undefined);
  const newOnly=[...line.slice(0,3),[]];
  assert.equal(guideRects(combinedHash,t,newOnly),undefined);
  assert.ok(guideRects(hash,t,newOnly));
});

test('review shortcuts keep the correct contrast, underlying rule and option scope',async()=>{
  const tests=[
    ['6ba61aa29d67e8fa8de23d028e7e1b40',1,['PA-107','PA-099'],2],
    ['2b350487b671332ea626363afc0b4461',0,['PA-006','PA-107','PA-099'],1],
    ['1c6b888709d5fd511ec40dfa6ab3e9e1',3,['PA-012'],4],
    ['50052d3b0055f2f733518b64a5f859e8',1,['PA-135','PA-133'],3],
    ['e77eec2748dd479f98cde17b957ed293',2,['AL-18'],4,true],
    ['d3f7e2ce10b85374b0ca9d994b897adf',1,['PA-100'],0]
  ];
  for(const [key,n,ids,count,rule=false]of tests){
    const subject=ids[0].startsWith('PA')?'행정학':'행정법',list=reader(key,subject)[n];
    assert.deepEqual(list.map(t=>t.id),ids);
    assert.equal(!!list[0].principleOnly,rule);
    for(const hash of [guideBooks[subject].hash,revisedGuideHash[subject]]){
      const mark=optionFocus(hash,list[0],list,{options,lines});
      assert.equal(mark?.pages.get(list[0].start)?.length||0,count);
    }
  }
});

test('recall links follow the decisive contrast in the printed notes',async()=>{
  const pa=reader('3f4f0c9bf311dde398d10866fb814af8','행정학');
  const chaos=reader('4cb135a122c58099d0b4d6ef5c5493db','행정학');
  const police=reader('f2d22f414b71ab01f87980d7de402768','행정법');
  const budget=reader('ce5e8f617fd54adb79ef0b9d6be37b7e','행정학');
  // The two theorists occupy opposite columns. The four chaos choices use
  // the same principle, not the unrelated learning-organization paragraph.
  for(const [list,page,points]of [
    [pa[0],28,[[800,6800],[5400,2010],[5400,2200],[5400,2400]]],
    [pa[3],29,[[800,3120],[800,3680]]],
    ...chaos.map(list=>[list,25,[[5400,5150]]]),
    [police[2],33,[[800,6800],[1000,6980],[1000,7350],[1000,7540]]]
  ]){
    const first=list[0],subject=first.subject;
    assert.equal(first.start,page);
    for(const hash of [guideBooks[subject].hash,revisedGuideHash[subject]]){
      const rects=(await guideFocus(hash,first,list,'option')).pages.get(page);
      assert.equal(rects.length,points.length);
      for(const [x,y]of points)assert.ok(rects.some(([l,t,r,b])=>l<x&&x<r&&t<y&&y<b));
    }
  }
  assert.deepEqual(budget[1].map(t=>[t.id,t.start,t.principleOnly]),[['PA-140',47,true],['PA-142',48,true]]);
  assert.equal(budget[2][0].id,'PA-142');
  assert.equal(budget[2][0].principleOnly,false);
});

test('national level 9 recall distinguishes the tested clause from the adjacent definition',async()=>{
  const cancellation=reader('bb7fb7577075ea323ff9de1693c59e1f','행정법');
  const agents=reader('369a652c377a36d399cbf69d3fe4bbaa','행정학');
  const reduction=reader('8db837ea642ff5cf10b9c85a1266ec3c','행정법');
  const penalty=reader('753f7a40a7818e56d57136a42ef3cb7d','행정법');
  for(const [list,page,ys] of [
    [cancellation[1],24,[4600,5690]], // retroactivity and separate administrative action
    [reduction[2],41,[1840,2020]], // which decision starts the filing period
    [penalty[2],12,[4600,5330]], // internal rule and the judicial standard
    [agents[1],8,[5700,6080]], // reputation and monitoring
    [agents[3],8,[5340,5890]] // screening and multiple agents
  ]){
    const first=list[0],s=first.subject;
    assert.equal(first.start,page);
    for(const hash of new Set([guideBooks[s].hash,revisedGuideHash[s],s==='행정법'?numberedLawHash:revisedGuideHash[s]])){
      const rects=(await guideFocus(hash,first,list,'option')).pages.get(page);
      assert.equal(rects.length,ys.length);
      assert.ok(ys.every(y=>rects.some(([,top,,bottom])=>top<y&&y<bottom)));
    }
  }
  const validity=reader('7de15b2f4b21cb6caa5095b9c4f7666c','행정학')[3];
  assert.equal(validity[0].principleOnly,true);
  const contrast=optionFocus(revisedGuideHash.행정학,validity[0],validity,{options,lines});
  assert.ok(contrast.pages.get(21)[0][2]>9100);
  for(const key of ['2996cfd8b559ab03cb7361dc13c87360','6a8672eabe0b0320872ca4817e2e764c']){
    const [rule]=reader(key,'행정법')[0];
    assert.deepEqual([rule.id,rule.start,rule.principleOnly],['AL-27',20,true]);
  }
});

test('all option marks use an existing ordered pin and an in-bounds page in the same book',()=>{
  for(const key of Object.keys(priorities))assert.ok(options[key]);
  const reached=new Set();
  for(const [key,cells] of Object.entries(options)){
    const slots=cells.split(' '),raw=pins[key].split(' ');
    assert.equal(slots.length,raw.length);
    if(priorities[key])assert.equal(priorities[key].split(' ').length,slots.length);
    const matches=['행정법','행정학'].some(subject=>{
      const lists=reader(key,subject);
      return slots.every((cell,i)=>{
        if(cell==='-')return true;
        const list=lists[i];
        if(!list.length||raw[i]==='-')return false;
        return cell.split('/').every(id=>{
          const line=lines[id];
          const t=list.find(p=>p.id===line?.[0]&&p.start===line[1]);
          if(!t)return false;
          const hash=revisedGuideHash[t.subject],page=optionFocus(hash,t,list,{options,lines});
          return !!page?.pages.get(t.start);
        });
      });
    });
    assert.ok(matches,key);
    for(const id of cells.split(/[ /]/))if(id!=='-')reached.add(Number(id));
  }
  assert.equal(reached.size,lines.length);
  for(const line of lines){
    const [id,start]=line,t=guidePage(topics.get(id));
    const appendix={'PA-149':65,'PA-168':66,'PA-171':66};
    assert.ok(t.start<=start&&start<=t.end||appendix[id]===start);
    const p={...t,start,end:start},current=guideRects(revisedGuideHash[t.subject],p,line);
    assert.ok(current?.length);
    if(t.subject==='행정법')assert.deepEqual(guideRects(numberedLawHash,p,line),current);
    const first=guideRects(guideBooks[t.subject].hash,p,line);
    if(line[3]?.length===0)assert.equal(first,undefined);
    else assert.ok(first?.length);
  }
});

test('the law index opens first and never replaces the printed reference or a disabled topic',async()=>{
  for(const [key,i,id,page,body,principle] of [
    ['34ba567be5c4157d9545f8a222079902',1,'PA-149',65,51,true],
    ['21e619e34daa9e5a461310484933310b',3,'PA-168',66,59,false],
    ['f1231beb92ccc1d3dcf261fea8b93bae',1,'PA-171',66,61,false]
  ]){
    const catalog=new Map(topics);
    catalog.set(id,{...catalog.get(id),title:'주제'});
    const list=reader(key,'행정학',catalog)[i],first=list[0],last=list.at(-1);
    assert.deepEqual([first.id,first.start,first.end,first.appendix],[id,page,page,true]);
    assert.equal(topicTitle(first),principle?'주제 · 법령 · 원칙':'주제 · 법령');
    assert.deepEqual([last.id,last.start,topicTitle(last)],[id,body,'주제']);
    const printed=optionPages(pins[key].split(' ')[i],'행정학',catalog);
    assert.deepEqual(printed.map(p=>p.start),[body]);
    for(const hash of [guideBooks.행정학.hash,revisedGuideHash.행정학]){
      const focus=await guideFocus(hash,first,list,'option');
      assert.ok(focus.pages.has(page));
      assert.ok(!focus.pages.has(body));
    }
    catalog.set(id,{...catalog.get(id),enabled:false});
    assert.deepEqual(reader(key,'행정학',catalog)[i],[]);
  }
});

test('unknown or cross-subject appendix pins cannot select an arbitrary page',()=>{
  const key='key',index=0;
  assert.deepEqual(optionPages('168@','행정학',topics),[]);
  for(const [subject,cell,bad] of [['행정학','168',['169@','168a@','168@@','166/168@66']],
                                 ['행정법','16',['P168@','16@']]]){
    const base=[optionPages(cell,subject,topics).map(p=>({...p,optionRef:{key,index}}))];
    for(const token of bad)assert.deepEqual(readingPages(base,subject,topics,{key:token}),base);
  }
});

test('look beyond the original heading, but keep similar claims without a sufficient rule plain',async()=>{
  const subject='행정법',hash=revisedGuideHash[subject];
  for(const [key,index,page,count] of [
    ['4296f59b137c278f21716defd2878fa7',2,25,1],
    ['40efbd65f8de9093ea3c100137753a5b',2,8,3]
  ]){
    const list=reader(key,subject)[index];
    assert.equal(list[0].start,page);
    assert.equal((await guideFocus(hash,list[0],list,'option')).pages.get(page).length,count);
  }
  // A fiscal loss alone and an unlawful financial act are different claims.
  for(const [key,index] of [
    ['9944e1e92a414a9847e90da3dcdfcd09',4],
    ['01026d8b8ccc98a2ee2b69eb66372694',1],
    ['50bf03dd12de8231fa1b890275766e4a',0]
  ]){
    const list=reader(key,subject)[index];
    assert.deepEqual(list.map(t=>t.start),[39]);
    assert.equal(await guideFocus(hash,list[0],list,'option'),undefined);
  }
});

test('a rule and a direct definition on the same line have distinct highlights and labels',async()=>{
  const a=reader('bac535846e82fdb8a1e506ed11717460','행정학')[0];
  const b=reader('dea06304949888f5edc2a88ffbd00f3a','행정학')[0];
  assert.equal(a.length,1);assert.equal(b.length,1);
  assert.deepEqual([a[0].principleOnly,b[0].principleOnly],[false,true]);
  for(const hash of [guideBooks.행정학.hash,revisedGuideHash.행정학]){
    const rect=async list=>(await guideFocus(hash,list[0],list,'option')).pages.get(58)[0];
    const x=await rect(a),y=await rect(b);
    assert.equal(x[1],y[1]);assert.ok(x[2]<y[0]);
  }
});

test('a second rule on the same sheet follows the chosen link, not its neighbor',async()=>{
  const list=reader('9e0e434bd1648b33c95a415be75f7f89','행정학')[3];
  assert.deepEqual(list.map(t=>t.start),[43,49,43]);
  for(const hash of [guideBooks.행정학.hash,revisedGuideHash.행정학]){
    const first=await guideFocus(hash,list[0],list,'option');
    const last=await guideFocus(hash,list[2],list,'option');
    assert.equal(first.pages.get(43).length,2);
    assert.equal(last.pages.get(43).length,4);
    assert.deepEqual(first.pages.get(49),last.pages.get(49));
  }
});

test('supplemental and conflicting references preserve the original law pages',async()=>{
  const cross=reader('98c75c08579eb88a4cce631d3ad8da3d','행정법')[1];
  assert.deepEqual(cross.map(t=>[t.subject,t.start,t.principleOnly]),[['행정학',54,true],['행정법',8,false]]);
  const plain=reader('32fe60bd4f477f8afbf38d64e023dae1','행정법')[1];
  assert.deepEqual(plain.map(t=>t.start),[60]);
  for(const hash of [guideBooks.행정법.hash,revisedGuideHash.행정법,numberedLawHash]){
    assert.equal(await guideFocus(hash,plain[0],plain,'option'),undefined);
    assert.equal(await guideFocus(hash,cross[1],cross,'option'),undefined);
    for(const key of ['65818452635272c083d5dc91fb86051a','46cf213241ffb912d64df36ecd61f6dd']){
      const list=reader(key,'행정법')[0];
      assert.deepEqual(list.map(t=>t.start),[13,21]);
      const focus=await guideFocus(hash,list[0],list,'option');
      assert.equal(focus.pages.get(13).length,2);assert.ok(!focus.pages.has(21));
    }
  }
});

test('the shortened compensation example cannot stand in for the judgment',async()=>{
  const subject='행정법';
  // The same case appears alone, with a procedure question, and in sets of
  // statements about separate claims. Keep the statement-level distinctions.
  const forms=['a8c933b4d3485a0a42c53b7378d0bcd6','a7a7c2d55709f3ca75aa624885f90cd2',
               '4db028822594ca44d16f64e59f201668','59de4ad38b56bc4e4d8feff99dbb64dd'];
  for(const hash of [guideBooks[subject].hash,revisedGuideHash[subject],numberedLawHash]){
    for(const [j,key] of forms.entries()){
      const plain=reader(key,subject)[[1,3,3,2][j]];
      assert.deepEqual(plain.map(t=>t.start),[60]);
      assert.equal(await guideFocus(hash,plain[0],plain,'option'),undefined);
    }
    const rule=reader('50dd4b3f1f472118316fecf54501b5df',subject)[1];
    assert.equal(rule[0].principleOnly,true);
    const marks=(await guideFocus(hash,rule[0],rule,'option')).pages.get(60);
    assert.ok(marks.length&&marks.every(r=>r[3]<6391));
    const list=reader('0b6792e07d7f259b26f68c2bbf67ef63',subject);
    assert.deepEqual(list[1].map(t=>t.start),[61,60]);
    assert.deepEqual(list[2].map(t=>t.start),[60,63,61]);
    for(const row of lines){
      if(row[0]!=='AL-71'||row[1]!==60)continue;
      const rects=guideRects(hash,{subject,id:'AL-71',start:60},row);
      assert.ok(!rects?.some(([l,y,,b])=>l<4353&&y<6450&&b>6450));
    }
  }
});

test('two law examples on the same line share only their rule, including in shuffled review',async()=>{
  for(const key of ['3591d7461221c6e56cb39b1cfce1a5c8','d3776fe8e6f1f1e6015e1cb3fa33054a']){
    const list=reader(key,'행정법');
    for(const hash of [guideBooks.행정법.hash,numberedLawHash,revisedGuideHash.행정법]){
      const first=list[0][0],last=list[3][0];
      const a=(await guideFocus(hash,first,list.flat(),'option')).pages.get(12);
      const b=(await guideFocus(hash,last,list.flat(),'option')).pages.get(12);
      assert.deepEqual(a[0],b[0]);
      assert.equal(a[1][1],b[1][1]);
      assert.ok(a[1][0]>b[1][2]);
      assert.equal(await guideFocus(hash,first,[]),undefined);
      assert.equal(await guideFocus(hash,{...first,optionRef:undefined},[],'option'),undefined);
    }
  }
});

test('a selected administration explanation targets its own definition and ignores mismatches',async()=>{
  const key='e1d1156d1383f072f0597eef57eb266a';
  const lists=reader(key,'행정학'),hash=revisedGuideHash.행정학;
  const a=lists[0][0],b=lists[2][0];
  assert.equal(b.id,'PA-066');
  const guide=async p=>(await guideFocus(hash,p,lists.flat(),'option'))?.pages.get(21);
  const [exterior]=await guide(a),[cause,interior]=await guide(b);
  assert.ok(cause[1]<interior[1]);
  assert.equal(interior[1],exterior[1]);
  assert.ok(interior[2]<exterior[0]);
  assert.equal(await guide({...b,optionRef:{key,index:10}}),undefined);
  assert.equal(await guide({...b,optionRef:{key:'unreviewed',index:2}}),undefined);
  const catalog=new Map(topics);
  catalog.delete(b.id);
  assert.ok(reader(key,'행정학',catalog).every(row=>!row.length));
});
