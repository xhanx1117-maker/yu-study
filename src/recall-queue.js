import {samePaper,isDue,live,misses,latestMiss,recovered,uncertainPick,spaced,todayPlan} from './recall-model.js';
import {scopeTopics,matchesEntry,searchText} from './recall-source.js';

export function recallIndex(deck,library,subjects){
  const stored=new Map(),topics=new Map(),all=[];
  const available=c=>subjects.includes(c.subject)&&library.has(c.id);
  const held=[],missed=[],difficult=[],stable=[],mine=[],suggest=[],pilots=[];
  for(const c of deck.cards){
    if(c.removed||!subjects.includes(c.subject))continue;
    stored.set(c.id,c);
    if(!live(c)||!available(c))held.push(c.id);
    else{
      mine.push(c.id);
      const last=c.log.at(-1);
      const unsure=last?.[1]===2||last?.[2]===uncertainPick;
      if(unsure)difficult.push(c.id);
      if(misses(c)>=2){
        if(!recovered(c))missed.push(c.id);
        else if(!unsure)stable.push(c.id);
      }
    }
  }
  const score=id=>library.get(id)?.priority||0;
  for(const [id,item]of library){
    if(!subjects.includes(item.subject))continue;
    const c=stored.get(id);
    if(c&&!live(c))continue;
    all.push(id);
    if(!c&&item.priority)suggest.push(id);
    if(id.startsWith('note-'))pilots.push(id);
    for(const t of scopeTopics(item)){
      if(!topics.has(t))topics.set(t,[]);
      topics.get(t).push(id);
    }
  }
  suggest.sort((a,b)=>score(b)-score(a));
  mine.sort((a,b)=>stored.get(b).created-stored.get(a).created);
  const newest=(a,b)=>stored.get(b).log.at(-1)[0]-stored.get(a).log.at(-1)[0];
  difficult.sort(newest);stable.sort(newest);
  missed.sort((a,b)=>Number(latestMiss(stored.get(b)))-Number(latestMiss(stored.get(a)))||newest(a,b)||
    misses(stored.get(b))-misses(stored.get(a)));
  return {all,topics,stored,held,missed,difficult,stable,mine,suggest,pilots,available};
}
// The same card can be both a repeat miss and newly uncertain. Count it
// once in the home shortcut. Stable cards are a separate, opt-in history.
export function reviewGroups(index,subject=''){
  const select=key=>index[key].filter(id=>!subject||index.stored.get(id).subject===subject);
  const missed=select('missed'),difficult=select('difficult'),stable=select('stable');
  return {total:new Set([...missed,...difficult]).size,first:!missed.length&&difficult.length?'difficult':'missed',
    options:{missed:'반복 오답 '+missed.length,difficult:'어려움·△ '+difficult.length,stable:'안정된 카드 '+stable.length}};
}
export function listView(group,subject='',topics=[]){
  return {page:'list',group,subject,topics,query:'',kind:'',status:'',checked:new Set(),limit:50,review:'missed',mode:'preview'};
}
// One choice can be filed under both the concept and its application.
export const topicIds=(index,topics)=>[...new Set([...topics].flatMap(key=>index.topics.get(key)||[]))];
export function filtered(ctx,v){
  const {index,library}=ctx;
  const base=v.group==='topics'?topicIds(index,v.topics):index[v.group==='missed'?v.review:v.group];
  const query=searchText(v.query);
  return base.filter(id=>{
    const c=index.stored.get(id),item=library.get(id),data=item||c;
    return data&&(!v.subject||data.subject===v.subject)&&(!v.kind||data.kind===v.kind)&&
      (!v.status||(v.status==='mine'?!!c:!c))&&(!query||item&&matchesEntry(item,query));
  });
}
const wrong=(c,entry)=>(misses(c)>0||entry.priority>=3)&&!recovered(c);
export function studyChoices(ctx,ids,now=Date.now()){
  const {index,library}=ctx;
  const due=[],missed=[],fresh=[];
  let ox=0,short=0,cloze=0;
  for(const id of ids){
    const c=index.stored.get(id),item=library.get(id);
    if(!item||c?.hold)continue;
    if(!c)fresh.push(id);
    if(isDue(c,now))due.push(id);
    if(wrong(c,item))missed.push(id);
    if(item.kind==='ox')ox++;else if(item.kind==='short')short++;else cloze++;
  }
  return {due,missed,fresh,ox,short,cloze};
}
export function queueIds(ctx,mode,ids,subject,now=Date.now()){
  const {index,library,deck}=ctx;
  const group=id=>samePaper(library.get(id)?.ref);
  if(mode==='today'){
    const plan=todayPlan(deck,now,index.available);
    const chosen=rows=>rows.filter(c=>!subject||subject===c.subject).map(c=>c.id);
    const due=spaced(chosen(plan.due),group);
    return [...due,...spaced(chosen(plan.fresh),group,group(due.at(-1)))];
  }
  const batch=ids.filter(id=>library.has(id)&&!index.stored.get(id)?.hold);
  const list=['due','missed'].includes(mode)?studyChoices(ctx,batch,now)[mode]:batch;
  return spaced(list,group,'',mode==='random');
}

export function remaining(run,ctx,now=Date.now()){
  if(!run)return [];
  const {index}=ctx;
  const ids=run.ids.slice(run.at).filter(id=>{
    const c=index.stored.get(id);
    return live(c)&&index.available(c);
  });
  if(run.mode==='today'){
    const plan=new Set(queueIds(ctx,'today',[],run.subject,now));
    return ids.filter(id=>plan.has(id));
  }
  return ids;
}

// A preview is local to this window. Unanswered prompts, short answers and
// clozes have no binary grade. Never count them as correct by default.
export function previewScore(run,library){
  const wrong=[],unsure=[];
  let answered=0,skipped=0;
  for(const id of run.ids){
    const item=library.get(id);
    if(item?.kind!=='ox')continue;
    const pick=run.responses.get(id);
    if(!pick){skipped++;continue}
    if(pick===uncertainPick){unsure.push(id);continue}
    answered++;
    if(pick!==item.verdict)wrong.push(id);
  }
  return {wrong,unsure,answered,skipped};
}
