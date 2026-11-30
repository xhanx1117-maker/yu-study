import {loadLibrary,labelImage} from './export.js';
import {loadPrintFont,printFont} from './print-font.js';
import {A4,wrapLines} from './workbook-layout.js';

export async function handout(title,entries){
  if(!entries.length)throw Error('출력할 내용이 없습니다.');
  const library=await loadLibrary(),pdf=await library.PDFDocument.create(),font=await pdf.embedFont(library.StandardFonts.Helvetica);
  pdf.setTitle(title);pdf.setCreator('Yu: study');
  await loadPrintFont(title+entries.map(r=>r.heading+r.lines.join('')).join(''));
  const ctx=document.createElement('canvas').getContext('2d'),margin=34,width=A4.width-2*margin;
  const measure=(t,size)=>{ctx.font=size+'px '+printFont;return ctx.measureText(t).width};
  const header=async()=>{
    const page=pdf.addPage([A4.width,A4.height]);
    await labelImage(pdf,page,title,margin,25,13,width,A4.height,true);
    page.drawLine({start:{x:margin,y:A4.height-49},end:{x:A4.width-margin,y:A4.height-49},thickness:.6});
    return page;
  };
  let page=await header(),y=64,originalPdf,sourceKey;
  const bottom=A4.height-margin-14;
  async function drawOriginal(note){
    if(!note?.originalRegions?.length)return;
    const [{get},{openPdf,paint}]=await Promise.all([import('./db.js'),import('./pdf.js')]);
    if(sourceKey!==note.sourceFileHash){
      if(originalPdf)await originalPdf.destroy();
      originalPdf=null;
      const file=await get('files',note.sourceFileHash);
      if(!file)throw Error('원문 지문·그림을 출력하려면 연결된 원본 문제지를 확인하세요.');
      originalPdf=await openPdf(file);sourceKey=note.sourceFileHash;
    }
    for(const region of note.originalRegions){
      const original=await originalPdf.getPage(region.page),view=original.getViewport({scale:1});
      const w=view.width*region.w,h=view.height*region.h,scale=Math.min(1,width/w,(bottom-64)/h);
      if(y+h*scale>bottom){page=await header();y=64}
      const canvas=document.createElement('canvas');
      try{
        await paint(originalPdf,region.page,canvas,1500,region);
        const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
        if(!blob)throw Error('원문 지문·그림을 PDF에 담을 수 없습니다.');
        const embedded=await pdf.embedPng(await blob.arrayBuffer());
        page.drawImage(embedded,{x:margin,y:A4.height-y-h*scale,width:w*scale,height:h*scale});y+=h*scale+7;
      }finally{canvas.width=canvas.height=1}
    }
  }
  try{
    for(const entry of entries){
      if(y>A4.height-margin-68){page=await header();y=64}
      for(const [i,value] of [entry.heading,...entry.lines].entries()){
        const size=i?10.5:12;
        for(const line of wrapLines(value,width,measure,size)){
          if(y+size+5>bottom){page=await header();y=64}
          await labelImage(pdf,page,line,margin,y,size,width,A4.height,i===0);y+=size+6;
        }
        if(i===0)await drawOriginal(entry.original);
      }
      y+=9;
    }
  }finally{if(originalPdf)await originalPdf.destroy()}
  const pages=pdf.getPages();
  pages.forEach((page,i)=>{const text=(i+1)+' / '+pages.length;
    page.drawText(text,{x:(A4.width-font.widthOfTextAtSize(text,8))/2,y:18,size:8,font})});
  return new File([await pdf.save()],title+'.pdf',{type:'application/pdf'});
}
