import {openPdf,textContent} from './pdf.js';
import {loadLibrary} from './export.js';
import {A4,MM,pageLabel} from './workbook-layout.js';
import {policySubject} from './source-review.js';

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

async function printStrip(page,canvas,scale,x,y,signal){
  signal?.throwIfAborted();
  const ctx=canvas.getContext('2d');
  const job=page.render({canvasContext:ctx,viewport:page.getViewport({scale}),intent:'print',
    transform:[1,0,0,1,-x*scale,-y*scale]});
  const abort=()=>job.cancel();
  signal?.addEventListener('abort',abort,{once:true});
  try{await job.promise}finally{signal?.removeEventListener('abort',abort)}
  return ctx;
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
    strip.width=510*scale;strip.height=12*scale;
    const ctx=await printStrip(page,strip,scale,17,15.5,signal);
    const pixels=ctx.getImageData(0,0,35*scale,strip.height).data;
    if(pixels.some(v=>v<248))return;
    badge.width=32*scale;badge.height=strip.height;
    const dest=badge.getContext('2d');
    dest.drawImage(strip,-476.5*scale,0);
    if(!dest.getImageData(0,0,badge.width,badge.height).data.some(v=>v<100))return;
    return badge.toDataURL('image/png');
  }finally{page.cleanup();strip.width=strip.height=badge.width=badge.height=1}
}

// Check the actual print pixels, including paths and embedded images. Some
// two-column originals run their divider just into the footer. Only shorten
// an uninterrupted center hairline with no other ink in the destination.
async function footerSpace(pdf,number,signal){
  const page=await pdf.getPage(number),canvas=document.createElement('canvas'),scale=4;
  try{
    const vp=page.getViewport({scale:1});
    if(vp.rotation||page.userUnit!==1||Math.abs(vp.width-A4.width)>2||Math.abs(vp.height-A4.height)>2)return;
    // Reprints with a custom margin can carry a centered counter higher
    // than the default footer band. Do not add a second one lower down.
    const {items}=await textContent(page);
    if(items.some(t=>{
      if(!t.transform||!/\d+\s*\/\s*\d+\s*$/u.test(t.str))return false;
      const [x,y]=vp.convertToViewportPoint(t.transform[4],t.transform[5]);
      return y>=vp.height-25*MM&&Math.abs(x+t.width/2-vp.width/2)<25;
    }))return;
    const width=canvas.width=60*scale,height=canvas.height=36*scale;
    const ctx=await printStrip(page,canvas,scale,vp.width/2-30,vp.height-36,signal);
    const data=ctx.getImageData(0,0,width,height).data;
    let connected=true,trim=false;
    for(let row=0;row<height;row++){
      let ink=false;
      for(let col=0;col<width;col++){
        const offset=(row*width+col)*4;
        if(data[offset]>=248&&data[offset+1]>=248&&data[offset+2]>=248)continue;
        if(Math.abs(col+.5-width/2)>scale){
          if(row>=12*scale)return;
          continue;
        }
        ink=true;
      }
      if(!ink)connected=false;
      if(row>=12*scale&&ink){
        if(!connected)return;
        trim=true;
      }
    }
    const [x,y]=vp.convertToPdfPoint(vp.width/2,vp.height);
    return {x,y,trim};
  }finally{page.cleanup();canvas.width=canvas.height=1}
}

// Always return a temporary export. Never replace a source blob, change a
// worksheet identity, or rasterize the text and vector artwork of the exam.
export async function roundPrintCopy(file,papers,signal){
  if(!papers.length)return file;
  const pdf=await openPdf(file,undefined,signal);
  const labels=[],footers=[];
  try{
    let first=1;
    for(const doc of papers){
      const {pages}=doc.practicePaper;
      if(first+pages-1>pdf.numPages)return file;
      for(let n=0;n<pages;n++){
        signal?.throwIfAborted();
        const space=await footerSpace(pdf,first+n,signal);
        if(space)footers.push({...space,index:first+n-1,text:pageLabel(n+1,pages)});
        if(doc.practiceLessons?.header==='round-in-left-box'){
          const badge=await label(pdf,first+n,doc,signal);
          if(badge)labels.push({index:first+n-1,badge});
        }
      }
      first+=pages;
    }
  }finally{await pdf.destroy()}
  if(!labels.length&&!footers.length)return file;
  const {PDFDocument,StandardFonts,rgb}=await loadLibrary(),copy=await PDFDocument.load(await file.arrayBuffer(),{updateMetadata:false});
  if(footers.length){
    const font=await copy.embedFont(StandardFonts.Helvetica),size=8;
    for(const {index,text,x,y,trim} of footers){
      signal?.throwIfAborted();
      const page=copy.getPage(index);
      if(trim)page.drawRectangle({x:x-1,y,width:2,height:24,color:rgb(1,1,1)});
      page.drawText(text,{x:x-font.widthOfTextAtSize(text,size)/2,y:y+5*MM,size,font,color:rgb(.2,.2,.2)});
    }
  }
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

export async function storedPrintCopy(file,sheet,docs,signal,{archive,progress=()=>{},onFallback=()=>{}}={}){
  // Some early mock rounds have only a title. Exclude ordinary workbooks,
  // training and authored-only papers, even when they use subject numbering.
  if(archive&&!sheet.daily&&!sheet.training&&!sheet.fromSearch&&
    (sheet.numbering||archive.collectionPlans?.some(p=>p.id===sheet.planId&&p.mode==='mock')||
      /기출\s*재구성\s*모의고사/u.test(sheet.title))&&
    sheet.refs.some(r=>{
      const doc=docs.get(r.doc);
      return policySubject(doc?.subject)&&!doc.generatedItem&&!doc.practicePaper;
    })){
    try{
      const {reprintRound}=await import('./round-reprint.js');
      file=await reprintRound(file,sheet,docs,archive,signal||new AbortController().signal,progress);
    }catch(error){
      if(signal?.aborted||error.name==='AbortError')throw error;
      onFallback('새 서식으로 구성할 수 없어 보관본을 열었어요. 공통 발문은 원본 시험지에서 확인해 주세요.');
    }
  }
  return roundPrintCopy(file,roundPapers(sheet,docs),signal);
}
