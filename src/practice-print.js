import {get,digestBytes} from './db.js';
import {loadLibrary,writeWorkbook} from './export.js';
import {prepareWorkbook} from './workbook-source.js';
import {examSource,examProducer} from './admin-form.js';
import {paperCode} from './paper-code.js';
import {checkSessionOrder,selectedFormat,sessionPosition} from './session-format.js';

// Only a full authored paper in its original order can reuse the A4 pages.
// A partial worksheet (including a single wrong answer) still uses the crops.
export function originalPapers(rows,numbering){
  if(!numbering||!rows[0]?.doc.practicePaper)return [];
  checkSessionOrder(numbering,rows.map(r=>r.doc.subject));
  const papers=[];
  for(let i=0;i<rows.length&&rows[i].doc.practicePaper;i+=25){
    const {doc}=rows[i],p=doc.practicePaper;
    if(p.subject!==doc.subject||p.questions.length!==25||rows.length<i+25||
      rows.slice(i,i+25).some((r,n)=>r.doc.id!==doc.id||r.question.number!==n+1))return [];
    papers.push(doc);
  }
  return papers;
}

// Keep the author's fonts, pairs of questions and spacing intact. Admin
// subjects are composed normally, with their own numbering starting at one.
export async function practiceBook({archive,targets,filters,options,signal,progress,readFile=key=>get('files',key),title}){
  const papers=originalPapers(targets,filters.numbering);
  if(!papers.length)throw Error('창작 문제지의 문항 순서를 확인하세요.');
  const {PDFDocument}=await loadLibrary(),output=await PDFDocument.create();
  const references=[],questionOrder=[];
  async function append(blob,expected,doc){
    signal.throwIfAborted();
    const bytes=await blob.arrayBuffer();
    if(doc&&await digestBytes(bytes)!==doc.hash)throw Error(doc.subject+' 문제지를 확인할 수 없어요. 개인 파일을 다시 가져오세요.');
    const source=await PDFDocument.load(bytes,{updateMetadata:false});
    if(expected&&source.getPageCount()!==expected)throw Error('보관한 원본 문제지의 쪽수를 확인하세요.');
    for(const page of await output.copyPages(source,source.getPageIndices()))output.addPage(page);
  }
  for(const [index,doc] of papers.entries()){
    progress(doc.subject+' 원본 불러오는 중',index+1,papers.length);
    const file=await readFile(doc.hash);
    if(!file)throw Error(doc.subject+' 문제지를 확인할 수 없어요. 개인 파일을 다시 가져오세요.');
    await append(file,doc.practicePaper.pages,doc);
    for(let number=1;number<=25;number++){
      questionOrder.push({doc:doc.id,number});
      const {label}=sessionPosition(filters.numbering,targets.length,questionOrder.length);
      references.push(label+' = '+doc.title+' · 원문 '+number+'번');
    }
  }
  const rest=targets.slice(questionOrder.length);
  let code,warnings,separateNumbers;
  if(rest.length){
    const {numbering}=selectedFormat(rest.map(r=>r.doc.subject));
    if(filters.reconstructed)code=paperCode([...questionOrder,...rest.map(r=>({doc:r.doc.id,number:r.question.number}))],null);
    const book=await prepareWorkbook(archive,rest,{...filters,numbering,paperCode:code},options,signal,progress,readFile);
    const outputCopy=await writeWorkbook(book,title,signal,progress,readFile);
    separateNumbers=outputCopy.separateNumbers;warnings=book.warnings;
    await append(outputCopy.file);
    questionOrder.push(...book.questionOrder);
    references.push(book.references);
  }
  signal.throwIfAborted();
  output.setTitle(title);output.setCreator('Yu: study');output.setSubject(references.join('\n'));
  if(filters.reconstructed&&rest.some(row=>examSource(row.doc)))output.setProducer(examProducer);
  const file=new File([await output.save()],title+'.pdf',{type:'application/pdf'});
  return {file,code,warnings,separateNumbers,questionOrder,questionCount:questionOrder.length};
}
