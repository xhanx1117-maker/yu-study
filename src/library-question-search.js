import {searchKey} from './search.js';

export async function libraryQuestionMatches(documents,state,resources,query,active,loadBook,loadRegions){
  const needle=searchKey(query.trim()),matches=new Map(),byDoc=new Map();
  for(const q of state.questions||[]){
    if(!byDoc.has(q.doc))byDoc.set(q.doc,new Map());
    byDoc.get(q.doc).set(q.number,q);
  }
  for(const d of documents){
    if(!active())return;
    const p=resources.paperFor(d),local=byDoc.get(d.id)||new Map();
    const [official,external]=p||d.externalRegions
      ?await Promise.all([p?loadBook(p):[],d.externalRegions?loadRegions(d):null])
      :[[],null];
    if(!active())return;
    const detected=external?{...external,...d.detected}:d.detected||{};
    const bank=new Map(official.map(q=>[q.number,q]));
    const numbers=new Set([...bank.keys(),...local.keys(),...Object.keys(detected).map(Number)]);
    const found=[];
    for(const n of numbers){
      if(!Number.isInteger(n)||n<1)continue;
      const q=bank.get(n),stored=local.get(n);
      if(needle&&![q?.text,stored?.text,detected[n]?.text].some(t=>t&&searchKey(t).includes(needle)))continue;
      found.push(n);
    }
    if(found.length)matches.set(d.id,found.sort((a,b)=>a-b));
  }
  return matches;
}
