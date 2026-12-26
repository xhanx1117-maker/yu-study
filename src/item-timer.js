// Used only while a single question is visible. The native board takes over
// the same cumulative draft when Pencil is opened, without a second clock.
export function itemTimer(draft,now=()=>performance.now()){
  let since=null,position=-1;
  const begin=i=>{
    if(since!==null||draft.marks[i]?.choice)return;
    position=i;since=now();
  };
  function update(i,elapsed,assisted=false){
    const pace=draft.pace||{v:1,seconds:0,items:{}},k=i+1;
    const old=pace.items[k],m=draft.marks[i];
    const idle=elapsed>150||elapsed<0;
    const seconds=idle?0:Math.round(elapsed);
    const item={seconds:Math.min(7200,(old?.seconds||0)+seconds),
      quality:idle||old?.quality==='low'?'low':old?.quality||'focus',
      choice:m?.choice||0,doubt:!!m?.doubt,...(assisted||old?.assisted?{assisted:true}:{})};
    draft.pace={v:1,seconds:Math.min(86400,pace.seconds+seconds),items:{...pace.items,[k]:item}};
  }
  function pause(){
    if(since===null)return false;
    const elapsed=(now()-since)/1000;since=null;
    update(position,elapsed);return true;
  }
  function mark(i){
    if(!pause())update(i,0);
    begin(i);
  }
  function assisted(i){
    if(draft.pace?.items?.[i+1]?.assisted)return false;
    pause();update(i,0,true);return true;
  }
  return {begin,pause,mark,assisted};
}
