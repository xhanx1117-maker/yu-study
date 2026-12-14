import {change,hash,get,state,exclusive,digestBytes} from './db.js';
import {importPlan,practiceId,versionLabel,versionOf} from './practice-versions.js';
import {batchWorker,openPdf} from './pdf.js';
import {addLessons,validateLessons} from './practice-lessons.js';
import {paperKey,editionKey,practiceFormat,practiceName,validatePractice} from './practice-paper.js';

const digest=/^[a-f0-9]{64}$/;
const maxFileBytes=64*1024*1024;

async function checkFile(item,subjects,signal,worker){
  const p=validatePractice(item?.paper);
  if(!subjects.includes(p.subject))throw Error('이 프로젝트에 '+p.subject+' 과목이 없습니다.');
  const reuse=versionOf(p)>1&&item.pdf===undefined;
  if(!digest.test(item.pdfHash)||!digest.test(item.paperHash)||!reuse&&(typeof item.pdf!=='string'||
    !item.pdf.startsWith('JVBERi0')||item.pdf.length>16000000))throw Error('모의고사 파일과 확인 번호를 다시 확인하세요.');
  const content=await hash(new Blob([JSON.stringify(p)]));
  if(content!==item.paperHash)throw Error('문항 또는 정답 정보가 바뀌었어요. 원래 파일을 다시 가져오세요.');
  const companion={};
  if(item.lessons!==undefined||item.lessonHash!==undefined){
    companion.practiceLessons=item.lessons;companion.lessonHash=item.lessonHash;
    validateLessons({practicePaper:p,practiceHash:content,hash:item.pdfHash,...companion});
    if(await hash(new Blob([JSON.stringify(item.lessons)]))!==item.lessonHash)
      throw Error('해설 정보가 바뀌었어요. 개인 파일을 다시 확인하세요.');
  }
  let file,bytes;
  if(reuse){
    file=await get('files',item.pdfHash);
    if(!file)throw Error('정오표에 해당하는 문제지 PDF가 없어요. 원본을 먼저 가져오세요.');
    bytes=new Uint8Array(await file.arrayBuffer());
  }else{
    try{
      const text=atob(item.pdf);bytes=new Uint8Array(text.length);
      for(let n=0;n<bytes.length;n++)bytes[n]=text.charCodeAt(n);
      file=new Blob([bytes],{type:'application/pdf'});
    }catch{throw Error('문제지 PDF를 읽을 수 없습니다.')}
  }
  const key=await digestBytes(bytes);
  if(key!==item.pdfHash)throw Error('문제지 파일이 바뀌었어요. 원래 파일을 다시 가져오세요.');
  const pdf=await openPdf(bytes,worker,signal);
  try{
    if(pdf.numPages!==p.pages)throw Error('창작 모의고사와 PDF 쪽수가 다릅니다.');
    // Fetch a bounded window of page descriptors. No canvas is rendered.
    for(let i=1;i<=pdf.numPages;i+=6){
      signal?.throwIfAborted();
      const pages=await Promise.all(Array.from({length:Math.min(6,pdf.numPages-i+1)},(_,n)=>pdf.getPage(i+n)));
      for(const page of pages){
        const view=page.getViewport({scale:1});
        if(Math.abs(view.width-595.28)>2||Math.abs(view.height-841.89)>2)throw Error('창작 모의고사 PDF의 A4 크기를 확인하세요.');
        page.cleanup();
      }
    }
  }finally{await pdf.destroy()}
  const detected={};
  for(const q of p.questions){
    const text=[q.passage,q.prompt,...(q.inline?[]:q.choices).map((c,i)=>(i+1)+') '+c)].filter(Boolean).join('\n');
    detected[q.number]={text,regions:q.regions,reviewed:true};
  }
  const title=practiceName(p)+' · '+p.subject+(versionOf(p)>1?' · '+versionLabel(p):'');
  const id=practiceId(p,key,content);
  const doc={id,hash:key,session:'practice-first-'+id.slice('practice-'.length),title,filename:title+'.pdf',subject:p.subject,year:'',
    exam:'창작 모의고사',type:'모의고사',round:String(p.round),count:25,countLocked:true,countKnown:true,classificationLocked:true,
    detected,practicePaper:p,practiceHash:content,page:1,size:file.size,created:new Date().toISOString()};
  return {doc:Object.assign(doc,companion),file,reuse};
}

