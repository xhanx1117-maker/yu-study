import {reviewedCues} from './recall-cues.js';
import {linkedTitles} from './recall-linked-ranges.js';
import {contextEdits} from './recall-context-data.js';
import {cueKey,reviewKey} from './recall-review.js';
export {cueKey};

const unquote=s=>s.normalize('NFC').replace(/[｢｣「」『』‘’“”]/gu,'').trim();
// Allow wrapping inside the heading, but keep the boundary after its particle.
// Neither 결산서 nor 결산이월 explicitly names 결산 as the subject.
function repeatsSubject(text,heading){
  const topic=unquote(heading).replace(/\s+/gu,'');
  if(!topic)return false;
  let lead='';
  for(const word of unquote(text).split(/\s+/u)){
    lead+=word;
    if(lead.length<=topic.length)continue;
    if(!lead.startsWith(topic))return false;
    const tail=lead.slice(topic.length);
    // After a final consonant, 란 in 결산란 cannot be the particle 이란.
    if(/[가-힣]$/u.test(topic)){
      const finalConsonant=(topic.charCodeAt(topic.length-1)-0xAC00)%28;
      return (finalConsonant?/^(?:은|이|이란)$/u:/^(?:는|가|란)$/u).test(tail);
    }
    return /^(?:은|는|이|가|이란|란)$/u.test(tail);
  }
  return lead===topic;
}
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
    repeatsSubject(text,heading)?'':heading);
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
