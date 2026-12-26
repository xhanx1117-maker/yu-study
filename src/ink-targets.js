// All geometry uses the *displayed* PDF page (including its rotation and
// crop box), normalized to [0,1]. This same frame survives resizing, zoom,
// review crops and printing. A target's x,y refer to its centre.
import {columnNumbers,markerLines} from './exam-regions.js';

export const pageFrame={x:0,y:0,w:1,h:1};
export const insideFrame=(p,f)=>p.x>=f.x&&p.y>=f.y&&p.x<=f.x+f.w&&p.y<=f.y+f.h;
export const inFrame=(p,f)=>({...p,x:(p.x-f.x)/f.w,y:(p.y-f.y)/f.h,w:p.w/f.w,h:p.h/f.h});

export const safeFrame=r=>Number.isInteger(r?.page)&&r.page>0&&[r.x,r.y,r.w,r.h].every(Number.isFinite)&&
  r.x>=0&&r.y>=0&&r.w>0&&r.h>0&&r.x+r.w<=1.001&&r.y+r.h<=1.001;
// Leave blank space for the triangle, correction slash and short notes.
// The PDF itself stays clipped to the original crop. Split questions must
// never mirror ink from a neighbouring part of the same source page.
export function writingFrame(r,frames=[r]){
  const pad=Math.min(.028,r.w*.07);
  let left=Math.min(pad,r.x),right=Math.min(pad,Math.max(0,1-r.x-r.w));
  let top=Math.min(.01,r.y),bottom=Math.min(.018,Math.max(0,1-r.y-r.h));
  for(const f of frames){
    if(r===f||f.page!==r.page)continue;
    const gap=(v,d)=>Math.min(v,Math.max(0,d/2));
    if(f.x+f.w<=r.x+.00001)left=gap(left,r.x-f.x-f.w);
    else if(r.x+r.w<=f.x+.00001)right=gap(right,f.x-r.x-r.w);
    else if(f.y+f.h<=r.y+.00001)top=gap(top,r.y-f.y-f.h);
    else if(r.y+r.h<=f.y+.00001)bottom=gap(bottom,f.y-r.y-r.h);
  }
  return {...r,x:r.x-left,y:r.y-top,w:r.w+left+right,h:r.h+top+bottom};
}
export function framesFor(encoded,count,n){
  const parts=encoded?.split('|');
  if(!parts||parts.length!==count||!parts[n-1])return;
  const frames=parts[n-1].split(':').map(str=>{
    const [page,x,y,w,h]=str.split(',').map(Number);
    return {page,x:x/10000,y:y/10000,w:w/10000,h:h/10000};
  });
  if(frames.every(r=>safeFrame(r)&&r.x+r.w<=1.000001&&r.y+r.h<=1.000001))return frames;
}
export function decodeTargets(line,count){
  if(!line)return;
  const [width,height,size,...data]=line.split(',').map(Number),stride=5+size*3;
  if(![4,5].includes(size)||data.length!==count*stride||!width||!height)return;
  const all=[];
  for(let j=0;j<count;j++){
    const k=j*stride,n=j+1;
    const [page,x,y,w,h]=data.slice(k,k+5);
    all.push({page,n,choice:0,x:x/width,y:y/height,w:w/width,h:h/height});
    for(let i=1;i<=size;i++){
      const offset=k+5+(i-1)*3,u=data[offset],d=data[offset+2];
      all.push({n,choice:i,page:page+Math.floor(u/4096),x:(u%4096)/width,y:data[offset+1]/height,w:d/width,h:d/height});
    }
  }
  return all;
}
export function targetIndex(all,count){
  const pages=new Map(),numbers=new Map();
  const headings=new Set(all.filter(t=>!t.choice).map(t=>t.n));
  for(const t of all){
    // Decide once across the entire document, before a split item is sliced
    // into pages. Some single-question extracts have no heading at all.
    const a=t.choice===1&&!headings.has(t.n)?{...t,gradeMargin:true}:t;
    if(!pages.has(a.page))pages.set(a.page,[]);
    pages.get(a.page).push(a);
    if(!numbers.has(a.n))numbers.set(a.n,[]);
    numbers.get(a.n).push(a);
  }
  return {count,pages,numbers,size:n=>numbers.get(n)?.filter(t=>t.choice).length||0,
    page:(p,frame,n)=>(pages.get(p)||[]).filter(m=>(!n||m.n===n)&&(!frame||insideFrame(m,frame))).map(m=>frame?inFrame(m,frame):m)};
}

