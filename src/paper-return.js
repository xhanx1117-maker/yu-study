// The embedded explanation borrows the same web view at a smaller width.
// Restore only the original reader, before any new input after dismissal.
export function paperReturn(view,painted,signal,viewport=window){
  const page=painted(),width=view.clientWidth,x=view.scrollLeft,y=view.scrollTop;
  const left=viewport.scrollX,top=viewport.scrollY;
  return (action,recommended)=>{
    if(action!=='paper'&&(action!=='close'||recommended))return;
    if(signal.aborted||!view.isConnected||painted()!==page||!width||!view.clientWidth)return;
    const scale=view.clientWidth/width;
    if(view.scrollLeft!==x*scale)view.scrollLeft=x*scale;
    if(view.scrollTop!==y*scale)view.scrollTop=y*scale;
    if(viewport.scrollX!==left||viewport.scrollY!==top)viewport.scrollTo({left,top,behavior:'instant'});
  };
}
