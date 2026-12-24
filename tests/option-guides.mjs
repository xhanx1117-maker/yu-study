import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {choicePlan,printedChoices} from '../src/choice-review.js';
import {guideBooks,topicName,topicResolver,numberedLawHash,editionSubjects} from '../src/guide-catalog.js';
import {pdfGuidePosition} from '../src/pdf-guide-pins.js';
import {optionGuides,optionPages} from '../src/option-guides.js';
import pins from '../src/option-guide-pins.js';

const topics=new Map();
for(const [subject,{starts}]of Object.entries(guideBooks)){
  const law=subject==='행정법';
  starts?.forEach((_,i)=>{
    const number=String(i+1).padStart(law?2:3,'0'),id=(law?'AL-':'PA-')+number;
    topics.set(id,{number,id,subject,title:'Example '+number});
  });
}
const paper={id:'PRB-9DA6CD7BC5B6BF1F',subject:'행정학',year:'2023',exam:'국가직 9급',form:'나',count:20,available:20,
  contentHash:'0e884ab5a621a518d6dc261ed1b79cef7fd84f5e1fbd361aab3c4f79eaf51e48',
  pdfHash:'6dcf7434f01562ffc89d8c0de6a5ee3cb53b7ebaf200193113e1949b1a2b2345'};
const doc={id:'sample',count:20,subject:paper.subject,hash:paper.pdfHash,officialPaperId:paper.id};
const refs=[paper.id+'-Q6'],resources={paperFor:()=>paper};
const row={doc,number:6,serial:21,paperHash:doc.hash};
const options=[1,2,3,4,5].map(number=>({number,ox:'O',reason:'근거 '+number}));
const note={kind:'explanation',questionIds:refs,officialIds:refs,subjects:['행정학'],options:options.slice(0,4)};
function fixture(id,hash,number,opts,encoded){
  const data=['yu.option.v1','행정학',id,hash,number,opts.map(o=>[o.number,o.ox,o.reason])];
  const key=createHash('sha256').update(JSON.stringify(data)).digest('hex').slice(0,32);
  return async()=>({default:{[key]:encoded}});
}
const load=fixture(paper.id,paper.contentHash,6,note.options,'66 67/66 171 -');
const links=(r={},n={},res=resources)=>optionGuides({...row,...r},{...note,...n},res,topics,load);
const pages=xs=>xs.map(list=>list.map(t=>[t.id,t.start,t.end]));

test('a shuffled worksheet uses the original slot and exact ordered explanations',async()=>{
  const before=structuredClone({row,note});
  const expected=[[['PA-066',21,21]],[['PA-067',22,22],['PA-066',21,21]],[['PA-171',61,61]],[]];
  assert.deepEqual(pages(await links()),expected);
  assert.deepEqual(pages(await links({serial:1},{options:note.options.map(o=>({...o,reason:' '+o.reason.normalize('NFD')+' '}))})),expected);
  for(const n of [{questionIds:['other']},{officialIds:[...refs,'other']},{hiddenAt:'x'},{editedByUser:true},
    {subjects:['행정법']},{sourceFileHash:'wrong'},{options},{options:note.options.slice().reverse()},
    {options:note.options.map(o=>({...o,ox:'X'}))},{options:note.options.map(o=>({...o,reason:'new'}))}]){
    assert.deepEqual(await links({},n),[]);
  }
  for(const change of [{number:21},{number:0},{question:{number:21}},{question:{subject:'행정법'}},
    {question:{classificationNeedsReview:true}},{paperHash:'other'}])assert.deepEqual(await links(change),[]);
  for(const changed of [{deleted:true},{hash:'x'},{count:25},{subject:'영어'},{generatedItem:true},
    {practicePaper:{}},{officialPaperId:'x'},{bankOnly:true}]){
    assert.deepEqual(await links({doc:{...doc,...changed}}),[]);
  }
  assert.deepEqual(await links({}, {},{paperFor:()=>({...paper,form:'가'})}),[]);
  assert.deepEqual(await links({}, {},{paperFor:()=>({...paper,contentHash:'other'})}),[]);
  assert.deepEqual({row,note},before);
});

test('the reviewed primary replaces only an unchanged import, including a verified reissue',async()=>{
  const tag={id:refs[0],theme:'PA-067',secondary:[],subject:'행정학',parents:[],group:'',difficulty:'',concept:''};
  const get=(change={},d=doc,source=resources,question)=>topicResolver({bankTags:[{...tag,...change}]},source,[...topics.values()])(d,6,question).map(t=>t.id);
  assert.deepEqual(get(),['PA-066']);
  assert.deepEqual(get({theme:'PA-025'}),['PA-025']);
  assert.deepEqual(get({theme:''}),[]);
  assert.deepEqual(get({parents:['edit']}),['PA-067']);
  assert.deepEqual(get({},doc,resources,{theme:'PA-067',editVersions:{theme:'own'}}),['PA-067']);
  const copy={...doc,hash:'a'.repeat(64)};
  assert.deepEqual(get({},copy),['PA-067']);
  const index={...resources,local:new Map([[copy.id,{p:paper,verifiedPages:true}]])};
  assert.deepEqual(get({},copy,index),['PA-066']);
  assert.deepEqual(await links({doc:copy}),[]);
  assert.equal((await links({doc:copy},{},index))[0][0].start,21);
});

