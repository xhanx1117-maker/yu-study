import {inkHistory} from './ink-model.js';
import {paperTouch} from './ink-touch.js';
import {inkSurface} from './ink-surface.js';
import {inkPalette} from './ink-palette.js';
import {insideFrame} from './ink-targets.js';
import {notice} from './ui.js';

// The library and cropped question runner share the same brush, targets,
// undo and navigation code. A tile can be a full page or a crop of it.
export function inkWorkspace(view,content,signal,{store,hit,marks,graded,locked,edited,refine}){
  const memory=new Map();
  let surfaces=[],tiles=[],controller,controls,touch,current,timer;
  const get=page=>store.get(page).strokes||[];
  function canWrite(page){
    try{store.assertWritable(page);return true}
    catch(error){notice(error.message,'error');return false}
  }
  const redraw=()=>{
    for(const surface of surfaces)surface.refresh();
    controls?.updateHistory();
  };
  function set(page,strokes){
    store.set(page,{strokes});edited?.();
    for(const surface of surfaces)surface.refresh(true);
    controls.updateHistory();
  }
  function busy(){return locked()||surfaces.some(s=>s.busy)}
  function undo(){if(!busy())current?.undo()}
  function redo(){if(!busy())current?.redo()}
  function clear(){
    if(busy())return;
    const pages=[...new Set(tiles.map(t=>t.page))];
    if(!pages.every(canWrite))return;
    const before=pages.map(get);
    const change=sets=>pages.forEach((p,i)=>set(p,sets[i]));
    const empty=pages.map(()=>[]);
    current.push(pages[0],before,empty,change);change(empty);
  }
  controls=inkPalette(view,signal,{
    canUndo:()=>current?.canUndo,canRedo:()=>current?.canRedo,
    hasInk:()=>tiles.some(t=>get(t.page).length),clear,undo,redo,refresh:redraw,
    zoom:v=>touch.zoomBy(v),fit:()=>touch.fit()
  });
  touch=paperTouch(view,content,signal,{undo,redo,resize:(z,min)=>{
    controls.setZoom(z,min);clearTimeout(timer);
    if(refine)timer=setTimeout(()=>refine(z),260);
  }});
  function show(next,group=next[0]?.page){
    if(signal.aborted)return;
    touch.cancel();controller?.abort();controller=new AbortController();
    tiles=next;
    if(!memory.has(group))memory.set(group,inkHistory());
    current=memory.get(group);
    // Only retain a few recent undo stacks. The ink itself persists.
    if(memory.size>8)memory.delete(memory.keys().next().value);
    surfaces=tiles.map(({host,targets=[],frame,page,fullAspect})=>inkSurface(host,{
      signal:controller.signal,gesture:touch,controls,frame,fullAspect,page,
      read:()=>get(page),canWrite:()=>canWrite(page),write:strokes=>set(page,strokes),hit,marks,graded,locked,
      targets:frame?targets.filter(p=>insideFrame(p,frame)):targets,history:current
    }));
    controls.home();controls.updateHistory();
  }
  signal.addEventListener('abort',()=>{clearTimeout(timer);controller?.abort();memory.clear()},{once:true});
  return {show,refresh:redraw,busy,controls,touch};
}
