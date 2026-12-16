import test from 'node:test';
import assert from 'node:assert/strict';
import {roundFolders,storedRounds} from '../src/mock-rounds.js';

test('subject folders share a mixed worksheet but scope an editable edition to its subject',()=>{
  const mixed={subjects:['행정법','행정학']},single={subjects:['행정법']},other={subjects:[]};
  const english={id:'eng'},korean={id:'kor'};
  const set={key:'round',papers:new Map([['국어',korean],['영어',english]]),status:new Map()};
  const only={key:'extra',papers:new Map([['국어',{}]])};
  const rounds=[mixed,single,other],editions=[only,set];
  const groups=roundFolders(['국어','영어','행정법','행정학','기타'],rounds,editions);
  assert.deepEqual([...groups.keys()],['','국어','영어','행정법','행정학']);
  assert.deepEqual(groups.get('').rounds,rounds);
  assert.equal(groups.get('행정학').rounds[0],mixed);
  assert.deepEqual(groups.get('행정법').rounds,[mixed,single]);
  assert.equal(groups.get('국어').editions.length,2);
  assert.equal(groups.get('영어').editions.length,1);
  const book=groups.get('영어').editions[0];
  assert.deepEqual([...book.papers],[['영어',english]]);
  assert.equal(book.status,set.status);
  assert.equal(book.key,set.key);
  assert.equal(groups.get('').editions[1].papers.size,2);
  assert.equal(roundFolders(['국어'],[],[]).size,1);
});

const paper={id:'PRB-1111111111111111',exam:'국가직 9급'};
const original={id:'original',title:'원본',type:'기출문제지',subject:'행정법',count:20};
const fresh={id:'new',title:'새 문항',type:'모의고사',subject:'행정학',count:1,generatedItem:{variant:'신규',solution:'검토한 해설'}};
const exam={id:'real',title:'제3회 모의고사',year:'2026',type:'모의고사',subject:'국어',count:20};
const sheet=(id,title,refs,other={})=>({id,title,refs,created:'2026-12-10',attempts:[],...other});
const ref=(doc,number)=>({doc,number});
const index={paperFor:d=>d.id==='original'?paper:null,notesFor:d=>new Map(d.id==='original'?[[1,new Map()]]:[])};
test('only actual worksheets and original mock PDFs form rounds, with explicit counts and complete difficulty evidence',()=>{
  const s={documents:[original,fresh,exam,{...exam,id:'trash',deleted:true}],
    worksheets:[sheet('mixed','개인 연습',[ref(original.id,1),ref(fresh.id,1)]),
      sheet('custom','제2회 맞춤',[ref(original.id,1),ref(original.id,2)],{planId:'plan',volumeNumber:1}),
      sheet('ai','시범 회차',[ref(fresh.id,1)])],collectionPlans:[{id:'plan',mode:'mock'}],
    bankTags:[{id:paper.id+'-Q1',difficulty:'고난도',theme:'t'},{id:paper.id+'-Q2',difficulty:'고난도',theme:'t'}]};
  const before=JSON.stringify(s);
  const rows=storedRounds(s,index),byId=new Map(rows.map(r=>[r.id,r]));
  assert.equal(rows.length,4);assert.equal(byId.get('real').round,'제3회');
  assert.equal(byId.get('real').count,null);
  assert.deepEqual(byId.get('mixed').subjects,['행정법','행정학']);
  assert.equal(byId.get('mixed').level,'');assert.equal(byId.get('mixed').rated,1);
  assert.equal(byId.get('mixed').kind,'기출·신규 혼합');
  assert.equal(byId.get('ai').kind,'AI 신규 문항');
  const custom=byId.get('custom');
  assert.equal(custom.round,'제2회');assert.equal(custom.volume,1);assert.equal(custom.count,2);
  assert.equal(custom.kind,'기출 재구성');assert.equal(custom.level,'고난도');assert.equal(custom.explanations,1);
  assert.deepEqual(custom.sources,['국가직 9급']);assert.equal(custom.target,'');
  assert.equal(JSON.stringify(s),before);
});
test('a theme collection, an unmarked personal worksheet and a reviewed variation retain their identities',()=>{
  const variant={...fresh,generatedItem:{variant:'기출 변형',solution:'검토한 해설'}};
  const s={documents:[original,variant],worksheets:[sheet('practice','복습',[ref('original',1)]),
    sheet('theme','행정법 주제',[ref('original',1)],{planId:'theme-plan'}),sheet('variation','연습',[ref('new',1)])],
    collectionPlans:[{id:'theme-plan',mode:'all'}]};
  assert.deepEqual(Object.fromEntries(storedRounds(s,index).map(r=>[r.id,r.kind])),
    {practice:'맞춤 문제지',theme:'테마별 기출',variation:'신규·변형 문항'});
  assert.deepEqual(storedRounds({documents:[]},index),[]);
});
