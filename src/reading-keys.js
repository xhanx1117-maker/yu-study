// A returning iPad can leave focus on the document or on a toolbar picker.
// Give the visible reader a non-editable keyboard target without scrolling it.
export function bindReadingKeys(view,signal,move,enabled=()=>true){
  const dialog=view.closest('dialog'),options={signal};
  const active=()=>!signal.aborted&&dialog.open&&view.isConnected&&
    !document.hidden&&!view.closest('[hidden],[inert]')&&
    ([...document.querySelectorAll('.paper-layer[open]')].at(-1)||dialog)===dialog&&enabled();
  const editing=node=>node?.isContentEditable||node?.closest?.('input,textarea,[role="textbox"]');
  let frame,settle;
  function cancel(){cancelAnimationFrame(frame);clearTimeout(settle)}
  function restore(){
    if(!active()||editing(document.activeElement))return;
    view.tabIndex=-1;
    // A retained DOM focus does not guarantee a live hardware-keyboard target.
    if(document.activeElement===view)view.blur();
    view.focus({preventScroll:true});
  }
  function resume(){
    cancel();
    if(!active()||editing(document.activeElement))return;
    restore();
    // WebKit can finish restoring its previous focus after visibilitychange.
    const repair=()=>{if(document.activeElement!==view&&document.hasFocus())restore()};
    frame=requestAnimationFrame(repair);
    // A delayed system picker restore can also follow the first paint.
    // Any explicit input cancels this fallback before it can steal focus.
    settle=setTimeout(repair,180);
  }
  window.addEventListener('focus',resume,options);
  window.addEventListener('pageshow',resume,options);
  document.addEventListener('visibilitychange',resume,options);
  window.addEventListener('blur',cancel,options);
  window.addEventListener('pointerdown',cancel,{signal,capture:true});
  window.addEventListener('touchstart',cancel,{signal,capture:true,passive:true});
  signal.addEventListener('abort',cancel,{once:true});
  window.addEventListener('keydown',e=>{
    cancel();
    if(e.defaultPrevented||e.isComposing||e.keyCode===229||e.altKey||e.metaKey||e.ctrlKey||e.shiftKey)return;
    if(e.key!=='ArrowLeft'&&e.key!=='ArrowRight')return;
    if(!active()||editing(e.target)||e.target?.closest?.('select'))return;
    e.preventDefault();
    move(e.key==='ArrowLeft'?-1:1);
  },options);
}
