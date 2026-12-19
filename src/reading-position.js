import {bindReadingKeys} from './reading-keys.js';

export function bindReadingPosition(panel,select,onChange){
  const scroller=panel.closest('.modal-panel'),dialog=panel.closest('dialog');
  const nav=select.closest('.resource-navigation'),sections=Array.from(panel.querySelectorAll('[data-reading-number]'));
  const control=new AbortController();
  // offsetTop and scrollTop share the panel's unscaled layout coordinates,
  // including while WebKit animates the first frame of the dialog.
  const inset=()=>parseFloat(getComputedStyle(scroller).paddingTop)+nav.offsetHeight+4;
  const practice=nav.querySelector('[data-practice-reading]');
  let target=null,settling=0,picked=false;
  function markNumber(value){
    if(select.value!==value)select.value=value;
    onChange?.(Number(value));
  }
  function align(){
    if(!target||!panel.isConnected||panel.hidden)return;
    scroller.scrollTop=target.offsetTop-inset();
    markNumber(target.dataset.readingNumber);
  }
  function settle(){cancelAnimationFrame(settling);settling=0;target=null}
  function release(){settle();picked=false}
  function mark(){
    // While the side-by-side reader covers the document, every hidden
    // heading has offsetTop 0. Keep the selection and scroll anchor intact.
    if(panel.hidden||!panel.isConnected)return;
    if(target){align();return}
    // Focusing the sticky companion button can scroll the sheet a few
    // pixels in WebKit. Keep the explicit choice until the reader scrolls.
    if(picked)return;
    // Locate the last heading above the sticky number chooser. No question is re-rendered while scrolling.
    let lo=0,hi=sections.length;
    // The heading has top padding; a few pixels of font/layout settling still
    // leave it fully visible below the chooser on both iOS orientations.
    const line=scroller.scrollTop+inset()+8;
    while(lo<hi){
      const mid=Math.floor((lo+hi)/2);
      if(sections[mid].offsetTop<=line)lo=mid+1;
      else hi=mid;
    }
    markNumber(String(Math.max(1,lo)));
  }
  let resizing=0;
  const cleanup=()=>{release();cancelAnimationFrame(resizing);control.abort();size.disconnect();replacement.disconnect()};
  const size=new ResizeObserver(()=>{
    // The last section affects the dialog's own height. Defer the write to
    // the next frame so WebKit can finish delivering this resize first.
    cancelAnimationFrame(resizing);
    resizing=requestAnimationFrame(()=>{
      if(!panel.isConnected||panel.hidden)return;
      const tail=Math.max(0,scroller.clientHeight-inset());
      panel.style.setProperty('--reading-last-height',tail+'px');mark();
    });
  });
  const replacement=new MutationObserver(()=>{if(!panel.isConnected)cleanup()});
  replacement.observe(scroller,{childList:true});
  size.observe(scroller);size.observe(nav);
  dialog.addEventListener('close',cleanup,{signal:control.signal});
  scroller.addEventListener('scroll',mark,{passive:true,signal:control.signal});
  function manual(e){
    // The companion reader shares this scroller, but has its own position.
    if(panel.hidden||!panel.isConnected)return;
    if(picked&&nav.contains(e.target)&&!['wheel','touchmove'].includes(e.type))return;
    release();
  }
  for(const event of ['wheel','touchstart','touchmove','pointerdown','keydown'])scroller.addEventListener(event,manual,{passive:true,signal:control.signal});
  function goTo(number){
    const current=sections[number-1];
    if(!current)return;
    panel.style.setProperty('--reading-last-height',Math.max(0,scroller.clientHeight-inset())+'px');
    release();target=current;picked=!!practice;align();
    // WebKit may size the dialog after showModal and the first ResizeObserver delivery.
    // Keep a direct jump aligned through that layout, then resume scroll tracking.
    settling=requestAnimationFrame(()=>{align();settling=requestAnimationFrame(()=>{align();settle()})});
  }
  select.onchange=()=>goTo(Number(select.value));
  bindReadingKeys(panel,control.signal,by=>goTo(Number(select.value)+by));
  return goTo;
}
