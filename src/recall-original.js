import {originalParts} from './recall-source.js';
import {esc} from './ui.js';
import {paperLayer} from './paper-layer.js';

export async function openOriginal(item,opener,large){
  const {ref}=item;
  const title=[item.source,item.form&&item.form+'책형',ref.number+'번'].filter(Boolean).join(' · ');
  const parent=opener.closest('.paper-content'),y=parent?.scrollTop;
  const {panel,main,controls,signal}=paperLayer(title,opener);
  panel.classList.add('rc-source-sheet');
  panel.addEventListener('close',()=>{
    if(parent?.isConnected)parent.scrollTop=y;
  },{once:true});
  const zoom=document.createElement('button');
  zoom.type='button';
  function size(){
    panel.classList.toggle('rc-large',large);
    zoom.setAttribute('aria-pressed',String(large));
    zoom.textContent=large?'기본 크기':'글자 확대';
  }
  zoom.onclick=()=>{large=!large;size()};
  controls.append(zoom);size();
  main.tabIndex=0;
  main.setAttribute('aria-busy','true');
  main.textContent='원문을 확인하고 있어요…';
  try{
    const [{state},{sheetReadings}]=await Promise.all([import('./db.js'),import('./sheet-readings.js')]);
    const [row]=await sheetReadings(await state(),{refs:[ref]},{signal});
    if(signal.aborted)return;
    const parts=originalParts(row,item);
    if(!parts)throw Error();
    const {shared,stem,passage,choices}=parts;
    main.innerHTML='<article>'+(shared?'<p>'+esc(shared)+'</p>':'')+
      '<h3>'+esc(stem)+'</h3>'+(passage?'<p>'+esc(passage)+'</p>':'')+
      '<ol>'+choices.map((choice,i)=>'<li'+(i+1===ref.option?' aria-current="true"':'')+'>'+
        '<span>'+String.fromCharCode(0x2460+i)+'</span><span>'+esc(choice)+'</span></li>').join('')+'</ol></article>';
    const selected=main.querySelector('li[aria-current]');
    if(selected&&selected.getBoundingClientRect().bottom>main.getBoundingClientRect().bottom){
      const rect=selected.getBoundingClientRect(),bounds=main.getBoundingClientRect();
      main.scrollTop+=rect.top-bounds.top-Math.max(16,(bounds.height-rect.height)/2);
    }
  }catch{
    // Do not attach a different paper or template when the archive changes.
    if(!signal.aborted)main.innerHTML='<article><p role="status">현재 자료에서 같은 문제를 확인할 수 없어 카드의 원문 선지만 표시해요.</p>'+
      '<h3>'+esc(item.heading)+'</h3>'+(item.context?'<p>'+esc(item.context)+'</p>':'')+
      '<p>'+ref.option+'. '+esc(item.statement)+'</p></article>';
  }finally{main.removeAttribute('aria-busy')}
}
