// Points are integer pairs in 1/10000 of the original displayed PDF page.
// Widths are in 1/1000 of its width, independent of zoom, crop and DPR.
export const inkTools={
  black:{name:'검정',color:'#101113',size:1.7,min:.6,max:6,step:.1},
  sky:{name:'하늘색',color:'#299fdc',size:2.2,min:.6,max:6,step:.1},
  red:{name:'빨강',color:'#df343a',size:1.9,min:.6,max:6,step:.1},
  yellow:{name:'노란 형광펜',color:'#ffda22',size:14,min:5,max:32,step:.5},
  eraser:{name:'지우개',size:17,min:4,max:58,step:1}
};
export const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
export const cleanPoint=n=>clamp(Math.round(n),0,10000);
export const round=n=>Math.round(n*100)/100;
// Optional native pigment stays separate from the tool that describes the
// geometry. A colour never changes a mark or introduces SVG/CSS from a backup.
const isRGB=v=>Number.isInteger(v)&&v>=0&&v<=0xffffff;
const isAlpha=v=>Number.isFinite(v)&&v>=0&&v<=1;
export const strokeColor=s=>isRGB(s.rgb)?'#'+s.rgb.toString(16).padStart(6,'0'):inkTools[s.tool].color;
export const strokeOpacity=s=>s.tool==='yellow'?(isAlpha(s.alpha)?s.alpha:.39):1;
export const usableStroke=s=>{
  const t=inkTools[s?.tool];
  return !!t?.color&&(s.rgb===undefined||isRGB(s.rgb))&&(s.alpha===undefined||isAlpha(s.alpha))&&
    s.width>=t.min&&s.width<=t.max&&Number.isFinite(s.width)&&
    Array.isArray(s.points)&&s.points.length>=2&&s.points.length<=100000&&!(s.points.length%2)&&
    s.points.every(v=>Number.isInteger(v)&&v>=0&&v<=10000);
};
export function penOptions(v={}){
  const sizes={};
  for(const [k,t] of Object.entries(inkTools)){
    sizes[k]=Number.isFinite(v?.sizes?.[k])?clamp(v.sizes[k],t.min,t.max):t.size;
  }
  const pos=v?.position;
  return {sizes,tool:inkTools[v?.tool]?.color?v.tool:'black',part:v?.part===true,collapsed:v?.collapsed===true,
    position:Number.isFinite(pos?.x)&&Number.isFinite(pos?.y)?{x:clamp(pos.x,0,1),y:clamp(pos.y,0,1)}:null};
}
export function toPage(x,y,frame){
  return [cleanPoint(10000*(frame.x+clamp(x,0,1)*frame.w)),cleanPoint(10000*(frame.y+clamp(y,0,1)*frame.h))];
}

// A rounded dot and midpoint quadratic splines. No fake pen pressure,
// browser-dependent ink fonts, or frame-rate dependent interpolation.
export function inkPath(points,aspect){
  const length=points.length;
  let x=points[0]*.1,y=points[1]*aspect*.1;
  let path='M'+round(x)+' '+round(y);
  if(length===2)return path+'l.01 0';
  for(let i=2;i<length;i+=2){
    const u=points[i]*.1,v=points[i+1]*aspect*.1;
    if(i>2)path+='Q'+round(x)+' '+round(y)+' '+round((x+u)*.5)+' '+round((y+v)*.5);
    x=u;y=v;
  }
  return path+'L'+round(x)+' '+round(y);
}

