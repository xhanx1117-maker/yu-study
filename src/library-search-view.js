import {esc,guard,notice,modal} from './ui.js';
import {sourceHtml} from './question-markup.js';
import {selectionByQuestion,splitLocalChoices} from './library-question-duplicates.js';
import {paperDisplayTitle} from './library-labels.js';
import {bookletLabel} from './exam-identity.js';

const pageSize=12;
const readyLabels={ready:'인쇄 가능',region:'원문 영역 확인 필요',missing:'PDF 원본 누락',inspect:'문항 추출 정보 확인 필요'};
function copyHtml(hit,needle){
  let body,choices;
  if(hit.parts){body=hit.parts.slice(0,3).filter(Boolean);choices=hit.parts.slice(3)}
  else{const local=splitLocalChoices(hit.text);body=[local.body];choices=local.choices}
  const content=body.map(t=>'<div class="source-block">'+sourceHtml(t,hit.visual)+'</div>').join('')+
    (choices.some(Boolean)?'<ol>'+choices.map((t,i)=>t?'<li value="'+(i+1)+'">'+sourceHtml(t,hit.visual)+'</li>':'').join('')+'</ol>':'');
  if(hit.text.length<=900)return content;
  const text=hit.text.replace(/\s+/g,' '),at=Math.max(0,text.toLowerCase().indexOf(needle.toLowerCase())-35);
  return '<details class="search-long-copy"><summary>'+esc((at?'…':'')+text.slice(at,at+155)+(at+155<text.length?'…':''))+' <span>문항 펼치기</span></summary>'+content+'</details>';
}
function highlight(root,needle){
  if(!needle)return;
  const query=needle.normalize('NFC').toLowerCase();
  for(const box of root.querySelectorAll('.question-copy')){
    const walker=document.createTreeWalker(box,NodeFilter.SHOW_TEXT),changes=[];
    for(let node=walker.nextNode();node;node=walker.nextNode()){
      const text=node.data.normalize('NFC'),key=text.toLowerCase();
      if(key.includes(query))changes.push([node,text,key]);
    }
    for(const [node,text,key] of changes){
      const result=document.createDocumentFragment();let start=0,at=key.indexOf(query);
      while(at!==-1){
        result.append(text.slice(start,at));const mark=document.createElement('mark');
        start=at+query.length;mark.textContent=text.slice(at,start);result.append(mark);at=key.indexOf(query,start);
      }
      result.append(text.slice(start));node.replaceWith(result);
    }
  }
}
function card(h,selected,needle){
  const d=h.titleDoc,key=esc(h.key),title=paperDisplayTitle(d),meta=[d.year&&!title.includes(d.year)?d.year+'년':'',d.subject&&!title.includes(d.subject)?d.subject:'',bookletLabel(d.form||h.paper?.form)].filter(Boolean).join(' · ');
  return '<article class="search-question item" data-question-key="'+key+'"><header><div><small>'+esc(title)+(meta?' · '+esc(meta):'')+'</small><h2>원문 '+h.number+'번</h2></div>'+
    '<label class="search-question-check"><input type="checkbox" data-search-check="'+key+'" '+(selected?'checked':'')+' aria-label="'+esc(title+' '+h.number+'번 선택')+'"><span>'+(selected&&selected.key!==h.key?'다른 원본에서 선택됨':'선택')+'</span></label></header>'+
    '<div class="question-copy">'+copyHtml(h,needle)+'</div><footer><small>'+esc(readyLabels[h.ready])+'</small><div class="row"><button data-search-detail="'+key+'">문항 상세</button><button data-search-original="'+key+'" '+(h.ready==='missing'?'disabled':'')+'>'+
    (h.visual?'원본 그림·PDF':'원본 PDF')+'</button></div></footer>'+
    (h.visual&&h.crop?'<button class="search-crop-button" data-search-crop="'+key+'" aria-expanded="false">문항 원본 영역 펼치기</button><div class="search-crops" hidden></div>':'')+'</article>';
}

