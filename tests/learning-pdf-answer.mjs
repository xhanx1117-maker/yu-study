import test from 'node:test';
import assert from 'node:assert/strict';
import {initial} from '../src/model.js';
import {choiceKey} from '../src/choice-review.js';
import {selectedMarks} from '../src/practice-learning.js';

// Only the UI module's base URL and read-only source lookups are needed.
const files=new Map();
function read(result,tx){
  const r={result};
  queueMicrotask(()=>{r.onsuccess();tx?.oncomplete?.()});
  return r;
}
globalThis.document={baseURI:'https://fixture.invalid/'};
globalThis.window={};
globalThis.IDBKeyRange={bound:(a,b)=>[a,b]};
globalThis.indexedDB={open:()=>read({transaction(store,mode){
  assert.ok(!mode||mode==='readonly');
  return {objectStore(){return {getAll:()=>read([],this),get:key=>read(files.get(key))}}};
}})};
const {companionEntries}=await import('../src/worksheet-ui.js');
const {markedRows,handoutReferences}=await import('../src/choice-index.js');

function copies(a='1',b='2',other={}){
  const s=initial();
  for(const [id,answer] of [['a',a],['b',b]]){
    s.documents.push({id,title:'같은 제목',type:'시험지',hash:'a'.repeat(64),subject:'행정학',
      exam:'국가직',grade:'9급',form:'가',year:'2026',count:3,...(id==='b'?other:{})});
    s.questions.push({doc:id,id:id+'#1',number:1,solution:{answer}});
  }
  s.questions.push({doc:'a',id:'a#2',number:2,solution:{answer:'3',text:'남겨 둘 풀이'}});
  return s;
}
const note=(id,answer)=>({id,kind:'explanation',questionIds:['a#1'],title:'근거',body:'중립 해설 '+id,answer});
const ref=(doc,number=1)=>({doc,number});
const single={refs:[ref('a')]},wrong={wrong:[1],details:{1:{choice:4}}};
async function output(s,sheet=single,attempt=wrong,mode='both',standalone=false){
  const before=structuredClone({s,sheet,attempt});
  const docs=new Map(s.documents.map(d=>[d.id,d]));
  const rows=new Map((await markedRows(s,sheet,attempt)).map(r=>[r.serial,r]));
  const marks=selectedMarks(sheet,attempt,mode);
  const entries=await companionEntries(s,sheet,docs,'문항별 해설',marks,standalone?undefined:rows);
  const pdf=await handoutReferences(s,entries,attempt);
  assert.deepEqual({s,sheet,attempt},before);
  assert.deepEqual(pdf.map(e=>e.detail.mark.serial),marks.map(m=>m.serial));
  for(const {detail:d} of pdf){
    const row=rows.get(d.mark.serial);
    assert.equal(d.doc.id,row.doc.id);
    assert.equal(d.number,row.number);
    assert.deepEqual(choiceKey(d.reading),choiceKey(row));
  }
  return pdf;
}
const answers=e=>e.lines.filter(b=>b.kind==='answer');
function held(e){
  assert.equal(e.detail.reading.answer.status,'검토 필요');
  assert.ok(!e.detail.reading.answer.answer&&!e.digit);
  assert.deepEqual(choiceKey(e.detail.reading),[]);
  assert.ok(answers(e).length);
  for(const block of answers(e)){
    assert.equal(block.text,'검토 필요');
    assert.equal(block.value,'');
    assert.deepEqual(block.numbers,[]);
  }
  assert.ok(!e.lines.some(b=>b.kind==='reference'&&b.text.includes('정답')));
}

test('a single selected copy cannot promote its disputed number, with or without notes',async()=>{
  for(const id of ['a','b'])for(const standalone of [false,true])for(const notes of [[],[note('x','2')]]){
    const s=copies();s.studyNotes=notes;
    const [entry]=await output(s,{refs:[ref(id)]},wrong,'both',standalone);
    held(entry);
    if(notes.length)assert.ok(entry.lines.some(b=>b.text==='중립 해설 x'));
  }
  const s=copies('','');
  s.studyNotes=[note('x','2'),note('y','4')];
  const [entry]=await output(s);
  held(entry);
  assert.equal(answers(entry).length,2);
});

test('wrong, flag and repeated slots use the printed serial without losing other answers',async()=>{
  const sheet={refs:[ref('b'),ref('a',2),ref('a'),ref('b')]};
  const attempt={wrong:[3,2],uncertain:[1,2,4],details:{2:{choice:1}}};
  for(const mode of ['both','wrong','flag']){
    const entries=await output(copies(),sheet,attempt,mode);
    assert.deepEqual(entries.map(e=>e.detail.mark.serial),{both:[1,2,3,4],wrong:[2,3],flag:[1,4]}[mode]);
    for(const e of entries){
      if(e.detail.number===1)held(e);
      else{
        assert.equal(answers(e)[0].text,'사용자 입력 · 3');
        assert.ok(e.lines.some(b=>b.text==='남겨 둘 풀이'));
      }
    }
  }
});

test('a unique key is shared only by the same active edition; blanks stay blank',async()=>{
  for(const s of [copies('2','2'),copies('','2'),copies('2','')])
    for(const e of await output(s,{refs:[ref('b'),ref('a')]},{wrong:[1,2]}))
      assert.equal(answers(e)[0].text,'사용자 입력 · 2');
  for(const other of [{hash:'b'.repeat(64)},{form:'나'},{subject:'행정법'},{deleted:true}]){
    const [e]=await output(copies('1','2',other));
    assert.equal(answers(e)[0].text,'사용자 입력 · 1');
  }
  assert.equal(answers((await output(copies('','')))[0]).length,0);
});

test('published single and multiple answers outrank manual conflicts, held keys have no badge',async()=>{
  const s=copies(),paper={id:'PRB-1234567890ABCDEF',subject:'행정학',year:'2026',exam:'국가직 9급',form:'가',
    count:3,available:3,contentHash:'bank',pdfHash:s.documents[0].hash};
  for(const d of s.documents)d.officialPaperId=paper.id;
  s.officialPapers=[paper];
  files.set('bank',new Blob([JSON.stringify(['2','1,3',''].map((answer,i)=>({
    id:paper.id+'-Q'+(i+1),number:i+1,answer,status:i===2?'검토 필요':'공개 정답',
    source:'정답표',group:'',warnings:[],parts:['','발문','','첫째','둘째','셋째','넷째','']
  })))]));
  const [one,two,three]=await output(s,{refs:[ref('a'),ref('b',2),ref('a',3)]},{wrong:[1,2,3]});
  assert.deepEqual([one.digit,two.digit],['2','1,3']);
  assert.equal(answers(one)[0].text,'공개 정답 · 2');
  assert.equal(answers(two)[0].text,'공개 정답 · 1,3');
  held(three);
});

test('a mismatched reading must not supply another slot, question or document',async()=>{
  const s=copies(),docs=new Map(s.documents.map(d=>[d.id,d]));
  const [row]=await markedRows(s,single,wrong);
  for(const patch of [{serial:2},{number:2},{doc:s.documents[1]},{doc:{...row.doc,hash:'changed'}}])
    await assert.rejects(companionEntries(s,single,docs,'문항별 해설',selectedMarks(single,wrong),
      new Map([[1,{...row,...patch}]])),/원본과 해설/);
  const [key]=await companionEntries(s,single,docs,'정답표');
  assert.deepEqual(key.lines,['정답 미등록']);
});
