import {icon} from './interface.js';
import {loadGroups,pairKey,related,examSet} from './recall-relations.js';

// Nothing in the unrevealed markup, including accessible labels, depends
// on the answer, the number of matching errors or the comparison group.
export async function offerComparison(ctx,item){
  const panel=ctx.main.querySelector('.rc-solution'),line=panel?.querySelector('.rc-cite');
  if(!line||item.kind!=='ox'||ctx.index.stored.get(item.id)?.hold)return;
  const groups=await loadGroups().catch(()=>null);
  if(!groups||!groups.has(pairKey(item))||!line.isConnected)return;
  // The fast home shortcut resolved only enrolled sources. Defer scanning
  // the remaining exams until the user actually asks to compare them.
  if(!ctx.partial&&!related(item,ctx.library,ctx.index.stored,groups).length)return;
  const button=document.createElement('button');
  button.type='button';button.dataset.act='similar';button.dataset.id=item.id;
  button.innerHTML='유사 선지 비교'+icon('chevron',14);
  line.append(button);
}

export async function offerExam(ctx,v,ids){
  const footer=ctx.footer.firstElementChild;
  if(!footer||v.group!=='missed'||v.review!=='stable'||!ids.length)return;
  const groups=await loadGroups().catch(()=>null);
  if(!groups||!footer.isConnected)return;
  const queue=examSet(ids,ctx.library,ctx.index.stored,groups);
  if(!queue.length)return;
  const button=document.createElement('button');
  button.type='button';button.dataset.act='exam';button.className='rc-try';
  button.innerHTML='다른 연도 기출로 확인 <b>'+queue.length+'문항</b>'+icon('chevron',15);
  footer.prepend(button);
}
