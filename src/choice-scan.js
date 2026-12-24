// Keep crop provenance beside the rendered canvas, never in imported HTML.
// Coordinates refer to one exact PDF crop. A custom selection or a different
// printing must not acquire these marks just because its number is the same.
const originals=new WeakMap();

export function identifyCrop(canvas,row,region){
  const {page,x,y,w,h}=region;
  originals.set(canvas,{hash:row.doc.hash,number:row.question.number,page,x,y,w,h});
}

function validFrame(frame){
  return Array.isArray(frame)&&frame.length===7&&frame.every(Number.isFinite)&&
    frame[0]>0&&frame.slice(3).every(n=>n>0);
}
export function scanMatches(crop,row,frame,canvas){
  if(!crop||!canvas||!row?.doc?.hash||row.doc.hash!==crop.hash||row.number!==crop.number||
    !validFrame(frame))return false;
  const [page,x,y,w,h,width,height]=frame;
  return page===crop.page&&Math.abs(width-canvas.width)<=1&&Math.abs(height-canvas.height)<=1&&
    [x,y,w,h].every((n,i)=>Math.abs(n-[crop.x,crop.y,crop.w,crop.h][i]*10000)<1);
}

export function markScan(partner,row,frame,boxes,signal,expose){
  const page=partner.closest('.review-problem');
  if(!page||!validFrame(frame)||!Array.isArray(boxes)||!boxes.length)return;
  const [, , , , ,width,height]=frame;
  if(!boxes.every(box=>{
    if(!Array.isArray(box)||box.length!==4||!box.every(Number.isFinite))return false;
    const [x,y,w,h]=box;
    return x>=0&&y>=0&&w>0&&h>0&&x+w<=width&&y+h<=height;
  }))return;
  function place(){
    if(signal.aborted||!partner.isConnected||!partner.closest('.scan-choices'))return;
    const matches=Array.from(page.querySelectorAll('[data-paper-crop] canvas')).filter(canvas=>
      scanMatches(originals.get(canvas),row,frame,canvas));
    if(matches.length!==1)return;
    page.removeEventListener('original-ready',place);
    const canvas=matches[0],wrap=document.createElement('div');
    wrap.className='read-scan';
    canvas.replaceWith(wrap);
    wrap.append(canvas);
    for(const [x,y,w,h]of boxes){
      const mark=document.createElement('i');
      mark.className='read-area';mark.setAttribute('aria-hidden','true');
      Object.assign(mark.style,{left:x*100/width+'%',top:y*100/height+'%',width:w*100/width+'%',height:h*100/height+'%'});
      wrap.append(mark);
    }
    signal.addEventListener('abort',()=>wrap.replaceWith(canvas),{once:true});
    requestAnimationFrame(expose);
  }
  page.addEventListener('original-ready',place,{signal});
  place();
}