export function searchView({controls,dock,results,pages,count,filters,open,detail,redraw,pageTo}){
  let model,visible=[],selected,task;
  const crops=new Map();
  const printButton=dock.querySelector('button'),progress=dock.querySelector('[data-print-progress]');
  function releaseCrops(){for(const request of crops.values())request.abort();crops.clear()}
  const ref=h=>({key:h.key,owner:h.owner,number:h.number});
  const selectedHits=()=>filters.questionSelected.map(r=>model.byId.get(r.key)).filter(Boolean);
  function remember(refs){
    selected=selectionByQuestion(model,refs);
    filters.questionSelected=[...selected.values()];
  }
  function sync(){
    if(!model)return;
    const n=selected.size;
    controls.querySelector('[data-selected-count]').textContent='선택 '+n+'문항';
    dock.hidden=!n;
    printButton.disabled=!n||!!task;
    printButton.textContent='선택 '+n+'문항 · PDF 출력';
    controls.querySelector('#clear-search-selection').disabled=!n;
    controls.querySelector('#search-selected-only').setAttribute('aria-pressed',String(filters.questionOnly));
  }
  function renderControls(missingText){
    controls.hidden=false;
    controls.innerHTML='<div class="search-view-switch" aria-label="검색 결과 표시"><button data-search-view="questions" aria-pressed="'+(filters.questionView!=='papers')+'">문항별 보기</button><button data-search-view="papers" aria-pressed="'+(filters.questionView==='papers')+'">시험지별 보기</button></div>'+
      (filters.questionView==='papers'?'':'<div class="search-selection-bar"><span data-selected-count></span><button id="select-search-results">검색 결과 전체 선택</button><button id="clear-search-selection">선택 해제</button><button id="search-selected-only">선택한 문항만 보기</button></div>');
    if(missingText){
      const info=document.createElement('small');info.className='quiet';info.textContent='본문 텍스트 미확보 '+missingText+'문항 · 시험지 제목으로 원본을 찾을 수 있습니다.';controls.append(info);
    }
    if(filters.questionView!=='papers'){controls.querySelector('#select-search-results').disabled=!visible.length;sync()}else dock.hidden=true;
  }
  function render(found,papers,page,resetPage,missingText){
    releaseCrops();model=found;remember(filters.questionSelected);
    visible=papers.flatMap(r=>found.hits.get(r.d.id)||[]);
    renderControls(missingText);
    const prefix='시험지 '+papers.length+'개 · 일치 문항 '+visible.length+'개'+(found.duplicates?' · 중복 '+found.duplicates+'개 제외':'');
    if(filters.questionView==='papers')return {papers:true,prefix};
    const displayed=filters.questionOnly?selectedHits():visible,max=Math.max(1,Math.ceil(displayed.length/pageSize));
    page=Math.min(page,max-1);resetPage(page);
    count.textContent=(filters.questionOnly?'선택한 '+displayed.length+'문항':prefix)+(max>1?' · '+(page+1)+' / '+max+'쪽':'');
    const lost=filters.questionOnly?filters.questionSelected.length-displayed.length:0;
    const slice=displayed.slice(page*pageSize,(page+1)*pageSize);
    results.innerHTML=(lost?'<p class="sub">선택한 '+lost+'문항의 원본을 현재 자료에서 찾을 수 없습니다. 선택을 해제하거나 자료를 복원하세요.</p>':'')+
      (slice.map(h=>card(h,selected.get(h.sameAs||h.key),filters.question)).join('')||
        '<p class="empty">'+(filters.questionOnly?'선택한 문항이 없습니다.':missingText?'검색어와 일치하는 문항이 없습니다. 본문 텍스트가 없는 시험지는 원본에서 확인하세요.':'검색어와 일치하는 문항이 없습니다. 본문이나 선택지의 다른 표현으로 검색해 보세요.')+'</p>');
    highlight(results,filters.question);
    pages.innerHTML=(max>1?'<span class="sub">'+(page+1)+' / '+max+'쪽</span>':'')+
      (page>0?'<button id="list-prev">이전 목록</button>':'')+(page+1<max?'<button id="list-next">다음 목록</button>':'');
    return {papers:false,prefix};
  }
  controls.onclick=guard(async e=>{
    const button=e.target.closest('button');if(!button||!model)return;
    if(button.dataset.searchView){if(filters.questionView!==button.dataset.searchView){filters.questionView=button.dataset.searchView;pageTo(0)}return}
    if(button.id==='search-selected-only'){filters.questionOnly=!filters.questionOnly;pageTo(0);return}
    if(button.id==='select-search-results'){
      remember([...filters.questionSelected,...visible.map(ref)]);redraw();return;
    }
    if(button.id==='clear-search-selection'){remember([]);filters.questionOnly=false;redraw(true);return}
  });
  printButton.onclick=guard(async()=>{
    if(!model||task||!selected.size)return;
    const hits=selectedHits();
    if(hits.length!==filters.questionSelected.length){notice('현재 찾을 수 없는 선택 문항이 있습니다. 선택을 해제하거나 원본을 복원하세요.');return}
    const work=new AbortController();task=work;sync();
    const showProgress=msg=>{if(task===work)progress.textContent=msg};
    try{showProgress('원본 PDF와 문항 영역 확인 중…');await (await import('./library-search-print.js')).printSearchQuestions(hits,filters.question,work.signal,showProgress,open)}
    catch(error){if(!work.signal.aborted)throw error}
    finally{
      if(task===work){
        showProgress('');task=null;
        if(controls.isConnected&&controls.querySelector('[data-selected-count]'))sync();
      }
    }
  });
  function checked(input){
    if(!input.hasAttribute('data-search-check'))return false;
    const hit=model.byId.get(input.dataset.searchCheck);
    if(input.checked)remember([...filters.questionSelected,ref(hit)]);
    else{
      selected.delete(hit.sameAs||hit.key);
      filters.questionSelected=[...selected.values()];
      input.nextElementSibling.textContent='선택';
    }
    if(filters.questionOnly||!input.checked&&model.duplicates&&hit.ready!=='ready')redraw();
    else sync();
    return true;
  }
  async function click(button){
    const key=button?.dataset.searchOriginal||button?.dataset.searchDetail||button?.dataset.searchCrop;if(!key)return;
    const hit=model.byId.get(key);if(!hit)return;
    if(button.hasAttribute('data-search-detail'))return detail(hit.detailDoc,hit.number);
    if(button.hasAttribute('data-search-crop')){
      const box=button.parentElement.querySelector('.search-crops'),expanded=button.getAttribute('aria-expanded')!=='true';
      button.setAttribute('aria-expanded',String(expanded));box.hidden=!expanded;
      button.textContent=expanded?'문항 원본 영역 접기':'문항 원본 영역 펼치기';
      crops.get(key)?.abort();crops.delete(key);
      if(!expanded){for(const c of box.querySelectorAll('canvas'))c.width=c.height=1;box.replaceChildren();return}
      const ctrl=new AbortController();crops.set(key,ctrl);box.textContent='원본 영역을 불러오는 중…';
      try{await (await import('./library-search-original.js')).showSearchCrop(hit,box,ctrl.signal)}
      catch(error){if(!ctrl.signal.aborted)box.textContent=error.message}
      return;
    }
    if(!hit.localFile&&!hit.doc.bankOnly&&hit.paper?.pdfHash){
      const {get}=await import('./db.js'),file=await get('files',hit.paper.pdfHash);
      if(!file||!results.isConnected){if(!file)notice('연결된 원본 PDF를 찾을 수 없습니다.');return}
      const url=URL.createObjectURL(file),panel=modal('<h2>원본 PDF</h2><p>'+esc(paperDisplayTitle(hit.titleDoc))+' · 원문 '+hit.number+'번</p><a class="btn" target="_blank" rel="noopener">공식 원본 PDF 열기</a>');
      panel.querySelector('a').href=url+(hit.crop?.regions?.length?'#page='+hit.crop.regions[0].page:'');
      document.querySelector('#modal').addEventListener('close',()=>URL.revokeObjectURL(url),{once:true});return;
    }
    const id=hit.doc.bankOnly?await (await import('./official-bank.js')).registerBankPaper(hit.paper):hit.doc.id;
    if(results.isConnected)return open(id,null,hit.number);
  }
  function hide(){releaseCrops();task?.abort();task=null;progress.textContent='';dock.hidden=true;model=null;if(!controls.hidden){controls.hidden=true;controls.replaceChildren()}}
  return {render,click,checked,hide};
}
