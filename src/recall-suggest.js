import {icon} from './interface.js';
import {loadGroups,pairKey,related,examSet} from './recall-relations.js';

// Two recent misses can motivate comparison, but never prove *why*
// someone was wrong. Require both specific reviewed prompts.
export function contrastId(recent,observed,library,stored,groups){
  if(observed.size<2)return;
  for(const id of recent){
    if(!observed.has(id))continue;
    const item=library.get(id);
    if(item&&related(item,library,stored,groups).some(link=>observed.has(link.other.id)))return id;
  }
}
export function stableExamples(ctx,subject,recent){
  const misses=new Set(recent),ids=[];
  for(const id of ctx.index.stable||[]){
    const item=ctx.library.get(id);
    if(item?.kind==='ox'&&!misses.has(id)&&(!subject||item.subject===subject))ids.push(id);
    if(ids.length===40)break;
  }
  return ids;
}
export async function offerPracticeChecks(ctx,v,recent,observed){
  const host=ctx.main.querySelector('.rc-practice');
  if(!host||ctx.partial)return;
  const recovered=stableExamples(ctx,v.subject,recent);
  if(!recovered.length&&observed.size<2)return;
  const groups=await loadGroups().catch(()=>null);
  if(!groups||!host.isConnected)return;
  const add=(action,name,detail)=>{
    const b=document.createElement('button');
    b.type='button';b.dataset.act=action;
    b.innerHTML='<span><b>'+name+'</b><small>'+detail+'</small></span><span>'+icon('chevron',16)+'</span>';
    host.append(b);
  };
  if(contrastId(recent,observed,ctx.library,ctx.index.stored,groups))
    add('compare-recent','헷갈린 선지 비교','두 선지 모두 최근 오답·△인 비교 묶음');
  if(recovered.length&&examSet(recovered,ctx.library,ctx.index.stored,groups).length)
    add('verify-recall','다른 연도 기출로 확인','안정된 카드와 연결된 다른 시험의 원문 풀기');
}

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
