import {median,usableTime} from './pace-model.js';

// An observation of this particular sitting, not an estimate of time saved.
// Timings must agree with the saved answer. Do not compare two subjects.
export function longAnswers(rows){
  const slow=new Map();
  for(const subject of ['국어','영어']){
    const timed=rows.filter(r=>r.subject===subject&&r.timing?.quality==='focus'&&usableTime(r.timing));
    if(timed.length<8)continue;
    const base=median(timed.map(r=>r.timing.seconds));
    for(const r of timed){
      if(r.timing.seconds>=Math.max(base+20,base*1.6))
        slow.set(r.id,{base,seconds:r.timing.seconds});
    }
  }
  return slow;
}

export const reasonNames={guess:'찍었음',pair:'두 선지 고민'};
export function reviewOrder(rows,archive,subject,history=new Map()){
  const reflections=new Map((archive.answerReflections||[]).map(r=>[r.id,r]));
  const slow=longAnswers(rows);
  const priority=r=>history.get(r.id)==='repeat'?-1:r.wrong?
    reflections.get(r.id)?.sure?0:r.doubt?2:1:reflections.get(r.id)?.reason==='guess'?2:r.doubt?3:reflections.get(r.id)?.reason?4:5;
  return rows.filter(r=>r.subject===subject&&(r.wrong||r.doubt||reflections.get(r.id)?.reason||slow.has(r.id))&&history.get(r.id)!=='recovered')
    .sort((a,b)=>priority(a)-priority(b)||a.serial-b.serial);
}
