import {state,get,change,hash} from './db.js';
import {A4,wrapLines} from './workbook-layout.js';
import {loadLibrary,labelImage} from './export.js';
import {loadPrintFont,printFont} from './print-font.js';
import {reviewGenerated} from './generated-model.js';
export async function registerGenerated(n){
  const error=reviewGenerated(n);if(!n.verified||error)throw Error(error||'문항 검토가 필요합니다.');
  const find=s=>s.documents.find(d=>d.generatedItem?.noteId===n.id&&d.generatedItem.revision===n.revision);
  const stored=find(await state());if(stored&&!stored.deleted&&await get('files',stored.hash))return stored.id;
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
  for(const block of blocks){
    for(const line of wrapLines(block,width,measure,size)){
      if(y+step>A4.height-30){close();advance()}
      await labelImage(pdf,page,line,x,y,size,width,A4.height);y+=step;
    }
    y+=3;
  }
  close();const file=new Blob([await pdf.save()],{type:'application/pdf'}),key=await hash(file);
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
