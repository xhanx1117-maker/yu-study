// A fallback for scans and text with inaccurate CJK glyph metrics.
// The verified coordinates give an upper bound, never a freehand eraser.
// Require a clear border and visible ink at the expected location on this
// particular render before removing anything from the disposable canvas.
export function clearPrintedNumber(canvas,area,bounds,scale){
  // A box rule can lie only a point below the original baseline. If the
  // margin is occupied, attempt the smaller moat and still require white
  // pixels on all four sides. A veto never mutates the canvas.
  return erase(canvas,area,bounds,scale,1.2)||erase(canvas,area,bounds,scale,.72);
}

function erase(canvas,area,[left,bottom,right,top],scale,pad){
  const {l,b,r,t,gap}=area;
  const sx=Math.min(scale,canvas.width/(right-left)),sy=Math.min(scale,canvas.height/(top-bottom));
  const x=Math.max(0,Math.floor((l-left-1.1)*sx)),y=Math.max(0,Math.floor((top-t-1.1)*sy));
  const w=Math.min(canvas.width,Math.ceil((r-left+Math.min(1.35,gap*.42))*sx))-x;
  const h=Math.min(canvas.height,Math.ceil((top-b+pad)*sy))-y;
  if(!(w>5&&h>5&&w*h<125000))return;
  const ctx=canvas.getContext('2d'),data=ctx.getImageData(x,y,w,h).data;
  let l0=w,r0=-1,t0=h,b0=-1,n=0;
  for(let j=0;j<h;j++)for(let i=0;i<w;i++){
    const k=(j*w+i)*4;
    if(Math.min(data[k],data[k+1],data[k+2])>208)continue;
    if(i===0||j===0||i===w-1||j===h-1)return;
    l0=Math.min(l0,i);r0=Math.max(r0,i);t0=Math.min(t0,j);b0=Math.max(b0,j);n++;
  }
  if(n<10||n>w*h*.64||Math.abs((r0-l0+1)/sx-(r-l))>1.6||
     Math.abs((b0-t0+1)/sy-(t-b))>1.6)return;
  ctx.fillStyle='white';
  ctx.fillRect(x,y,w,h);
  const size=Math.max(8,(t-b)/.73);
  return {l,r,b,t,base:b+.28,size,limit:r+Math.max(.4,gap-1.8)};
}
