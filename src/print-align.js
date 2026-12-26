import {openPdf,textContent} from './pdf.js';
import {renderArea} from './workbook-source.js';
import {examProducer} from './admin-form.js';
import {validLayout} from './workbook-map.js';

const unit=n=>n>0&&n<1;
const round=v=>Math.round(v*1e7)/1e7;
export async function numberedPages(pdf,signal){
  const heads=new Map(),duplicates=new Set();
  for(let number=1;number<=pdf.numPages;number++){
    signal.throwIfAborted();
    const page=await pdf.getPage(number);
    const {items}=await textContent(page),v=page.getViewport({scale:1});
    for(const t of items){
      if(!/^[1-9]\d{0,2}\.$/u.test(t.str?.trim())||t.height<4||t.height>12||!t.width)continue;
      const n=parseInt(t.str,10);
      const [x,y]=v.convertToViewportPoint(t.transform[4],t.transform[5]);
      const h={page:number,n,choice:0,x:(x+t.width/2)/v.width,y:(y-.335*t.height)/v.height,
        w:t.width/v.width,h:t.height*.84/v.height};
      if(!unit(h.x)||!unit(h.y)||!unit(h.w)||!unit(h.h))continue;
      if(heads.has(n))duplicates.add(n);
      heads.set(n,h);
    }
    page.cleanup();
  }
  for(const n of duplicates)heads.delete(n);
  return heads;
}
async function image(pdf,n,signal){
  const page=await pdf.getPage(n);
  const canvas=await renderArea(page,{x:0,y:0,w:1,h:1},2.5,signal,3300000);
  try{
    const {width:w,height:h}=canvas;
    const rgba=canvas.getContext('2d').getImageData(0,0,w,h).data;
    const pixels=new Uint8Array(w*h);
    for(let i=0;i<pixels.length;i++)pixels[i]=255-rgba[i*4];
    return {pixels,w,h};
  }finally{canvas.width=canvas.height=1;page.cleanup()}
}

// Old WebKit prints and newer ones can differ in their trim, pagination and
// crop scale. Register each printed option and its adjacent text locally.
// A repeated row or a poor fit disables the entire set of touch targets.
function align(t,source,dest,x,y){
  const sx=Math.round(t.x*source.w),sy=Math.round(t.y*source.h);
  const left=Math.ceil(t.w*source.w*.7),right=Math.max(31,Math.round(t.w*source.w*2.9));
  const dy=Math.ceil(t.h*source.h*.68);
  if(left<3||left>34||dy<3||dy>40||sx-left<0||sy-dy<0||sx+right>=source.w||sy+dy>=source.h)return;
  const pattern=[],delta=[];
  let ss=0;
  for(let j=-dy;j<=dy;j+=2)for(let i=-left;i<=right;i+=2){
    const v=source.pixels[(sy+j)*source.w+sx+i];
    pattern.push(v);delta.push(j*dest.w+i);ss+=v*v;
  }
  if(ss<200000)return;
  const dx=Math.round(x*dest.w),by=Math.round(y*dest.h),stride=dest.w;
  const a=new Uint8Array(pattern),b=new Int32Array(delta),d=dest.pixels,length=a.length;
  function match(cx,cy){
    let f=0,s=0;
    const base=cy*stride+cx;
    for(let i=0;i<length;i++){
      const v=d[base+b[i]];
      f+=a[i]*v;s+=v*v;
    }
    return s?f/Math.sqrt(ss*s):0;
  }
  let best=0,X=0,Y=0,other=0;
  function search(rx,ry){
    for(let j=Math.max(by-ry,dy);j<=Math.min(by+ry,dest.h-dy-1);j++){
      for(let i=Math.max(left,dx-rx);i<=Math.min(dx+rx,dest.w-right-1);i++){
        const score=match(i,j);
        if(score>best){
          if(Math.abs(i-X)>left||Math.abs(j-Y)>dy)other=Math.max(best,other);
          X=i;Y=j;best=score;
        }else if(Math.abs(i-X)>left||Math.abs(j-Y)>dy)other=Math.max(score,other);
      }
    }
  }
  search(6,9);
  if(best<.96)search(25,66);
  if(best<.72||best-other<.035)return;
  return {...t,x:round((X+(t.x*source.w-sx))/dest.w),y:round((Y+(t.y*source.h-sy))/dest.h)};
}
export async function recoverPrint(pdf,trial,layout,signal){
  if((await pdf.getMetadata()).info?.Producer!==examProducer)return;
  const heads=await numberedPages(pdf,signal);
  const other=await openPdf(trial,undefined,signal);
  let source,dest,from,to;
  try{
    const targets=[],zones=[];
    for(const [i,size] of layout.sizes.entries()){
      signal.throwIfAborted();
      const n=i+1,list=layout.targets.filter(t=>t.n===n),old=heads.get(n),head=list.find(t=>!t.choice);
      if(!old||!head)continue;
      targets.push(old);
      const options=list.filter(t=>t.choice);
      if(options.length!==size||options.some(t=>t.page!==head.page))continue;
      if(from!==head.page){from=head.page;source=await image(other,from,signal)}
      if(to!==old.page){to=old.page;dest=await image(pdf,to,signal)}
      const group=options.map(t=>align(t,source,dest,old.x+t.x-head.x,old.y+t.y-head.y));
      if(!group.every(Boolean))continue;
      // The printed choices must preserve the geometry of one source crop.
      if(group.some((v,k)=>group.some((u,l)=>{
        const a=Math.hypot((v.x-u.x)*dest.w,(v.y-u.y)*dest.h);
        const b=Math.hypot((options[k].x-options[l].x)*source.w,(options[k].y-options[l].y)*source.h);
        return Math.abs(a-b)>3+b*.082;
      })))continue;
      targets.push(...group.map(t=>({...t,page:old.page})));
      const z=layout.zones.filter(r=>r.n===n);
      if(z.length!==1||z[0].page!==head.page)continue;
      const x=Math.max(0,old.x+z[0].x-head.x),y=Math.max(0,old.y+z[0].y-head.y);
      zones.push({...z[0],page:old.page,x,y,w:Math.min(z[0].w,1-x),h:Math.min(z[0].h,1-y)});
    }
    const result={version:1,sizes:layout.sizes,pages:pdf.numPages,targets,zones};
    if(targets.length&&validLayout(result,layout.sizes.length))return result;
  }finally{await other.destroy()}
}
