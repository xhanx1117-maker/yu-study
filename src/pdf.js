import {joinPassageRanges,passagePrefix} from './passage-range.js';
import {questionSampler} from './question-sketch.js';
import {explanationMarkers} from './exam-catalog.js';
import {examPixels,pageFrame,beforeLine,tightBand,columnNumbers,markerLines,printedQuestionCount,regionVersion,repeatedPageEdges} from './exam-regions.js';
const base=new URL('vendor/',document.baseURI);
let engine;
async function pdfEngine(){
  engine??=await import(/* @vite-ignore */ new URL('pdf.min.mjs',base).href);
  engine.GlobalWorkerOptions.workerSrc=new URL('pdf.worker.min.mjs',base).href;
  return engine;
}
export async function batchWorker(){
  const worker=(await pdfEngine()).PDFWorker.create({});
  try{await worker.promise;return worker}catch(error){worker.destroy();throw error}
}
export async function openPdf(blob,worker,signal){
  signal?.throwIfAborted();
  const [pdf,buffer]=await Promise.all([pdfEngine(),blob instanceof Uint8Array?blob:blob.arrayBuffer()]);
  const data=buffer instanceof Uint8Array?buffer:new Uint8Array(buffer);
  signal?.throwIfAborted();
  const task=pdf.getDocument({data,worker,cMapUrl:new URL('cmaps/',base).href,cMapPacked:true,standardFontDataUrl:new URL('standard_fonts/',base).href,wasmUrl:new URL('wasm/',base).href,useWorkerFetch:true,isEvalSupported:false});
  const cancel=()=>task.destroy().catch(()=>{});signal?.addEventListener('abort',cancel,{once:true});
  try{return await task.promise}catch(error){await task.destroy().catch(()=>{});throw error}finally{signal?.removeEventListener('abort',cancel)}
}
export async function probePdf(data,worker,path='',signal,collectQuestions=false){
  const pdf=await openPdf(data,worker,signal);
  try{
    const page=await pdf.getPage(1),lines=pageText(page.getViewport({scale:1}),await textContent(page));
    const first=Math.min(.21,...markerLines(lines,300).filter(l=>l.x<.35).map(l=>l.y));
    const heading=lines.filter(l=>l.y<first-.001).sort((a,b)=>a.y-b.y||a.x-b.x).slice(0,40).map(l=>l.str).join(' ');
    const sample=lines.slice(0,320).map(l=>l.str).join(' ');
    page.cleanup();
    let tailSample='',lastLines;
    // A question paper may append explanations after the last question. Inspect
    // one additional text page without rendering or scanning the whole file.
    signal?.throwIfAborted();
    const namedCompanion=/정답지|정답표|해설지|해설집|answer[\s_-]*key|solutions?/i.test(path.split('/').at(-1)+' '+heading);
    if(pdf.numPages>1&&!namedCompanion&&!explanationMarkers(sample)){
      const last=await pdf.getPage(pdf.numPages);
      try{
        const content=await textContent(last);
        tailSample=content.items.slice(0,240).map(item=>item.str||'').join(' ').slice(0,6500);
        lastLines=pageText(last.getViewport({scale:1}),content);
      }
      finally{last.cleanup()}
    }
    const explicitCount=heading.match(/(?:총|전체)\s*(\d{1,3})\s*문항/);
    const checkCount=!explicitCount&&!namedCompanion&&pdf.numPages<=40&&!explanationMarkers(sample)&&!explanationMarkers(tailSample)&&
      markerLines(lastLines||lines,300).some(l=>l.n===25||l.n===40)&&markerLines(lines,300).some(l=>l.n===1);
    let sketch=[],numberedCount=0;
    if(collectQuestions||checkCount){
      const sampler=collectQuestions?questionSampler():null,pages=[];
      for(let n=1;n<=pdf.numPages&&(checkCount||sampler?.size<300);n++){
        signal?.throwIfAborted();
        let linesOnPage=lines;
        if(n===pdf.numPages&&lastLines)linesOnPage=lastLines;
        else if(n!==1){
          let next;
          try{
            next=await pdf.getPage(n);
            linesOnPage=pageText(next.getViewport({scale:1}),await textContent(next));
          }
          catch(error){
            signal?.throwIfAborted();
            if(collectQuestions)throw error;
            // An unreadable middle page must not block an otherwise valid import.
            pages.length=0;break;
          }finally{next?.cleanup()}
        }
        if(checkCount)pages.push(linesOnPage);
        if(sampler&&sampler.size<300)sampler.addPage(linesOnPage,markerLines(linesOnPage,300));
      }
      if(sampler)sketch=sampler.finish();
      if(checkCount)numberedCount=printedQuestionCount(pages);
    }
    return {heading,sample,tailSample,questionSketch:sketch,pages:pdf.numPages,scanned:!sample.trim(),numberedCount,explicitCount:explicitCount&&+explicitCount[1]<=300?+explicitCount[1]:0};
  }finally{await pdf.destroy()}
}
export async function paint(pdf,page,canvas,width=1100,region=null,signal,intent='display',maxPixels=Infinity){
  const p=await pdf.getPage(page);
  let task;
  const abort=()=>task?.cancel();
  try{
    signal?.throwIfAborted();
    const original=p.getViewport({scale:1}),r=region||{x:0,y:0,w:1,h:1};
    const cap=Math.sqrt(maxPixels/(original.width*r.w*original.height*r.h));
    const vp=p.getViewport({scale:Math.min(3,width/original.width,cap)});
    canvas.width=Math.max(1,Math.ceil(vp.width*r.w));canvas.height=Math.max(1,Math.ceil(vp.height*r.h));
    if(page===5&&pdf.fingerprints?.[0]==='3d5fbfa080d42d9bc21abd26a7f315f9'){
      const {renderOutline}=await import('./vector-client.js');
      if(await renderOutline(pdf,page,canvas,vp,r,signal))return;
    }
    task=p.render({intent,canvasContext:canvas.getContext('2d'),viewport:vp,transform:[1,0,0,1,-vp.width*r.x,-vp.height*r.y]});
    signal?.addEventListener('abort',abort,{once:true});await task.promise;
  }finally{signal?.removeEventListener('abort',abort);p.cleanup()}
}
export async function textContent(page){
 // Some Safari versions support stream readers but not async stream iteration.
 // PDF.js getTextContent uses for-await even in its legacy build.
 if(typeof ReadableStream.prototype[Symbol.asyncIterator]==='function')return page.getTextContent();
 const reader=page.streamTextContent().getReader(),content={items:[],styles:Object.create(null),lang:null};
 try{while(true){const {value,done}=await reader.read();if(done)break;content.lang??=value.lang;Object.assign(content.styles,value.styles);content.items.push(...value.items)}}
 finally{reader.releaseLock()}
 return content;
}
export function pageText(view,tc){
  return tc.items.filter(t=>t.str?.trim()).map(t=>{
    const [a,b,c,d,x,y]=t.transform, along=Math.hypot(a,b)||1,up=Math.hypot(c,d)||1;
    const height=t.height||up,style=tc.styles[t.fontName]||{};
    const ascent=Math.max(.7,Math.min(1.1,style.ascent||.85))*height;
    const descent=Math.min(.32,Math.abs(style.descent||.18))*height;
    const points=[];
    for(const end of [0,t.width||0])for(const rise of [-descent,ascent])
      points.push(view.convertToViewportPoint(x+end*a/along+rise*c/up,y+end*b/along+rise*d/up));
    const xs=points.map(p=>p[0]/view.width),ys=points.map(p=>p[1]/view.height);
    const [left,top,right,bottom]=[Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)];
    return {x:left,y:top,right,bottom,h:bottom-top,base:view.convertToViewportPoint(x,y)[1]/view.height,str:t.str};
  });
}
export async function detect(pdf,count,{signal,progress=()=>{}}={}){
  const pages=[];
  for(let n=1;n<=pdf.numPages;n++){
    signal?.throwIfAborted();
    const page=await pdf.getPage(n);
    try{
      const lines=joinPassageRanges(pageText(page.getViewport({scale:1}),await textContent(page)));
      const candidates=markerLines(lines,count);
      pages.push({lines,candidates});
    }finally{page.cleanup()}
  }
  if(!pages.some(p=>p.candidates.length))return {};
  const edge=repeatedPageEdges(pages);
  const right=l=>l.x>.41&&l.x<.69,left=l=>l.x<.25;
  const twoInBook=pages.some(p=>p.candidates.some(left)&&p.candidates.some(right));
  const out={},passages=[];
  let active=null,previous=0;
  function append(region,lines){
    if(!region||!active)return;
    active.regions.push(region);
    const inRegion=lines.filter(l=>l.x<region.x+region.w && l.right>region.x && l.base>=region.y && l.base<=region.y+region.h);
    active.text.push(...inRegion.map(l=>l.str));
  }
  for(const [index,info] of pages.entries()){
    signal?.throwIfAborted();progress('문항 영역 분석',index+1,pages.length);
    // A combined question-and-answer booklet may append an answer key.
    if(previous && !info.candidates.some(c=>c.n===previous+1) &&
       info.lines.some(l=>l.y<.18 && /^(?:정답\s*(?:가안|표|및\s*해설|과\s*해설)|answer\s+key)\s*$/i.test(l.str.trim())))break;
    const page=await pdf.getPage(index+1),view=page.getViewport({scale:1});
    const scale=Math.min(1.65,1800/Math.max(view.width,view.height),Math.sqrt(1450000/(view.width*view.height)));
    const vp=page.getViewport({scale}),canvas=document.createElement('canvas');
    canvas.width=Math.ceil(vp.width);canvas.height=Math.ceil(vp.height);
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    const task=page.render({canvasContext:ctx,viewport:vp,background:'white'});
    const abort=()=>task.cancel();signal?.addEventListener('abort',abort,{once:true});
    try{
      await task.promise;signal?.throwIfAborted();
      const bitmap=examPixels(ctx.getImageData(0,0,canvas.width,canvas.height));
      canvas.width=canvas.height=1;
      const wideText=info.lines.some(l=>l.y>.1&&l.bottom<.93&&l.x<.34&&l.right>.69);
      const two=info.candidates.some(right)&&(twoInBook||info.candidates.some(left)) || twoInBook&&!wideText;
      const first=Math.min(1,...info.candidates.filter(l=>l.n>previous).map(l=>l.y));
      const frame=pageFrame(bitmap,two,first,Math.min(edge[index][0],first),edge[index][1],info.lines);
      const padding=Math.ceil(4.5*scale);
      for(const [col,lane] of frame.lanes.entries()){
        const inLane=l=>l.x*bitmap.width>=lane[0]-2 && l.x*bitmap.width<lane[1];
        const candidates=info.candidates.filter(l=>inLane(l)&&(col?right(l):left(l)));
        const entries=columnNumbers(candidates).map(l=>({...l,kind:'number'}));
        for(const line of info.lines.filter(inLane)){
          const m=passagePrefix.exec(line.str);
          if(m && +m[1]>previous && +m[2]>=+m[1] && +m[2]<=count)entries.push({...line,kind:'passage',from:+m[1],to:+m[2]});
        }
        let start=frame.top;
        for(const entry of entries.sort((a,b)=>a.y-b.y||a.x-b.x)){
          if(entry.kind==='number'&&entry.n<=previous || entry.base*bitmap.height<frame.top || entry.y*bitmap.height>=frame.bottom)continue;
          const cut=Math.max(start,beforeLine(bitmap,frame,col,entry));
          append(tightBand(bitmap,frame,col,start,cut,index+1,padding),info.lines);
          start=cut;
          if(entry.kind==='number'){
            previous=entry.n;active={regions:[],text:[],reviewed:false,regionVersion};out[entry.n]=active;
          }else{active={regions:[],text:[],from:entry.from,to:entry.to};passages.push(active)}
        }
        append(tightBand(bitmap,frame,col,start,frame.bottom,index+1,padding),info.lines);
      }
    }finally{signal?.removeEventListener('abort',abort);canvas.width=canvas.height=1;page.cleanup()}
  }
  for(const passage of passages){
    for(let i=passage.from;i<=passage.to;i++)if(out[i]){
      out[i].regions.unshift(...passage.regions.map(r=>({...r,shared:true})));
      out[i].text.unshift(...passage.text);
    }
  }
  for(const v of Object.values(out))v.text=v.text.join(' ');
  return out;
}
