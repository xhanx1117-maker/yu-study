import {openInk} from './ink-store.js';
import {inkWorkspace} from './ink-workspace.js';
import {originalTiles} from './ink-original.js';

// Practice strokes follow the run + source PDF + original question. Two
// questions cut from one page, or two runs of one theme, are independent.
export async function topicInk(problem,row,draft,session,signal,actions){
  const {doc,number}=row;
  const [{tiles,size},store]=await Promise.all([
    originalTiles(row,session,signal),
    openInk(draft.token,doc.hash,number,actions.failed)
  ]);
  signal.throwIfAborted();
  const wrap=document.createElement('div'),view=document.createElement('div'),paper=document.createElement('div');
  wrap.className='tp-ink-wrap';view.className='tp-ink-view';paper.className='tp-ink-paper';
  view.setAttribute('aria-label',number+'번 원문 필기');
  paper.append(...tiles.map(t=>t.host));
  view.append(paper);wrap.append(view);problem.replaceChildren(wrap);
  const workspace=inkWorkspace(view,paper,signal,{
    store,hit:t=>t.choice?actions.choose(t.choice):actions.flag(),marks:()=>({[number]:actions.current()}),
    graded:()=>false,locked:()=>signal.aborted||!!store.error||actions.locked(),edited:actions.edited
  });
  workspace.show(tiles,number);
  const hint=document.createElement('div');
  hint.className='tp-ink-hint';
  hint.textContent=size?'선지번호를 누르면 답 선택 · 문제번호를 누르면 △':'번호 위치를 확인하기 어려워요. 답은 답안판에서 선택해 주세요.';
  wrap.append(hint);
  return {size,refresh:workspace.refresh,flush:store.flush,busy:workspace.busy};
}
