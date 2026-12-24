import {reviewedCues} from './recall-cues.js';

// A statement can be shared by several papers, each with a different stem.
// Keep this display lookup independent of the persistent card/schedule ID.
export function cueKey({heading='',id}){
  const topic=heading.normalize('NFC').replace(/\s+/gu,'');
  let h=2166136261;
  for(let i=0;i<topic.length;i++)h=Math.imul(h^topic.charCodeAt(i),16777619);
  return id.slice(3,19)+(h>>>0).toString(16).padStart(8,'0');
}

const compact=s=>s.normalize('NFC').replace(/[\s｢｣「」『』‘’]/gu,'');
export function promptParts(item){
  const text=item.front??item.statement??'';
  if(item.kind!=='ox')return {text};
  const {heading='',context=''}=item;
  const cue=item.id?.startsWith('ox-')&&reviewedCues.get(cueKey(item));
  // Expand only a checked initial phrase. In particular, never synthesize
  // the subject from a guide page, a multiple-choice answer, or a rationale.
  if(cue?.text&&(!cue.from||text.startsWith(cue.from))){
    return {text:cue.text+(cue.from?text.slice(cue.from.length):' '+text),edited:true,
      context:context||(cue.label?heading:''),label:cue.label};
  }
  if(cue?.label)return {text,context:context||heading,label:cue.label};
  const title=cue?.title||(!heading||heading==='사례'||heading===item.subject||
    compact(text).includes(compact(heading))?'':heading);
  return {text,title,context,framing:!!cue?.title||title.length>42};
}

export function masked(item,parts=promptParts(item)){
  return item.kind==='cloze'?parts.text.replace(/\[\[[^\[\]\n]+\]\]/gu,'(　　)'):parts.text;
}
