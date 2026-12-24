import {reviewedInk} from './recall-ink-data.js';
import {reviewKey} from './recall-review.js';
import {esc} from './ui.js';

// Call only on the answer side. A mark describes an error in the option,
// independently of whether the learner answered O, X, △ or simply revealed it.
export function errorInk(item,text){
  if(item.kind!=='ox'||item.verdict!=='X'||!item.id?.startsWith('ox-')||
     !item.reason||item.statement!==item.front)return;
  const data=reviewedInk.get(reviewKey(item,text));
  if(!data)return;
  const [ranges,fix]=data;
  if(!ranges.length||ranges.length%2||!fix.trim())return;
  let last=0,html='';
  for(let i=0;i<ranges.length;i+=2){
    const a=ranges[i],b=ranges[i+1];
    if(!Number.isInteger(a)||!Number.isInteger(b)||a<last||b<=a||b>text.length||!text.slice(a,b).trim())return;
    html+=esc(text.slice(last,a))+'<mark class="rc-error">'+esc(text.slice(a,b))+'</mark>';
    last=b;
  }
  return {html:html+esc(text.slice(last)),fix};
}
