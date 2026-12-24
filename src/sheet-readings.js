import {get} from './db.js';
import {topicResolver} from './guide-catalog.js';
import {themes} from './model.js';
import {linkedCardGroup} from './library-card.js';
import {materialIndex} from './materials.js';
import {bankQuestions} from './official-bank.js';
import {practiceQuestion} from './practice-paper.js';
import {explanationState} from './question-reading.js';
import {localAnswers,questionAnswer} from './reading-answers.js';
import {readingBookletRows} from './reading-booklet.js';
import {resourcesFor} from './resource-store.js';
import {readingPosition} from './session-format.js';
import {resourceIndex} from './study-resources.js';

export function sheetLabel(sheet,serial){
  return readingPosition(sheet,serial).label;
}

// Optional source files must not hold the whole reader open. An interrupted
// read never writes a late result into a new sheet, even if the DB finishes.
async function readSource(work,signal){
  signal?.throwIfAborted();
  let timer,abort;
  const limit=new Promise((_,reject)=>{
    timer=setTimeout(()=>reject(Error('자료 읽기 지연')),10000);
    abort=()=>reject(signal.reason);
    signal?.addEventListener('abort',abort,{once:true});
  });
  try{return await Promise.race([work(),limit])}
  finally{clearTimeout(timer);signal?.removeEventListener('abort',abort)}
}

// Look up each exact copy once. Conflicting manual keys must be visible to
// questionAnswer, not collapsed by whichever paper happened to be first.
function localRecords(questions,index,doc,paper){
  const ids=new Set([doc.id,...index.originalsFor(doc).map(d=>d.id)]);
  if(paper)ids.add(paper.id);
  const local=new Map(),manual=new Map();
  for(const id of ids)for(const q of questions.get(id)||[]){
    if(!local.has(q.number)||id===doc.id)local.set(q.number,q);
    const answer=String(q.solution?.answer||'').trim();
    if(answer){
      if(!manual.has(q.number))manual.set(q.number,new Set());
      manual.get(q.number).add(answer);
    }
  }
  return {local,manual};
}

export function generatedNote(item){
  return {id:item.noteId,kind:'explanation',origin:item.drill?'약점 훈련':'사용자 검토',title:item.variant||'생성 문항',
    answer:item.answer,body:item.solution,asOf:item.asOf,sources:item.sources,
    options:item.optionReasons.map((reason,i)=>({number:i+1,ox:i+1===Number(item.answer)?'정답':'오답',reason}))};
}

async function readPaper(context,doc,slots){
  const {s,index,materials,questions,signal,indexWarning}=context;
  const paper=index.paperFor(doc),group=linkedCardGroup(doc,index,materials),table=index.notesFor(doc);
  const {local,manual}=localRecords(questions,index,doc,paper);
  const warnings=indexWarning?[indexWarning]:[];
  let bank=[],external,mapped=new Map();
  if(paper){
    try{bank=await readSource(()=>bankQuestions(paper,{verifyReading:true,notes:s.studyNotes||[]}),signal)}
    catch{signal?.throwIfAborted();warnings.push('문제은행 문항을 읽지 못했어요.')}
  }
  // Automatically detected regions may live only in the print cache.
  if(doc.hash&&slots.some(({number:n})=>!practiceQuestion(doc,n)&&!doc.detected?.[n]?.regions?.length&&!local.get(n)?.regions?.length)){
    try{external=await readSource(()=>get('meta','auto-regions:'+doc.id+':'+doc.hash),signal)}
    catch{signal?.throwIfAborted();warnings.push('원문 영역을 읽지 못했어요.')}
  }
  // Shared passages need the complete booklet, including unselected neighbors.
  // Keep the raw answer object intact for published-reading evidence.
  const raw=new Map(bank.map(q=>[q.number,q]));
  const parts=new Map(readingBookletRows(bank).map(q=>[q.number,q.parts]));
  if(group?.answers?.length&&slots.some(r=>!raw.get(r.number)?.answer&&!practiceQuestion(doc,r.number))){
    try{mapped=await readSource(()=>localAnswers(doc,group),signal)}
    catch{signal?.throwIfAborted();warnings.push('연결한 정답표를 읽지 못했어요.')}
  }
  return slots.map(slot=>{
    const {number}=slot;
    if(!Number.isInteger(number)||number<1||number>doc.count)return {...slot,warning:'원문 번호를 확인해 주세요.'};
    const notes=[...(table.get(number)?.values()||[])].map(n=>
      n.origin==='사용자'&&n.title===number+'번 해설'?{...n,title:'원문 '+n.title}:n);
    const created=practiceQuestion(doc,number);
    if(created&&!created.practice)notes.push(generatedNote(created));
    const answer=questionAnswer(raw.get(number),mapped.get(number),manual.get(number),created,notes);
    const q=local.get(number),stored=doc.detected?.[number];
    const detected=stored?.regions?.length?stored:external?.[number]||stored;
    const crop=q?.regions?.length?q:detected?.regions?.length?detected:q?.text?q:detected;
    const warning=warnings.join(' ')||(paper&&!raw.has(number)?'문제은행에 이 문항이 없어요.':'');
    const source=q&&crop===q?context.docs.get(q.doc):doc;
    const solution=q?.solution?.doc&&context.docs.get(q.solution.doc);
    const empty=explanationState(index,doc,group,q?.solution?.doc);
    const reference=solution?['연결한 해설 원본',solution.title,q.solution.page&&q.solution.page+'쪽'].filter(Boolean).join(' · '):
      !notes.length&&group?.solutions?.length?'연결 해설 원본 · '+group.solutions.map(v=>v.title).join(' / ')+' · 원문 '+number+'번':'';
    return {...slot,answer,notes,question:q,paperHash:paper?.pdfHash,topics:context.guide(doc,number,q,paper?.id),visual:raw.get(number)?.visual,parts:parts.get(number),text:crop?.text||q?.text||stored?.text||'',
      crop:source&&crop?.regions?.length?{doc:source,question:{number,regions:crop.regions}}:null,
      reference:group?.status?.solutions?.needsReview?'':reference,
      emptyState:q?.solution?.text?.trim()||empty,warning};
  });
}

