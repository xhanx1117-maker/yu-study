import {reviewedInk} from './recall-ink-data.js';
import {linkedRanges} from './recall-linked-ranges.js';
import {reviewKey} from './recall-review.js';
import {esc} from './ui.js';

// Call only on the answer side. A mark describes an error in the option,
// independently of whether the learner answered O, X, △ or simply revealed it.
export function errorInk(item,text){
  if(item.kind!=='ox'||item.verdict!=='X'||!item.id?.startsWith('ox-')||
     !item.reason||item.statement!==item.front)return;
  const key=reviewKey(item,text);
  const data=reviewedInk.get(key);
  if(data)return markedInk(text,...data);
  const ranges=linkedRanges.get(key);
  if(ranges)return markedInk(text,ranges,item.reason);
}

export function markedInk(text,ranges,fix){
  if(!ranges.length||ranges.length%2||!fix.trim())return;
  let last=0,html='';
  for(let i=0;i<ranges.length;i+=2){
    const a=ranges[i],b=ranges[i+1];
    if(!Number.isInteger(a)||!Number.isInteger(b)||a<last||b<=a||b>text.length||!text.slice(a,b).trim())return;
    html+=esc(text.slice(last,a))+'<mark class="rc-error">'+esc(text.slice(a,b))+'</mark>';
    last=b;
  }
  return {html:html+esc(text.slice(last)),fix,ranges};
}

// The card sometimes supplies a missing subject or rephrases the stem.
// Highlights in a reader must land on the unmodified exam option. Only
// unchanged text can cross that boundary. Never guess between occurrences.
export function originalInk(item,text){
  const ink=errorInk(item,text);
  if(!ink)return;
  const raw=item.statement;
  if(text===raw)return ink;
  let left=0,right=0;
  while(left<raw.length&&raw[left]===text[left])left++;
  while(right<raw.length&&raw.at(-1-right)===text.at(-1-right))right++;
  let end=0;
  const ranges=[];
  for(let i=0;i<ink.ranges.length;i+=2){
    const a=ink.ranges[i],b=ink.ranges[i+1],word=text.slice(a,b);
    let from;
    if(b<=left&&a<text.length-right)from=a;
    else if(a>=text.length-right&&b>left)from=a+raw.length-text.length;
    else if(raw.indexOf(word)===raw.lastIndexOf(word))from=raw.indexOf(word);
    if(from==null||from<end||raw.slice(from,from+word.length)!==word)return;
    end=from+word.length;
    ranges.push(from,end);
  }
  return markedInk(raw,ranges,ink.fix);
}
