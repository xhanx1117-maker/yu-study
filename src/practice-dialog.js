// The app reuses a single dialog. Replacing its contents is a dismissal too.
export function lifetime(section,until){
  const controller=new AbortController(),dialog=section.closest('dialog');
  const observer=new MutationObserver(()=>{if(!section.isConnected)end()});
  function end(){
    observer.disconnect();
    dialog.removeEventListener('close',end);
    controller.abort();
  }
  observer.observe(section.parentNode,{childList:true});
  dialog.addEventListener('close',end,{once:true});
  until?.addEventListener('abort',end,{once:true,signal:controller.signal});
  return controller.signal;
}
export function changePage(node,direction=1){
  if(!node.animate||!matchMedia('(prefers-reduced-motion: no-preference)').matches)return;
  for(const animation of node.getAnimations())animation.cancel();
  node.animate([{transform:'translateX('+direction*9+'px)',opacity:.62},{transform:'none',opacity:1}],
    {duration:180,easing:'cubic-bezier(.2,.72,.25,1)'});
}
