import test from 'node:test';
import assert from 'node:assert/strict';
import {captureEdits,markEdits,mergeEdits,versioned,mergeBooks} from '../src/replica.js';
import {driveApi,validClientId} from '../src/drive-api.js';
import {initial} from '../src/model.js';
import {coverage,validateTags} from '../src/topic-model.js';
import {planWorkbook,A4} from '../src/workbook-layout.js';
import {reviewGenerated,selectGenerated} from '../src/generated-model.js';
import {selectMock} from '../src/mock-model.js';

test('exam-specific topic weights use unique source questions across forms with explicit denominators',async()=>{
  const s=initial(),p={id:'p',pdfHash:'a',subject:'행정학',exam:'가상 시험',year:'2025'},p2={...p,id:'p2',pdfHash:'b'};
  s.officialPapers=[p,p2];s.bankTags=[];const rows={};
  for(const paper of s.officialPapers){
    rows[paper.id]=Array.from({length:10},(_,i)=>({id:paper.id+'-Q'+(i+1),group:'g'+i,number:i+1,parts:['','문항','','가','나'],status:'공개 정답'}));
    for(const row of rows[paper.id])s.bankTags.push({id:row.id,subject:p.subject,group:row.group,concept:row.number<=8?'가':'나'});
  }
  const r=await selectMock(s,{subjects:[p.subject],from:'2025',to:'2025',per:5,weightTopics:true},q=>rows[q.id],()=>{},()=>.5);
  assert.deepEqual([r.trend[0].total,r.trend[0].classified,r.trend[0].choiceCount],[10,10,20]);
  assert.deepEqual(r.selected.map(v=>v.topic).sort(),['가','가','가','가','나']);
});

test('generated exams require distinct choices, answer reasoning, subject and dated law evidence',()=>{
  const s=initial(),n={id:'g',kind:'mockQuestion',subjects:['행정법'],body:'가상 문제',choices:['가','나'],answer:'1',solution:'가상 근거',optionReasons:['첫째','둘째'],questionIds:['p-Q1'],verified:true,asOf:'2026-11-29',sources:['가상 검토 자료']};
  s.studyNotes=[n,{...n,id:'duplicate'},{...n,id:'unreviewed',verified:false},{...n,id:'undated',asOf:''}];
  assert.equal(reviewGenerated(n),'');assert.match(reviewGenerated({...n,choices:['가',' 가 ']}),/선지/);
  assert.match(reviewGenerated({...n,optionReasons:[]}),/근거/);assert.match(reviewGenerated({...n,asOf:''}),/기준일/);
  assert.equal(selectGenerated(s,{subjects:['행정법'],per:25}).selected.length,1);
});

test('landscape A4 keeps the footer, divider and source crops inside its shorter height',()=>{
  const plan=planWorkbook([{parts:[{width:180,height:150}],labels:[]}],{orientation:'landscape'});
  assert.equal(plan.width,A4.height);assert.equal(plan.height,A4.width);assert.ok(plan.bottom<plan.footer.baseline);
  assert.ok(plan.pages.every(p=>p.placements.every(box=>box.y+box.h<=plan.bottom)));
});

