import {change,hash,get} from './db.js';
import {openPdf} from './pdf.js';
import {paperKey,editionKey,practiceFormat,practiceName,validatePractice} from './practice-paper.js';

const digest=/^[a-f0-9]{64}$/;
const conflict=()=>{throw Error('같은 이름의 회차에 다른 원고가 있습니다. 기존 문제지와 채점 기록은 변경하지 않았어요.')};

async function checkFile(item,subjects){
  const p=validatePractice(item?.paper);
  if(!subjects.includes(p.subject))throw Error('이 프로젝트에 '+p.subject+' 과목이 없습니다.');
  if(!digest.test(item.pdfHash)||!digest.test(item.paperHash)||typeof item.pdf!=='string'||
    !item.pdf.startsWith('JVBERi0')||item.pdf.length>16000000)throw Error('모의고사 파일과 확인 번호를 다시 확인하세요.');
  const content=await hash(new Blob([JSON.stringify(p)]));
  if(content!==item.paperHash)throw Error('문항 또는 정답 정보가 바뀌었어요. 원래 파일을 다시 가져오세요.');
  let file;
  try{file=new Blob([Uint8Array.from(atob(item.pdf),c=>c.charCodeAt(0))],{type:'application/pdf'})}
  catch{throw Error('문제지 PDF를 읽을 수 없습니다.')}
  const key=await hash(file);
  if(key!==item.pdfHash)throw Error('문제지 파일이 바뀌었어요. 원래 파일을 다시 가져오세요.');
  const pdf=await openPdf(file);
  try{
    if(pdf.numPages!==p.pages)throw Error('창작 모의고사와 PDF 쪽수가 다릅니다.');
    for(let i=1;i<=pdf.numPages;i++){
      const page=await pdf.getPage(i),view=page.getViewport({scale:1});
      if(Math.abs(view.width-595.28)>2||Math.abs(view.height-841.89)>2)throw Error('창작 모의고사 PDF의 A4 크기를 확인하세요.');
      page.cleanup();
    }
  }finally{await pdf.destroy()}
  const detected={};
  for(const q of p.questions){
    const text=[q.passage,q.prompt,...(q.inline?[]:q.choices).map((c,i)=>(i+1)+') '+c)].filter(Boolean).join('\n');
    detected[q.number]={text,regions:q.regions,reviewed:true};
  }
  const title=practiceName(p)+' · '+p.subject;
  const doc={id:'practice-'+key,hash:key,session:'practice-first-'+key,title,filename:title+'.pdf',subject:p.subject,year:'',
    exam:'창작 모의고사',type:'모의고사',round:String(p.round),count:25,countLocked:true,countKnown:true,classificationLocked:true,
    detected,practicePaper:p,practiceHash:content,page:1,size:file.size,created:new Date().toISOString()};
  return {doc,file};
}

// Parse and verify every subject before opening a single write transaction.
// Importing a practice set never edits existing papers, scores or notebook rows.
export async function importPractice(data,subjects){
  if(data?.format!==practiceFormat||data.version!==1||!Array.isArray(data.papers)||
      data.papers.length<1||data.papers.length>2)throw Error('개인 모의고사 한 회분을 선택하세요.');
  const ready=[];
  for(const item of data.papers)ready.push(await checkFile(item,subjects));
  const keys=new Set(ready.map(({doc})=>doc.subject)),primary=ready[0].doc.practicePaper;
  if(keys.size!==ready.length||ready.some(({doc})=>editionKey(doc.practicePaper)!==editionKey(primary)))
    throw Error('과목이 중복되거나 회차가 서로 다릅니다.');
  const missing=new Set();
  for(const {doc} of ready)if(!await get('files',doc.hash))missing.add(doc.hash);
  const files=[];let added=0;
  await change(s=>{
    for(const {doc,file} of ready){
      const prior=s.documents.find(d=>d.id===doc.id||d.hash===doc.hash||d.practicePaper&&paperKey(d.practicePaper)===paperKey(doc.practicePaper));
      if(prior){
        if(prior.practiceHash!==doc.practiceHash||prior.id!==doc.id||prior.hash!==doc.hash)conflict();
        if(prior.deleted||prior.libraryHidden)throw Error('먼저 자료실의 휴지통 또는 숨긴 자료에서 기존 회차를 복원하세요.');
      }else{
        if(s.sessions.some(a=>a.id===doc.session))conflict();
        s.documents.push(doc);s.sessions.push({id:doc.session,doc:doc.id,date:doc.created});added++;
      }
      if(!prior||missing.has(doc.hash))files.push([doc.hash,file]);
    }
  },files);
  return {added,subjects:[...keys],key:editionKey(primary),title:practiceName(primary)};
}

export async function readPractice(file,subjects){
  if(file.size>36000000)throw Error('모의고사 파일은 한 회분씩 가져오세요.');
  let parsed;
  try{parsed=JSON.parse(await file.text())}catch{throw Error('모의고사 JSON 파일을 확인하세요.')}
  return parsed?.format===practiceFormat?importPractice(parsed,subjects):null;
}
