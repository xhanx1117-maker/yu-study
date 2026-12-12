// One set of controls for timed papers, review papers and saved practice sets.
// An empty selection really means none. The shortcut never adds a fifth subject.
export function subjectPicker(host,options){
  const {label='과목 선택',onChange}=options;
  host.classList.add('subject-picker');
  host.setAttribute('role','group');host.setAttribute('aria-label',label);
  let names=[],selection=[],allowed=new Set(),buttons=[],all;
  function button(name,shortcut=false){
    const b=document.createElement('button'),text=document.createElement('b');
    const check=document.createElement('i');check.setAttribute('aria-hidden','true');
    b.type='button';text.textContent=name;b.append(check,text);
    if(shortcut)b.dataset.pickAll='';else b.dataset.pick=name;
    b.onclick=()=>{
      const items=eligible();
      if(shortcut)set(selection.length===items.length?[]:items);
      else set(selection.includes(name)?selection.filter(v=>v!==name):[...selection,name]);
      onChange([...selection]);
    };
    return b;
  }
  const eligible=()=>names.filter(name=>allowed.has(name));
  function set(selected){
    const items=eligible();
    selection=items.filter(name=>selected.includes(name));
    for(const [i,b] of buttons.entries()){
      b.disabled=!allowed.has(names[i]);
      b.setAttribute('aria-pressed',String(selection.includes(names[i])));
    }
    if(all){
      const full=items.length>0&&items.length===selection.length;
      all.disabled=!items.length;
      all.setAttribute('aria-pressed',String(full));
      all.setAttribute('aria-label',all.textContent+(full?' 선택 해제':' 모두 선택'));
    }
    return [...selection];
  }
  function configure({subjects,selected,available=subjects,shortcut='전체'}){
    names=[...new Set(subjects)];
    allowed=new Set(available);
    buttons=names.map(name=>button(name));
    all=names.length>1?button(shortcut,true):null;
    host.replaceChildren(...buttons,...(all?[all]:[]));
    host.dataset.size=String(names.length);
    return set(selected);
  }
  configure(options);
  return {configure,set,get:()=>[...selection]};
}

export function updateTotal(host,label){
  if(host.textContent===label)return;
  const animate=Boolean(host.textContent)&&host.animate&&matchMedia('(prefers-reduced-motion: no-preference)').matches;
  host.textContent=label;
  if(animate){
    for(const animation of host.getAnimations())animation.cancel();
    host.animate([{opacity:.68,transform:'translateY(2px)'},{opacity:1,transform:'translateY(0)'}],
      {duration:160,easing:'cubic-bezier(.2,.72,.25,1)'});
  }
}