// Compare in screen pixels, not fractions of the page. Expand small targets
// just enough for a Pencil tip; never resolve an ambiguous tap by array order.
export function hitTarget(targets,x,y,width,height){
  let nearest,next=Infinity,first=Infinity;
  for(const p of targets){
    const dx=Math.abs((x-p.x)*width),dy=Math.abs((y-p.y)*height);
    const rx=p.w*width/2,ry=p.h*height/2;
    const sx=Math.max(0,dx-(p.choice?0:Math.max(0,rx-ry)));
    const r=Math.max(7.5,Math.min(p.choice?rx:ry,ry)*1.06+2.5);
    const d=Math.hypot(sx,dy);
    if(d>r)continue;
    if(d<first){next=first;first=d;nearest=p}else if(d<next)next=d;
  }
  if(next-first>1.35)return nearest;
}

// Conservative fallback for newly imported PDFs. Require a real question
// heading, an unambiguous body region and a single ordered set of markers.
// Do not interpret circled labels inside passages or legal citations as a
// separate answer row. No layout information is borrowed from other files.
const symbols='①②③④⑤';
function optionGlyph(line,aspect){
  const str=line.str.trimStart(),choice=symbols.indexOf(str[0])+1;
  if(!choice||line.h<.003||line.h>.055||!Number.isFinite(line.right))return;
  const em=line.h*aspect;
  const w=str.trim().length===1?line.right-line.x:Math.min(em*.95,line.right-line.x);
  if(w<em*.42||w>em*1.55)return;
  const diameter=Math.min(em,Math.max(w,.78*em));
  return {choice,x:line.x+w/2,y:line.base-line.h*.34,w:diameter,h:diameter/aspect};
}
function readingOrder(a,b){
  return Math.abs(a.y-b.y)<Math.min(a.h,b.h)*.55?a.x-b.x:a.y-b.y;
}
function cleanOptions(glyphs,inline){
  if(![4,5].includes(glyphs.length))return false;
  const ordered=[...glyphs].sort(readingOrder);
  if(ordered.some((v,i)=>i+1!==v.choice))return false;
  const a=ordered[0];
  return ordered.every((v,i)=>{
    if(!i)return true;
    const prev=ordered[i-1];
    if(Math.abs(prev.x-v.x)<v.w*.8&&Math.abs(prev.y-v.y)<v.h*.82)return false;
    if(Math.max(a.w,v.w)>1.55*Math.min(a.w,v.w))return false;
    // Allow 1x4 and 2x2 arrangements, but not a drifting list of references.
    return inline||Math.abs(a.x-v.x)<a.w*.8||
      ordered.slice(0,i).some(s=>Math.abs(s.y-v.y)<v.h*.55&&s.x<v.x);
  });
}
function headings(lines,count){
  const raw=markerLines(lines,count);
  const left=columnNumbers(raw.filter(l=>l.x<.28));
  const right=columnNumbers(raw.filter(l=>l.x>.415&&l.x<.68));
  return [left,right].flatMap(lane=>lane.sort((a,b)=>a.y-b.y));
}

