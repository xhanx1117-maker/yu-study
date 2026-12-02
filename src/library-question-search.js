import {searchKey} from './search.js';
import {tagIndex} from './topic-model.js';

export async function libraryQuestionMatches(documents,state,resources,query,themeIds,active,load){
  const needle=searchKey(query.trim()),wanted=new Set(themeIds),matches=new Map();
  const byDoc=new Map(),tags=tagIndex(state);
  for(const q of state.questions||[]){
    if(!byDoc.has(q.doc))byDoc.set(q.doc,new Map());
    byDoc.get(q.doc).set(q.number,q);
  }
  for(const d of documents){
    if(!active())return;
    const p=resources.paperFor(d),local=byDoc.get(d.id)||new Map(),detected=d.detected||{};
    const official=p?await load(p):[];
    const bank=new Map(official.map(q=>[q.number,q]));
    const numbers=new Set([...bank.keys(),...local.keys(),...Object.keys(detected).map(Number)]);
    const found=[];
    for(const n of numbers){
      if(!Number.isInteger(n)||n<1)continue;
      const q=bank.get(n),stored=local.get(n),tag=q&&tags(p,q);
      if(wanted.size&&![tag?.theme,...(tag?.secondary||[]),stored?.theme,...(stored?.secondary||[])].some(id=>wanted.has(id)))continue;
      if(needle&&![q?.text,stored?.text,detected[n]?.text].some(t=>t&&searchKey(t).includes(needle)))continue;
      found.push(n);
    }
    if(found.length)matches.set(d.id,found.sort((a,b)=>a-b));
  }
  return matches;
}
