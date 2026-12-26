import {inkPath,strokeColor,strokeOpacity,round} from './ink-model.js';
import {pageFrame,insideFrame} from './ink-targets.js';

const svgNs='http://www.w3.org/2000/svg';
export function svgPart(parent,name,attrs={}){
  const el=document.createElementNS(svgNs,name);
  for(const [key,value]of Object.entries(attrs))el.setAttribute(key,value);
  parent.append(el);
  return el;
}
export function inkLayer(parent,aspect,frame=pageFrame,clip){
  const box=r=>[r.x*1000,r.y*1000*aspect,r.w*1000,r.h*1000*aspect].map(round);
  const svg=svgPart(parent,'svg',{class:'ink-layer','aria-hidden':'true','preserveAspectRatio':'none',
    viewBox:box(frame).join(' ')});
  let field=svg;
  if(clip){
    // During paper review, only the marks may cross the crop boundary.
    // Hide neighbouring questions' strokes from the same page.
    const [x,y,width,height]=box(clip);
    field=svgPart(svg,'svg',{x,y,width,height,viewBox:box(clip).join(' '),overflow:'hidden','preserveAspectRatio':'none'});
  }
  const ink=svgPart(field,'g',{class:'ink-strokes',fill:'none','stroke-linecap':'round','stroke-linejoin':'round'});
  const live=svgPart(svg,'g',{class:'ink-live',fill:'none','stroke-linecap':'round','stroke-linejoin':'round'});
  const answers=svgPart(svg,'g',{class:'ink-marks'});
  return {svg,ink,live,answers};
}

export function paintStroke(group,s,aspect){
  return svgPart(group,'path',{d:inkPath(s.points,aspect),stroke:strokeColor(s),
    'stroke-width':s.width,...(s.tool==='yellow'?{opacity:strokeOpacity(s)}:{})});
}
export function inkPainter(group,aspect){
  const paths=new Map();
  let previous=[];
  return strokes=>{
    // Most updates append exactly one immutable stroke. Do not traverse
    // hundreds of older SVG nodes or recreate them for each new letter.
    if(strokes===previous)return;
    const append=strokes.length===previous.length+1&&previous.every((s,i)=>s===strokes[i]);
    previous=strokes;
    if(append){
      const stroke=strokes.at(-1);
      paths.set(stroke,paintStroke(group,stroke,aspect));
      return;
    }
    const retained=new Set(strokes);
    for(const [s,path] of paths)if(!retained.has(s)){path.remove();paths.delete(s)}
    let after=null;
    for(let i=strokes.length-1;i>=0;i--){
      const s=strokes[i];
      let path=paths.get(s);
      if(!path){path=paintStroke(group,s,aspect);paths.set(s,path)}
      if(path.nextSibling!==after)group.insertBefore(path,after);
      after=path;
    }
  };
}

// Used both on-screen and in the flattened PDF. Black always means my
// selection. Red is only shown after a confirmed grade and only on errors.
export function markShapes(targets,marks,aspect,{frame=pageFrame,graded=false,only}={}){
  const shapes=[];
  for(const t of targets){
    if(only&&t.n!==only||!insideFrame(t,frame))continue;
    const {choice,doubt,wrong,keys}=marks[t.n]||{};
    const x=1000*t.x,y=1000*t.y*aspect;
    const w=1000*t.w,h=1000*t.h*aspect;
    if(t.choice){
      const correct=graded&&wrong&&keys?.includes(t.choice);
      if(!correct&&t.choice!==choice)continue;
      const r=Math.max(w,h)*.55+.32;
      shapes.push({kind:'choice',n:t.n,digit:t.choice,x,y,r,color:correct?'#da2b30':marks[t.n]?.blue?'#299fdc':'#101113'});
    }else{
      if(graded&&wrong){
        const dx=Math.min(w*.56,14)+2,dy=h*.66+2;
        shapes.push({kind:'slash',n:t.n,points:[[x-dx,y+dy],[x+dx,y-dy]],color:'#df343a',width:2.55});
      }
      if(doubt){
        const a=Math.max(4.5,Math.min(7,h*.52));
        const cx=x-w/2>a*2+2?x-w/2-a-2:x;
        const cy=cx===x?y-h/2-a-2:y;
        shapes.push({kind:'flag',n:t.n,points:[[cx,cy-a],[cx+a,cy+a*.8],[cx-a,cy+a*.8],[cx,cy-a]],color:'#ac7016',width:1.65});
      }
    }
  }
  return shapes;
}
export function paintMarks(group,shapes){
  const nodes=document.createDocumentFragment();
  for(const s of shapes){
    const g=svgPart(nodes,'g',{'data-ink-mark':s.kind,'data-matched':s.n});
    if(s.kind==='choice'){
      svgPart(g,'circle',{cx:s.x,cy:s.y,r:s.r,fill:s.color});
      svgPart(g,'text',{x:s.x,y:s.y+s.r*.46,'text-anchor':'middle',fill:'#fff',
        'font-family':'Arial, sans-serif','font-size':s.r*1.3,'font-weight':600}).textContent=s.digit;
    }else{
      svgPart(g,'polyline',{fill:'none',stroke:s.color,'stroke-width':s.width,'stroke-linecap':'round','stroke-linejoin':'round',
        points:s.points.map(([x,y])=>round(x)+','+round(y)).join(' ')});
    }
  }
  group.replaceChildren(nodes);
}
