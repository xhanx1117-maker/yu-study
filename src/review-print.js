import {paperBoard} from './ipad-host.js';
import {loadLibrary,writeWorkbook} from './export.js';
import {prepareWorkbook} from './workbook-source.js';
import {change,hash} from './db.js';
import {setQueueHidden} from './grading-queue.js';
import {keepWorksheet} from './worksheet-model.js';
import {studyDay} from './study-events.js';

// Each round is typeset independently. The download is a page-for-page copy,
// so the saved individual round always looks exactly like the printed one.
export async function reviewBook({archive,targets,filters,options,signal,progress,readFile,title,size}){
  const rounds=[],questionOrder=[],references=[],warnings=[],count=Math.ceil(targets.length/size);
  const {PDFDocument}=await loadLibrary(),bundle=await PDFDocument.create();
  bundle.setTitle(title);bundle.setCreator('Yu: study');
  for(let i=0;i<targets.length;i+=size){
    signal.throwIfAborted();
    const round=rounds.length+1,label='제'+round+'회',heading=title+' · '+label+' / '+count+'회분';
    const report=(text,n,total)=>progress(label+' · '+text,n,total);
    const book=await prepareWorkbook(archive,targets.slice(i,i+size),filters,options,signal,report,readFile);
    if(book.warnings.length)warnings.push(label+' '+book.warnings.join(' · '));
    const {file}=await writeWorkbook(book,heading,signal,report,readFile);
    signal.throwIfAborted();
    const source=await PDFDocument.load(await file.arrayBuffer());
    for(const page of await bundle.copyPages(source,source.getPageIndices()))bundle.addPage(page);
    questionOrder.push(...book.questionOrder);
    references.push(...book.references.split('\n').map(s=>label+' '+s));
    let layout;
    if(paperBoard&&book.questionOrder.length<=300){
      const {layoutForPrint}=await import('./workbook-pdf.js');
      layout=await layoutForPrint(book,targets.slice(i,i+size),signal,readFile).catch(()=>undefined);
      signal.throwIfAborted();
    }
    rounds.push({title:heading,file,refs:book.questionOrder,...(layout?{layout}:{})});
  }
  bundle.setSubject(references.join('\n'));
  const file=new File([await bundle.save()],title+' · '+count+'회분.pdf',{type:'application/pdf'});
  return {questionCount:questionOrder.length,questionOrder,file,rounds,warnings};
}

// Reserve sources and store the PDFs in one write. A second tab must not
// silently reserve the same questions while the print preview is open.
export async function storeReviews(rounds,includeHeld,training,signal){
  const now=new Date().toISOString(),writes=[],sheets=[];
  for(const {title,file,refs,layout} of rounds){
    const key=await hash(file),id=await hash(new Blob([JSON.stringify([key,refs,training?'training:'+training:'daily',studyDay(now)])]));
    sheets.push({title,id,hash:key,refs,created:now,...(layout?{inkPaper:{hash:key,layout}}:{}),...(training?{training}:{daily:true}),attempts:[]});
    writes.push([key,file]);
  }
  await change(s=>{
    signal?.throwIfAborted();
    if(training){
      const docs=new Map(s.documents.map(d=>[d.id,d]));
      const fresh=new Set(sheets.flatMap(w=>w.refs.map(r=>r.doc+'#'+r.number)));
      if(sheets.some(w=>w.refs.some(r=>docs.get(r.doc)?.subject!==training)))throw Error('훈련 과목이 바뀌었어요. 다시 선택하세요.');
      if((s.worksheets||[]).some(w=>!sheets.some(next=>w.id===next.id)&&w.refs.some(r=>fresh.has(r.doc+'#'+r.number)))||
        s.events.some(e=>fresh.has(e.q))||s.sessions.some(a=>a.kind!=='worksheet'&&(a.grading?.confirmed||a.solvedAt)&&sheets.some(w=>w.refs.some(r=>r.doc===a.doc))))
        throw Error('다른 문제지에 보관하거나 이미 푼 문항이 있어요. 학습 기록을 다시 열어 문항을 골라 주세요.');
    }
    if(!includeHeld){
      const incoming=new Set(sheets.map(w=>w.id)),visible=new Set(s.documents.filter(d=>!d.deleted&&!d.libraryHidden).map(d=>d.id));
      const held=new Set();
      for(const w of s.worksheets||[])if(w.daily&&!incoming.has(w.id)&&!w.queue?.hidden&&
        !w.attempts.at(-1)?.confirmed&&w.refs.every(r=>visible.has(r.doc))){
        for(const r of w.refs)held.add(r.doc+'#'+r.number);
      }
      if(sheets.some(w=>w.refs.some(r=>held.has(r.doc+'#'+r.number))))
        throw Error('다른 복습지에 보관된 문항이 있어요. 복습지 만들기를 다시 열고 채점 대기 문항을 확인하세요.');
    }
    for(const sheet of sheets){
      const saved=keepWorksheet(s,sheet);
      if(sheet.inkPaper)saved.inkPaper??=sheet.inkPaper;
      setQueueHidden(saved,false);
    }
  },writes);
  return sheets.map(w=>w.id);
}