// Parameter interval where a segment AB is inside the round-ended swipe EF.
// Use the whole eraser sweep even when two samples are far apart.
function erased(ax,ay,bx,by,ex,ey,fx,fy,r){
  const dx=bx-ax,dy=by-ay,sx=fx-ex,sy=fy-ey;
  const d2=dx*dx+dy*dy,l2=sx*sx+sy*sy;
  if(!d2){
    const t=l2?clamp(((ax-ex)*sx+(ay-ey)*sy)/l2,0,1):0;
    if((ax-ex-sx*t)**2+(ay-ey-sy*t)**2<=r*r)return [0,1];
    return;
  }
  let lo=Infinity,hi=-Infinity;
  function add(a,b){if(b<0||a>1||a>b)return;lo=Math.min(lo,Math.max(0,a));hi=Math.max(hi,Math.min(1,b))}
  function disc(x,y){
    const u=ax-x,v=ay-y,proj=u*dx+v*dy;
    const delta=proj*proj-d2*(u*u+v*v-r*r);
    if(delta<0)return;
    const root=Math.sqrt(delta);
    add((-proj-root)/d2,(-proj+root)/d2);
  }
  disc(ex,ey);
  if(l2){
    disc(fx,fy);
    let a=0,b=1;
    function strip(p,d,low,high){
      if(!d){if(p<low||p>high)a=2;return}
      const t=(low-p)/d,u=(high-p)/d;
      a=Math.max(a,Math.min(t,u));b=Math.min(b,Math.max(t,u));
    }
    const radius=r*Math.sqrt(l2);
    strip((ax-ex)*sx+(ay-ey)*sy,dx*sx+dy*sy,0,l2);
    strip((ax-ex)*sy-(ay-ey)*sx,dx*sy-dy*sx,-radius,radius);
    add(a,b);
  }
  if(lo<=hi)return [lo,hi];
}
const bounds=new WeakMap();
export function strokeBounds(stroke){
  let frame=bounds.get(stroke);
  if(frame)return frame;
  let l=10000,r=0,t=10000,b=0;
  const p=stroke.points;
  for(let i=0;i<p.length;i+=2){
    l=Math.min(l,p[i]);r=Math.max(r,p[i]);t=Math.min(t,p[i+1]);b=Math.max(b,p[i+1]);
  }
  frame={l,r,t,b};
  bounds.set(stroke,frame);return frame;
}
export function eraseInk(strokes,from,to,aspect,size,part){
  const [x0,y0]=from,[x1,y1]=to;
  let changed=false;
  const result=[];
  for(const s of strokes){
    const {l,r,t,b}=strokeBounds(s),radius=(size+s.width)*5;
    if(Math.min(x0,x1)>r+radius||Math.max(x0,x1)<l-radius||
       Math.min(y0,y1)>b+radius/aspect||Math.max(y0,y1)<t-radius/aspect){result.push(s);continue}
    let touched=false;
    const p=s.points,pieces=[];
    let run=[];
    function add(x,y){
      x=cleanPoint(x);y=cleanPoint(y);
      if(x!==run.at(-2)||y!==run.at(-1))run.push(x,y);
    }
    function finish(){if(run.length>=4)pieces.push({...s,points:run});run=[]}
    for(let i=0;i<Math.max(2,p.length-2);i+=2){
      const x=p[i],y=p[i+1],u=p[i+2]??x,v=p[i+3]??y;
      const interval=erased(x,y*aspect,u,v*aspect,x0,y0*aspect,x1,y1*aspect,radius);
      if(!interval){if(part){add(x,y);add(u,v)}continue}
      touched=true;
      if(!part)break;
      const [a,b]=interval;
      if(a>0){add(x,y);add(x+(u-x)*a,y+(v-y)*a)}
      finish();
      if(b<1){add(x+(u-x)*b,y+(v-y)*b);add(u,v)}
    }
    if(!touched)result.push(s);
    else{
      changed=true;
      if(part){finish();result.push(...pieces)}
    }
  }
  return changed?result:strokes;
}

// Undo is per action, not per pointer sample. Each snapshot shares unchanged
// strokes, so erasing a long line or clearing the page is a single step.
export function inkHistory(limit=70){
  const undo=[],redo=[];
  function travel(src,dst){
    if(!src.length)return;
    const step=src.pop();
    dst.push(step);
    step.set(src===undo?step.before:step.after);
    return step.page;
  }
  return {
    push(page,before,after,set){
      if(before===after)return;
      redo.length=0;
      undo.push({page,before,after,set});
      if(undo.length>limit)undo.shift();
    },
    undo:()=>travel(undo,redo),redo:()=>travel(redo,undo),
    get canUndo(){return !!undo.length},get canRedo(){return !!redo.length},
    clear(){undo.length=redo.length=0}
  };
}

// A drag starting on a number is handwriting. A tap never commits on
// pointerdown, and leaving the target cannot turn a stroke back into a tap.
export function tapDecision({moved,held,button,tool,start,end,duration}){
  if(held||button)return 'none';
  if(tool==='eraser')return 'erase';
  if(!moved&&duration<420&&start&&start===end)return 'answer';
  return 'draw';
}