export function detectTargets(pages,count,detected={},practice){
  const linesByPage=pages.map(p=>p.lines),heads=linesByPage.map(lines=>headings(lines,count));
  const fullRun=heads.flat().length===count&&heads.flat().every((h,i)=>h.n===i+1);
  const double=heads.some(list=>list.some(c=>c.x<.28)&&list.some(c=>c.x>.415));
  const all=[];
  for(let n=1;n<=count;n++){
    const q=practice?.questions?.[n-1];
    let body=(q?.regions||detected[n]?.regions||[]).filter(r=>!r.shared);
    if(!body.length){
      if(!fullRun)continue;
      const i=heads.findIndex(a=>a.some(h=>h.n===n));
      const list=heads[i],a=list.find(h=>h.n===n),b=list.find(h=>h.n===n+1);
      const right=double&&a.x>.415,x=right?.5:0;
      const stop=b&&(!double||(b.x>.415)===right)?b.y:.98;
      body=[{page:i+1,x,w:double?.5:1,y:a.y-.002,h:stop-a.y+.002}];
    }
    const r=body[0],p=pages[r.page-1];
    if(!p||!(r.w>0&&r.h>0))continue;
    const top=heads[r.page-1].filter(l=>l.n===n&&l.x>=r.x-.006&&l.x<r.x+Math.min(.09,r.w*.24)&&
      l.base>=r.y&&l.base<=r.y+Math.min(r.h,.055));
    if(top.length!==1)continue;
    const head=top[0],em=head.h*p.aspect;
    const w=Math.min(Math.max(head.right-head.x,em*.7),em*(String(n).length*.58+.34+(/^\s*문/.test(head.str)?1.62:0)));
    const title={n,page:r.page,choice:0,x:head.x+w/2,y:head.base-head.h*.34,w,h:head.h*.88};
    const glyphs=[];let valid=true;
    for(const frame of body){
      const page=pages[frame.page-1];
      if(!page){valid=false;break}
      for(const line of page.lines){
        if(!insideFrame({x:line.x+.001,y:line.base-.25*line.h},frame))continue;
        if(!/[①-⑤]/.test(line.str))continue;
        const glyph=optionGlyph(line,page.aspect);
        if(!glyph||/[①-⑤]/.test(line.str.trimStart().slice(1))){valid=false;break}
        if(frame===r&&glyph.y<title.y-head.h*.5){valid=false;break}
        glyphs.push({...glyph,page:frame.page,n});
      }
    }
    // Unknown multi-column continuations have no universally reliable
    // order. Fall back to manual input instead of assigning a wrong number.
    if(!valid||body.length!==1||!cleanOptions(glyphs,!!q?.inline))continue;
    all.push(title,...glyphs);
  }
  return all.filter(m=>m.x>0&&m.y>0&&m.x<1&&m.y<1&&m.w>0&&m.h>0);
}
let ipadGeometry;
async function supplementary(doc){
  // A local, per-printing position map contains numeric rectangles only.
  // Never match by a similar title or import the answer from another paper.
  ipadGeometry??=fetch(new URL('pencil-map.json',document.baseURI)).then(r=>r.ok?r.json():{}).catch(()=>({}));
  const rows=(await ipadGeometry)[doc.hash];
  if(!Array.isArray(rows))return;
  const seen=new Set(),all=[];
  for(const [n,choice,page,x,y,w,h,W,H]of rows){
    if(![n,choice,page,x,y,w,h,W,H].every(Number.isSafeInteger)||n<1||n>doc.count||choice<0||choice>5||
      page<1||x<=0||x>=W||y<=0||y>=H||w<=0||h<=0||seen.has(n*10+choice))return;
    seen.add(n*10+choice);all.push({n,choice,page,x:x/W,y:y/H,w:w/W,h:h/H});
  }
  for(let n=1;n<=doc.count;n++)for(let c=doc.count===1?1:0;c<=4;c++)if(!seen.has(n*10+c))return;
  return targetIndex(all,doc.count);
}
export async function knownTargets(doc){
  if(!doc?.hash||!Number.isInteger(doc.count))return;
  if(globalThis.yuDevice?.platform==='iPad'){
    const calibrated=await supplementary(doc);
    if(calibrated)return calibrated;
  }
  const {printedPositions}=await import('./choice-positions.js');
  const line=printedPositions.get(doc.hash);
  const all=decodeTargets(line,doc.count);
  if(all)return targetIndex(all,doc.count);
}
export async function locateTargets(pdf,doc,detected,signal){
  const known=await knownTargets(doc);
  signal?.throwIfAborted();
  if(known)return known;
  const count=doc.count;
  if(!pdf||pdf.numPages>65||!count)return targetIndex([],count);
  const {pageText,textContent}=await import('./pdf.js');
  const pages=[];
  for(let n=1;n<=pdf.numPages;n++){
    signal?.throwIfAborted();
    const page=await pdf.getPage(n),view=page.getViewport({scale:1});
    const lines=pageText(view,await textContent(page));
    pages.push({lines,aspect:view.height/view.width});
    if(n%3===0)await new Promise(resolve=>setTimeout(resolve,0));
  }
  signal?.throwIfAborted();
  return targetIndex(detectTargets(pages,count,detected,doc.practicePaper),count);
}
