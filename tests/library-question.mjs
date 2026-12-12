import assert from 'node:assert/strict';
import test from 'node:test';
import {searchLibraryQuestions,splitLocalChoices} from '../src/library-question-search.js';

const d={id:'pdf',hash:'source',count:4,detected:{1:{text:'행정입법'},2:{text:'행정행위'}}};
const archive={questions:[{doc:'pdf',number:2,theme:'book-B',text:'복습 기록'}]};
const official={id:'paper'},resources={paperFor:()=>official,originalsFor:d=>[d]};
const bank=async()=>[{number:1,parts:['','가상 문제','','가상 선지']}];
const options={files:new Set(['source']),active:()=>true,loadBook:bank,loadRegions:async()=>null};
const find=(query,extra={})=>searchLibraryQuestions([d],archive,resources,query,{...options,...extra});
assert.deepEqual((await find('행정')).hits.get('pdf').map(h=>h.number),[1,2]);
const choice=(await find('선지')).hits.get('pdf')[0];
assert.equal(choice.parts[3],'가상 선지');assert.equal(choice.key,'paper-Q1');
assert.equal((await find('복습')).hits.get('pdf')[0].text,'복습 기록');
assert.equal((await find('행정')).hits.get('pdf')[0].parts,null);
const ext={...d,externalRegions:true};
const found=await searchLibraryQuestions([ext],archive,{paperFor:()=>null,originalsFor:d=>[d]},'자동 분석',{...options,loadRegions:async()=>({3:{text:'자동 분석 문항'}})});
assert.equal(found.hits.get('pdf')[0].key,'pdf#3');assert.equal(found.unindexed.get('pdf'),1);
const offscope=await find('다른 키워드',{scope:new Set(),selected:[{key:'paper-Q1',owner:'paper'}]});
assert.equal(offscope.hits.size,0);assert.ok(offscope.byId.has('paper-Q1'));
const aliases={paperFor:()=>official,originalsFor:()=>[d,{...d,id:'alias',hash:'other',detected:{1:{text:'별도 입력'}}}]};
const alias=await searchLibraryQuestions([d],archive,aliases,'별도 입력',options);
assert.equal(alias.hits.size,1);assert.equal(alias.hits.get('pdf')[0].key,'paper-Q1');assert.equal(alias.hits.get('pdf')[0].text,'별도 입력');
assert.deepEqual(splitLocalChoices('선지 판단 ① 첫 번째 ② 두 번째'),{body:'선지 판단 ',choices:['첫 번째','두 번째']});
assert.deepEqual(splitLocalChoices('보기 ② 다음 ①'),{body:'보기 ② 다음 ①',choices:[]});
assert.equal(await find('행정',{active:()=>false}),undefined);

test('bounded question reads keep paper order, local fallback, scope and retained selections',async()=>{
  const docs=Array.from({length:16},(_,i)=>({id:'d'+i,hash:'hash'+i,count:1,externalRegions:true}));
  const res={originalsFor:d=>[d],paperFor:d=>({id:'p'+d.id})};
  const scope=new Set(docs.slice(0,14).map(d=>d.id));
  let pending=0,peak=0;
  const loaded=[];
  const result=await searchLibraryQuestions(docs,{questions:[]},res,'검색어',{
    ...options,scope,selected:[{owner:'pd15',key:'pd15-Q1'}],
    loadBook:async paper=>{
      loaded.push(paper.id);
      peak=Math.max(peak,++pending);
      if(paper.id==='pd0')await new Promise(resolve=>setTimeout(resolve,5));
      await Promise.resolve();
      pending--;
      if(paper.id==='pd1')throw Error('unreadable');
      return [{number:1,parts:['검색어']}];
    },
    loadRegions:async()=>({1:{text:'검색어'}})
  });
  assert.ok(peak>1&&peak<=6);
  assert.deepEqual([...result.hits.keys()],[...scope]);
  assert.deepEqual([...result.byId.keys()],[...scope,'d15'].map(id=>'p'+id+'-Q1'));
  assert.equal(loaded.includes('pd14'),false);
  assert.equal(result.byId.get('pd0-Q1').parts[0],'검색어');
  assert.equal(result.byId.get('pd1-Q1').parts,null);
  assert.deepEqual([...result.unindexed],[['d1',1]]);
});

test('cancelled library scans never issue a subsequent batch or publish partial matches',async()=>{
  const docs=Array.from({length:24},(_,i)=>({...d,id:'d'+i}));
  let running=true,reads=0;
  const result=await searchLibraryQuestions(docs,archive,resources,'행정',{
    ...options,active:()=>running,loadBook:async()=>{reads++;running=false;return []}
  });
  assert.equal(result,undefined);
  assert.ok(reads>0&&reads<=6);
});
console.log('문항 출처 식별, 본문·선지, 병합된 원본 및 외부 텍스트, 선택 복원 검사 통과');
