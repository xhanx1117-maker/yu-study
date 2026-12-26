import {originalPaint,findOriginal} from './reading-origin.js';
import {paint} from './pdf.js';
import {knownTargets,locateTargets,insideFrame,pageFrame,targetIndex,framesFor,writingFrame,safeFrame as safe} from './ink-targets.js';
import {inkLayer,inkPainter,markShapes,paintMarks} from './ink-art.js';

export {framesFor} from './ink-targets.js';
let localFrames;
async function localCrop(doc,n){
  if(globalThis.yuDevice?.platform!=='iPad'||!doc.hash)return;
  localFrames??=fetch(new URL('pencil-frame-map.json',document.baseURI)).then(r=>r.ok?r.json():{}).catch(()=>({}));
  const entry=(await localFrames)[doc.hash];
  return typeof entry==='string'?framesFor(entry,doc.count,n):undefined;
}
// Only assign pen activity to a known, unambiguous region of this exact PDF.
// No expensive OCR or guessed full-page fallbacks during board startup.
export async function paceRegions(doc,targets){
  const {questionFrames}=await import('./ink-frames.js');
  const zones=[];
  for(let n=1;n<=doc.count;n++){
    const regions=doc.practicePaper?.questions?.find(q=>q.number===n)?.regions||
      framesFor(questionFrames.get(doc.hash),doc.count,n)||await localCrop(doc,n)||doc.detected?.[n]?.regions;
    const points=targets.numbers.get(n);
    if(!regions?.length||!points?.length||!regions.every(safe)||
       points.some(p=>!regions.some(r=>p.page===r.page&&insideFrame(p,r))))continue;
    for(const {page,x,y,w,h,shared} of regions)if(!shared&&(w<.98||h<.98))zones.push({page,n,x,y,w,h});
  }
  return zones;
}

export async function findFrames(row,targets,session){
  const {doc,number:n}=row;
  const points=targets.numbers.get(n)||[];
  let regions=doc.practicePaper?.questions?.find(q=>q.number===n)?.regions;
  // Some early language papers have a number in a narrow band just
  // above the stored body. Include it without widening to the whole page.
  if(regions?.length){
    const head=points.find(t=>!t.choice);
    if(head&&!regions.some(r=>r.page===head.page&&insideFrame(head,r))){
      const first=regions.find(r=>!r.shared&&r.page===head.page&&r.x<=head.x&&head.x<=r.x+r.w&&
        r.y>head.y&&r.y-head.y<.023);
      if(first){
        const y=Math.max(0,head.y-head.h*.8-.002);
        regions=regions.map(r=>r===first?{...r,y,h:r.y+r.h-y}:r);
      }
    }
  }
  if(!regions&&points.length){
    const {questionFrames}=await import('./ink-frames.js');
    regions=framesFor(questionFrames.get(doc.hash),doc.count,n)||await localCrop(doc,n);
  }
  if(!regions?.length){
    const crop=row.crop;
    regions=(crop?.doc?.hash===doc.hash&&crop.question?.regions?.length?crop.question:
      row.question?.regions?.length?row.question:doc.detected?.[n])?.regions;
  }
  if(!regions?.length&&!points.length)regions=(await findOriginal(row,session))?.regions;
  if(!regions?.length||!regions.every(safe)||points.some(p=>!regions.some(r=>p.page===r.page&&insideFrame(p,r)))){
    // An unexpected crop should never lose ④/⑤ or display another item's
    // choice buttons. A full original with a known number is still safe.
    return [...new Set([...(regions||[]).filter(safe).map(r=>r.page),...points.map(t=>t.page)])]
      .map(page=>({...pageFrame,page}));
  }
  return regions;
}

// Reuse the PDF.js worker owned by this reader, with a shorter lifetime for
// the current item. Navigation must cancel paints before recycling canvases.
export async function originalTiles(row,session,signal){
  const {doc,number}=row;
  if(!doc.hash||doc.deleted)throw Error('원본 PDF가 없어요.');
  let targets=await knownTargets(doc);
  signal.throwIfAborted();
  const source=await originalPaint(doc.hash,session);
  signal.throwIfAborted();
  if(!targets){
    try{targets=await locateTargets(source.pdf,doc,doc.detected,signal)}
    catch{targets=targetIndex([],doc.count)}
  }
  signal.throwIfAborted();
  const frames=await findFrames(row,targets,session);
  signal.throwIfAborted();
  if(!frames.length||frames.some(r=>r.page>source.pdf.numPages))throw Error('문항 영역을 확인할 수 없어요.');
  const padded=frames.map(r=>writingFrame(r,frames));
  const maxWidth=Math.max(...padded.map(r=>r.w));
  const tiles=[];
  for(const [i,frame] of padded.entries()){
    signal.throwIfAborted();
    const page=frame.page,host=document.createElement('div'),canvas=document.createElement('canvas');
    host.className='ink-tile';host.style.width=100*frame.w/maxWidth+'%';host.append(canvas);
    const vp=(await source.pdf.getPage(page)).getViewport({scale:1});
    const fullAspect=vp.height/vp.width;
    const crop=frames[i];
    const tile={host,frame,crop,page,fullAspect,targets:targets.page(page).filter(p=>p.n===number&&insideFrame(p,crop))};
    const pc=n=>n*100+'%';
    Object.assign(canvas.style,{left:pc((crop.x-frame.x)/frame.w),top:pc((crop.y-frame.y)/frame.h),
      width:pc(crop.w/frame.w),height:pc(crop.h/frame.h)});
    tiles.push(tile);
    signal.addEventListener('abort',()=>{canvas.width=canvas.height=1},{once:true});
    await paint(source.pdf,page,canvas,Math.min(3000,Math.round(1460/maxWidth)),crop,signal,'display',
      Math.max(500000,Math.floor(4800000/frames.length)));
    signal.throwIfAborted();
    host.style.aspectRatio=frame.w+' / '+(frame.h*fullAspect);
  }
  return {tiles,size:targets.size(number)};
}

export function originalOverlay(tile,strokes,marks,graded,topic){
  const {host,frame,fullAspect,targets}=tile;
  const layer=inkLayer(host,fullAspect,frame,topic?undefined:tile.crop);
  inkPainter(layer.ink,fullAspect)(strokes);
  paintMarks(layer.answers,markShapes(targets,marks,fullAspect,{frame,graded}));
}
