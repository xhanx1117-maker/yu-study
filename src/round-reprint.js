import {get} from './db.js';
import {resourcesFor} from './resource-store.js';
import {fileKeys} from './collection-store.js';
import {loadLibrary,writeWorkbook} from './export.js';
import {prepareWorkbook} from './workbook-source.js';
import {adminSettings,examProducer} from './admin-form.js';
import {originalPapers,practiceBook} from './practice-print.js';

// Re-compose only the printable copy. A worksheet's hash, identity, attempts
// and draft answers all belong to its original bytes and immutable ref order.
export async function reprintRound(file,sheet,docs,archive,signal,progress){
  signal.throwIfAborted();
  const {PDFDocument}=await loadLibrary();
  const producer=(await PDFDocument.load(await file.arrayBuffer(),{updateMetadata:false})).getProducer();
  if(producer===examProducer)return file;
  const sources=new Map(),known=new Map(archive.questions.map(q=>[q.id,q]));
  const resources=archive.officialPapers?.length?await resourcesFor(archive):null;
  const available=resources?new Set(await fileKeys()):null;
  for(const {doc:id} of sheet.refs){
    if(sources.has(id))continue;
    signal.throwIfAborted();
    const doc=docs.get(id);
    if(!doc||doc.deleted)throw Error('원본 시험지를 찾을 수 없어요.');
    // A collection can have used an officially linked PDF in place of a
    // missing local copy. Never transfer pixel coordinates across files.
    if(available&&!available.has(doc.hash)){
      const hash=resources.paperFor(doc)?.pdfHash;
      if(!hash||!available.has(hash))throw Error('원본 시험지 파일이 없어요.');
      sources.set(id,{...doc,hash,detected:{}});
    }else{
      const cached=await get('meta','auto-regions:'+id+':'+doc.hash);
      sources.set(id,cached?{...doc,detected:{...cached,...doc.detected}}:doc);
    }
  }
  const targets=sheet.refs.map(ref=>{
    const doc=sources.get(ref.doc),id=ref.doc+'#'+ref.number;
    const saved=doc.hash===docs.get(ref.doc).hash&&known.get(id);
    return {id,doc,question:saved||{id,doc:ref.doc,number:ref.number,regions:[]},linked:[],count:0};
  });
  signal.throwIfAborted();
  // Workbook page geometry is read through archive.documents. Keep it in
  // sync with the temporary source rows, including any alternate PDF hashes.
  archive={...archive,documents:archive.documents.map(d=>sources.get(d.id)||d)};
  const filters={preserveSources:true,numbering:sheet.numbering,blindMock:true,reconstructed:true,adminForm:true,subjectPages:true};
  const book=originalPapers(targets,sheet.numbering).length?
    await practiceBook({archive,targets,filters,options:adminSettings,signal,progress,title:sheet.title}):
    await prepareWorkbook(archive,targets,filters,adminSettings,signal,progress);
  if(book.questionOrder.length!==sheet.refs.length||book.questionOrder.some((r,i)=>
    r.doc!==sheet.refs[i].doc||r.number!==sheet.refs[i].number))throw Error('기존 출력 순서와 일치하지 않아요.');
  return book.file||(await writeWorkbook(book,sheet.title,signal,progress)).file;
}
