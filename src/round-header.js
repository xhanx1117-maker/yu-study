import {openPdf,textContent} from './pdf.js';
import {loadLibrary} from './export.js';

// A regular worksheet may use crops and a completely different layout. Only
// complete papers, in their original order, have the declared header box.
export function roundPapers(sheet,docs){
  if(!sheet.numbering)return [];
  const papers=[];
  for(let i=0;i<sheet.refs.length;i+=25){
    const doc=docs.get(sheet.refs[i].doc);
    if(!doc?.practicePaper)break;
    if(i+25>sheet.refs.length||sheet.refs.slice(i,i+25).some((r,k)=>r.doc!==doc.id||r.number!==k+1))return [];
    papers.push(doc);
  }
  return papers;
}

// Coordinates are in points, measured from the top of the authored A4 form.
// Read only its title band. Check both labels and the empty destination before
// copying the printer's own round glyphs, including on devices lacking the font.
async function label(pdf,number,doc,signal){
  const page=await pdf.getPage(number),scale=8;
  const strip=document.createElement('canvas'),badge=document.createElement('canvas');
  try{
    const vp=page.getViewport({scale:1});
    if(vp.rotation||Math.abs(vp.width-595.28)>1||Math.abs(vp.height-841.89)>1)return;
    const {items}=await textContent(page);
    let title='',round='';
    for(const {str,transform} of items){
      if(!str||!transform)continue;
      const [x,y]=vp.convertToViewportPoint(transform[4],transform[5]);
      if(y<16||y>27)continue;
      if(x>16&&x<212)title+=str;
      if(x>490&&x<529)round+=str;
    }
    if(!title.replace(/\s/g,'').includes('동형모의고사')||round.replace(/\s/g,'')!=='제'+doc.practicePaper.round+'회')return;
    signal?.throwIfAborted();
    strip.width=510*scale;strip.height=12*scale;
    const ctx=strip.getContext('2d');
    const job=page.render({canvasContext:ctx,viewport:page.getViewport({scale}),intent:'print',
      transform:[1,0,0,1,-17*scale,-15.5*scale]});
    const abort=()=>job.cancel();
    signal?.addEventListener('abort',abort,{once:true});
    try{await job.promise}finally{signal?.removeEventListener('abort',abort)}
    const pixels=ctx.getImageData(0,0,35*scale,strip.height).data;
    if(pixels.some(v=>v<248))return;
    badge.width=32*scale;badge.height=strip.height;
    const dest=badge.getContext('2d');
    dest.drawImage(strip,-476.5*scale,0);
    if(!dest.getImageData(0,0,badge.width,badge.height).data.some(v=>v<100))return;
    return badge.toDataURL('image/png');
  }finally{page.cleanup();strip.width=strip.height=badge.width=badge.height=1}
}

// Always return a temporary export. Never replace a source blob, change a
// worksheet identity, or rasterize the text and vector artwork of the exam.
export async function roundPrintCopy(file,papers,signal){
  if(!papers.some(d=>d.practiceLessons?.header==='round-in-left-box'))return file;
  const pdf=await openPdf(file,undefined,signal);
  const labels=[];
  try{
    let first=1;
    for(const doc of papers){
      const {pages}=doc.practicePaper;
      if(first+pages-1>pdf.numPages)return file;
      if(doc.practiceLessons?.header==='round-in-left-box'){
        for(let n=0;n<pages;n++){
          signal?.throwIfAborted();
          const badge=await label(pdf,first+n,doc,signal);
          if(badge)labels.push({index:first+n-1,badge});
        }
      }
      first+=pages;
    }
  }finally{await pdf.destroy()}
  if(!labels.length)return file;
  const {PDFDocument}=await loadLibrary(),copy=await PDFDocument.load(await file.arrayBuffer(),{updateMetadata:false});
  const images=new Map();
  for(const {index,badge} of labels){
    signal?.throwIfAborted();
    if(!images.has(badge))images.set(badge,await copy.embedPng(badge));
    const page=copy.getPage(index),y=page.getHeight()-27.5;
    page.drawImage(images.get(badge),{x:18,y,width:32,height:12});
    page.drawLine({start:{x:50,y:y+1.8},end:{x:50,y:y+10.2},thickness:.36});
  }
  const bytes=await copy.save({objectsPerTick:32});
  signal?.throwIfAborted();
  return new File([bytes],file.name||'문제지.pdf',{type:'application/pdf'});
}

export async function storedPrintCopy(file,sheet,docs,signal){
  return roundPrintCopy(file,roundPapers(sheet,docs),signal);
}