test('disjoint notebook edits merge and concurrent edits require one durable decision',()=>{
  const s=initial();s.questions=[{id:'d#1',memo:'기준',theme:null}];
  const other=structuredClone(s),base=captureEdits(s);
  s.questions[0].memo='왼쪽';other.questions[0].theme='one';markEdits(s,base);markEdits(other,base);
  mergeEdits(s.questions[0],other.questions[0],'questions','1번');assert.equal(s.questions[0].theme,'one');
  const before=captureEdits(other);other.questions[0].memo='오른쪽';markEdits(other,before);
  let conflict;assert.throws(()=>mergeEdits(s.questions[0],other.questions[0],'questions','1번'),e=>Boolean(conflict=e.conflict));
  mergeEdits(s.questions[0],other.questions[0],'questions','1번',new Map([[conflict.key,'incoming']]));
  mergeEdits(other.questions[0],s.questions[0],'questions','1번');
  assert.equal(s.questions[0].memo,'오른쪽');assert.deepEqual(other.questions[0].editVersions.memo,s.questions[0].editVersions.memo);
  const old={revision:'v1',parents:[]},next={revision:'v2',parents:['v1']};assert.equal(versioned(next,old,'채점'),next);
  assert.equal(mergeBooks([{id:'book',themes:[{id:'a'}]}],[{id:'book',themes:[{id:'b'}]}])[0].themes.length,2);
});
test('concept coverage separates recorded mistakes, corrected reviews, confirmed denominator and questions without evidence',()=>{
  const s=initial(),doc={id:'d',subject:'행정법',officialPaperId:'p'},date='2026-11-28T22:00:00Z';
  s.officialPapers=[{id:'p',subject:'행정법',year:'2026',examId:'exam',count:2}];
  s.bankTags=[{id:'p-Q1',paperId:'p',number:1,subject:'행정법',group:'g',theme:'t',concept:'내 개념',difficulty:'표준',revision:'v1',parents:[]}];validateTags(s);
  s.questions=[{id:'d#1',doc:'d',number:1,theme:'t'}];s.sessions=[{id:'a',doc:'d',grading:{confirmed:false,wrong:[1],details:{1:{reason:'시간 부족'}}}},{id:'b',doc:'d',grading:{confirmed:true,total:2,wrong:[],updated:date}}];
  s.events=[{session:'a',q:'d#1',date,number:1}];s.reviews=[{q:'d#1',outcome:'정답',date}];
  const themes=[{id:'t',subject:'행정법',title:'테마'},{id:'untested',subject:'행정법',title:'미학습'}];
  const rows=coverage(s,{docs:new Map([['d',doc]]),catalog:themes,themeMap:new Map(themes.map(t=>[t.id,t]))},new Date('2026-11-29T03:00:00Z'));
  const concept=rows.find(g=>g.concept);assert.deepEqual([concept.tested,concept.correct,concept.recent7,concept.reviews,concept.editions.size],[1,1,1,1,1]);assert.equal(concept.reasons.get('시간 부족'),1);
  assert.equal(rows.find(r=>r.theme==='untested').answered.size,0);
  delete s.bankTags[0].parents;assert.throws(()=>validateTags(s));
});
test('Drive paginates the private app space and resumes a large upload from the server-confirmed range',async()=>{
  assert.equal(validClientId('123-test.apps.googleusercontent.com'),true);assert.equal(validClientId('an-access-token'),false);
  const ranges=[],key='a'.repeat(64),origin='https://www.googleapis.com',token={token:'fixture-only',expires:Date.now()+60000};
  let tries=0,listing=0;
  const fake=async(input,opts)=>{
    const url=new URL(input);assert.equal(url.origin,origin);assert.equal(opts.headers.Authorization,'Bearer fixture-only');
    if(url.pathname==='/drive/v3/files'){assert.equal(url.searchParams.get('spaces'),'appDataFolder');listing++;
      return Response.json(listing===1?{files:[],nextPageToken:'page2'}:{files:[{id:'one',appProperties:{yuProject:'default',digest:key,kind:'asset'}}]})}
    if(url.searchParams.get('uploadType')==='resumable')return new Response('',{headers:{Location:origin+'/session'}});
    const range=opts.headers['Content-Range'];ranges.push(range);tries++;
    if(tries===1)return new Response('',{status:503});
    if(tries===2)return new Response('',{status:308,headers:{Range:'bytes=0-1048575'}});
    if(tries===3)return new Response('',{status:308,headers:{Range:'bytes=0-5242879'}});
    return Response.json({id:'done'});
  };
  const api=driveApi(token,'default',fake);assert.deepEqual(await api.list(),[{id:'one',kind:'asset',key}]);
  assert.equal(await api.put('asset',key,new Blob([new Uint8Array(6*1048576)])),'done');
  assert.deepEqual(ranges,['bytes 0-4194303/6291456','bytes */6291456','bytes 1048576-5242879/6291456','bytes 5242880-6291455/6291456']);
});