test('local editions require the matching file and local question, including a fifth option',async()=>{
  const hash='0616f842636fa75b92b63a515007c1d3'+'f'.repeat(32);
  const local={id:'file',hash,subject:'행정학',count:25,countKnown:true};
  const n={kind:'explanation',localPaperHash:hash,questionIds:['file#2'],options};
  const lookup=fixture('',hash,2,options,'18 3/18 8/18 3/8/18 8/3');
  const resolve=(d=local,change={})=>optionGuides({doc:d,number:2},{...n,...change},{},topics,lookup);
  const lists=await resolve();
  assert.equal(lists.length,5);
  assert.deepEqual(lists[4].map(t=>t.id),['PA-008','PA-003']);
  assert.deepEqual(await resolve({...local,count:20}),[]);
  assert.deepEqual(await resolve(local,{questionIds:['other#2']}),[]);
  assert.deepEqual(await resolve({...local,hash:'0'.repeat(64)}),[]);
  assert.equal(pdfGuidePosition({...local,countKnown:false,count:20},21),undefined);
  assert.equal(pdfGuidePosition({...local,subject:'행정법'},2),undefined);
  assert.equal(pdfGuidePosition(local,25),'110');
});

test('long chapters require a specific printed page, compatible across A4 law editions',()=>{
  assert.deepEqual(editionSubjects(numberedLawHash),['행정법']);
  const read=cell=>optionPages(cell,'행정법',topics).map(t=>t.start);
  assert.deepEqual(read('68a/76b'),[57,69]);
  assert.deepEqual(read('68b'),[58]);
  assert.deepEqual(read('53c/75c'),[44,67]);
  for(const cell of ['68','68c','80d','53','79a','-','0','x','82'])assert.deepEqual(read(cell),[]);
  assert.deepEqual(optionPages('68b','행정학',topics),[]);
  const copy=new Map(topics);copy.set('AL-68',{...copy.get('AL-68'),enabled:false});
  assert.deepEqual(optionPages('68b','행정법',copy),[]);
});

test('reviewed references keep distinct option order and contain positions only',()=>{
  assert.equal(pins.e1d1156d1383f072f0597eef57eb266a,'66 66 66 66');
  assert.equal(pins['67494df1393a38e513d218464de633c8'],'12/53a 30/40 15 64b');
  assert.equal(pins['91ab740eed7faf9845af9518dbebfcc9'],'68a 68b 68b 68a');
  assert.equal(pins.d744b78ba5265f5ab6caf653d94a4510,'14 15 14 37b');
  assert.equal(pins['5ded6a9c49d603daedd1517c82079298'],'37b 14 15 14');
  let linked=0;
  for(const [key,row] of Object.entries(pins)){
    assert.match(key,/^[0-9a-f]{32}$/);
    const cells=row.split(' ');
    assert.ok([4,5].includes(cells.length));
    assert.ok(cells.some(c=>c!=='-'));
    assert.ok(['행정법','행정학'].some(subject=>cells.every(cell=>{
      if(cell==='-')return true;
      const tags=cell.split('/');
      return tags.length===new Set(tags).size&&tags.length===optionPages(cell,subject,topics).length;
    })),key);
    linked+=cells.filter(c=>c!=='-').length;
  }
  assert.equal(linked,20364+7424);
});

test('cross-volume links require a verified administration topic even when a law topic has the same number',()=>{
  const [page]=optionPages('P36','행정법',topics);
  assert.deepEqual([page.id,page.subject,page.start],['PA-036','행정학',14]);
  assert.equal(topicName(page),'행정학 036 Example 036');
  const copy=new Map(topics);copy.delete(page.id);
  assert.deepEqual(optionPages('P36','행정법',copy),[]);
  assert.deepEqual(optionPages('P36','행정학',topics),[]);
  assert.deepEqual(optionPages('P36a','행정법',topics),[]);
  assert.deepEqual(optionPages('PP36','행정법',topics),[]);
  assert.deepEqual(optionPages('~','행정법',topics),[]);
  const reverse=pins.c2887b37675da055f09e6e4f2699500e.split(' ');
  assert.deepEqual(reverse.map(token=>optionPages(token,'행정학',topics).map(p=>[p.id,p.start])),
    [[['AL-53',42]],[],[],[]]);
  assert.deepEqual(optionPages('A53','행정학',topics),[]);
  assert.deepEqual(optionPages('A53a','행정법',topics),[]);
  const row=pins['862d9e4207277a6df709be70bb0ae4fe'].split(' ');
  assert.deepEqual(row.map(token=>optionPages(token,'행정법',topics).map(p=>[p.id,p.start])),
    [[['AL-55',46]],[['PA-164',57]],[['AL-09',8]],[]]);
});

test('the principle marker belongs to a choice, even when two choices share a printed page',()=>{
  const options=['P144','~P144'].map(cell=>optionPages(cell,'행정법',topics));
  const row={serial:1,subject:'행정법',label:'행정법 1번',options,picked:2,keys:[1]};
  const lines=printedChoices(row);
  assert.equal(lines.length,2);
  assert.match(lines[0].text,/행정학 144 Example 144 · 원칙 · 49쪽/);
  assert.doesNotMatch(lines[1].text,/원칙/);
  const {primary}=choicePlan([row]);
  assert.equal(primary.length,1);
  assert.deepEqual(primary[0].refs.map(r=>[r.choice,!!r.principleOnly]),[[2,true],[1,false]]);
  assert.equal(topicName(optionPages('~74','행정법',topics)[0]),'74 Example 74 · 원칙');
});
