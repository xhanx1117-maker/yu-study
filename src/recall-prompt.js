import {reviewedCues} from './recall-cues.js';
import {linkedTitles} from './recall-linked-ranges.js';
import {contextEdits} from './recall-context-data.js';
import {cueKey,reviewKey} from './recall-review.js';
export {cueKey};

const compact=s=>s.normalize('NFC').replace(/[\s｢｣「」『』‘’]/gu,'');
function basePrompt(item){
  const text=item.front??item.statement??'';
  if(item.kind!=='ox')return {text};
  const {heading='',context=''}=item;
  const key=item.id?.startsWith('ox-')&&cueKey(item);
  const cue=reviewedCues.get(key),shortTitle=linkedTitles.get(key);
  // Expand only a checked initial phrase. In particular, never synthesize
  // the subject from a guide page, a multiple-choice answer, or a rationale.
  if(cue?.text&&(!cue.from||text.startsWith(cue.from))){
    return {text:cue.text+(cue.from?text.slice(cue.from.length):' '+text),edited:true,
      context:context||(cue.label?heading:''),label:cue.label};
  }
  if(cue?.label)return {text,context:context||heading,label:cue.label};
  const title=cue?.title||shortTitle||(!heading||heading==='사례'||heading===item.subject||
    compact(text).includes(compact(heading))?'':heading);
  return {text,title,context,framing:!!cue?.title||title.length>42};
}

export function promptParts(item){
  const parts=basePrompt(item);
  if(item.kind!=='ox'||!item.id?.startsWith('ox-')||item.front!=null&&item.front!==item.statement)return parts;
  const edit=contextEdits.get(reviewKey(item,parts.text));
  if(!edit)return parts;
  const [start,length,insert,omitTitle]=edit;
  const text=parts.text.slice(0,start)+insert+parts.text.slice(start+length);
  return {...parts,text,edited:true,...(omitTitle?{title:'',framing:false}:{})};
}

export function masked(item,parts=promptParts(item)){
  return item.kind==='cloze'?parts.text.replace(/\[\[[^\[\]\n]+\]\]/gu,'(　　)'):parts.text;
}
