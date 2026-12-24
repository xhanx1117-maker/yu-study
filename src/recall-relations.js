import {reviewKey} from './recall-review.js';
import {promptParts} from './recall-prompt.js';
import {samePaper} from './recall-model.js';

// Both statements must still have the reviewed question context, rationale
// and verdict. Topic numbers, approximate matches and a shared PDF page are
// never sufficient grounds to assert that two options test the same point.
export function pairKey(item){
  if(item?.kind==='ox'&&item.front===item.statement&&item.reason&&item.id?.startsWith('ox-'))
    return reviewKey(item,promptParts(item).text);
}
export function groupIndex(groups){
  const links=new Map();
  for(const [title,keys]of groups){
    const members=keys.split(' ');
    if(!title||members.length<2||new Set(members).size!==members.length)continue;
    for(const key of members){
      if(!links.has(key))links.set(key,[]);
      links.get(key).push({title,members});
    }
  }
  return links;
}
const plain=s=>s.normalize('NFC').replace(/[^\p{L}\p{N}]/gu,'');
const year=item=>item.source?.match(/(?:^|\D)((?:19|20)\d{2})(?!\d)/u)?.[1]||'';
const sources=item=>item.choices?.length?item.choices:[item];
const otherYear=(a,b)=>!!year(a)&&!!year(b)&&!sources(a).some(s=>sources(b).some(t=>year(s)===year(t)));
const hide=(stored,id)=>stored.get(id)?.hold;
// Library entries are replaced when their source changes. Cache only
// derived strings for the lifetime of that particular projection.
const shapes=new WeakMap();
function shape(item){
  let value=shapes.get(item);
  if(!value){
    value={key:pairKey(item),raw:plain(item.statement),shown:plain(promptParts(item).text)};
    shapes.set(item,value);
  }
  return value;
}
const byPrefix=new WeakMap();
function candidates(library){
  let index=byPrefix.get(library);
  if(index)return index;
  index=new Map();
  for(const item of library.values())if(item.kind==='ox'){
    const key=item.id.slice(3,19);
    index.set(key,index.has(key)?null:item);
  }
  byPrefix.set(library,index);
  return index;
}

export function related(item,library,stored,groups,{exam=false}={}){
  const key=pairKey(item),out=[],seen=new Set();
  if(!key||!groups.has(key)||hide(stored,item.id))return out;
  const index=candidates(library),current=shape(item);
  const same=new Set(sources(item).map(s=>samePaper(s.ref)));
  for(const {title,members}of groups.get(key))for(const member of members){
    if(member===key||seen.has(member))continue;
    const other=index.get(member.slice(0,16));
    if(!other||other.id===item.id||other.subject!==item.subject||hide(stored,other.id))continue;
    const target=shape(other);
    if(member!==target.key||current.raw===target.raw||current.shown===target.shown)continue;
    const different=otherYear(item,other);
    if(exam&&(!different||sources(other).some(s=>same.has(samePaper(s.ref)))))continue;
    const score=Number(other.verdict!==item.verdict)*8+Number(different)*4+
      Number(/9급/u.test(other.source))*2+Number(!stored.has(other.id)||!!stored.get(other.id).removed);
    seen.add(member);
    out.push({title,item,other,score});
  }
  return out.sort((a,b)=>b.score-a.score||year(b.other).localeCompare(year(a.other)));
}

// Prefer entirely new papers. If both sides have already recovered, one
// can still test the other. Never test the reverse pair or a sibling
// option from a question already used, including alternate booklets.
export function examSet(ids,library,stored,groups){
  const queue=[],deferred=[],reserved=new Set(),used=new Set(),tested=new Set();
  const items=[...new Set(ids)].map(id=>library.get(id)).filter(x=>x?.kind==='ox');
  const occupy=(item,set)=>{for(const x of sources(item))set.add(samePaper(x.ref))};
  const free=(item,set)=>!sources(item).some(x=>set.has(samePaper(x.ref)));
  for(const item of items)occupy(item,reserved);
  function take(link){
    occupy(link.item,used);
    occupy(link.other,used);
    occupy(link.other,tested);
    queue.push(link);
  }
  for(const item of items){
    const options=related(item,library,stored,groups,{exam:true});
    const link=options.find(({other})=>free(other,reserved)&&free(other,used));
    if(link)take(link);
    else if(options.length)deferred.push(options);
  }
  for(const options of deferred){
    if(!free(options[0].item,tested))continue;
    const link=options.find(({other})=>free(other,used));
    if(link)take(link);
  }
  return queue;
}

let ready;
export function loadGroups(){
  return ready??=import('./recall-pairs.js').then(({groups})=>groupIndex(groups)).catch(error=>{
    ready=undefined;throw error;
  });
}
