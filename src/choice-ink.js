import {alignInk,exactRanges,combinationFix} from './choice-ink-model.js';
import {choiceKey} from './choice-review.js';
import {screenText} from './explanation-presentation.js';
import {markScan} from './choice-scan.js';
import {optionIdentity} from './option-guides.js';
import {resourcesFor} from './resource-store.js';
import {originalInk} from './recall-ink.js';
import {promptParts} from './recall-prompt.js';
import {fingerprint} from './ox-fingerprint.js';

export async function linkedInk(option){
  const item={...option,kind:'ox',front:option.statement,id:await fingerprint(option)};
  const ink=originalInk(item,promptParts(item).text);
  if(ink)return {...ink,text:item.statement,number:item.ref.option,reason:item.reason};
}

function emphasize(node,ink,signal,style='read-error'){
  const ranges=alignInk(ink.text,ink.ranges,node.textContent);
  if(!ranges)return false;
  const it=document.createTreeWalker(node,NodeFilter.SHOW_TEXT);
  const pieces=[];
  let offset=0,child;
  while((child=it.nextNode())){
    const str=child.data,end=offset+str.length;
    let pos=0;
    const parts=[];
    for(let i=0;i<ranges.length;i+=2){
      const start=Math.max(offset,ranges[i])-offset,last=Math.min(end,ranges[i+1])-offset;
      if(start>=last)continue;
      if(pos<start)parts.push(document.createTextNode(str.slice(pos,start)));
      const mark=document.createElement('mark');
      mark.className=style;mark.textContent=str.slice(start,last);
      parts.push(mark);pos=last;
    }
    if(parts.length){
      if(pos<str.length)parts.push(document.createTextNode(str.slice(pos)));
      pieces.push([child,parts]);
    }
    offset=end;
  }
  for(const [old,parts]of pieces)old.replaceWith(...parts);
  signal.addEventListener('abort',()=>{
    for(const [old,parts]of pieces){
      parts[0].replaceWith(old);
      for(const extra of parts.slice(1))extra.remove();
    }
  },{once:true});
  return !!pieces.length;
}

export function paintChoice(li,partner,ink,signal){
  if(signal.aborted||!li.isConnected||!partner?.isConnected||!ink||
    partner.getAttribute('aria-pressed')!=='true'||!li.querySelector('[data-verdict="X"]'))return;
  const node=partner.matches('li')?partner:partner.querySelector(':scope > span');
  const body=li.querySelector('.option-content>p button>span');
  if(!node||!body||+li.dataset.option!==ink.number||Number(partner.dataset.pair??partner.value)!==ink.number||
     compact(body.textContent)!==compact(screenText(ink.reason))||!emphasize(node,ink,signal))return;
  return addFix(li,signal,'바로잡기',ink.fix);
}
function addFix(li,signal,heading,body){
  const line=document.createElement('div');
  line.className='read-fix';
  const label=document.createElement('strong'),fix=document.createElement('mark');
  label.textContent=heading;fix.textContent=body;
  line.append(label,fix);
  li.querySelector('.option-content').append(line);
  signal.addEventListener('abort',()=>line.remove(),{once:true});
  return line;
}

// Non-card questions include reversed stems and combinations. Check the
// original file, slot, explanation order, verdict and actual visible text.
// The data contains no copied exam passages, only reviewed placements.
const compact=s=>s.replace(/\s+/gu,'');
const encoder=new TextEncoder();
async function stamp(text){
  const bytes=await crypto.subtle.digest('SHA-256',encoder.encode(text));
  return Array.from(new Uint8Array(bytes,0,16),v=>v.toString(16).padStart(2,'0')).join('');
}
export async function paintExamChoice(li,partner,source,signal,expose){
  const {row,archive}=source,number=Number(li.dataset.option),note=row.notes[0];
  const node=partner.matches('li')?partner:partner.querySelector(':scope > span');
  const body=li.querySelector('.option-content>p button>span');
  const scan=!!partner.closest('.scan-choices');
  if(!body||(!scan&&!node?.textContent.trim())||note.options?.[number-1]?.ox!=='X')return;
  const keys=choiceKey(row);
  if(!keys.length)return;
  const text=scan?null:compact(node.textContent),reason=compact(body.textContent);
  if(number!==Number(partner.dataset.pair??partner.value)||
     compact(screenText(note.options[number-1].reason))!==reason)return;
  source.key??=resourcesFor(archive).then(resources=>optionIdentity(row,note,resources));
  const [key,{default:index},fingerprint,proof]=await Promise.all([
    source.key,import('./choice-ink-index.js'),scan?null:stamp(text),stamp(reason)
  ]);
  const entry=key&&index[key+number];
  if(!entry||entry[0]!==fingerprint||signal.aborted||!li.isConnected||!partner.isConnected||
      partner.getAttribute('aria-pressed')!=='true'||!li.querySelector('[data-verdict="X"]')||
      !body.isConnected||compact(body.textContent)!==reason)return;
  const [,ranges,basis,expected,answer]=entry;
  if(scan){
    if(!partner.closest('.scan-choices')||+partner.dataset.pair!==number||
        proof!==expected||!exactRanges(reason,basis)||!basis.length)return;
    markScan(partner,row,ranges,answer,signal,expose);
    return emphasize(body,{text:reason,ranges:basis},signal,'read-basis');
  }
  if(!node.isConnected||compact(node.textContent)!==text)return;
  if(!exactRanges(text,ranges))return;
  if(Array.isArray(basis)){
    if(proof!==expected||!basis.length||!exactRanges(reason,basis))return;
    if(ranges.length&&!emphasize(node,{text,ranges},signal))return;
    return emphasize(body,{text:reason,ranges:basis},signal,'read-basis');
  }
  // Set membership and position errors belong to the answer combination.
  // They never label all of its component statements as false.
  if(keys.length!==1||keys[0]!==answer||number===answer)return;
  const fix=combinationFix(text,ranges,basis,expected);
  if(!fix||ranges.length&&!emphasize(node,{text,ranges},signal))return;
  return addFix(li,signal,...fix);
}
