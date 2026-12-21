import test from 'node:test';
import assert from 'node:assert/strict';
import {b5ById,b5Catalog} from '../src/b5-types.js';
import {guidePage} from '../src/guide-catalog.js';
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
    assert.ok(t.start<=start&&start<=t.end);
    const p={...t,start,end:start},current=guideRects(revisedGuideHash[t.subject],p,line);
    assert.ok(current?.length);
    if(t.subject==='행정법')assert.deepEqual(guideRects(numberedLawHash,p,line),current);
    const first=guideRects(guideBooks[t.subject].hash,p,line);
    if(line[3]?.length===0)assert.equal(first,undefined);
    else assert.ok(first?.length);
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
