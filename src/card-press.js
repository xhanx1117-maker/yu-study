// No pointer capture or preventDefault while deciding: scroll, pinch and tab
// gestures can cancel a press. Suppress only the click belonging to a long press.
export function bindCardPress(root,{eligible,open},delay=500){
  let press,suppressUntil=0;
  const win=root.ownerDocument.defaultView,clock=()=>win.performance.now();
  const controller=new AbortController(),signal=controller.signal;
  const listen=(host,type,fn,options={})=>host.addEventListener(type,fn,{...options,signal});
  function cancel(){if(press)win.clearTimeout(press.timer);press=null}
  function point(e){
    const target=e.target.closest?.('[data-card]');
    if(!target||!root.contains(target)||!eligible(target))return null;
    return e.target.closest('a,input,select,textarea,label,summary,button:not(.material-title)')?null:target;
  }
  function openCard(card){
    const selection=win.getSelection();
    if(selection&&!selection.isCollapsed&&[selection.anchorNode,selection.focusNode].some(node=>node&&card.contains(node)))selection.removeAllRanges();
    open(card);
  }
  listen(root,'pointerdown',e=>{
    cancel();
    if(!e.isPrimary||e.button!==0)return;
    if(suppressUntil) suppressUntil=0; // A fresh deliberate tap is independent.
    const card=point(e);if(!card)return;
    press={id:e.pointerId,x:e.clientX,y:e.clientY,card,timer:win.setTimeout(()=>{
      if(!root.contains(card)||!eligible(card)){cancel();return}
      suppressUntil=clock()+1400;cancel();openCard(card);
    },delay)};
  },{passive:true});
  listen(win,'pointerdown',e=>{if(press&&press.id!==e.pointerId)cancel()},{capture:true,passive:true});
  listen(win,'pointermove',e=>{
    if(press&&e.pointerId===press.id&&Math.hypot(e.clientX-press.x,e.clientY-press.y)>9)cancel();
  },{passive:true});
  for(const type of ['pointerup','pointercancel','blur','pagehide','yu-dialog-open'])listen(win,type,cancel,{passive:true});
  listen(win,'scroll',cancel,{capture:true,passive:true});
  listen(root,'contextmenu',e=>{
    const card=point(e);if(!card)return;
    e.preventDefault();
    if(e.pointerType==='mouse'&&e.button===2){cancel();openCard(card)}
  });
  listen(win,'click',e=>{
    if(!suppressUntil||clock()>suppressUntil||e.detail===0)return;
    // The opening pointer can end on the new dialog: that is not a menu tap.
    e.preventDefault();e.stopImmediatePropagation();suppressUntil=0;
  },{capture:true});
  // A real next tap anywhere, including on the sheet, releases suppression.
  listen(win,'pointerdown',e=>{if(e.isPrimary&&!press)suppressUntil=0},{capture:true,passive:true});
  return ()=>{cancel();controller.abort()};
}
