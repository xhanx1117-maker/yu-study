import {bookThemeAttr,esc} from './ui.js';
import {bindSearch} from './search.js';
import {normalized} from './collection-model.js';

export function themePicker(root,catalog,filters,changed){
  const tree=root.querySelector('#collect-tree'),chips=root.querySelector('#collect-chips'),field=root.querySelector('#theme-query');
  let needle='',open=new Set();
  const available=()=>catalog.filter(t=>t.subject===filters.subject&&(!filters.book||t.book===filters.book));
  const label=t=>[t.number,t.title].filter(Boolean).join(' ');
  function row(t,selected){
    return '<label class="theme-choice"'+bookThemeAttr(t.subject)+'><input type="checkbox" data-theme="'+esc(t.id)+'" '+(selected.has(t.id)?'checked':'')+'><b>'+esc(t.number)+'</b><span>'+esc(t.title)+'</span></label>';
  }
  function render(){
    const all=available(),selected=new Set(filters.themeIds),groups=new Map(),visible=all.filter(t=>!needle||normalized(label(t)).includes(needle)||
      /^\d+$/.test(needle)&&parseInt(t.number,10)===Number(needle));
    for(const t of visible){const id=t.partId||t.book;if(!groups.has(id))groups.set(id,new Map());
      const chapters=groups.get(id),ch=t.chapterId||'';if(!chapters.has(ch))chapters.set(ch,[]);chapters.get(ch).push(t)}
    const groupButtons=(kind,id)=>'<span class="group-pick"><button type="button" data-group="'+kind+'" data-id="'+esc(id)+'">하위 전체 선택</button><button type="button" data-off="'+kind+'" data-id="'+esc(id)+'">해제</button></span>';
    tree.innerHTML=[...groups].map(([id,chapters])=>{
      const t=chapters.values().next().value[0],label=t.partTitle||t.path.split(' › ')[0];
      const nested=[...chapters].map(([ch,list])=>ch?'<details data-branch="'+esc(ch)+'" '+(needle||open.has(ch)?'open':'')+'><summary>'+esc(list[0].chapterTitle)+'</summary>'+groupButtons('chapterId',ch)+list.map(t=>row(t,selected)).join('')+'</details>':list.map(t=>row(t,selected)).join('')).join('');
      return '<details data-branch="'+esc(id)+'" '+(needle||open.has(id)||groups.size===1&&!t.partId?'open':'')+'><summary>'+esc(label)+'</summary>'+groupButtons(t.partId?'partId':'book',id)+nested+'</details>';
    }).join('')||'<p class="quiet">'+(all.length?'검색에 맞는 테마가 없습니다.':'이 과목에 등록한 교재 목차가 없습니다.')+'</p>';
    const active=all.filter(t=>selected.has(t.id));
    chips.innerHTML=active.length?'<strong>선택 '+active.length+'개</strong>'+active.map(t=>'<button type="button" class="theme-chip"'+bookThemeAttr(t.subject)+' data-remove="'+esc(t.id)+'" aria-label="'+esc(label(t)+' 해제')+'">'+esc(t.number||t.title)+' ×</button>').join('')+'<button type="button" data-clear>전체 해제</button>':'<strong>전체 테마</strong>';
  }
  function remember(){open=new Set([...tree.querySelectorAll('details[open]')].map(d=>d.dataset.branch))}
  function update(ids){remember();filters.themeIds=[...ids];render();changed()}
  tree.onchange=e=>{if(!e.target.matches('[data-theme]'))return;const ids=new Set(filters.themeIds),id=e.target.dataset.theme;
    if(e.target.checked)ids.add(id);else ids.delete(id);update(ids)};
  tree.onclick=e=>{const b=e.target.closest('[data-group],[data-off]');if(!b)return;const ids=new Set(filters.themeIds);
    for(const t of available())if(t[b.dataset.group||b.dataset.off]===b.dataset.id){if(b.dataset.group)ids.add(t.id);else ids.delete(t.id)}update(ids)};
  chips.onclick=e=>{const b=e.target.closest('button');if(!b)return;const ids=new Set(filters.themeIds);if(b.hasAttribute('data-clear'))ids.clear();else ids.delete(b.dataset.remove);update(ids)};
  const search=bindSearch(field,value=>{remember();needle=normalized(value);render()});render();
  return {render,reset(){open.clear();needle='';search.reset();render()},dispose:()=>search.dispose()};
}
