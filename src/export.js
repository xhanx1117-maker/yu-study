import {get} from './db.js';
import {openPdf} from './pdf.js';
import {renderArea} from './workbook-source.js';
import {vectorCrops} from './vector-client.js';
import {clearPrintedNumber} from './clear-printed-number.js';
import {loadPrintFont,printFont} from './print-font.js';
import {labelLineHeight,pageLabel} from './workbook-layout.js';
import {examProducer} from './admin-form.js';
import {adminHeader} from './admin-header.js';

let library;
export async function loadLibrary(){
  if(!library)library=new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    script.src=new URL('vendor/pdf-lib.min.js',document.baseURI);
    script.onload=()=>resolve(window.PDFLib);
    script.onerror=()=>{library=null;reject(Error('PDF 출력 모듈을 불러오지 못했습니다.'))};
    document.head.append(script);
  });
  return library;
}

async function png(canvas){
  const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
  if(!blob)throw Error('PDF에 넣을 이미지를 만들지 못했습니다.');
  return blob.arrayBuffer();
}

export async function labelImage(output,page,text,x,top,size,maxWidth,height,bold=false,labelCanvas,serif=false,rightSource=false,serial){
  const factor=4,canvas=labelCanvas||document.createElement('canvas'),ctx=canvas.getContext('2d');
  const font=(bold?'600 ':'')+size+'px '+(serif?'Batang, "AppleMyungjo", "Noto Serif CJK KR", ':'')+printFont;
  ctx.font=font;ctx.textAlign='left';ctx.textBaseline='alphabetic';
  const metrics=ctx.measureText(text),boxHeight=labelLineHeight(size);
  const ascent=metrics.actualBoundingBoxAscent,descent=metrics.actualBoundingBoxDescent;
  const left=Math.max(0,metrics.actualBoundingBoxLeft);
  const width=left+Math.max(metrics.width,metrics.actualBoundingBoxRight);
  const fit=Math.min(1,(maxWidth-1)/Math.max(1,width),(boxHeight-1)/Math.max(1,ascent+descent));
  canvas.width=Math.max(1,Math.ceil((width*fit+1)*factor));canvas.height=Math.ceil(boxHeight*factor);
  try{
    // Paint within the exact line box reserved by the planner, including Korean descenders.
    const baseline=(boxHeight+(ascent-descent)*fit)/2;
    ctx.scale(factor,factor);ctx.translate(.5+left*fit,baseline);ctx.scale(fit,fit);
    ctx.font=font;ctx.textBaseline='alphabetic';ctx.fillStyle=rightSource?'#767676':serif?'#000':bold?'#171717':'#343434';
    ctx.fillText(text,0,0);
    let printedHead;
    if(serial){
      const i=text.startsWith('문항 ')?3:text.lastIndexOf(String(serial));
      if(i>=0&&text.slice(i,i+String(serial).length)===String(serial)){
        const prefix=ctx.measureText(text.slice(0,i)),num=ctx.measureText(String(serial));
        const w=num.width*fit,h=(num.actualBoundingBoxAscent+num.actualBoundingBoxDescent)*fit;
        if(w>0&&h>0)printedHead={x:x+.5+(left+prefix.width)*fit+w/2,
          y:top+baseline-num.actualBoundingBoxAscent*fit+h/2,w,h};
      }
    }
    // Reuse the small, bounded canvas for successive labels without waiting for an extra frame per number.
    const pixels=labelCanvas?canvas.toDataURL('image/png'):await png(canvas);
    if(labelCanvas&&!pixels.startsWith('data:image/png;base64,'))throw Error('글자를 PDF 이미지로 만들 수 없습니다.');
    const image=await output.embedPng(pixels);await image.embed();
    page.drawImage(image,{x:rightSource?x+maxWidth-canvas.width/factor:x,y:height-top-canvas.height/factor,width:canvas.width/factor,height:canvas.height/factor});
    return printedHead;
  }finally{canvas.width=canvas.height=1}
}

function boundsFor(view,x,y,w,h){
  const points=[[x,y],[x+w,y],[x,y+h],[x+w,y+h]].map(([a,b])=>view.convertToPdfPoint(a,b));
  return [Math.min(...points.map(p=>p[0])),Math.min(...points.map(p=>p[1])),Math.max(...points.map(p=>p[0])),Math.max(...points.map(p=>p[1]))];
}

