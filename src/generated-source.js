import {state,get,change,hash} from './db.js';
import {A4,wrapLines,drillLines} from './workbook-layout.js';
import {loadLibrary,labelImage} from './export.js';
import {loadPrintFont,printFont} from './print-font.js';
import {reviewGenerated} from './generated-model.js';
export async function registerGenerated(n){
  const error=reviewGenerated(n);if(!n.verified||error)throw Error(error||'문항 검토가 필요합니다.');
  const find=s=>s.documents.find(d=>d.generatedItem?.noteId===n.id&&d.generatedItem.revision===n.revision);
  const stored=find(await state());if(stored&&!stored.deleted&&await get('files',stored.hash))return stored.id;
  const {file,key,regions,blocks}=await renderGenerated(n);
  return storeGenerated(n,find,file,key,regions,blocks);
}
async function renderGenerated(n){
  const lib=await loadLibrary(),pdf=await lib.PDFDocument.create(),x=24,top=26,width=263,step=15,size=10;
  pdf.setTitle(n.title);pdf.setSubject(n.id+' '+n.revision);pdf.setCreator('Yu: study');pdf.setCreationDate(new Date(n.created));pdf.setModificationDate(new Date(n.updated||n.created));
  const blocks=[n.body,...n.choices.map((t,i)=>(i+1)+') '+t)];
  await loadPrintFont(blocks.join(''));
  const ctx=document.createElement('canvas').getContext('2d');ctx.font=size+'px '+printFont;
  const measure=text=>ctx.measureText(text).width,regions=[];
  let page,y;
  const advance=()=>{page=pdf.addPage([A4.width,A4.height]);y=top};
  const close=()=>regions.push({page:pdf.getPageCount(),x:x/A4.width,y:top/A4.height,w:width/A4.width,h:(y-top)/A4.height});
  advance();
  const split=n.drill?drillLines:wrapLines;
  for(const block of blocks){
    for(const line of split(block,width,measure,size)){
      if(y+step>A4.height-30){close();advance()}
      await labelImage(pdf,page,line,x,y,size,width,A4.height);y+=step;
    }
    y+=3;
  }
  close();const file=new Blob([await pdf.save()],{type:'application/pdf'}),key=await hash(file);
  return {key,file,regions,blocks};
}
async function storeGenerated(n,find,file,key,regions,blocks){
  let result;const writes=[];
  await change(s=>{
    const live=(s.studyNotes||[]).find(a=>a.id===n.id);
    if(!live?.verified||live.hiddenAt||live.revision!==n.revision)throw Error('문항이 변경되었습니다. 다시 선별하세요.');
    const prev=find(s);
    if(prev?.deleted)throw Error('신규 문항 원본을 휴지통에서 복구하세요.');
    if(prev){result=prev.id;if(prev.hash===key)writes.push([key,file]);return}
    result='generated-'+key;
    if(s.documents.some(d=>d.id===result))throw Error('같은 신규 문항 원본이 이미 있습니다.');
    writes.push([key,file]);
    s.documents.push({id:result,hash:key,title:n.title,year:'',exam:'ChatGPT '+(n.variant||'신규'),type:'모의고사',subject:n.subjects[0],count:1,size:file.size,created:n.created,
      detected:{1:{regions,reviewed:true,text:blocks.join('\n')}},generatedItem:{noteId:n.id,revision:n.revision,variant:n.variant||'신규',answer:n.answer,solution:n.solution,optionReasons:n.optionReasons,sources:n.sources,asOf:n.asOf}});
  },writes);return result;
}

// Store only the selected originals, in one transaction. The validated
// question pack stays separate from user-reviewed general mock questions.
export async function prepareDrills(hits,signal,progress){
  const chosen=hits.filter(h=>h.note);
  if(!chosen.length)return hits;
  const s=await state(),rendered=new Map(),sources=new Map();
  const known=new Map(s.documents.filter(d=>d.generatedItem?.drill).map(d=>[d.generatedItem.noteId,d]));
  for(const [i,{note}] of chosen.entries()){
    signal.throwIfAborted();
    progress('훈련 문항 준비 중 · '+(i+1)+' / '+chosen.length);
    const previous=known.get(note.id);
    if(previous&&!previous.deleted&&await get('files',previous.hash))continue;
    const data=await renderGenerated(note);
    rendered.set(note.id,data);
  }
  signal.throwIfAborted();
  const writes=[];
  await change(archive=>{
    signal.throwIfAborted();
    const live=new Map((archive.studyNotes||[]).map(n=>[n.id,n]));
    const docs=new Map(archive.documents.filter(d=>d.generatedItem?.drill).map(d=>[d.generatedItem.noteId,d]));
    const reserved=new Set((archive.worksheets||[]).flatMap(w=>w.refs.map(r=>r.doc)));
    for(const {note:n} of chosen){
      if(live.get(n.id)?.revision!==n.revision||live.get(n.id).hiddenAt)
        throw Error('문항 묶음이 바뀌었어요. 미풀이 문항을 다시 찾아 주세요.');
      const d=docs.get(n.id),data=rendered.get(n.id);
      if(d){
        const item=d.generatedItem;
        if(item.revision!==n.revision||item.prompt!==n.body||String(item.answer)!==String(n.answer)||
          item.solution!==n.solution||JSON.stringify(item.choices)!==JSON.stringify(n.choices)||
          JSON.stringify(item.optionReasons)!==JSON.stringify(n.optionReasons))
          throw Error('훈련 문항과 보관된 정답·해설의 판본이 달라요. 문항 파일을 확인하세요.');
        if(d.deleted||d.libraryHidden||reserved.has(d.id))throw Error('이미 사용하거나 제외한 문항이에요. 다시 찾아 주세요.');
        if(data){
          if(data.key!==d.hash)throw Error('문항 원본이 없어요. 백업을 복원한 후 다시 선택하세요.');
          writes.push([d.hash,data.file]);
        }
        sources.set(n.id,d);continue;
      }
      if(!data)throw Error('문항 원본이 변경되었어요. 다시 선택하세요.');
      const {key,file,regions,blocks}=data;
      const doc={id:'generated-'+key,hash:key,title:n.title,year:'',exam:'약점 훈련',type:'모의고사',
        subject:n.subjects[0],count:1,size:file.size,created:n.created,detected:{1:{regions,reviewed:true,text:blocks.join('\n')}},
        generatedItem:{noteId:n.id,revision:n.revision,drill:true,b5:n.b5,variant:'약점 훈련',prompt:n.body,
          choices:n.choices,answer:n.answer,solution:n.solution,optionReasons:n.optionReasons,sources:[],asOf:''}};
      if(archive.documents.some(v=>v.id===doc.id))throw Error('이미 저장한 문항이에요. 다시 선택하세요.');
      sources.set(n.id,doc);archive.documents.push(doc);writes.push([key,file]);
    }
  },writes);
  return hits.map(h=>{
    if(!h.note)return h;
    const doc=sources.get(h.note.id);
    return {doc,titleDoc:doc,number:1,key:doc.id+'#1'};
  });
}