export async function sheetReadings(s,sheet,{signal,onRows,bulkCards=false,consume}={}){
  signal?.throwIfAborted();
  let index,indexWarning='';
  try{index=await readSource(()=>resourcesFor(s),signal)}
  catch{
    signal?.throwIfAborted();
    index=resourceIndex(s);
    indexWarning='보관한 원본 대조 기록을 읽지 못했어요.';
  }
  const documents=[...s.documents,...index.virtual],docs=new Map(documents.map(d=>[d.id,d]));
  const questions=new Map(),groups=new Map(),rows=consume?null:new Array(sheet.refs.length);
  for(const q of s.questions||[]){
    if(!questions.has(q.doc))questions.set(q.doc,[]);
    questions.get(q.doc).push(q);
  }
  for(const [i,ref] of sheet.refs.entries()){
    const serial=i+1,doc=docs.get(ref.doc);
    if(!groups.has(ref.doc))groups.set(ref.doc,[]);
    groups.get(ref.doc).push({serial,label:sheetLabel(sheet,serial),doc:doc||{id:ref.doc,title:'원본 자료 없음'},
      number:ref.number,answer:{},notes:[],emptyState:'해설 자료 미보유',parts:undefined,text:'',warning:''});
  }
  // A reader needs at most two papers in flight. For indexing a whole
  // collection, use a bounded pool and still place each row by serial.
  const context={s,index,indexWarning,guide:topicResolver(s,index,themes({schemaVersion:1,books:s.books||[]})),materials:materialIndex(documents),questions,signal,docs};
  // In bulk indexing, let each worker finish a paper's links and then drop
  // its raw choices, crop metadata and explanation rows before fetching more.
  const pending=groups.entries();
  async function worker(){
    for(const [id,slots] of pending){
      signal?.throwIfAborted();
      const doc=docs.get(id);
      let batch;
      if(!doc||doc.deleted)batch=slots.map(r=>({...r,warning:'원본 자료가 없거나 휴지통에 있어요.'}));
      else try{batch=await readPaper(context,doc,slots)}
      catch{signal?.throwIfAborted();batch=slots.map(r=>({...r,warning:'이 시험지의 문항 자료를 읽지 못했어요.'}))}
      signal?.throwIfAborted();
      if(rows)for(const row of batch)rows[row.serial-1]=row;
      onRows?.(batch);
      if(consume)await consume(batch);
    }
  }
  await Promise.all(Array.from({length:Math.min(groups.size,bulkCards?8:2)},worker));
  return rows;
}
