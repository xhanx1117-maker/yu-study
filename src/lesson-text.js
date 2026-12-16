import {esc} from './ui.js';
import {practicePrompt} from './practice-paper.js';

// New lessons put the goal on a final line of the caption. Legacy titles stay intact.
export function lessonCaption(caption=''){
  const match=/(?:^|\r?\n)목표 (\d+분(?: \d+초)?|\d+초)$/u.exec(caption);
  return match?{note:caption.slice(0,match.index),goal:match[1]}:{note:caption,goal:''};
}

export function markedPrompt(text,ranges=[]){
  let html='',offset=0;
  for(const [from,to] of ranges){
    html+=esc(text.slice(offset,from))+'<u>'+esc(text.slice(from,to))+'</u>';
    offset=to;
  }
  return html+esc(text.slice(offset));
}

// An inline option can be an insertion point, a word or several sentences.
// Reuse an underline only when its exact text follows the matching marker.
export function optionHtml(q,value,marker){
  if(!q.inline)return esc(value);
  if(value.trim()===marker)return '본문 표시 위치';
  if(!q.underlines?.length)return esc(value);
  const raw=practicePrompt(q),index=q.prompt.indexOf(marker);
  if(index<0)return esc(value);
  const start=raw.length-q.prompt.length+index+marker.length;
  const at=start+raw.slice(start).match(/^\s*/u)[0].length;
  if(!raw.startsWith(value,at))return esc(value);
  return markedPrompt(value,q.underlines.filter(([a,b])=>a>=at&&b<=at+value.length).map(([a,b])=>[a-at,b-at]));
}
