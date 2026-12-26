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

// The result is its own layer, never a new answer or an editable ink stroke.
// Keep this fit in sync with GradePencil on iPad. The stamp has a clear rim.
function correction(n,m,x,y,w,h,margin,frame,aspect,disk){
  if(!m.wrong&&(!m.choice||m.omitted||!m.keys?.includes(m.choice)))return;
  const kind=m.wrong?'slash':'ring';
  // Printed labels can include a prefix (문 12.) or suffix (12번).
  // Fit the pen around the digits, leaving the tap rectangle untouched.
  const ratio=w/h,prefix=ratio>2.43||(w<32&&ratio>1.93);
  const space=prefix&&ratio>2.6&&ratio<2.93;
  const offset=prefix?(space ? .84:.31):-.11;
  const height=Math.max(19,Math.min(37,h*(prefix?1.83:2.06)));
  const width=height*(m.wrong ? .85:prefix ? .94:ratio>1.2 ? 1.08:.95);
  let sw=width/.76,sh=height/.76;
  let cx=x+h*offset;
  let cy=y-h*.038;
  if(margin){
    const room=x-1000*frame.x-Math.max(w,h)*.56-2;
    if(room<10)return;
    sw=sh=Math.min(room,Math.max(w,h)*1.83);
    cx=1000*frame.x+room-sw*.5;cy=y;
  }
  if(!margin&&!m.wrong&&disk){
    const dx=cx-disk.x*1000,dy=cy-disk.y*1000*aspect,distance=Math.hypot(dx,dy);
    const free=distance-Math.max(disk.w,disk.h*aspect)*560-1.4,radius=Math.max(sw,sh)*.49;
    if(free<radius){
      const pull=Math.min(radius-free,h*.15);
      if(!distance||free+pull<=0)return;
      cx+=dx*pull/distance;cy+=dy*pull/distance;
      sw*=(free+pull)/radius;sh*=(free+pull)/radius;
    }
  }
  const x0=frame.x*1000,y0=frame.y*1000*aspect;
  const x1=x0+frame.w*1000,y1=y0+frame.h*1000*aspect;
  const fit=Math.min(1,2.14*Math.min(cx-x0,x1-cx)/sw,2.07*Math.min(cy-y0,y1-cy)/sh);
  if(fit<=0)return;
  sw*=fit;sh*=fit;
  const left=cx-sw/2,top=cy-sh/2;
  return {kind,n,file:'grade-ink/'+kind+((n-1)%8)+'.png',left,top,sw,sh,
    points:[[cx-sw*.46,cy-sh*.46],[cx+sw*.46,cy+sh*.48]]};
}
export function markShapes(targets,marks,aspect,{frame=pageFrame,graded=false,only}={}){
  const shapes=[],firstChoices=new Map();
  if(graded)for(const t of targets)if(t.choice===1)firstChoices.set(t.n,t);
  for(const t of targets){
    if(only&&t.n!==only||!insideFrame(t,frame))continue;
    const {choice,doubt,wrong,keys}=marks[t.n]||{};
    const x=1000*t.x,y=1000*t.y*aspect;
    const w=1000*t.w,h=1000*t.h*aspect;
    const stamp=graded&&(!t.choice||t.gradeMargin)&&marks[t.n]&&
      correction(t.n,marks[t.n],x,y,w,h,!!t.gradeMargin,frame,aspect,firstChoices.get(t.n));
    if(stamp)shapes.push(stamp);
    if(t.choice){
      const correct=graded&&wrong&&keys?.includes(t.choice);
      if(!correct&&t.choice!==choice)continue;
      const r=Math.max(w,h)*.55+.32;
      shapes.push({kind:'choice',n:t.n,digit:t.choice,x,y,r,color:correct?'#da2b30':marks[t.n]?.blue?'#299fdc':'#101113'});
    }else{
      if(doubt){
        const edge=stamp?Math.min(x-w/2,stamp.left+stamp.sw*.066):x-w/2;
        const room=edge-1000*frame.x;
        const a=Math.min(7,h*.52,Math.max(3.4,(room-2.6)/2));
        const cx=room>a*2+2?edge-a-2:x;
        const cy=cx===x?(stamp?stamp.top:y-h/2)-a-2:y;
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
    if(s.file){
      svgPart(g,'image',{href:new URL(s.file,document.baseURI).href,x:s.left,y:s.top,
        width:s.sw,height:s.sh,preserveAspectRatio:'none',style:'mix-blend-mode:multiply'});
    }else if(s.kind==='choice'){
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