// When the number and stem share one PDF text object, remove just the ink
// inside the verified glyph bounds on the disposable 300 dpi crop. A rule,
// background or touching letter on the perimeter vetoes the replacement.
function clearMarker(canvas,box,[left,bottom,right,top]){
  const sx=canvas.width/(right-left),sy=canvas.height/(top-bottom);
  const x=Math.floor((box.l-left)*sx)-2,y=Math.floor((top-box.t)*sy)-2;
  const w=Math.ceil((box.r-left)*sx)+2-x,h=Math.ceil((top-box.b)*sy)+2-y;
  if(x<0||y<0||x+w>canvas.width||y+h>canvas.height)return false;
  const ctx=canvas.getContext('2d'),data=ctx.getImageData(x,y,w,h).data;
  let ink=0;
  for(let j=0;j<h;j++)for(let i=0;i<w;i++){
    const k=(j*w+i)*4;
    if(Math.min(data[k],data[k+1],data[k+2])>221)continue;
    if(!i||!j||i===w-1||j===h-1)return false;
    ink++;
  }
  if(ink<6||ink>w*h*.65)return false;
  ctx.fillStyle='white';ctx.fillRect(x,y,w,h);
  return true;
}

// Separate cropped forms from a CJK exam often embed the same large font program.
// Reuse byte-identical font streams, then keep only the objects reachable from the trailer.
async function compactResources(output,lib,signal){
  await output.flush();
  const ctx=output.context,objects=ctx.enumerateIndirectObjects(),fonts=new Map();
  const fontRefs=new Set(),replacements=new Map();
  for(const [,obj] of objects){
    if(!(obj instanceof lib.PDFDict))continue;
    for(const key of ['FontFile','FontFile2','FontFile3']){
      const ref=obj.get(lib.PDFName.of(key));
      if(ref instanceof lib.PDFRef)fontRefs.add(ref);
    }
  }
  for(const ref of fontRefs){
    signal.throwIfAborted();
    const stream=ctx.lookup(ref);
    if(!(stream instanceof lib.PDFRawStream))continue;
    const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',stream.getContents()));
    const key=stream.dict.toString()+':'+Array.from(digest).join(',');
    if(fonts.has(key))replacements.set(ref,fonts.get(key));else fonts.set(key,ref);
  }
  const retained=new Set(),visited=new Set(),pending=Object.values(ctx.trailerInfo);
  while(pending.length){
    const entry=pending.pop();
    if(!entry||visited.has(entry))continue;
    visited.add(entry);
    if(entry instanceof lib.PDFRef){retained.add(entry);pending.push(ctx.lookup(entry));continue}
    const obj=entry instanceof lib.PDFStream?entry.dict:entry;
    if(obj instanceof lib.PDFDict || obj instanceof lib.PDFArray){
      const entries=obj instanceof lib.PDFDict?obj.entries():obj.asArray().entries();
      for(const [key,value] of entries){
        const replacement=replacements.get(value);
        if(replacement)obj.set(key,replacement);
        pending.push(replacement||value);
      }
    }
  }
  for(const [ref] of objects)if(!retained.has(ref))ctx.delete(ref);
}
export async function writeWorkbook(prepared, title, signal, progress,readFile=key=>get('files',key)){
  const {plan,options}=prepared,lib=await loadLibrary(),output=await lib.PDFDocument.create();
  const vector=vectorCrops(signal),plain=await output.embedFont(lib.StandardFonts.Helvetica);
  const captions=[],replaced=new Set();
  let digits;
  const numberArea=prepared.reconstructed&&options.serial?
    (await import('./printed-areas.js')).numberArea:null;
  output.setTitle(title);output.setCreator('Yu: study');output.setProducer(prepared.reconstructed?examProducer:'Yu: study');
  if(prepared.references)output.setSubject(prepared.references);
  await loadPrintFont('Yu: study  ·  '+title);
  const labelCanvas=document.createElement('canvas');
  let key,source,blob,originalPdf,finished=0;
  const total=plan.pages.reduce((sum,p)=>sum+p.placements.filter(v=>v.kind==='crop').length,0);
  const formats={vector:0,raster:0,original:0};
  try{
    for(const [i,sheet] of plan.pages.entries()){
      signal.throwIfAborted();
      const paper=output.addPage([plan.width,plan.height]);
      if(sheet.examCount)await adminHeader(output,paper,sheet,title,labelCanvas,lib.grayscale(0),prepared.code,prepared.training,prepared.topicPaper);
      else await labelImage(output,paper,'Yu: study  ·  '+(prepared.code?prepared.code+'  ·  ':'')+title,plan.margin,plan.margin-1,11,plan.width-2*plan.margin,plan.height,true,labelCanvas);
      const line=(x1,y1,x2,y2)=>paper.drawLine({start:{x:x1,y:plan.height-y1},end:{x:x2,y:plan.height-y2},thickness:.45,color:lib.rgb(.55,.55,.55)});
      if(!sheet.examCount)line(plan.margin,plan.top-6,plan.width-plan.margin,plan.top-6);
      for(const r of sheet.dividers)line(plan.width/2,r.start,plan.width/2,r.end);
      const footer=sheet.footerText||pageLabel(i+1,plan.pages.length);
      const footerWidth=plain.widthOfTextAtSize(footer,plan.footer.size);
      paper.drawText(footer,{x:(plan.width-footerWidth)/2,y:plan.height-plan.footer.baseline,size:plan.footer.size,font:plain,color:lib.rgb(.2,.2,.2)});
      const prompts=new Map();
      for(const item of sheet.placements){
        signal.throwIfAborted();
        if(item.kind==='label'){
          if(item.role==='topicSource'){
            await labelImage(output,paper,item.text,item.x,item.y,item.size,item.width,plan.height,false,labelCanvas,false,true);
            continue;
          }
          if(item.role==='instruction'){
            const indent=sheet.examCount?18:0;
            if(!prompts.has(item.item))prompts.set(item.item,item);
            await labelImage(output,paper,item.text,item.x+indent,item.y,item.size,item.width-indent,plan.height,false,labelCanvas,true);
            continue;
          }
          // Blind drills use a subject label instead of a source caption.
          // If the original number cannot be replaced safely, flag it too.
          const serial=item.role==='source'?/^문항 (\d+)(?: · |$)/u.exec(item.text):
            item.role==='exam'&&/ · 문항 (\d+)$/u.exec(item.text);
          if(options.serial&&serial){
            captions.push({paper,item,number:Number(serial[1])});continue;
          }
          await labelImage(output,paper,item.text,item.x,item.y,item.size,item.width,plan.height,item.role==='section'||item.role==='exam',labelCanvas);continue;
        }
        const p=item.part;
        progress('PDF 구성',++finished,total);
        if(key!==p.hash){
          await source?.destroy();originalPdf=null;key=p.hash;blob=await readFile(key);
          if(!blob)throw Error('원본 PDF를 찾을 수 없습니다.');
          source=await openPdf(blob,undefined,signal);
        }
        const original=await source.getPage(p.region.page),view=original.getViewport({scale:1});
        const left=p.x+item.sourceX,top=p.y+item.sourceY,w=item.sourceW,h=item.sourceH;
        const [l,b,r,t]=boundsFor(view,left,top,w,h);
        let vectorPage,marker,area;
        if(p.wholePage){
          originalPdf ||= await lib.PDFDocument.load(await blob.arrayBuffer(),{updateMetadata:false});
          vectorPage=originalPdf.getPage(p.region.page-1);
          // PDF page embedding omits annotations. Paint them with the page when present.
          if((await original.getAnnotations({intent:'display'})).length)vectorPage=null;
        }else{
          const prefix=p.renumber&&!item.sourceX&&!item.sourceY&&!view.rotation&&original.userUnit===1;
          const result=await vector.clip(key,blob,p.region.page,[l,b,r,t],prefix?p.renumber.from:undefined);
          const bytes=result?.bytes;
          marker=result?.marker;
          if(prefix&&numberArea)area=numberArea(key,p.renumber.from,p.region.page,[l,b,r,t]);
          if(bytes&&(!area||marker)){
            const clipped=await lib.PDFDocument.load(bytes,{updateMetadata:false});
            const candidate=clipped.getPage(0),resources=candidate.node.Resources();
            // Reject resource dictionaries that could carry unused image/form streams.
            // The worker kept only self-contained text and paths. PDFium can leave
            // old, unused image/form resource entries after regenerating the stream.
            // Only prune them if the regenerated content never invokes an XObject.
            const xObjects=resources?.lookup(lib.PDFName.of('XObject'));
            if(xObjects?.keys?.().length){
              const streams=candidate.node.Contents();
              const all=streams instanceof lib.PDFArray?streams.asArray():[streams];
              const unused=all.every(ref=>{
                const stream=clipped.context.lookup(ref);
                if(!(stream instanceof lib.PDFRawStream))return false;
                const data=lib.decodePDFRawStream(stream).decode();
                return !/\bDo\b/.test(new TextDecoder('latin1').decode(data));
              });
              if(unused)resources.delete(lib.PDFName.of('XObject'));
            }
            if(!['XObject','Pattern','Shading','Properties'].some(name=>resources?.lookup(lib.PDFName.of(name))?.keys?.().length)){
              candidate.node.delete(lib.PDFName.of('Annots'));candidate.node.delete(lib.PDFName.of('Metadata'));
              vectorPage=candidate;
            }
          }
        }
        const y=plan.height-item.y-item.h;
        if(vectorPage){
          const [a,bb,c,d,e,f]=view.transform;
          const form=await output.embedPage(vectorPage,{left:l,bottom:b,right:r,top:t},[a,-bb,c,-d,e-left,top+h-f]);
          await form.embed();
          paper.drawPage(form,{x:item.x,y,xScale:item.scale,yScale:item.scale});
          formats[p.wholePage?'original':'vector']++;
        }else{
          const region={x:left/view.width,y:top/view.height,w:w/view.width,h:h/view.height};
          const factor=Math.min(300/72*Math.max(1,item.scale),4096/Math.max(w,h),Math.sqrt(7500000/(w*h)));
          const canvas=await renderArea(original,region,factor,signal,7500000,source);
          try{
            const checked=area&&clearPrintedNumber(canvas,area,[l,b,r,t],factor);
            if(checked)marker=checked;
            else if(marker&&!clearMarker(canvas,marker,[l,b,r,t]))marker=null;
            const image=await output.embedPng(await png(canvas));await image.embed();
            paper.drawImage(image,{x:item.x,y,width:item.w,height:item.h});
          }finally{canvas.width=canvas.height=1}
          formats.raster++;
        }
        const firstTile=!item.sourceX&&!item.sourceY;
        if(firstTile&&p.prefix&&p.prefix.bottom<=item.sourceH&&p.prefix.right<=item.sourceW){
          const a=p.prefix,s=item.scale,span=a.right-a.left;
          digits??=await output.embedFont(lib.StandardFonts.TimesRoman);
          const size=Math.min(11.5,(a.base-a.top)/.77,(a.bottom-a.base)/.22,(span-1)/digits.widthOfTextAtSize(a.text,1));
          if(size>=7.8){
            paper.drawRectangle({x:item.x+a.left*s,y:plan.height-item.y-a.bottom*s,
              width:span*s,height:(a.bottom-a.top)*s,color:lib.grayscale(1)});
            paper.drawText(a.text,{x:item.x+(a.left+(span-digits.widthOfTextAtSize(a.text,size))/2)*s,
              y:plan.height-item.y-a.base*s,size:size*s,font:digits});
          }
        }
        const prompt=p.examNumber&&prompts.get(item.item);
        if(marker){
          digits??=await output.embedFont(lib.StandardFonts.TimesRoman);
          const text=p.renumber.to+'.',width=digits.widthOfTextAtSize(text,1);
          const size=Math.min(area&&prepared.topicPaper?10.1/item.scale:marker.size,
            (marker.limit-l)/width,(t-marker.base)/.73,10.1/item.scale);
          const x=Math.min(marker.l,marker.limit-size*width);
          const dx=prompt?prompt.x+14-width*10:item.x+(x-l)*item.scale;
          const dy=prompt?plan.height-prompt.y-10.2:y+(marker.base-b)*item.scale;
          const em=prompt?10:size*item.scale;
          paper.drawText(text,{x:dx,y:dy,size:em,font:digits});
          item.printedHead={x:dx+width*em/2,y:plan.height-dy-.335*em,w:width*em,h:em*.84};
          replaced.add(item.item);
        }else if(p.examNumber&&firstTile){
          // No safe boundary around the original number. A separate label
          // sits in the inter-question space, never over the original text.
          const start=prompt||item;
          await labelImage(output,paper,'채점 '+p.examNumber+'번',start.x,start.y-12,7,80,plan.height,false,labelCanvas);
          item.printedHead={x:start.x+16,y:start.y-7.6,w:29,h:8};
          captions.push({fallback:p.examNumber});
        }
        original.cleanup();
        await new Promise(resolve=>setTimeout(resolve,0));
      }
    }
    const separateNumbers=[];
    for(const {paper,item,number,fallback} of captions){
      signal.throwIfAborted();
      if(fallback){separateNumbers.push(fallback);continue}
      const inline=replaced.has(item.item),drill=item.role==='exam';
      const text=drill?(inline?item.text:item.text.replace(' · 문항 ',' · 채점 번호 ')):
        inline?item.text.replace(/^문항 \d+(?: · |$)/u,''):item.text;
      if(!inline&&options.mode!=='original')separateNumbers.push(number);
      if(text)item.printedHead=await labelImage(output,paper,text,item.x,item.y,item.size,item.width,plan.height,
        drill||!inline,labelCanvas,false,false,drill||!inline?number:undefined);
    }
    signal.throwIfAborted();progress('파일 마무리',1,1);
    await compactResources(output,lib,signal);
    const bytes=await output.save({objectsPerTick:20});
    signal.throwIfAborted();
    return {file:new File([bytes],'Yu-study_오답문제집_'+new Date().toISOString().slice(0,10)+'.pdf',{type:'application/pdf'}),formats,separateNumbers};
  }finally{vector.close();await source?.destroy()}
}
