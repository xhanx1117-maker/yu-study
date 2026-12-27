// Native time is foreground activity, not reading time. Never make a mark
// interval into proof of a slow answer, even on an otherwise timed paper.
export const validPace=(value,total)=>value===undefined||(
  value?.v===1&&Number.isSafeInteger(value.seconds)&&value.seconds>=0&&value.seconds<=86400&&
  value.items&&typeof value.items==='object'&&!Array.isArray(value.items)&&
  Object.entries(value.items).every(([k,m])=>String(+k)===k&&Number.isInteger(+k)&&+k>=1&&+k<=total&&m&&
    Number.isSafeInteger(m.seconds)&&m.seconds>=0&&m.seconds<=7200&&
    ['focus','estimate','low'].includes(m.quality)&&typeof m.doubt==='boolean'&&
    (m.assisted===undefined||typeof m.assisted==='boolean')&&
    (m.choice===undefined||Number.isInteger(m.choice)&&m.choice>=0&&m.choice<=5)));
export function remapPace(clock,positions){
  if(!clock)return;
  const items={};
  positions.forEach((position,i)=>{const item=clock.items[position+1];if(item)items[i+1]=item});
  return {...clock,items};
}
// The native board owns a whole paper or one position in a long topic set.
// Round-tripping a single position avoids sending thousands of accumulated samples.
export function paceWindow(pace,n){
  if(!pace||!n)return pace;
  return {...pace,items:pace.items[n]?{[n]:pace.items[n]}:{}};
}
export function mergeClock(old,next,total,marks,n){
  if(!next||!validPace(next,total)||next.seconds<(old?.seconds||0))throw Error('풀이 시간의 회차를 다시 확인해 주세요.');
  const items={...old?.items};
  for(const [k,v] of Object.entries(next.items)){
    if(n&&+k!==n||v.seconds<(items[k]?.seconds||0))throw Error('문항별 시간의 순서가 맞지 않아요.');
    const m=marks[k];
    items[k]={seconds:v.seconds,quality:v.quality,doubt:!!m?.doubt,choice:m?.choice||0,
      ...(v.assisted||items[k]?.assisted?{assisted:true}:{})};
  }
  return {v:1,seconds:next.seconds,items};
}
export const usableTime=m=>m&&['focus','estimate'].includes(m.quality)&&!m.assisted&&
  (m.choice===undefined||Number.isInteger(m.choice)&&m.choice>=1&&m.choice<=5)&&
  Number.isSafeInteger(m.seconds)&&m.seconds>=4&&m.seconds<=600;
export const secondsText=s=>s>=60?Math.floor(s/60)+'분'+(s%60?' '+s%60+'초':''):s+'초';
export function median(list){
  if(!list.length)return null;
  const s=[...list].sort((a,b)=>a-b),n=Math.floor(s.length/2);
  return Math.round(s.length%2?s[n]:(s[n]+s[n-1])/2);
}
const fallback={국어:78,영어:84,행정법:48,행정학:48};
export function paceContext(events,targets={}){
  const subjects=new Map(),topics=new Map();
  function collect(buckets,key,value){
    if(!buckets.has(key))buckets.set(key,[]);
    buckets.get(key).push(value);
  }
  for(const e of events){
    if(e.kind!=='grade'||!e.fresh||!usableTime(e.sample)||e.sample.quality!=='focus'||e.weight<.75)continue;
    collect(subjects,e.subject,e.sample.seconds);
    if(e.groups?.[0].theme)collect(topics,e.groups[0].key,e.sample.seconds);
  }
  const base=new Map();
  for(const sub of new Set([...Object.keys(fallback),...subjects.keys()])){
    const rows=(subjects.get(sub)||[]).slice(-100);
    const goal=targets[sub]?Math.round(targets[sub]*60/25):null;
    const enough=rows.length>=8;
    base.set(sub,{seconds:enough?median(rows):goal||fallback[sub]||60,goal,measured:enough,count:rows.length});
  }
  const typical=new Map([...topics].filter(([,v])=>v.length>=6).map(([k,v])=>[k,median(v.slice(-30))]));
  function compare(e){
    const {sample,subject}=e,b=base.get(subject);
    if(!b?.measured||!usableTime(sample))return null;
    const seconds=typical.get(e.groups?.[0]?.key)||b.seconds;
    const measured=sample.quality==='focus';
    return {seconds,elapsed:sample.seconds,slow:measured&&sample.seconds>=Math.max(seconds+20,1.6*seconds),
      fast:measured&&sample.seconds<=Math.min(18,seconds*.35)};
  }
  return {base,compare};
}
