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
    if(!active()||editing(e.target)||e.target?.closest?.('select'))return;
    const review=view.matches('.review-split,.mock-reading');
    if(review&&(e.code==='BracketLeft'||e.code==='BracketRight'||e.key==='['||e.key===']')){
      const tabs=[...view.querySelectorAll('.lesson-tabs [data-lesson]')].filter(b=>b.getClientRects().length);
      const current=tabs.findIndex(b=>b.getAttribute('aria-pressed')==='true');
      if(current<0)return;
      e.preventDefault();
      const next=tabs[current+(e.key==='['||e.code==='BracketLeft'?-1:1)];
      if(next&&!e.repeat){next.click();next.focus({preventScroll:true})}
      return;
    }
    if(review&&(e.code==='KeyG'||e.key?.toLowerCase()==='g')){
      // When the selection has no proven page, never open the main topic
      // as if it were that option's reference.
      const selected=view.querySelector('.review-solution .reading-options li:has(.option-toggle[aria-expanded=true],.pair-toggle[aria-pressed=true])');
      const page=selected?selected.querySelector('[data-option-guide]'):
        view.querySelector('.review-solution [data-step-guide]')||view.querySelector('.review-problem .guide-links>[data-guide]');
      if(page&&page.getClientRects().length){e.preventDefault();if(!e.repeat)page.click()}
      return;
    }
    if(review&&/^[1-5]$/.test(e.key)){
      const n=e.key;
      const pair=view.querySelector('.review-problem :is([data-analyze="'+n+'"],[data-pair="'+n+'"][aria-pressed],li[value="'+n+'"][aria-pressed])');
      if(pair&&!pair.closest('[hidden],[inert]')){
        e.preventDefault();
        if(!e.repeat){
          pair.click();
          // Enter opens the first verified page. Tab reaches further ones.
          const pages=view.querySelector('.review-solution [data-option="'+n+'"] .option-pages');
          pages?.querySelector('button')?.focus({preventScroll:true});
        }
      }
      return;
    }
    if(e.key!=='ArrowLeft'&&e.key!=='ArrowRight')return;
    e.preventDefault();
    move(e.key==='ArrowLeft'?-1:1);
  },options);
}
