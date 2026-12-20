import {loadLibrary,labelImage} from './export.js';
import {loadPrintFont,printFont} from './print-font.js';
import {A4,drillLines,wrapLines} from './workbook-layout.js';
import {reviewLocation} from './b5-types.js';

// Print sizes are in points. Keep circles for answer numbers and literal O/X for the choices.
const styles={
  heading:{size:12,bold:true}, reference:{size:9.25,bold:true}, stem:{size:10.5}, answer:{size:9,bold:true,space:3},
  concept:{size:12.5,bold:true,space:3}, label:{size:10,bold:true,space:4},
  body:{size:10.5}, choice:{size:10,bold:true,space:2}, reason:{size:10,indent:12}, meta:{size:8.5}
};
export async function handout(title,entries){
  if(!entries.length)throw Error('출력할 내용이 없습니다.');
  const library=await loadLibrary(),pdf=await library.PDFDocument.create(),font=await pdf.embedFont(library.StandardFonts.Helvetica);
  pdf.setTitle(title);pdf.setCreator('Yu: study');
  if(entries.every(e=>e.detail?.mark))pdf.setSubject(entries.map(e=>e.heading).join('\n'));
  await loadPrintFont(title+entries.map(r=>r.heading+r.lines.map(line=>typeof line==='string'?line:line?.text||'').join('')).join(''));
  const ctx=document.createElement('canvas').getContext('2d'),margin=34,width=A4.width-2*margin;
  const labelCanvas=document.createElement('canvas');
  const measure=(t,size)=>{ctx.font=size+'px '+printFont;return ctx.measureText(t).width};
  const header=async()=>{
    const page=pdf.addPage([A4.width,A4.height]);
    await labelImage(pdf,page,title,margin,25,13,width,A4.height,true,labelCanvas);
    page.drawLine({start:{x:margin,y:A4.height-49},end:{x:A4.width-margin,y:A4.height-49},thickness:.6});
    return page;
  };
  let page=await header(),y=64,originalPdf,sourceKey;
  const bottom=A4.height-margin-14;
  // Keep the reasoning and all four alternatives together when a private
  // question fits a page. Longer or annotated sources use the general flow.
  let previousSubject;
  async function practiceNote({question:q,heading,subject}){
    const compact=(text,size,indent)=>drillLines(text,width-indent,measure,size);
    const explanation=compact(reviewLocation(q.solution),10.5,0);
    const reasons=q.optionReasons.map(text=>compact(text,10,18));
    const height=22+explanation.length*15.5+4+reasons.reduce((h,r)=>h+r.length*14.5+1.5,0);
    if(height>bottom-64)return false;
    if(y>64&&(y+height>bottom||subject!==previousSubject)){page=await header();y=64}
    previousSubject=subject;
    const ink=library.rgb(.13,.18,.24),muted=library.rgb(.47,.51,.56),white=library.rgb(1,1,1);
    const right=A4.width-margin;
    const label=(text,dx,size,bold=false,max=width-dx)=>labelImage(pdf,page,text,margin+dx,y,size,max,A4.height,bold,labelCanvas);
    if(y>64)page.drawLine({start:{x:margin,y:A4.height-y+7},end:{x:right,y:A4.height-y+7},thickness:.35,color:muted});
    await label(heading+'   ·   '+q.kind,0,12,true,width-55);
    await label('정답',width-41,10,true,22);
    page.drawCircle({x:right-8,y:A4.height-y-7.5,size:8,color:ink});
    page.drawText(q.answer,{x:right-8-font.widthOfTextAtSize(q.answer,10)/2,y:A4.height-y-11,size:10,font,color:white});
    y+=22;
    for(const text of explanation){await label(text,0,10.5);y+=15.5}
    y+=4;
    for(const [i,lines] of reasons.entries()){
      const n=String(i+1),correct=n===q.answer;
      page.drawCircle({x:margin+6,y:A4.height-y-7,size:5.6,borderWidth:.6,borderColor:correct?ink:muted,color:correct?ink:white});
      page.drawText(n,{x:margin+6-font.widthOfTextAtSize(n,8)/2,y:A4.height-y-9.75,size:8,font,color:correct?white:ink});
      for(const text of lines){await label(text,18,10);y+=14.5}
      y+=1.5;
    }
    y+=16;
    return true;
  }
  function textLines(block,size,indent=0){
    // Keep words and punctuation together in explanations. Preserve the
    // original spacing of stems, labels and the printed page references.
    const wrap=['body','choice','reason','concept'].includes(block.kind)&&!/[ \t]{2,}/.test(block.text)?drillLines:wrapLines;
    return wrap(block.text,width-indent,measure,size);
  }
  function choiceSpace(block){
    if(block?.kind!=='choice')return 0;
    const {size,space}=styles.choice;
    const count=textLines(block,size).length;
    return space+Math.min(4,count)*(size+5.5)+16;
  }
  async function writeBlock(block,keepAfter=0){
    const style=styles[block.kind]||styles.body;
    const {size,bold=false,indent=0,space=0}=style;
    if(y>64)y+=space;
    const badges=block.kind==='answer'?block.numbers:[];
    if(badges?.length){
      if(y+22>bottom){page=await header();y=64}
      let x=margin;
      for(const n of badges){
        page.drawCircle({x:x+8,y:A4.height-y-8,size:8,color:library.rgb(.12,.36,.25)});
        page.drawText(n,{x:x+8-font.widthOfTextAtSize(n,9)/2,y:A4.height-y-11,size:9,font,color:library.rgb(1,1,1)});
        x+=19;
      }
      await labelImage(pdf,page,'정답 · '+block.label,x+3,y+2,size,width-(x+3-margin),A4.height,true,labelCanvas);
      y+=22;return;
    }
    const lines=textLines(block,size,indent);
    const lineHeight=size+(block.kind==='meta'?3.5:5.5);
    // Short alternatives should not lose their explanation at a page break.
    if(block.kind==='choice'&&lines.length<=4&&y+lines.length*lineHeight+16>bottom+.01){page=await header();y=64}
    for(const [i,line] of lines.entries()){
      const nextHeight=i===lines.length-1?(keepAfter||(['label','choice','reference'].includes(block.kind)?16:0)):0;
      if(y+lineHeight+nextHeight>bottom+.01){page=await header();y=64}
      await labelImage(pdf,page,line,margin+indent,y,size,width-indent,A4.height,bold,labelCanvas);
      y+=lineHeight;
    }
  }
  async function drawHeadingAndOriginal(text,note){
    const heading={kind:'heading',text};
    if(!note?.originalRegions?.length)return writeBlock(heading);
    const [{get},{openPdf,paint}]=await Promise.all([import('./db.js'),import('./pdf.js')]);
    if(sourceKey!==note.sourceFileHash){
      if(originalPdf)await originalPdf.destroy();
      originalPdf=null;
      const file=await get('files',note.sourceFileHash);
      if(!file)throw Error('원문 지문·그림을 출력하려면 연결된 원본 문제지를 확인하세요.');
      originalPdf=await openPdf(file);sourceKey=note.sourceFileHash;
    }
    const headingLine=styles.heading.size+5.5;
    const headingHeight=wrapLines(text,width,measure,styles.heading.size).length*headingLine;
    for(const [index,region] of note.originalRegions.entries()){
      const original=await originalPdf.getPage(region.page),view=original.getViewport({scale:1});
      const w=view.width*region.w,h=view.height*region.h;
      const first=index===0,available=bottom-64;
      // Keep the last heading line with even a full-height source crop.
      const scale=Math.min(1,width/w,(available-(first&&headingHeight?headingLine:0))/h);
      if(first){
        const groupHeight=headingHeight+h*scale;
        if(groupHeight<=available+.01&&y+groupHeight>bottom+.01){page=await header();y=64}
        await writeBlock(heading,h*scale);
      }
      if(y+h*scale>bottom+.01){page=await header();y=64}
      const canvas=document.createElement('canvas');
      try{
        // Offscreen print renders must progress even when WebKit pauses display frames.
        await paint(originalPdf,region.page,canvas,1500,region,undefined,'print');
        const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
        if(!blob)throw Error('원문 지문·그림을 PDF에 담을 수 없습니다.');
        const embedded=await pdf.embedPng(await blob.arrayBuffer());
        // Release the decoded crop before processing the next original page.
        await embedded.embed();
        page.drawImage(embedded,{x:margin,y:A4.height-y-h*scale,width:w*scale,height:h*scale});y+=h*scale+7;
      }finally{canvas.width=canvas.height=1}
    }
  }
  try{
    for(const entry of entries){
      // Give WebKit a rendering turn between questions during multi-page exports.
      await new Promise(resolve=>setTimeout(resolve,0));
      if(entry.practice&&await practiceNote(entry.practice))continue;
      if(previousSubject){if(y>64){page=await header();y=64}previousSubject=undefined}
      if(y>A4.height-margin-68){page=await header();y=64}
      await drawHeadingAndOriginal(entry.heading,entry.original);
      for(const [i,line] of entry.lines.entries()){
        if(!line)continue;
        const keep=line.kind==='label'?choiceSpace(entry.lines[i+1]):0;
        await writeBlock(typeof line==='string'?{kind:'body',text:line}:line,keep);
      }
      y+=9;
    }
  }finally{if(originalPdf)await originalPdf.destroy()}
  const pages=pdf.getPages();
  pages.forEach((page,i)=>{const text=(i+1)+' / '+pages.length;
    page.drawText(text,{x:(A4.width-font.widthOfTextAtSize(text,8))/2,y:18,size:8,font})});
  return new File([await pdf.save()],title+'.pdf',{type:'application/pdf'});
}
