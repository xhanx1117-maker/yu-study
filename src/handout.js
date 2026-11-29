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
  let page=await header(),y=64;
  for(const entry of entries){
    if(y>A4.height-margin-68){page=await header();y=64}
    for(const [i,value] of [entry.heading,...entry.lines].entries()){
      const size=i?10.5:12;
      for(const line of wrapLines(value,width,measure,size)){
        if(y+size+5>A4.height-margin-14){page=await header();y=64}
        await labelImage(pdf,page,line,margin,y,size,width,A4.height,i===0);y+=size+6;
      }
    }
    y+=9;
  }
  const pages=pdf.getPages();
  pages.forEach((page,i)=>{const text=(i+1)+' / '+pages.length;
    page.drawText(text,{x:(A4.width-font.widthOfTextAtSize(text,8))/2,y:18,size:8,font})});
  return new File([await pdf.save()],title+'.pdf',{type:'application/pdf'});
}