function checkCorrectionSource(s,ready){
  for(const {doc,reuse} of ready){
    if(reuse&&!s.documents.some(d=>d.practicePaper&&d.practiceHash===doc.practicePaper.replaces&&d.hash===doc.hash&&
      paperKey(d.practicePaper)===paperKey(doc.practicePaper))&&!s.documents.some(d=>d.id===doc.id))
      throw Error('정오표가 가리키는 원본이 없어요. 원본을 먼저 가져오세요.');
  }
}

export async function importPractice(data,subjects,{progress,confirmUpdate,signal}={}){
  if(data?.format!==practiceFormat||![1,2,3].includes(data.version)||!Array.isArray(data.papers)||
    !data.papers.length||data.papers.length>(data.version===1?2:100))
    throw Error('개인 모의고사 파일의 형식과 과목 수를 확인하세요.');
  const ready=[],seen=new Set(),sets=new Map();
  signal?.throwIfAborted();
  // Keep only one decoded PDF active. Reuse the same parser between files.
  const worker=data.papers.length>1?await batchWorker():undefined;
  try{
    for(const [i,item] of data.papers.entries()){
      signal?.throwIfAborted();
      progress?.(i+1,data.papers.length);
      if(data.version===3&&!item?.lessons)throw Error('개인 파일에 함께 들어 있어야 할 문항 해설이 없어요.');
      const valid=await checkFile(item,subjects,signal,worker),p=valid.doc.practicePaper;
      const key=editionKey(p),source=paperKey(p);
      if(seen.has(source)||data.version===1&&(versionOf(p)>1||sets.size&&!sets.has(key)))
        throw Error('과목이 중복되거나 회차가 서로 다릅니다. 여러 회차는 묶음 파일을 선택하세요.');
      if(!sets.has(key))sets.set(key,{key,subjects:[],title:practiceName(p)});
      seen.add(source);sets.get(key).subjects.push(p.subject);ready.push(valid);
    }
  }finally{worker?.destroy()}
  // Re-check on the latest data after confirmation. A concurrent import,
  // a cancelled dialog or a bad last PDF must never cause a partial write.
  const inspect=async()=>{
    const s=await state();
    checkCorrectionSource(s,ready);
    return importPlan(s,ready).revised;
  };
  const changes=await inspect();
  signal?.throwIfAborted();
  if(changes.length){
    const ok=confirmUpdate?await confirmUpdate(changes):confirm(
      changes.slice(0,4).map(d=>d.title+' · '+d.practicePaper.corrections.length+'문항 수정').join('\n')+
      (changes.length>4?'\n외 '+(changes.length-4)+'과목':'')+
      '\n\n수정판을 새로 보관할까요? 이전 시험지와 채점 기록은 유지하고, 다음 인쇄부터 수정판을 사용해요.');
    if(!ok)return {cancelled:true};
  }
  return exclusive(async()=>{
    const writes=[],checked=new Set();
    // A backup or print preview may still reference this IndexedDB blob.
    // Keep verified originals in place on WebKit. A full reimport still
    // repairs missing/damaged files, but never writes a PDF-free erratum.
    for(const {doc,file,reuse} of ready){
      signal?.throwIfAborted();
      if(reuse||checked.has(doc.hash))continue;
      checked.add(doc.hash);
      const prior=await get('files',doc.hash);
      if(prior?.size===file.size&&await hash(prior).catch(()=>'')===doc.hash)continue;
      writes.push([doc.hash,file]);
    }
    let summary;
    await change(s=>{
      signal?.throwIfAborted();
      checkCorrectionSource(s,ready);
      const {added,revised,existing}=importPlan(s,ready);
      if(revised.length!==changes.length||revised.some((d,i)=>d.id!==changes[i].id))
        throw Error('다른 창에서 판본이 바뀌었어요. 가져올 파일을 다시 확인하세요.');
      const byId=new Map(ready.map(({doc})=>[doc.id,doc]));
      const attached=existing.filter(prior=>addLessons(prior,byId.get(prior.id))).length;
      const lessons=attached+added.filter(doc=>doc.practiceLessons).length;
      for(const doc of added){
        s.documents.push(doc);
        s.sessions.push({id:doc.session,doc:doc.id,date:doc.created});
      }
      summary={...sets.values().next().value,added:added.length,existing:existing.length,
        revised:revised.length,editions:[...sets.values()],lessons};
    },writes);
    return summary;
  });
}

export async function readPractice(file,subjects,options){
  if(file.size>maxFileBytes)throw Error('64MB를 넘는 묶음은 여러 파일로 나눠 주세요.');
  let parsed;
  try{parsed=JSON.parse(await file.text())}catch{throw Error('모의고사 JSON 파일을 확인하세요.')}
  return parsed?.format===practiceFormat?importPractice(parsed,subjects,options):null;
}
